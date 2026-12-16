import { describe, expect, it } from "vitest";
import { type Action, type GameState, type Ship, SHIP_CLASSES, applyAction, createGame, getLegalActions, queries } from "@kantai/core";
import { POLICY } from "./policy";
import { decide } from "./policy";

/** 全面が海の 2 人戦。艦は初期配置を消して、必要なものだけ置く。ドックは埋めて建造に金を使わせない */
function openSea(seed = 1): GameState {
  const s = createGame({ seed, players: [0, 1].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = [0, 1];
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) {
    m.pos = { x: 0, y: 0 };
    m.owner = null;
  }
  for (const p of s.players) {
    p.resources = { gold: 300, iron: 100, powder: 100 };
    p.hand = [];
  }
  const order = { classId: "patrol", remaining: 3, paid: { iron: 0, gold: 0 } };
  s.players[0]!.dock = { slots: 2, queue: [order, { ...order }] };
  return s;
}
let n = 0;
function put(s: GameState, owner: number, classId: string, x: number, y: number, patch: Partial<Ship> = {}): Ship {
  const ship: Ship = { id: `x${++n}`, owner, classId, pos: { x, y }, hp: SHIP_CLASSES[classId]!.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  return ship;
}
const apply = (s: GameState, a: Action): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.message}`);
  return r.state;
};
/** P0 に指揮官を持たせ、(3,2) の艦に乗せた状態にする */
function withCommander(s: GameState, defId: string, classId = "old_battleship"): { s: GameState; flag: Ship } {
  s.players[0]!.commander = { defId, shipId: null, injuredTurns: 0, cooldown: 0, kills: 0 };
  s.players[0]!.commanderOffers = [];
  const flag = put(s, 0, classId, 3, 2);
  s.players[0]!.commander.shipId = flag.id;
  return { s, flag };
}

describe("AI の指揮官", () => {
  it("手番の最初に、配られた 3 人から指揮官を選び、母港に隣接した艦に乗せる", () => {
    let s = createGame({ seed: 5, players: [0, 1].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
    const pid = queries.currentPlayerId(s);
    const offers = [...s.players[pid]!.commanderOffers];
    const a = decide(s, pid);
    expect(a.type).toBe("ChooseCommander");
    expect(offers).toContain((a as { defId: string }).defId);
    s = apply(s, a);
    const b = decide(s, pid);
    expect(b.type).toBe("AssignCommander");
    s = apply(s, b);
    expect(s.players[pid]!.commander!.shipId).not.toBeNull();
  });

  it("commander: none の方針では、指揮官に関する行動を一切しない", () => {
    const s = createGame({ seed: 5, players: [0, 1].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
    const pid = queries.currentPlayerId(s);
    let cur = s;
    for (let i = 0; i < 30 && queries.currentPlayerId(cur) === pid; i++) {
      const a = decide(cur, pid, { ...POLICY, commander: "none" });
      expect(a.type).not.toMatch(/Commander/);
      if (a.type === "EndTurn") break;
      cur = apply(cur, a);
    }
  });

  it("実験用に ID を指定すると、候補にあればその指揮官を選ぶ", () => {
    const s = createGame({ seed: 5, players: [0, 1].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
    const pid = queries.currentPlayerId(s);
    s.players[pid]!.commanderOffers = ["intel", "supply", "pirate"];
    expect(decide(s, pid, { ...POLICY, commander: "intel" })).toMatchObject({ type: "ChooseCommander", defId: "intel" });
  });

  it("母港に隣接した、ずっと価値の高い艦が来たら旗艦を乗せ替える。ほぼ同じ価値なら乗せ替えない", () => {
    const { s, flag } = withCommander(openSea(), "defense", "cruiser");
    put(s, 0, "destroyer", 2, 3);
    expect(decide(s, 0).type).not.toBe("AssignCommander");
    const big = put(s, 0, "musashi", 1, 2);
    expect(decide(s, 0)).toMatchObject({ type: "AssignCommander", shipId: big.id });
    expect(flag.id).not.toBe(big.id);
  });

  it("智将: 手札に余裕があれば情報収集を使い、手札が上限近くなら使わない", () => {
    const { s } = withCommander(openSea(), "intel", "cruiser");
    expect(decide(s, 0)).toMatchObject({ type: "CommanderSkill" });
    s.players[0]!.hand = ["a", "b", "c", "d"];
    for (const id of s.players[0]!.hand) s.cards[id] = { id, defId: "fog" };
    expect(decide(s, 0).type).not.toBe("CommanderSkill");
  });

  it("補給の達人: 建造中の艦があるときだけ突貫工事を使う", () => {
    const { s } = withCommander(openSea(), "supply", "cruiser");
    expect(decide(s, 0)).toMatchObject({ type: "CommanderSkill" });
    s.players[0]!.dock.queue = [];
    expect(decide(s, 0).type).not.toBe("CommanderSkill");
  });

  it("砲術の鬼: 旗艦の攻撃が最良のときに集中砲火を使い、そのあと旗艦が撃つ", () => {
    let { s, flag } = withCommander(openSea(), "gunnery");
    put(s, 1, "old_battleship", 7, 2); // 母港砲(射程 3)は届かず、旗艦(射程 4)だけが届く
    const a = decide(s, 0);
    expect(a).toMatchObject({ type: "CommanderSkill" });
    s = apply(s, a);
    expect(decide(s, 0)).toMatchObject({ type: "Attack", shipId: flag.id });
  });

  it("砲術の鬼: 撃てる敵がいなければ集中砲火は使わない", () => {
    const { s } = withCommander(openSea(), "gunnery");
    put(s, 1, "old_battleship", 30, 30);
    expect(decide(s, 0).type).not.toBe("CommanderSkill");
  });

  it("突撃提督: 旗艦が撃ったあと、もう一度撃てるなら連続攻撃を使う", () => {
    let { s, flag } = withCommander(openSea(), "assault");
    put(s, 1, "old_battleship", 7, 2);
    s = apply(s, { type: "Attack", player: 0, shipId: flag.id, targetId: queries.shipAt(s, { x: 7, y: 2 })!.id });
    expect(decide(s, 0)).toMatchObject({ type: "CommanderSkill" });
  });

  it("守りの名将: 敵艦が旗艦を撃てる距離にいるときだけ、移動のあとに鉄壁を使う", () => {
    const quiet = withCommander(openSea(), "defense").s;
    put(quiet, 1, "old_battleship", 30, 30);
    for (const sh of Object.values(quiet.ships)) if (sh.owner === 0) sh.moveUsed = 99; // もう動かない
    expect(decide(quiet, 0).type).not.toBe("CommanderSkill");
    const near = withCommander(openSea(), "defense").s;
    put(near, 1, "old_battleship", 8, 2);
    for (const sh of Object.values(near.ships)) if (sh.owner === 0) { sh.moveUsed = 99; sh.acted = true; }
    expect(decide(near, 0)).toMatchObject({ type: "CommanderSkill" });
  });

  it("海賊上がり: 旗艦の隣に他人の鉱山があれば強奪する", () => {
    const { s } = withCommander(openSea(), "pirate");
    const m = Object.values(s.mines)[0]!;
    m.pos = { x: 4, y: 2 };
    m.owner = 1;
    expect(decide(s, 0)).toMatchObject({ type: "CommanderSkill", mineId: m.id });
  });

  it("AI が出す指揮官の行動は、いつでも合法手の中にある(ランダムな 3 人戦を通しで)", () => {
    let s = createGame({ seed: 11, players: [0, 1, 2].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
    let seen = 0;
    for (let i = 0; i < 600 && s.status === "playing"; i++) {
      const pid = queries.currentPlayerId(s);
      const a = decide(s, pid);
      if (a.type.includes("Commander")) {
        seen++;
        expect(getLegalActions(s, pid)).toContainEqual(a);
      }
      s = apply(s, a);
    }
    expect(seen).toBeGreaterThan(3);
  });
});
