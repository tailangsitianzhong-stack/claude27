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
  playerSources,
  tileCost,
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
  it("選べるのは 10 か国。各国の 4 枠は、その国の rarity G の艦で、枠の種類(hull)が合う", () => {
    expect(NATION_IDS).toEqual(["JP", "US", "UK", "DE", "FR", "IT", "RU", "CN", "KR", "IN"]);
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
    expect(randomNation(() => 0.999)).toBe("IN");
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

  it("米国「量産」: 自国の 4 艦の建造費 −10%。名艦には効かない", () => {
    const s = openSea(["US", "UK"]);
    const c = SHIP_CLASSES.us_battleship!;
    expect(buildCost(s, 0, c)).toEqual({ iron: Math.floor(c.cost.iron * 0.9), gold: Math.floor(c.cost.gold * 0.9) });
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
  it("フランス「沿岸機動」: 自国の哨戒艇・駆逐艦の浅瀬の移動コストが 1(巡洋艦・戦艦と相手は 2 のまま)", () => {
    const s = openSea(["FR", "JP"]);
    s.map.terrain[5 * s.map.size + 6] = "shoal";
    const a = put(s, 0, "fr_destroyer", { x: 5, y: 5 });
    const c = put(s, 0, "fr_cruiser", { x: 6, y: 6 });
    const b = put(s, 1, "jp_destroyer", { x: 7, y: 5 });
    expect(tileCost(s, a, { x: 6, y: 5 })).toBe(1);
    expect(tileCost(s, b, { x: 6, y: 5 })).toBe(2);
    expect(tileCost(s, c, { x: 6, y: 5 })).toBe(2);
  });

  it("イタリア「遠距離砲戦」: ちょうど最大射程の攻撃だけ ATK+1", () => {
    const s = openSea(["IT", "JP"]);
    const a = put(s, 0, "it_cruiser", { x: 5, y: 5 }); // RNG 3
    const at3 = put(s, 1, "jp_battleship", { x: 8, y: 5 }, { hp: 500 });
    const at2 = put(s, 1, "jp_battleship", { x: 5, y: 7 }, { hp: 500 });
    expect(atkOf(s, a, at3).breakdown.atk).toContainEqual({ source: "遠距離砲戦", value: 1 });
    expect(atkOf(s, a, at2).breakdown.atk.some((m) => m.source === "遠距離砲戦")).toBe(false);
  });

  it("ソ連「大量建造」: 自国の 4 艦の建造費 −5%。名艦には効かない", () => {
    const s = openSea(["RU", "JP"]);
    const c = SHIP_CLASSES.ru_battleship!;
    expect(buildCost(s, 0, c)).toEqual({ iron: Math.floor(c.cost.iron * 0.95), gold: Math.floor(c.cost.gold * 0.95) });
    expect(buildCost(s, 0, SHIP_CLASSES.yamato!)).toEqual(SHIP_CLASSES.yamato!.cost);
    expect(buildCost(s, 1, SHIP_CLASSES.jp_battleship!)).toEqual(SHIP_CLASSES.jp_battleship!.cost);
  });

  it("中国「人海」: 自国の哨戒艇・駆逐艦だけ建造費 −15%", () => {
    const s = openSea(["CN", "JP"]);
    const off = (id: string) => ({ iron: Math.floor(SHIP_CLASSES[id]!.cost.iron * 0.85), gold: Math.floor(SHIP_CLASSES[id]!.cost.gold * 0.85) });
    expect(buildCost(s, 0, SHIP_CLASSES.cn_patrol!)).toEqual(off("cn_patrol"));
    expect(buildCost(s, 0, SHIP_CLASSES.cn_destroyer!)).toEqual(off("cn_destroyer"));
    expect(buildCost(s, 0, SHIP_CLASSES.cn_cruiser!)).toEqual(SHIP_CLASSES.cn_cruiser!.cost);
    expect(buildCost(s, 0, SHIP_CLASSES.cn_battleship!)).toEqual(SHIP_CLASSES.cn_battleship!.cost);
  });

  it("韓国「探索の国」: 宝箱の設計図の確率 +5%(本人だけ)", () => {
    const s = openSea(["KR", "JP"]);
    const bonus = (pid: number) => playerSources(s, pid).reduce((n, src) => n + (src.chestBlueprintBonus ?? 0), 0);
    expect(bonus(0)).toBe(5);
    expect(bonus(1)).toBe(0);
  });

  it("インド「交易の国」: 自分の金鉱山 1 つにつき金 +1。巡洋艦は建造 1 ターン", () => {
    const s = openSea(["IN", "UK"]);
    const gold = Object.values(s.mines).filter((m) => m.kind === "gold").slice(0, 2);
    const base0 = incomeOf(s, 0).gold, base1 = incomeOf(s, 1).gold;
    gold.forEach((m) => (m.owner = 1));
    const plain = incomeOf(s, 1).gold - base1; // 英国が持ったときの増え方(ボーナスなし)
    gold.forEach((m) => (m.owner = 0));
    expect(incomeOf(s, 0).gold - base0).toBe(plain + 2);
    expect(SHIP_CLASSES.in_cruiser!.buildTurns).toBe(1);
  });
});
