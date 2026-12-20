import { describe, expect, it } from "vitest";
import { applyAction, computeAttack, createGame, effectiveStats, queries, shipUnit } from "./index";
import { MEDALS, VETERAN_ROUNDS, isVeteran, medalMods, medalRank } from "./data/medals";
import { SHIP_CLASSES } from "./data/ships";
import { newId } from "./context";
import type { Action, Coord, GameEvent, GameState, Ship } from "./index";

/** 何もない海(初期艦なし)。手番はプレイヤー 0 から */
function openSea(n = 2): GameState {
  const s = createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })), seed: 1 }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = s.players.map((p) => p.id);
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) m.pos = { x: 0, y: 0 };
  for (const p of s.players) p.resources = { gold: 500, iron: 500, powder: 500 };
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
  if (!r.ok) throw new Error(`${a.type} failed: ${r.error.message}`);
  return r;
}

describe("勲章の段階(data/medals)", () => {
  it("撃沈 1 / 3 / 6 で 銅 / 銀 / 金。効果は積み重なる(ATK+1 → ARM+1 → MOV+1)", () => {
    expect([0, 1, 2, 3, 5, 6, 20].map(medalRank)).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(MEDALS.map((m) => m.kills)).toEqual([1, 3, 6]);
    expect(medalMods(0)).toEqual([]);
    expect(medalMods(3)).toEqual([{ on: "attack", atk: 1 }, { on: "defend", arm: 1 }, { on: "stats", mov: 1 }]);
    expect(medalMods(2)).toBe(medalMods(2)); // 同じ配列(発生源のキャッシュの鍵)
  });

  it("古参: 出撃から VETERAN_ROUNDS ラウンドで古参(出撃のラウンドが分からない艦はならない)", () => {
    expect(isVeteran({ bornRound: 1 }, 1 + VETERAN_ROUNDS - 1)).toBe(false);
    expect(isVeteran({ bornRound: 1 }, 1 + VETERAN_ROUNDS)).toBe(true);
    expect(isVeteran({}, 99)).toBe(false);
  });
});

describe("勲章の効果(補正の発生源)", () => {
  it("銅: 攻撃の ATK+1(内訳に出る)。銀: 受ける側の ARM+1。金: MOV+1。RNG は変わらない", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "cruiser", { x: 5, y: 6 });
    const base = computeAttack(s, shipUnit(a), shipUnit(t)).damage;
    const baseStats = effectiveStats(s, a);
    a.kills = 1;
    const p1 = computeAttack(s, shipUnit(a), shipUnit(t));
    expect(p1.damage).toBe(base + 1);
    expect(p1.breakdown.atk.map((m) => m.source)).toContain("銅の勲章");
    t.kills = 3; // 守る側が銀: ARM+1
    expect(computeAttack(s, shipUnit(a), shipUnit(t)).damage).toBe(base);
    a.kills = 6;
    expect(effectiveStats(s, a)).toEqual({ ...baseStats, mov: baseStats.mov + 1 });
  });
});

describe("撃沈の数え方", () => {
  it("艦の攻撃でとどめ: 撃沈数 +1、段階が上がれば ShipDecorated(全員に見える)", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 }, { kills: 2 });
    const t = put(s, 1, "destroyer", { x: 5, y: 6 }, { hp: 1 });
    const r = act(s, { type: "Attack", player: 0, shipId: a.id, targetId: t.id });
    expect(r.state.ships[a.id]!.kills).toBe(3);
    expect(r.events.at(-1)).toEqual({ type: "ShipDecorated", shipId: a.id, player: 0, rank: 2, kills: 3 });
  });

  it("段階が上がらない撃沈では知らせない。沈めなければ数えない", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 }, { kills: 1 });
    const t = put(s, 1, "destroyer", { x: 5, y: 6 }, { hp: 1 });
    const r = act(s, { type: "Attack", player: 0, shipId: a.id, targetId: t.id });
    expect(r.state.ships[a.id]!.kills).toBe(2);
    expect(r.events.some((e) => e.type === "ShipDecorated")).toBe(false);
    const s2 = openSea();
    const a2 = put(s2, 0, "cruiser", { x: 5, y: 5 });
    const t2 = put(s2, 1, "old_battleship", { x: 5, y: 6 });
    expect(act(s2, { type: "Attack", player: 0, shipId: a2.id, targetId: t2.id }).state.ships[a2.id]!.kills ?? 0).toBe(0);
  });

  it("母港砲・副次被害でのとどめは数えない(主目標の撃沈だけ)", () => {
    const s = openSea();
    const hq = s.players[0]!.hq.pos;
    const t = put(s, 1, "destroyer", { x: hq.x + 2, y: hq.y }, { hp: 1 });
    const r = act(s, { type: "HQFire", player: 0, targetId: t.id });
    expect(r.state.ships[t.id]).toBeUndefined();
    expect(r.events.some((e) => e.type === "ShipDecorated")).toBe(false);

    const s2 = openSea();
    const y = put(s2, 0, "yamato", { x: 10, y: 10 });
    const main = put(s2, 1, "old_battleship", { x: 10, y: 12 });
    const side = put(s2, 1, "patrol", { x: 11, y: 12 }, { hp: 1 });
    const r2 = act(s2, { type: "Attack", player: 0, shipId: y.id, targetId: main.id });
    expect(r2.state.ships[side.id]).toBeUndefined(); // 副次被害で沈んだ
    expect(r2.state.ships[main.id]).toBeDefined();
    expect(r2.state.ships[y.id]!.kills ?? 0).toBe(0);
  });

  it("就役した艦は撃沈 0・出撃ラウンドを持つ。初期艦も同じ", () => {
    const s = createGame({ players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })), seed: 2 }).state;
    for (const sh of Object.values(s.ships)) {
      expect(sh.kills).toBe(0);
      expect(sh.bornRound).toBe(s.round);
    }
    expect(queries.shipsOf(s, 0).length).toBeGreaterThan(0);
  });
});
