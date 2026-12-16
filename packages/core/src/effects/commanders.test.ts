import { describe, expect, it } from "vitest";
import {
  type Action,
  type GameEvent,
  type GameState,
  type Ship,
  COMMANDER_DEFS,
  RULES,
  SHIP_CLASSES,
  applyAction,
  auraRadius,
  computeAttack,
  createGame,
  effectiveStats,
  getLegalActions,
  incomeOf,
  shipUnit,
  skillCooldown,
  viewFor,
} from "../index";
import { newId } from "../context";
import { playerSources } from "../traits/sources";
import type { Coord } from "../types";

// ------------------------------------------------------------------ テスト用の盤面(cards.test.ts と同じ作り)

function openSea(seed = 1): GameState {
  const s = createGame({ players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })), seed }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = [0, 1];
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) {
    m.pos = { x: 0, y: 0 };
    m.owner = null;
  }
  for (const p of s.players) {
    p.resources = { gold: 500, iron: 500, powder: 500 };
    p.hand = [];
  }
  return s;
}

function put(s: GameState, owner: number, classId: string, pos: Coord, patch: Partial<Ship> = {}): Ship {
  const def = SHIP_CLASSES[classId]!;
  const ship: Ship = { id: newId(s, "s"), owner, classId, pos: { ...pos }, hp: def.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  return ship;
}

function act(s: GameState, a: Action): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type} failed: ${r.error.code} ${r.error.message}`);
  return r;
}
const reject = (s: GameState, a: Action) => {
  const r = applyAction(s, a);
  expect(r.ok).toBe(false);
  return r.ok ? "" : r.error.message;
};

/** P0 に指揮官を付けて、(3,2)(母港 (2,2) の隣)の艦に乗せる */
function withCommander(s: GameState, defId: string, classId = "cruiser"): { s: GameState; flag: Ship } {
  s.players[0]!.commanderOffers = [defId];
  s = act(s, { type: "ChooseCommander", player: 0, defId }).state;
  const flag = put(s, 0, classId, { x: 3, y: 2 });
  s = act(s, { type: "AssignCommander", player: 0, shipId: flag.id }).state;
  return { s, flag: s.ships[flag.id]! };
}

/** 手番を一巡させて P0 の手番に戻す */
function nextRound(s: GameState): GameState {
  s = act(s, { type: "EndTurn", player: 0 }).state;
  return act(s, { type: "EndTurn", player: 1 }).state;
}

const atk = (s: GameState, a: Ship, t: Ship) => computeAttack(s, shipUnit(a), shipUnit(t));

describe("指揮官の選択と乗艦", () => {
  it("開始時に 1 人 3 人ずつ違う候補が配られ、他人には伏せられる", () => {
    const s = createGame({ players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "ai" as const })), seed: 4 }).state;
    for (const p of s.players) {
      expect(p.commander).toBeNull();
      expect(new Set(p.commanderOffers).size).toBe(RULES.commander.offers);
      for (const id of p.commanderOffers) expect(COMMANDER_DEFS.some((d) => d.id === id)).toBe(true);
    }
    const v = viewFor(s, 1);
    expect(v.players[1]!.commanderOffers).toEqual(s.players[1]!.commanderOffers);
    expect(v.players[0]!.commanderOffers.every((x) => x === "?")).toBe(true);
    const pid = s.turnOrder[0]!;
    const choose = getLegalActions(s, pid).filter((a) => a.type === "ChooseCommander");
    expect(choose).toHaveLength(3);
  });

  it("候補にない指揮官は選べず、選べるのは 1 回だけ。選んだ指揮官は母港にいる", () => {
    let s = openSea();
    s.players[0]!.commanderOffers = ["gunnery", "supply", "intel"];
    reject(s, { type: "ChooseCommander", player: 0, defId: "pirate" });
    const r = act(s, { type: "ChooseCommander", player: 0, defId: "supply" });
    s = r.state;
    expect(r.events.some((e) => e.type === "CommanderChosen")).toBe(true);
    expect(s.players[0]!.commander).toMatchObject({ defId: "supply", shipId: null, cooldown: 0, kills: 0 });
    expect(s.players[0]!.commanderOffers).toEqual([]);
    reject(s, { type: "ChooseCommander", player: 0, defId: "gunnery" });
  });

  it("乗せられるのは母港に隣接した艦だけ。乗せ替えは今の旗艦も隣接しているときだけ", () => {
    let s = openSea();
    s.players[0]!.commanderOffers = ["defense"];
    s = act(s, { type: "ChooseCommander", player: 0, defId: "defense" }).state;
    const near = put(s, 0, "cruiser", { x: 3, y: 2 });
    const near2 = put(s, 0, "destroyer", { x: 2, y: 3 });
    const far = put(s, 0, "cruiser", { x: 8, y: 8 });
    expect(reject(s, { type: "AssignCommander", player: 0, shipId: far.id })).toContain("隣接");
    s = act(s, { type: "AssignCommander", player: 0, shipId: near.id }).state;
    expect(s.players[0]!.commander!.shipId).toBe(near.id);
    // 隣接どうしなら乗せ替えられる
    s = act(s, { type: "AssignCommander", player: 0, shipId: near2.id }).state;
    expect(s.players[0]!.commander!.shipId).toBe(near2.id);
    // 旗艦が母港から離れると、乗せ替えはできない
    s.ships[near2.id]!.pos = { x: 6, y: 6 };
    expect(reject(s, { type: "AssignCommander", player: 0, shipId: near.id })).toContain("今の旗艦");
  });
});

describe("オーラ(旗艦から距離 2 以内、旗艦を含む)", () => {
  it("砲術の鬼: 火薬消費 −1(最低 1)。オーラの外・母港にいるときは効かない", () => {
    const { s, flag } = withCommander(openSea(), "gunnery", "old_battleship");
    const inside = put(s, 0, "cruiser", { x: 5, y: 2 });
    const outside = put(s, 0, "cruiser", { x: 6, y: 2 });
    const patrol = put(s, 0, "patrol", { x: 4, y: 2 });
    expect(effectiveStats(s, flag).powder).toBe(SHIP_CLASSES.old_battleship!.powder - 1);
    expect(effectiveStats(s, inside).powder).toBe(SHIP_CLASSES.cruiser!.powder - 1);
    expect(effectiveStats(s, outside).powder).toBe(SHIP_CLASSES.cruiser!.powder);
    expect(effectiveStats(s, patrol).powder).toBe(1);
    s.players[0]!.commander!.shipId = null;
    expect(effectiveStats(s, inside).powder).toBe(SHIP_CLASSES.cruiser!.powder);
  });

  it("突撃提督: RNG +1(半径 1 のオーラ) / 守りの名将: ARM +1(敵には効かない)", () => {
    let { s, flag } = withCommander(openSea(), "assault");
    expect(effectiveStats(s, flag).rng).toBe(SHIP_CLASSES.cruiser!.rng + 1);
    expect(auraRadius(s, 0)).toBe(RULES.commander.auraRadius - 1);
    const near = put(s, 0, "cruiser", { x: flag.pos.x, y: flag.pos.y + 1 });
    const far = put(s, 0, "cruiser", { x: flag.pos.x, y: flag.pos.y + 2 });
    expect(effectiveStats(s, near).rng).toBe(SHIP_CLASSES.cruiser!.rng + 1);
    expect(effectiveStats(s, far).rng).toBe(SHIP_CLASSES.cruiser!.rng);
    ({ s, flag } = withCommander(openSea(), "defense"));
    const enemy = put(s, 1, "cruiser", { x: 5, y: 2 });
    const ally = put(s, 0, "cruiser", { x: 3, y: 3 });
    const base = atk(s, enemy, ally).damage;
    s.players[0]!.commander!.shipId = null;
    expect(atk(s, enemy, ally).damage).toBe(base + 1);
    s.players[0]!.commander!.shipId = flag.id;
    expect(atk(s, ally, enemy).damage).toBe(atk(s, flag, enemy).damage);
  });

  it("長門に乗せるとオーラ +1・クールダウン −1", () => {
    const { s } = withCommander(openSea(), "gunnery", "nagato");
    expect(auraRadius(s, 0)).toBe(RULES.commander.auraRadius + 1);
    expect(skillCooldown(s, 0)).toBe(COMMANDER_DEFS.find((d) => d.id === "gunnery")!.skill.cooldown - 1);
  });
});

describe("負傷とレベル", () => {
  it("旗艦が沈むと負傷: 効果もスキルも無くなり、自分の手番が 3 回始まると母港で復帰", () => {
    let { s, flag } = withCommander(openSea(), "gunnery", "patrol");
    const ally = put(s, 0, "cruiser", { x: 2, y: 3 });
    const killer = put(s, 1, "old_battleship", { x: 5, y: 2 });
    s = act(s, { type: "EndTurn", player: 0 }).state;
    const r = act(s, { type: "Attack", player: 1, shipId: killer.id, targetId: flag.id });
    s = r.state;
    expect(r.events.some((e) => e.type === "CommanderInjured")).toBe(true);
    expect(s.players[0]!.commander).toMatchObject({ shipId: null, injuredTurns: 3 });
    expect(effectiveStats(s, s.ships[ally.id]!).powder).toBe(SHIP_CLASSES.cruiser!.powder);
    s = act(s, { type: "EndTurn", player: 1 }).state; // P0 の手番 1 回目
    expect(s.players[0]!.commander!.injuredTurns).toBe(2);
    expect(reject(s, { type: "CommanderSkill", player: 0 })).toContain("負傷");
    expect(reject(s, { type: "AssignCommander", player: 0, shipId: ally.id })).toContain("負傷");
    s = nextRound(s);
    const r3 = applyAction(act(s, { type: "EndTurn", player: 0 }).state, { type: "EndTurn", player: 1 });
    expect(r3.ok && r3.events.some((e) => e.type === "CommanderRecovered")).toBe(true);
    s = (r3 as { state: GameState }).state;
    expect(s.players[0]!.commander!.injuredTurns).toBe(0);
    s = act(s, { type: "AssignCommander", player: 0, shipId: ally.id }).state;
    expect(s.players[0]!.commander!.shipId).toBe(ally.id);
  });

  it("旗艦・オーラ内の艦の撃沈で撃沈数が増え、2 隻で Lv2(クールダウン −1)。オーラの外の撃沈は数えない", () => {
    let { s, flag } = withCommander(openSea(), "pirate", "old_battleship");
    const far = put(s, 0, "old_battleship", { x: 20, y: 20 });
    const sink = (shooter: Ship, at: Coord) => {
      const t = put(s, 1, "patrol", at, { hp: 1 });
      s = act(s, { type: "Attack", player: 0, shipId: shooter.id, targetId: t.id }).state;
      s.ships[shooter.id]!.acted = false;
    };
    sink(far, { x: 21, y: 20 });
    expect(s.players[0]!.commander!.kills).toBe(0);
    const cd = skillCooldown(s, 0);
    sink(flag, { x: 4, y: 3 });
    expect(s.players[0]!.commander!.kills).toBe(1);
    const t = put(s, 1, "patrol", { x: 4, y: 2 }, { hp: 1 });
    const r = act(s, { type: "Attack", player: 0, shipId: flag.id, targetId: t.id });
    expect(r.events.some((e) => e.type === "CommanderLevelUp" && e.level === 2)).toBe(true);
    expect(skillCooldown(r.state, 0)).toBe(cd - 1);
  });
});

describe("パッシブ(本人に効く)", () => {
  it("補給の達人: 収入 +12%(母港にいても効く)", () => {
    let s = openSea();
    for (const m of Object.values(s.mines).slice(0, 3)) m.owner = 0;
    const before = incomeOf(s, 0);
    s.players[0]!.commanderOffers = ["supply"];
    s = act(s, { type: "ChooseCommander", player: 0, defId: "supply" }).state;
    const after = incomeOf(s, 0);
    expect(after.gold).toBe(Math.floor(before.gold * 1.12));
    expect(after.iron).toBe(Math.floor(before.iron * 1.12));
  });

  it("海賊上がり: 敵艦を沈めると金 +20 / 智将: 宝箱の設計図確率 +10%", () => {
    let { s, flag } = withCommander(openSea(), "pirate", "old_battleship");
    const t = put(s, 1, "patrol", { x: 4, y: 2 }, { hp: 1 });
    const gold = s.players[0]!.resources.gold;
    s = act(s, { type: "Attack", player: 0, shipId: flag.id, targetId: t.id }).state;
    expect(s.players[0]!.resources.gold).toBe(gold + 20);

    s = openSea();
    s.players[0]!.commanderOffers = ["intel"];
    s = act(s, { type: "ChooseCommander", player: 0, defId: "intel" }).state;
    expect(playerSources(s, 0).reduce((a, x) => a + (x.chestBlueprintBonus ?? 0), 0)).toBe(10);
  });
});

describe("スキル", () => {
  it("砲術の鬼「集中砲火」: 旗艦の次の攻撃 1 回だけダメージ ×1.5。クールダウン中は使えず、手番ごとに減る", () => {
    let { s, flag } = withCommander(openSea(), "gunnery", "old_battleship");
    const enemy = put(s, 1, "old_battleship", { x: 5, y: 2 });
    const base = atk(s, flag, enemy).damage;
    s = act(s, { type: "CommanderSkill", player: 0 }).state;
    expect(atk(s, flag, enemy).damage).toBe(Math.floor(base * 1.5));
    expect(s.players[0]!.commander!.cooldown).toBe(3);
    expect(reject(s, { type: "CommanderSkill", player: 0 })).toContain("手番");
    s = act(s, { type: "Attack", player: 0, shipId: flag.id, targetId: enemy.id }).state;
    expect(atk(s, s.ships[flag.id]!, s.ships[enemy.id]!).damage).toBe(base);
    s = nextRound(s);
    expect(s.players[0]!.commander!.cooldown).toBe(2);
  });

  it("突撃提督「連続攻撃」: 行動済みの旗艦がもう一度攻撃できる(行動前は使えない)", () => {
    let { s, flag } = withCommander(openSea(), "assault", "old_battleship");
    const enemy = put(s, 1, "old_battleship", { x: 5, y: 2 });
    expect(reject(s, { type: "CommanderSkill", player: 0 })).toContain("行動");
    s = act(s, { type: "Attack", player: 0, shipId: flag.id, targetId: enemy.id }).state;
    s = act(s, { type: "CommanderSkill", player: 0 }).state;
    expect(s.ships[flag.id]!.acted).toBe(false);
    s = act(s, { type: "Attack", player: 0, shipId: flag.id, targetId: enemy.id }).state;
  });

  it("守りの名将「鉄壁」: 次の自分の手番まで、旗艦が受けるダメージ −50%", () => {
    let { s, flag } = withCommander(openSea(), "defense", "old_battleship");
    const enemy = put(s, 1, "old_battleship", { x: 5, y: 2 });
    const base = atk(s, enemy, flag).damage;
    s = act(s, { type: "CommanderSkill", player: 0 }).state;
    s = act(s, { type: "EndTurn", player: 0 }).state;
    expect(atk(s, enemy, s.ships[flag.id]!).damage).toBe(Math.max(1, Math.floor(base * 0.5)));
    s = act(s, { type: "EndTurn", player: 1 }).state;
    expect(atk(s, enemy, s.ships[flag.id]!).damage).toBe(base);
  });

  it("補給の達人「突貫工事」: 建造中の艦が 1 ターン早まり、完成した艦はすぐ出撃する", () => {
    let s = openSea();
    s.players[0]!.commanderOffers = ["supply"];
    s = act(s, { type: "ChooseCommander", player: 0, defId: "supply" }).state;
    expect(reject(s, { type: "CommanderSkill", player: 0 })).toContain("建造中");
    s = act(s, { type: "Build", player: 0, classId: "destroyer" }).state;
    expect(s.players[0]!.dock.queue[0]!.remaining).toBe(1);
    const r = act(s, { type: "CommanderSkill", player: 0 });
    expect(r.events.some((e) => e.type === "ShipLaunched")).toBe(true);
    expect(r.state.players[0]!.dock.queue).toHaveLength(0);
  });

  it("智将「情報収集」: カードを 2 枚引く", () => {
    let s = openSea();
    s.players[0]!.commanderOffers = ["intel"];
    s = act(s, { type: "ChooseCommander", player: 0, defId: "intel" }).state;
    s = act(s, { type: "CommanderSkill", player: 0 }).state;
    expect(s.players[0]!.hand).toHaveLength(2);
  });

  it("海賊上がり「強奪」: 旗艦から距離 1 以内の他人の鉱山をすぐ占領する", () => {
    let { s } = withCommander(openSea(), "pirate");
    const [m1, m2] = Object.values(s.mines);
    m1!.pos = { x: 4, y: 2 };
    m1!.owner = 1;
    m2!.pos = { x: 9, y: 9 };
    m2!.owner = 1;
    const opts = getLegalActions(s, 0).filter((a) => a.type === "CommanderSkill");
    expect(opts).toEqual([{ type: "CommanderSkill", player: 0, mineId: m1!.id }]);
    reject(s, { type: "CommanderSkill", player: 0, mineId: m2!.id });
    reject(s, { type: "CommanderSkill", player: 0 });
    const r = act(s, { type: "CommanderSkill", player: 0, mineId: m1!.id });
    expect(r.state.mines[m1!.id]!.owner).toBe(0);
    expect(r.events.some((e) => e.type === "MineCaptured" && e.previousOwner === 1)).toBe(true);
  });
});
