import { describe, expect, it } from "vitest";
import { applyAction, computeAttack, createGame, effectiveStats, getLegalActions, shipUnit } from "./index";
import { GENERAL_REFIT_IDS, REFITS, REFIT_IDS, refitCost, refitsFor } from "./data/refits";
import { SHIP_CLASSES } from "./data/ships";
import { newId } from "./context";
import { shipVision } from "./fog";
import { viewFor } from "./view";
import { splashFactorOf } from "./combat/compute";
import { sourcesFor } from "./traits/sources";
import type { Action, Coord, GameEvent, GameState, RefitId, Ship } from "./index";

function openSea(n = 2): GameState {
  const s = createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })), seed: 1 }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = s.players.map((p) => p.id);
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const p of s.players) p.resources = { gold: 500, iron: 500, powder: 500 };
  return s;
}
function put(s: GameState, owner: number, classId: string, pos: Coord, patch: Partial<Ship> = {}): Ship {
  const def = SHIP_CLASSES[classId]!;
  const ship: Ship = { id: newId(s, "s"), owner, classId, pos: { ...pos }, hp: def.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  return ship;
}
/** 母港の隣(4 方向で海のマス) */
function besideHq(s: GameState, pid: number): Coord {
  const h = s.players[pid]!.hq.pos;
  for (const d of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) {
    const p = { x: h.x + d.x, y: h.y + d.y };
    if (p.x >= 0 && p.y >= 0 && p.x < s.map.size && p.y < s.map.size) return p;
  }
  throw new Error("no tile");
}
function run(s: GameState, a: Action): { ok: boolean; state: GameState; events: GameEvent[]; code?: string } {
  const r = applyAction(s, a);
  return r.ok ? { ok: true, state: r.state, events: r.events } : { ok: false, state: s, events: [], code: r.error.code };
}
const refit = (s: GameState, ship: Ship, refitId: RefitId) =>
  run(s, { type: "RefitShip", player: ship.owner, shipId: ship.id, refitId });

describe("改装の費用(data/refits)", () => {
  it("鉄 = 基本額 × 船体の係数(切り上げ)、金は鉄と同じ", () => {
    expect(refitCost("destroyer", "longgun")).toEqual({ iron: 14, gold: 14, powder: 0 });
    expect(refitCost("cruiser", "engine")).toEqual({ iron: 9, gold: 9, powder: 0 });
    expect(refitCost("cruiser", "optics")).toEqual({ iron: 8, gold: 8, powder: 0 }); // 7.5 → 8
    expect(refitCost("yamato", "gun")).toEqual({ iron: 16, gold: 16, powder: 0 });
    expect(refitCost("patrol", "optics").iron).toBe(5);
  });
  it("汎用の 6 項目はどの艦にも、船体専用は合う艦だけに付けられる", () => {
    expect(GENERAL_REFIT_IDS).toHaveLength(6);
    expect(REFIT_IDS).toHaveLength(10);
    const ids = (c: string) => refitsFor(c).map((d) => d.id);
    expect(ids("patrol")).toEqual([...GENERAL_REFIT_IDS, "highspeed"]);
    expect(ids("us_patrol")).toEqual([...GENERAL_REFIT_IDS, "highspeed"]); // 雷撃があっても駆逐艦ではない
    expect(ids("destroyer")).toEqual([...GENERAL_REFIT_IDS, "torpedo_tubes"]);
    expect(ids("cruiser")).toEqual([...GENERAL_REFIT_IDS, "seaplane"]);
    expect(ids("yamato")).toEqual([...GENERAL_REFIT_IDS, "type3"]);
    expect(refitCost("old_battleship", "type3").iron).toBe(24);
  });
});

describe("改装の合法判定と結果", () => {
  it("母港の隣の自艦: 鉄 + 金を払い、行動を使い、効果が付く。移動はまだできる", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", besideHq(s, 0));
    const r = refit(s, a, "engine");
    expect(r.ok).toBe(true);
    const after = r.state.ships[a.id]!;
    expect(after.refit).toBe("engine");
    expect(after.acted).toBe(true);
    expect(r.state.players[0]!.resources).toEqual({ gold: 491, iron: 491, powder: 500 });
    expect(r.events.map((e) => e.type)).toEqual(["ResourcesChanged", "ShipRefitted"]);
    expect(r.events[0]).toMatchObject({ reason: "refit" });
    expect(effectiveStats(r.state, after).mov).toBe(effectiveStats(s, a).mov + 1);
    expect(getLegalActions(r.state, 0).some((x) => x.type === "MoveShip" && x.shipId === a.id)).toBe(true);
    expect(getLegalActions(r.state, 0).some((x) => x.type === "RefitShip")).toBe(false);
  });

  it("できない: 母港から離れている・行動済み・2 回目・他人の艦・資源不足・知らない改装", () => {
    const s = openSea();
    const far = put(s, 0, "cruiser", { x: 10, y: 10 });
    expect(refit(s, far, "gun").code).toBe("INVALID_ACTION");
    const done = put(s, 0, "cruiser", besideHq(s, 0), { acted: true });
    expect(refit(s, done, "gun").code).toBe("INVALID_ACTION");
    done.acted = false;
    done.refit = "armor";
    expect(refit(s, done, "gun").code).toBe("INVALID_ACTION");
    done.refit = undefined;
    const enemy = put(s, 1, "cruiser", besideHq(s, 1));
    expect(run(s, { type: "RefitShip", player: 0, shipId: enemy.id, refitId: "gun" }).code).toBe("INVALID_ACTION");
    s.players[0]!.resources.gold = 11; // 巡洋艦の主砲換装は 12 + 12
    expect(refit(s, done, "gun").code).toBe("INSUFFICIENT_RESOURCES");
    s.players[0]!.resources = { gold: 500, iron: 11, powder: 0 };
    expect(refit(s, done, "gun").code).toBe("INSUFFICIENT_RESOURCES");
    s.players[0]!.resources.iron = 500;
    expect(run(s, { type: "RefitShip", player: 0, shipId: done.id, refitId: "nope" as "gun" }).code).toBe("INVALID_ACTION");
    expect(refit(s, done, "gun").ok).toBe(true);
  });

  it("各項目の効果: ATK+2(内訳に名前)/ ARM+1 / RNG+1 / 火薬 −1(最低 1)/ 視界 +1", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "cruiser", { x: 5, y: 6 });
    const base = computeAttack(s, shipUnit(a), shipUnit(t)).damage;
    const st = effectiveStats(s, a);
    const vis = shipVision(s, a);
    a.refit = "gun";
    const pv = computeAttack(s, shipUnit(a), shipUnit(t));
    expect(pv.damage).toBe(base + 2);
    expect(pv.breakdown.atk.map((m) => m.source)).toContain(REFITS.gun.name);
    a.refit = undefined;
    t.refit = "armor";
    expect(computeAttack(s, shipUnit(a), shipUnit(t)).damage).toBe(base - 1);
    a.refit = "longgun";
    expect(effectiveStats(s, a).rng).toBe(st.rng + 1);
    a.refit = "magazine";
    expect(effectiveStats(s, a).powder).toBe(Math.max(1, st.powder - 1));
    const p1 = put(s, 0, "patrol", { x: 2, y: 2 });
    p1.refit = "magazine";
    expect(effectiveStats(s, p1).powder).toBe(1);
    a.refit = "optics";
    expect(shipVision(s, a)).toBe(vis + 1);
  });

  it("長砲身で届く距離が 1 伸びる(合法手に出る)", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const rng = effectiveStats(s, a).rng;
    const t = put(s, 1, "cruiser", { x: 5, y: 5 + rng + 1 });
    const canHit = (st: GameState) => getLegalActions(st, 0).some((x) => x.type === "Attack" && x.targetId === t.id);
    expect(canHit(s)).toBe(false);
    a.refit = "longgun";
    expect(canHit(s)).toBe(true);
  });

  it("改装は相手にも見える(見えている艦なら)", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", besideHq(s, 0));
    const r = refit(s, a, "gun");
    const v = viewFor(r.state, 1);
    expect(v.ships[a.id]?.refit).toBe("gun");
  });
});

