import { describe, expect, it } from "vitest";
import { type Action, type GameEvent, type GameState, type Ship, SHIP_CLASSES, applyAction, createGame, reachableTiles, viewFor } from "./index";
import { newId } from "./context";
import { idx } from "./geometry";
import { HQ_VISION, SHIP_VISION, shipVisibleTo, visibleTiles, withoutHiddenShips } from "./fog";
import { eventsFor } from "./view";
import type { Coord } from "./types";

// ------------------------------------------------------------------ テスト用の盤面

/** 全面が海の 2 人戦(霧あり)。初期艦は消し、鉱山は持ち主なしで隅へ */
function foggySea(fog = true): GameState {
  const s = createGame({ players: [{ name: "P0", kind: "human" }, { name: "P1", kind: "human" }], seed: 1, fog }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = [0, 1];
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) {
    m.pos = { x: 0, y: 0 };
    m.owner = null;
  }
  for (const p of s.players) p.resources = { gold: 500, iron: 500, powder: 500 };
  return s;
}

function put(s: GameState, owner: number, classId: string, pos: Coord): Ship {
  const def = SHIP_CLASSES[classId]!;
  const ship: Ship = { id: newId(s, "s"), owner, classId, pos: { ...pos }, hp: def.hp, moveUsed: 0, acted: false, traitState: {} };
  s.ships[ship.id] = ship;
  return ship;
}

