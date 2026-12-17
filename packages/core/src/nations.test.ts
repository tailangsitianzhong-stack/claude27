import { describe, expect, it } from "vitest";
import {
  type GameState,
  type NationId,
  type Ship,
  ConfigError,
  GENERIC_SHIPS,
  NATION_DEFS,
  NATION_IDS,
  SHIP_CLASSES,
  SHIP_SLOTS,
  applyAction,
  buildCost,
  computeAttack,
  createGame,
  incomeOf,
  listBuildOptions,
  nationShips,
  randomNation,
  shipUnit,
} from "./index";
import { newId } from "./context";
import type { Coord } from "./types";

/** 国を指定した 2 人戦 */
const game = (nations: (NationId | undefined)[], seed = 1): GameState =>
  createGame({
    seed,
    players: nations.map((n, i) => ({ name: `P${i}`, kind: "human" as const, ...(n ? { nation: n } : {}) })),
  }).state;

/** 全面が海で、艦なし・資源たっぷりの盤面 */
function openSea(nations: (NationId | undefined)[]): GameState {
  const s = game(nations);
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = s.players.map((p) => p.id);
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) m.owner = null;
  for (const p of s.players) p.resources = { gold: 500, iron: 500, powder: 500 };
  return s;
}

function put(s: GameState, owner: number, classId: string, pos: Coord, patch: Partial<Ship> = {}): Ship {
  const ship: Ship = { id: newId(s, "s"), owner, classId, pos: { ...pos }, hp: SHIP_CLASSES[classId]!.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  return ship;
}

const atkOf = (s: GameState, a: Ship, t: Ship) => computeAttack(s, shipUnit(s.ships[a.id]!), shipUnit(s.ships[t.id]!));

describe("国のデータ", () => {
  it("いま選べるのは日・米・英・独。各国の 4 枠は、その国の rarity G の艦で、枠の種類(hull)が合う", () => {
    expect(NATION_IDS).toEqual(["JP", "US", "UK", "DE"]);
    for (const n of NATION_DEFS) {
      for (const slot of SHIP_SLOTS) {
        const def = SHIP_CLASSES[n.ships[slot]]!;
        expect(def, `${n.id} ${slot}`).toBeDefined();
        expect(def.rarity).toBe("G");
        expect(def.nation).toBe(n.id);
        expect(def.model.hull).toBe(slot);
        expect(def.flavor).toBeTruthy();
      }
    }
    expect(nationShips(null)).toEqual(GENERIC_SHIPS);
  });

  it("randomNation は選べる国のどれかを返す", () => {
    expect(randomNation(() => 0)).toBe("JP");
    expect(randomNation(() => 0.999)).toBe("DE");
  });
});

describe("国を選んだ試合", () => {
  it("初期艦は自国の駆逐艦と哨戒艇。国なしなら汎用艦", () => {
    const s = game(["JP", undefined]);
    expect(s.players.map((p) => p.nation)).toEqual(["JP", null]);
    const classes = (pid: number) => Object.values(s.ships).filter((x) => x.owner === pid).map((x) => x.classId).sort();
    expect(classes(0)).toEqual(["jp_destroyer", "jp_patrol"]);
    expect(classes(1)).toEqual(["destroyer", "patrol"]);
  });

  it("国は試合の乱数を使わない(盤面・手番順・山札は国なしと同じ)", () => {
    const a = game(["UK", "DE"], 7), b = game([undefined, undefined], 7);
    expect(a.map).toEqual(b.map);
    expect(a.turnOrder).toEqual(b.turnOrder);
    expect(a.deck).toEqual(b.deck);
    expect(a.rng).toBe(b.rng);
  });

  it("選べない国は ConfigError", () => {
    expect(() => game(["FR" as NationId, "JP"])).toThrow(ConfigError);
    expect(() => game(["XX" as NationId, "JP"])).toThrow(ConfigError);
  });

  it("造船メニューは自国の 4 枠 + 設計図の名艦。他国の汎用艦は造れない", () => {
    const s = openSea(["US", "DE"]);
    s.players[0]!.blueprints = ["yamato"];
    const ids = listBuildOptions(s, 0).map((o) => o.classId);
    expect(ids).toEqual(["us_patrol", "us_destroyer", "us_cruiser", "us_battleship", "yamato"]);
    const bad = applyAction(s, { type: "Build", player: 0, classId: "de_cruiser" });
    expect(bad.ok).toBe(false);
    expect(applyAction(s, { type: "Build", player: 0, classId: "destroyer" }).ok).toBe(false);
    expect(applyAction(s, { type: "Build", player: 0, classId: "us_cruiser" }).ok).toBe(true);
  });
});

describe("国のパッシブと特性", () => {
  it("日本「夜戦」: 自艦の距離 1 の攻撃 ATK+1。距離 2 と相手の艦には効かない", () => {
    const s = openSea(["JP", "US"]);
    const a = put(s, 0, "jp_cruiser", { x: 5, y: 5 });
    const near = put(s, 1, "us_battleship", { x: 6, y: 5 }, { hp: 500 });
    const far = put(s, 1, "us_battleship", { x: 5, y: 7 }, { hp: 500 });
    expect(atkOf(s, a, near).breakdown.atk).toContainEqual({ source: "夜戦", value: 1 });
    expect(atkOf(s, a, far).breakdown.atk.some((m) => m.source === "夜戦")).toBe(false);
    expect(atkOf(s, near, a).breakdown.atk.some((m) => m.source === "夜戦")).toBe(false);
  });

  it("日本の駆逐艦「酸素魚雷」: 雷撃の ATK がさらに +2", () => {
    const s = openSea(["JP", "US"]);
    const d = put(s, 0, "jp_destroyer", { x: 5, y: 5 });
    const t = put(s, 1, "us_battleship", { x: 6, y: 5 }, { hp: 500 });
    const atk = atkOf(s, d, t).breakdown.atk;
    expect(atk).toContainEqual({ source: "酸素魚雷", value: 2 });
    expect(atk).toContainEqual({ source: "雷撃", value: 6 });
  });

  it("米国「量産」: 自国の 4 艦の建造費 −15%。名艦には効かない", () => {
    const s = openSea(["US", "UK"]);
    const c = SHIP_CLASSES.us_battleship!;
    expect(buildCost(s, 0, c)).toEqual({ iron: Math.floor(c.cost.iron * 0.85), gold: Math.floor(c.cost.gold * 0.85) });
    expect(buildCost(s, 0, SHIP_CLASSES.yamato!)).toEqual(SHIP_CLASSES.yamato!.cost);
    expect(buildCost(s, 1, SHIP_CLASSES.uk_battleship!)).toEqual(SHIP_CLASSES.uk_battleship!.cost);
  });

  it("英国「造船の国」: 自分の鉄鉱山 1 つにつき鉄 +1", () => {
    const s = openSea(["UK", "DE"]);
    const iron = Object.values(s.mines).filter((m) => m.kind === "iron").slice(0, 2);
    const before0 = incomeOf(s, 0).iron;
    iron.forEach((m) => (m.owner = 0));
    const plain = iron.reduce((n, m) => n + [3, 5, 7][m.level - 1]!, 0);
    expect(incomeOf(s, 0).iron).toBe(before0 + plain + 2);
    iron.forEach((m) => (m.owner = 1));
    expect(incomeOf(s, 1).iron).toBe(plain);
  });

  it("ドイツ「通商破壊」: 敵艦を沈めると金 +5", () => {
    const s = openSea(["DE", "JP"]);
    const a = put(s, 0, "de_cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "jp_patrol", { x: 6, y: 5 }, { hp: 1 });
    const gold = s.players[0]!.resources.gold;
    const r = applyAction(s, { type: "Attack", player: 0, shipId: a.id, targetId: t.id });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.ships[t.id]).toBeUndefined();
    expect(r.state.players[0]!.resources.gold).toBe(gold + 5);
  });
});