describe("船体専用の改装", () => {
  it("高速機関: MOV+2(哨戒艇)。駆逐艦には付けられない", () => {
    const s = openSea();
    const p = put(s, 0, "patrol", besideHq(s, 0));
    const mov = effectiveStats(s, p).mov;
    const r = refit(s, p, "highspeed");
    expect(r.ok).toBe(true);
    expect(effectiveStats(r.state, r.state.ships[p.id]!).mov).toBe(mov + 2);
    const d = put(s, 0, "destroyer", besideHq(s, 0), { pos: { x: s.players[0]!.hq.pos.x, y: s.players[0]!.hq.pos.y + 1 } });
    expect(refit(s, d, "highspeed").code).toBe("INVALID_ACTION");
  });

  it("魚雷発射管増設: 雷撃(距離 1)だけ ATK+3。距離 2 の砲撃は変わらない", () => {
    const s = openSea();
    const a = put(s, 0, "destroyer", { x: 5, y: 5 });
    const near = put(s, 1, "cruiser", { x: 5, y: 6 });
    const far = put(s, 1, "cruiser", { x: 7, y: 5 }); // 隣に巡洋艦(護衛)がいない位置
    const d1 = computeAttack(s, shipUnit(a), shipUnit(near)).damage;
    const d2 = computeAttack(s, shipUnit(a), shipUnit(far)).damage;
    a.refit = "torpedo_tubes";
    const pv = computeAttack(s, shipUnit(a), shipUnit(near));
    expect(pv.damage).toBe(d1 + 3);
    expect(pv.breakdown.atk.map((m) => m.source)).toContain("魚雷発射管増設");
    expect(computeAttack(s, shipUnit(a), shipUnit(far)).damage).toBe(d2);
  });

  it("水上偵察機: 視界+2", () => {
    const s = openSea();
    const c = put(s, 0, "cruiser", { x: 5, y: 5 });
    const v = shipVision(s, c);
    c.refit = "seaplane";
    expect(shipVision(s, c)).toBe(v + 2);
  });

  it("三式弾: 副次被害の無い戦艦は ATK の 25%、大和は 50% → 70%", () => {
    const s = openSea();
    const b = put(s, 0, "old_battleship", { x: 10, y: 10 });
    const main = put(s, 1, "cruiser", { x: 10, y: 12 });
    const side = put(s, 1, "cruiser", { x: 11, y: 12 });
    expect(computeAttack(s, shipUnit(b), shipUnit(main)).splash).toEqual([]);
    b.refit = "type3";
    const pv = computeAttack(s, shipUnit(b), shipUnit(main));
    expect(pv.splash.map((x) => (x.target.kind === "ship" ? x.target.ship.id : "?"))).toEqual([side.id]);
    expect(splashFactorOf(sourcesFor(s, b))).toBeCloseTo(0.25);
    const y = put(s, 0, "yamato", { x: 3, y: 3 });
    expect(splashFactorOf(sourcesFor(s, y))).toBeCloseTo(0.5);
    y.refit = "type3";
    expect(splashFactorOf(sourcesFor(s, y))).toBeCloseTo(0.7);
  });
});