function act(s: GameState, a: Action): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type} failed: ${r.error.code} ${r.error.message}`);
  return r;
}
const endTurn = (s: GameState, player: number) => act(s, { type: "EndTurn", player, reason: "manual" });
/** 盤の中央付近(どちらの母港の視界にも入らない) */
const C = { x: 20, y: 20 };
const at = (dx: number, dy: number): Coord => ({ x: C.x + dx, y: C.y + dy });

describe("戦場の霧: 視界", () => {
  it("霧は任意ルール: 既定では無効で、すべての艦が見える", () => {
    const s = foggySea(false);
    expect(s.config.fog).toBe(false);
    put(s, 0, "patrol", C);
    put(s, 1, "patrol", at(0, 15));
    expect(Object.keys(viewFor(s, 0).ships)).toHaveLength(2);
  });

  it("艦種ごとの視界: 哨戒艇 6・駆逐艦 5・巡洋艦 5・戦艦 4(距離ちょうどは見える)", () => {
    expect(SHIP_VISION).toEqual({ patrol: 6, destroyer: 5, cruiser: 5, battleship: 4 });
    for (const [classId, r] of [["patrol", 6], ["destroyer", 5], ["cruiser", 5], ["old_battleship", 4]] as const) {
      const s = foggySea();
      put(s, 0, classId, C);
      const near = put(s, 1, "patrol", at(0, r));
      const far = put(s, 1, "patrol", at(r + 1, 0));
      expect(shipVisibleTo(s, near, 0)).toBe(true);
      expect(shipVisibleTo(s, far, 0)).toBe(false);
      expect(Object.keys(viewFor(s, 0).ships).sort()).toEqual([s.ships[Object.keys(s.ships)[0]!]!.id, near.id].sort());
    }
  });

  it("母港の視界は 5、自分の鉱山は 2", () => {
    const s = foggySea();
    const hq = s.players[0]!.hq.pos;
    const tiles = visibleTiles(s, 0);
    expect(HQ_VISION).toBe(5);
    expect(tiles.has(idx(s.map, hq))).toBe(true);
    const mine = Object.values(s.mines)[0]!;
    mine.pos = { ...C };
    expect(visibleTiles(s, 0).has(idx(s.map, at(0, 2)))).toBe(false);
    mine.owner = 0;
    const t2 = visibleTiles(s, 0);
    expect(t2.has(idx(s.map, at(0, 2)))).toBe(true);
    expect(t2.has(idx(s.map, at(0, 3)))).toBe(false);
  });

  it("天候「霧」の間は、出した人以外の視界 −1。全天候艦(ヴァンガード)は減らない", () => {
    const s = foggySea();
    put(s, 0, "patrol", C);
    const e = put(s, 1, "patrol", at(0, 6));
    s.field = { defId: "fog", owner: 1, remainingOwnerTurns: 3 };
    expect(shipVisibleTo(s, e, 0)).toBe(false);
    const s2 = foggySea();
    put(s2, 0, "vanguard", C);
    const e2 = put(s2, 1, "patrol", at(0, 4));
    s2.field = { defId: "fog", owner: 1, remainingOwnerTurns: 3 };
    expect(shipVisibleTo(s2, e2, 0)).toBe(true);
    const s3 = foggySea();
    put(s3, 0, "patrol", C);
    const e3 = put(s3, 1, "patrol", at(0, 6));
    s3.field = { defId: "fog", owner: 0, remainingOwnerTurns: 3 };
    expect(shipVisibleTo(s3, e3, 0)).toBe(true); // 出した人の視界は減らない
  });

  it("脱落した人・試合後は全部見える", () => {
    const s = foggySea();
    put(s, 0, "patrol", C);
    const e = put(s, 1, "patrol", at(0, 15));
    s.players[0]!.alive = false;
    expect(shipVisibleTo(s, e, 0)).toBe(true);
    s.players[0]!.alive = true;
    s.status = "finished";
    expect(viewFor(s, 0).ships[e.id]).toBeDefined();
  });

  it("CPU 用の見え方(withoutHiddenShips)は見えない敵艦だけを除く", () => {
    const s = foggySea();
    const own = put(s, 0, "patrol", C);
    const seen = put(s, 1, "patrol", at(0, 3));
    const hidden = put(s, 1, "patrol", at(0, 15));
    const v = withoutHiddenShips(s, 0);
    expect(Object.keys(v.ships).sort()).toEqual([own.id, seen.id].sort());
    expect(s.ships[hidden.id]).toBeDefined(); // 元の state は変えない
  });
});

describe("戦場の霧: 攻撃と発見", () => {
  it("見えない艦は射程内でも撃てない。味方の視界に入れば撃てる", () => {
    const s = foggySea();
    const yamato = put(s, 0, "yamato", C); // RNG 6・視界 4
    const e = put(s, 1, "destroyer", at(0, 6));
    const r = applyAction(s, { type: "Attack", player: 0, shipId: yamato.id, targetId: e.id });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain("霧");
    put(s, 0, "patrol", at(0, 2)); // 観測役
    act(s, { type: "Attack", player: 0, shipId: yamato.id, targetId: e.id });
  });

  it("撃った艦は撃たれた側に見つかり、撃った側の次の手番の始めまで見え続ける", () => {
    let s = foggySea();
    put(s, 0, "destroyer", at(-30, 0)); // P0 の手番を終えるための艦(戦場から遠い)
    const target = put(s, 1, "old_battleship", C);
    const yamato = put(s, 0, "yamato", at(0, 6));
    put(s, 0, "patrol", at(0, -1)); // P0 の観測役(目標の隣)
    expect(shipVisibleTo(s, s.ships[yamato.id]!, 1)).toBe(false);
    s = act(s, { type: "Attack", player: 0, shipId: yamato.id, targetId: target.id }).state;
    expect(shipVisibleTo(s, s.ships[yamato.id]!, 1)).toBe(true);
    s = endTurn(s, 0).state; // P1 の手番: まだ見える
    expect(viewFor(s, 1).ships[yamato.id]).toBeDefined();
    s = endTurn(s, 1).state; // P0 の手番の始めに印が消える
    expect(shipVisibleTo(s, s.ships[yamato.id]!, 1)).toBe(false);
  });
});

describe("戦場の霧: 移動", () => {
  it("見えない敵艦の手前で止まり、その艦を発見する。残りの移動力は失う", () => {
    let s = foggySea();
    const d = put(s, 0, "destroyer", C); // 視界 5・MOV 7
    const e = put(s, 1, "patrol", at(0, 6));
    const path = [1, 2, 3, 4, 5, 6, 7].map((k) => at(0, k));
    // 見えない艦のマスも、経路の候補には出る(候補の有無で居場所が分かってはいけない)
    expect(reachableTiles(s, d.id).some((r) => r.pos.x === e.pos.x && r.pos.y === e.pos.y)).toBe(true);
    const r = act(s, { type: "MoveShip", player: 0, shipId: d.id, path });
    s = r.state;
    expect(s.ships[d.id]!.pos).toEqual(at(0, 5));
    expect(s.ships[d.id]!.moveUsed).toBe(5);
    expect(r.events.find((x) => x.type === "EnemySpotted")).toMatchObject({ player: 0, shipId: d.id, spotted: e.id });
    expect(shipVisibleTo(s, s.ships[e.id]!, 0)).toBe(true);
    const again = applyAction(s, { type: "MoveShip", player: 0, shipId: d.id, path: [at(1, 5)] });
    expect(again.ok).toBe(false);
  });

  it("見えている敵艦は今までどおり経路に使えない", () => {
    const s = foggySea();
    const d = put(s, 0, "destroyer", C);
    put(s, 1, "patrol", at(0, 4));
    const r = applyAction(s, { type: "MoveShip", player: 0, shipId: d.id, path: [1, 2, 3, 4, 5].map((k) => at(0, k)) });
    expect(r.ok).toBe(false);
  });

  it("霧なしでは今までどおり(敵艦のマスは経路に使えない)", () => {
    const s = foggySea(false);
    const d = put(s, 0, "destroyer", C);
    put(s, 1, "patrol", at(0, 6));
    expect(reachableTiles(s, d.id).some((r) => r.pos.x === C.x && r.pos.y === C.y + 6)).toBe(false);
  });
});

describe("戦場の霧: オンラインで配るイベント(eventsFor)", () => {
  it("見えない所での敵の移動は届かず、霧から出てくる移動は見えた区間だけ届く", () => {
    let s = foggySea();
    put(s, 0, "patrol", C); // P0 の視界 6
    const e = put(s, 1, "destroyer", at(0, 14));
    put(s, 1, "patrol", at(-30, 0));
    s = endTurn(s, 0).state; // P1 の手番
    // 視界の外だけを動く
    let before = s;
    let r = act(s, { type: "MoveShip", player: 1, shipId: e.id, path: [at(0, 13), at(0, 12)] });
    expect(eventsFor(before, r.state, r.events, 0).some((x) => x.type === "ShipMoved")).toBe(false);
    expect(eventsFor(before, r.state, r.events, 1).some((x) => x.type === "ShipMoved")).toBe(true);
    s = r.state;
    s.ships[e.id]!.moveUsed = 0; // 次の手番の移動として扱う
    // 霧から出てくる: (0,12)→(0,5)。P0 に見えるのは (0,6) から先
    before = s;
    r = act(s, { type: "MoveShip", player: 1, shipId: e.id, path: [11, 10, 9, 8, 7, 6, 5].map((k) => at(0, k)) });
    const mv = eventsFor(before, r.state, r.events, 0).find((x) => x.type === "ShipMoved");
    expect(mv).toMatchObject({ from: at(0, 6), path: [at(0, 5)] });
    expect(viewFor(r.state, 0).ships[e.id]).toBeDefined();
  });

  it("霧の外から撃たれても、撃った艦ごと砲撃のイベントが届く", () => {
    let s = foggySea();
    put(s, 0, "patrol", at(-30, 0));
    const a = put(s, 1, "yamato", C);
    const b = put(s, 0, "old_battleship", at(0, 6)); // 視界 4: 大和は見えない
    put(s, 1, "patrol", at(0, 5)); // P1 の観測役(P0 からは見える)
    s = endTurn(s, 0).state;
    expect(viewFor(s, 0).ships[a.id]).toBeUndefined();
    const before = s;
    const r = act(s, { type: "Attack", player: 1, shipId: a.id, targetId: b.id });
    expect(eventsFor(before, r.state, r.events, 0).some((x) => x.type === "ShotFired")).toBe(true); // 撃たれた側には撃った艦が見つかる
  });
});
