/**
 * 自己対戦シミュレータ(M2-2)。AI 同士で 1 試合を最後まで打ち、集計用の統計を返す。
 * バランス調整のための道具で、ゲームのルールには影響しない。決定的(同じ seed・同じ方針なら同じ結果)。
 */
import {
  type NationId,
  type GameEvent,
  type GameState,
  type Grid,
  type PlayerId,
  type ShipClassId,
  COMMANDER_DEFS,
  commanderLevel,
  createGame,
  getShipClass,
  goldEquivalent,
  queries,
} from "@kantai/core";
import { type Policy, POLICY, playAiTurn } from "./policy";

export interface PlayerResult {
  id: PlayerId;
  /** 手番順(0 = 先手) */
  seat: number;
  alive: boolean;
  /** 脱落したラウンド */
  eliminatedRound: number | null;
  hqHp: number;
  score: number;
  mines: number;
  mineLevels: number;
  /** 試合終了時の艦隊の金換算 */
  fleetValue: number;
  /** 建造した艦(初期艦を含まない) */
  built: Partial<Record<ShipClassId, number>>;
  /** 撃沈した敵艦の金換算 */
  sunkValue: number;
  /** 失った艦の金換算 */
  lostValue: number;
  /** 敵の母港に与えたダメージ */
  hqDamageDealt: number;
  chests: number;
  blueprints: number;
  /** 出したカード(カード ID → 枚数) */
  cards: Record<string, number>;
  /** 手札に入ったカード(カード ID → 枚数。山札・宝箱) */
  cardsSeen: Record<string, number>;
  /** 受け取った収入の合計(金) */
  goldIncome: number;
  /** 試合終了時に使い切れずに残った金 */
  endGold: number;
  /** 選んだ指揮官(選ばなかったら null) */
  commander: string | null;
  /** 国(M13。国なしは null) */
  nation?: string | null;
  /** スキルを使った回数 */
  skillUses: number;
  /** 指揮官の最終レベル(1〜3。いなければ 0) */
  commanderLevel: number;
  /** 勲章を得た回数(M15。[銅, 銀, 金]) */
  medals?: [number, number, number];
  /** 改装した回数(M15。改装 ID → 回数) */
  refits?: Record<string, number>;
}

export interface ClassStat {
  /** 就役した隻数(初期艦を含む) */
  launched: number;
  sunk: number;
  shots: number;
  damage: number;
  /** 敵の母港へのダメージ(damage の内数) */
  hqDamage: number;
  kills: number;
  /** 撃沈した艦の金換算 */
  killValue: number;
  /** 就役していたラウンド数の合計 */
  roundsAlive: number;
  /** 金換算の費用の合計 */
  cost: number;
}

export interface GameResult {
  seed: number;
  players: number;
  rounds: number;
  reason: "elimination" | "roundLimit" | null;
  winner: PlayerId | null;
  winnerSeat: number | null;
  /** 最初に敵を撃ったラウンド */
  firstShotRound: number | null;
  firstSinkRound: number | null;
  /** 最初に敵艦を沈めたプレイヤーの席(手番順の位置。先制の雪だるま効果を測る) */
  firstSinkSeat: number | null;
  /** 最初に敵の母港へダメージが入ったラウンド */
  firstHqHitRound: number | null;
  actions: number;
  /** AI の行動が失敗して手番終了にした回数(0 であるべき) */
  aiErrors: number;
  perPlayer: PlayerResult[];
  /** ラウンドごとの、生存者 1 人あたりの平均収入(金換算)。index = ラウンド */
  incomeByRound: number[];
  classes: Partial<Record<ShipClassId, ClassStat>>;
  ms: number;
}

export interface SimOptions {
  /** 席ごとの方針(未指定は POLICY)。A/B 比較に使う */
  policies?: (Readonly<Policy> | undefined)[];
  /** 打ち切りの手番数(無限ループの保険) */
  maxTurns?: number;
  /** 盤面の種類(未指定は人数で決まる既定) */
  grid?: Grid;
  /** 指揮官の候補を全員に 6 人全部配る(指揮官ごとの強さを測る実験用) */
  offerAllCommanders?: boolean;
  /** 席(プレイヤー番号)ごとの国(M13。未指定は国なし) */
  nations?: (NationId | undefined)[];
}

