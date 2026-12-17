import type { Ctx } from "./context";
import { newId } from "./context";
import { CARD_DEFS } from "./data/cards";
import { COMMANDER_DEFS } from "./data/commanders";
import { RULES } from "./data/rules";
import { NAMED_SHIP_IDS } from "./data/ships";
import { NATION_IDS, nationShips } from "./data/nations";
import type { GameEvent } from "./events";
import { HEX_SEATS, HEX_SIDE, MAP_SIZE, SEAT_QUADRANTS } from "./geometry";
import { generateMap } from "./map/generate";
import type { MapGenerator } from "./map/types";
import { seedRng, shuffle } from "./rng";
import { getPlayer } from "./queries";
import { drawCard, spawnShip, startTurn } from "./turn";
import type { GameConfig, GameState, PlayerState, Quadrant } from "./types";
import { RULES_VERSION } from "./version";
import { prematchOffers } from "./prematch";

/** 現行ルールのマップ生成器。差し替えたら RULES_VERSION を上げる */
const MAP_GENERATOR: MapGenerator = generateMap;

export class ConfigError extends Error {}

/**
 * 新しい試合を作る。同じ config(seed 含む)なら常に同じ state を返す。
 * 戻り値の state は、手番順 1 番目のプレイヤーの開始フェーズを処理済み。
 */
export function createGame(config: GameConfig): { state: GameState; events: GameEvent[] } {
  const n = config.players.length;
  if (n < 2 || n > 4) throw new ConfigError(`プレイヤー数は 2〜4 人です(指定: ${n})`);
  if (!Number.isInteger(config.seed)) throw new ConfigError("seed は整数で指定してください");
  // 3 人戦は六角マスの三角盤(正方形では 3 席を完全に同じ条件にできないため。docs/m4-0-hex3p.md)
  const grid = config.grid ?? (n === 3 ? "hex" : "square");
  if (grid === "hex" && n !== 3) throw new ConfigError("六角マスの盤は 3 人戦専用です");
  const offered = prematchOffers(config.seed, n);
  config.players.forEach((pc, i) => {
    if (pc.commander !== undefined && !offered[i]!.includes(pc.commander)) throw new ConfigError(`${i + 1} 番目の席の指揮官が候補にありません`);
    if (pc.nation !== undefined && !NATION_IDS.includes(pc.nation)) throw new ConfigError(`${i + 1} 番目の席の国が選べる国ではありません`);
  });
  const quadrants: Quadrant[] = grid === "hex" ? HEX_SEATS : SEAT_QUADRANTS[n]!;

  const events: GameEvent[] = [];
  const ctx: Ctx = { emit: (e) => events.push(e) };
  const rngHolder = { rng: seedRng(config.seed) };

  const gen = MAP_GENERATOR(rngHolder, { size: grid === "hex" ? HEX_SIDE : MAP_SIZE, grid, activeQuadrants: quadrants });

  const players: PlayerState[] = config.players.map((pc, i) => {
    const quadrant = quadrants[i]!;
    return {
      id: i,
      name: pc.name,
      kind: pc.kind,
      quadrant,
      alive: true,
      resources: { ...RULES.startResources },
      hq: { pos: gen.hqs[quadrant]!, hp: RULES.hq.hp, firedThisTurn: false },
      dock: { slots: RULES.dock.initialSlots, queue: [] },
      hand: [],
      blueprints: [],
      commander: null,
      nation: pc.nation ?? null,
      commanderOffers: [],
      pityBonus: 0,
      consecutiveTimeouts: 0,
      stats: { sunkValue: 0 },
    };
  });

  const state: GameState = {
    rulesVersion: RULES_VERSION,
    config: {
      players: config.players.map((p) => ({ ...p })),
      seed: config.seed,
      roundLimit: config.roundLimit ?? RULES.roundLimit,
      turnTimeSec: config.turnTimeSec ?? RULES.turnTimeSec,
      grid,
      fog: config.fog === true,
    },
    rng: rngHolder.rng,
    nextId: 1,
    round: 1,
    turn: 1,
    turnOrder: [],
    turnIndex: 0,
    status: "playing",
    winner: null,
    map: gen.map,
    players,
    ships: {},
    mines: {},
    chests: {},
    cards: {},
    deck: [],
    discard: [],
    field: null,
    traps: {},
    effects: [],
    blueprintPool: [...NAMED_SHIP_IDS],
  };

  for (const m of gen.mines) {
    const id = newId(state, "m");
    const owner = m.homeOf === null ? null : (players.find((p) => p.quadrant === m.homeOf)?.id ?? null);
    state.mines[id] = { id, kind: m.kind, pos: m.pos, level: m.level, owner, capture: null };
  }
  for (const c of gen.chests) {
    const id = newId(state, "c");
    state.chests[id] = { id, tier: c.tier, pos: c.pos, opened: false };
  }

  state.turnOrder = shuffle(state, players.map((p) => p.id));
  state.turnOrder.forEach((pid, order) => {
    getPlayer(state, pid).resources.gold += RULES.turnOrderGoldBonus[order] ?? 0;
  });

  // 山札(全員共通): 各カードを copies 枚ずつ入れて混ぜる
  const deck: string[] = [];
  for (const def of CARD_DEFS) {
    for (let i = 0; i < def.copies; i++) {
      const id = newId(state, "k");
      state.cards[id] = { id, defId: def.id };
      deck.push(id);
    }
  }
  state.deck = shuffle(state, deck);

  // 指揮官の候補: 1 人 3 人ずつ(人どうしの重複はあり。design.md §9.3)
  for (const p of players) {
    p.commanderOffers = shuffle(state, COMMANDER_DEFS.map((d) => d.id)).slice(0, RULES.commander.offers);
  }
  // 試合前に選んだ指揮官(M11)。乱数は消費しない(候補の配り方は上と同じ順のまま)
  config.players.forEach((pc, i) => {
    if (pc.commander === undefined) return;
    const p = players[i]!;
    p.commander = { defId: pc.commander, shipId: null, injuredTurns: 0, cooldown: 0, kills: 0 };
    p.commanderOffers = [];
    ctx.emit({ type: "CommanderChosen", player: p.id, defId: pc.commander });
  });

  for (const p of players) {
    // 初期艦は枠の名前(駆逐艦・哨戒艇)で決まっていて、国の艦に読み替える(国なしなら汎用艦)
    for (const slot of RULES.startShips) {
      if (!spawnShip(state, ctx, p.id, nationShips(p.nation)[slot])) throw new Error("初期艦を配置できません");
    }
    for (let i = 0; i < RULES.startHandSize; i++) drawCard(state, ctx, p.id);
  }

  startTurn(state, ctx);
  return { state, events };
}