export function simulate(seed: number, n: number, opts: SimOptions = {}): GameResult {
  const t0 = Date.now();
  const created = createGame({
    seed,
    players: Array.from({ length: n }, (_, i) => {
      const nation = opts.nations?.[i];
      return { name: `AI${i}`, kind: "ai" as const, ...(nation ? { nation } : {}) };
    }),
    ...(opts.grid ? { grid: opts.grid } : {}),
  });
  let state: GameState = created.state;
  if (opts.offerAllCommanders) for (const p of state.players) p.commanderOffers = COMMANDER_DEFS.map((d) => d.id);

  const classes: Partial<Record<ShipClassId, ClassStat>> = {};
  const shipInfo = new Map<string, { owner: PlayerId; classId: ShipClassId; born: number }>();
  const per: PlayerResult[] = state.players.map((p) => ({
    id: p.id,
    seat: state.turnOrder.indexOf(p.id),
    alive: true,
    eliminatedRound: null,
    hqHp: 0,
    score: 0,
    mines: 0,
    mineLevels: 0,
    fleetValue: 0,
    built: {},
    sunkValue: 0,
    lostValue: 0,
    hqDamageDealt: 0,
    chests: 0,
    blueprints: 0,
    cards: {},
    cardsSeen: {},
    goldIncome: 0,
    endGold: 0,
    commander: null,
    nation: p.nation,
    skillUses: 0,
    commanderLevel: 0,
  }));
  const cls = (id: ShipClassId): ClassStat =>
    (classes[id] ??= { launched: 0, sunk: 0, shots: 0, damage: 0, hqDamage: 0, kills: 0, killValue: 0, roundsAlive: 0, cost: 0 });
  const value = (id: ShipClassId) => goldEquivalent(getShipClass(id)!.cost);

  const incomeByRound: number[] = [];
  let firstShotRound: number | null = null;
  let firstSinkRound: number | null = null;
  let firstSinkBy: PlayerId | null = null;
  let firstHqHitRound: number | null = null;
  let actions = 0;
  let aiErrors = 0;
  /** 直前に撃った側(DamageDealt を撃ち手に結びつける) */
  let shooter: { owner: PlayerId; classId: ShipClassId | null } | null = null;

  const onEvents = (events: readonly GameEvent[], s: GameState, initial = false) => {
    for (const e of events) {
      switch (e.type) {
        case "ShipLaunched": {
          shipInfo.set(e.shipId, { owner: e.player, classId: e.classId, born: s.round });
          const c = cls(e.classId);
          c.launched++;
          c.cost += value(e.classId);
          if (!initial) per[e.player]!.built[e.classId] = (per[e.player]!.built[e.classId] ?? 0) + 1;
          break;
        }
        case "ShotFired": {
          if (typeof e.from === "string") {
            const info = shipInfo.get(e.from);
            shooter = info ? { owner: info.owner, classId: info.classId } : null;
            if (info) cls(info.classId).shots++;
          } else shooter = { owner: e.from.hq, classId: null };
          firstShotRound ??= s.round;
          break;
        }
        case "DamageDealt": {
          if (!shooter) break;
          const toHq = typeof e.to !== "string";
          if (shooter.classId) {
            const c = cls(shooter.classId);
            c.damage += e.amount;
            if (toHq) c.hqDamage += e.amount;
          }
          if (toHq) {
            per[shooter.owner]!.hqDamageDealt += e.amount;
            firstHqHitRound ??= s.round;
          }
          break;
        }
        case "ShipRefitted": {
          const r = (per[e.player]!.refits ??= {});
          r[e.refitId] = (r[e.refitId] ?? 0) + 1;
          break;
        }
        case "ShipDecorated": {
          const m = (per[e.player]!.medals ??= [0, 0, 0]);
          m[e.rank - 1] = m[e.rank - 1]! + 1;
          break;
        }
        case "ShipSunk": {
          const info = shipInfo.get(e.shipId);
          if (!info) break;
          const v = value(info.classId);
          const c = cls(info.classId);
          c.sunk++;
          c.roundsAlive += s.round - info.born;
          shipInfo.delete(e.shipId);
          per[info.owner]!.lostValue += v;
          if (e.by !== null) per[e.by]!.sunkValue += v;
          if (shooter?.classId && e.by !== null) {
            const k = cls(shooter.classId);
            k.kills++;
            k.killValue += v;
          }
          if (firstSinkRound === null && e.by !== null) firstSinkBy = e.by;
          firstSinkRound ??= s.round;
          break;
        }
        case "IncomeReceived": {
          per[e.player]!.goldIncome += e.amount.gold ?? 0;
          const alive = s.players.filter((p) => p.alive).length;
          incomeByRound[s.round] = (incomeByRound[s.round] ?? 0) + goldEquivalent({ gold: e.amount.gold ?? 0, iron: e.amount.iron ?? 0 }) / alive;
          break;
        }
        case "CardPlayed": {
          const cp = per[e.player]!.cards;
          cp[e.defId] = (cp[e.defId] ?? 0) + 1;
          break;
        }
        case "CommanderChosen":
          per[e.player]!.commander = e.defId;
          break;
        case "CommanderSkillUsed":
          per[e.player]!.skillUses++;
          break;
        case "ChestOpened":
          per[e.player]!.chests++;
          break;
        case "BlueprintAcquired":
          per[e.player]!.blueprints++;
          break;
        case "PlayerEliminated":
          per[e.player]!.eliminatedRound = s.round;
          break;
      }
    }
  };
  onEvents(created.events, state, true);

  /** 手札に入ったことのあるカード(捨て札から山札に戻って再び引かれると、同じ ID でも数え直す) */
  const seenCards = new Set<string>();
  const forgetDiscarded = (st: GameState) => {
    for (const id of st.deck) seenCards.delete(id);
  };
  const maxTurns = opts.maxTurns ?? 1000;
  for (let t = 0; t < maxTurns && state.status === "playing"; t++) {
    const pid = queries.currentPlayerId(state);
    forgetDiscarded(state);
    const r = playAiTurn(state, pid, { policy: opts.policies?.[pid] });
    actions += r.actions.length;
    aiErrors += r.errors;
    onEvents(r.events, r.state);
    for (const p of r.state.players) {
      for (const id of p.hand) {
        if (seenCards.has(id)) continue;
        seenCards.add(id);
        const d = r.state.cards[id]!.defId;
        per[p.id]!.cardsSeen[d] = (per[p.id]!.cardsSeen[d] ?? 0) + 1;
      }
    }
    if (r.state === state) break; // 何も進まなかった(起きないはず)
    state = r.state;
  }

  for (const [, info] of shipInfo) cls(info.classId).roundsAlive += state.round - info.born;
  for (const p of state.players) {
    const r = per[p.id]!;
    r.alive = p.alive;
    r.hqHp = p.hq.hp;
    r.endGold = p.resources.gold;
    r.commanderLevel = p.commander ? commanderLevel(p.commander) : 0;
    r.score = Math.round(queries.score(state, p.id));
    const mines = Object.values(state.mines).filter((m) => m.owner === p.id);
    r.mines = mines.length;
    r.mineLevels = mines.reduce((s, m) => s + m.level, 0);
    r.fleetValue = queries.shipsOf(state, p.id).reduce((s, sh) => s + value(sh.classId), 0);
  }
  const over = state.status === "finished";
  return {
    seed,
    players: n,
    rounds: state.round,
    reason: over ? (state.players.filter((p) => p.alive).length <= 1 ? "elimination" : "roundLimit") : null,
    winner: state.winner,
    winnerSeat: state.winner !== null ? state.turnOrder.indexOf(state.winner) : null,
    firstShotRound,
    firstSinkRound,
    firstSinkSeat: firstSinkBy !== null ? state.turnOrder.indexOf(firstSinkBy) : null,
    firstHqHitRound,
    actions,
    aiErrors,
    perPlayer: per,
    incomeByRound: Array.from({ length: state.round + 1 }, (_, i) => Math.round(incomeByRound[i] ?? 0)),
    classes,
    ms: Date.now() - t0,
  };
}
