import { describe, expect, it } from "vitest";
import {
  type Action,
  type GameEvent,
  type GameState,
  type Ship,
  CARD_DEFS,
  RULES,
  SHIP_CLASSES,
  applyAction,
  cardTargets,
  compileMods,
  computeAttack,
  createGame,
  effectiveStats,
  eventVisibleTo,
  getCardDef,
  getLegalActions,
  hqUnit,
  incomeOf,
  marketPrice,
  queries,
  reachableTiles,
  Recorder,
  replay,
  shipUnit,
  viewFor,
} from "../index";
import { newId } from "../context";
import { nextInt, seedRng } from "../rng";
import { idx } from "../geometry";
import type { Coord } from "../types";

// ------------------------------------------------------------------ テスト用の盤面(combat.test.ts と同じ作り)

function openSea(n = 2, seed = 1): GameState {
  const s = createGame({
    players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })),
    seed,
  }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = s.players.map((p) => p.id);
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

/** 手札にカードを 1 枚足して、その ID を返す */
function give(s: GameState, pid: number, defId: string): string {
  if (!getCardDef(defId)) throw new Error(`unknown card ${defId}`);
  const id = newId(s, "k");
  s.cards[id] = { id, defId };
  s.players[pid]!.hand.push(id);
  return id;
}

function act(s: GameState, a: Action): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type} failed: ${r.error.code} ${r.error.message}`);
  return r;
}
function play(s: GameState, pid: number, defId: string, target?: { shipId: string } | { tile: Coord }) {
  const cardId = give(s, pid, defId);
  return act(s, { type: "PlayCard", player: pid, cardId, ...(target ? { target } : {}) });
}
const end = (s: GameState) => act(s, { type: "EndTurn", player: queries.currentPlayerId(s) }).state;
const dmg = (s: GameState, a: Ship, t: Ship) => computeAttack(s, shipUnit(a), shipUnit(t)).damage;

// ------------------------------------------------------------------ DSL

describe("DSL → ModifierSource", () => {
  it("compileMods は on ごとにフックを作り、条件を AND で見る", () => {
    const src = compileMods("test", [
      { on: "attack", when: [{ target: "ship" }, { distance: { max: 2 } }], atk: 2 },
      { on: "stats", mov: 1, rng: -1 },
      { on: "moveCost", terrain: "shoal", set: 3 },
      { on: "market", item: "iron", price: 5 },
    ]);
    expect(src.label).toBe("test");
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const near = put(s, 1, "cruiser", { x: 7, y: 5 });
    const far = put(s, 1, "cruiser", { x: 8, y: 5 });
    const mods = () => ({ atkFlat: [], armFlat: [], ignoreArmor: [], damageFactor: [] });
    const ctx = (t: Ship) => ({ state: s, attacker: shipUnit(a), target: shipUnit(t), kind: "main" as const, distance: Math.abs(t.pos.x - 5), effectiveRange: 3, tags: new Set<"torpedo">() });
    const m1 = mods(), m2 = mods();
    src.attackerMods!(ctx(near), m1);
    src.attackerMods!(ctx(far), m2);
    expect(m1.atkFlat).toEqual([{ source: "test", value: 2 }]);
    expect(m2.atkFlat).toEqual([]);
    const st = { mov: 5, rng: 3, powder: 2 };
    src.statMods!(s, a, st);
    expect(st).toEqual({ mov: 6, rng: 2, powder: 2 });
    expect(src.moveCost!(a, "shoal", 2)).toBe(3);
    expect(src.moveCost!(a, "sea", 1)).toBe(1);
    expect(src.marketPrice!("iron", 3)).toBe(5);
    expect(src.marketPrice!("powder", 2)).toBe(2);
  });

  it("カード定義はすべて JSON にでき、18 種・戦術 3 枚 / フィールド 2 枚", () => {
    expect(JSON.parse(JSON.stringify(CARD_DEFS))).toEqual(CARD_DEFS);
    expect(CARD_DEFS).toHaveLength(18);
    expect(CARD_DEFS.filter((d) => d.kind === "tactic")).toHaveLength(8);
    expect(CARD_DEFS.reduce((n, d) => n + d.copies, 0)).toBe(44);
    for (const d of CARD_DEFS) expect(() => compileMods(d.name, [...(d.effect?.mods ?? []), ...(d.field?.mods ?? [])])).not.toThrow();
  });
});

// ------------------------------------------------------------------ 山札

describe("山札", () => {
  it("開始時: 44 枚を混ぜ、各自 3 枚 + 先手は 1 枚引いている", () => {
    for (const n of [2, 3, 4]) {
      const s = createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "ai" as const })), seed: 7 }).state;
      const first = s.turnOrder[0]!;
      for (const p of s.players) expect(p.hand).toHaveLength(p.id === first ? 4 : 3);
      expect(s.deck.length + s.discard.length + s.players.reduce((k, p) => k + p.hand.length, 0)).toBe(44);
      expect(Object.keys(s.cards)).toHaveLength(44);
    }
  });

  it("同じ seed なら同じ山札、違う seed なら違う並び", () => {
    const deckOf = (seed: number) => {
      const s = createGame({ players: [{ name: "a", kind: "ai" }, { name: "b", kind: "ai" }], seed }).state;
      return s.deck.map((id) => s.cards[id]!.defId);
    };
    expect(deckOf(3)).toEqual(deckOf(3));
    expect(deckOf(3)).not.toEqual(deckOf(4));
  });

  it("山札が尽きたら捨て札を混ぜ直す。手札が上限なら引いた札は捨て札へ", () => {
    let s = openSea();
    s.discard = [...s.deck];
    s.deck = [];
    const total = s.discard.length;
    s = end(s); // 次の人が引く
    const p1 = s.players[1]!;
    expect(p1.hand).toHaveLength(1);
    expect(s.deck.length + s.discard.length).toBe(total - 1);
    p1.hand = s.deck.splice(0, RULES.handLimit);
    const before = s.discard.length;
    s = end(end(s));
    expect(s.players[1]!.hand).toHaveLength(RULES.handLimit);
    expect(s.discard.length).toBe(before + 1);
  });
});

// ------------------------------------------------------------------ PlayCard の検証

describe("PlayCard の検証", () => {
  it("手札にない・他人の艦・対象の過不足・資源不足は拒否され、state は不変", () => {
    const s = openSea();
    const mine = put(s, 0, "cruiser", { x: 5, y: 5 }, { hp: 10 });
    const theirs = put(s, 1, "cruiser", { x: 9, y: 5 }, { hp: 10 });
    const repair = give(s, 0, "emergency_repair");
    const convoy = give(s, 0, "supply_convoy");
    const snapshot = structuredClone(s);
    const bad: Action[] = [
      { type: "PlayCard", player: 0, cardId: "k999", target: { shipId: mine.id } },
      { type: "PlayCard", player: 0, cardId: repair, target: { shipId: theirs.id } },
      { type: "PlayCard", player: 0, cardId: repair },
      { type: "PlayCard", player: 0, cardId: convoy, target: { shipId: mine.id } },
      { type: "PlayCard", player: 1, cardId: repair, target: { shipId: theirs.id } }, // 手番でない
    ];
    for (const a of bad) expect(applyAction(s, a).ok).toBe(false);
    s.players[0]!.resources.gold = 14;
    expect(applyAction(s, { type: "PlayCard", player: 0, cardId: repair, target: { shipId: mine.id } }).ok).toBe(false);
    s.players[0]!.resources.gold = 500;
    expect(s).toEqual(snapshot);
  });

  it("出したカードは手札から捨て札へ。コストを払い、イベントが出る", () => {
    const s0 = openSea();
    const { state: s, events } = play(s0, 0, "supply_convoy");
    expect(s.players[0]!.hand).toHaveLength(0);
    expect(s.discard.map((id) => s.cards[id]!.defId)).toContain("supply_convoy");
    expect(s.players[0]!.resources).toMatchObject({ gold: 480, powder: 520 });
    expect(events.map((e) => e.type)).toEqual(["ResourcesChanged", "CardPlayed", "ResourcesChanged"]);
  });
});

// ------------------------------------------------------------------ 戦術カード

describe("戦術カード", () => {
  it("緊急修理: HP +15(最大まで)。満タンの艦には出せない", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 }, { hp: 10 });
    const c = put(s, 0, "cruiser", { x: 7, y: 5 }, { hp: 30 });
    const b = put(s, 0, "cruiser", { x: 6, y: 5 });
    const r = play(s, 0, "emergency_repair", { shipId: a.id }).state;
    expect(r.ships[a.id]!.hp).toBe(25);
    expect(play(s, 0, "emergency_repair", { shipId: c.id }).state.ships[c.id]!.hp).toBe(36); // 最大まで
    expect(() => play(s, 0, "emergency_repair", { shipId: b.id })).toThrow(/満タン/);
  });

  it("一斉射撃: このターンだけ自艦すべての ATK+4(後から就役した艦にも)。手番の終わりに消える", () => {
    let s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "old_battleship", { x: 7, y: 5 });
    const base = dmg(s, a, t);
    s = play(s, 0, "salvo").state;
    expect(dmg(s, s.ships[a.id]!, s.ships[t.id]!)).toBe(base + 4);
    const late = put(s, 0, "cruiser", { x: 7, y: 6 });
    expect(dmg(s, late, s.ships[t.id]!)).toBe(base + 4);
    expect(computeAttack(s, shipUnit(s.ships[a.id]!), shipUnit(s.ships[t.id]!)).breakdown.atk).toContainEqual({ source: "一斉射撃", value: 4 });
    s = end(s);
    expect(s.effects).toEqual([]);
    expect(dmg(s, s.ships[a.id]!, s.ships[t.id]!)).toBe(base);
  });

  it("煙幕: 次の自分の手番の始めまで、艦も母港も狙えない", () => {
    let s = openSea();
    const hq0 = s.players[0]!.hq.pos;
    const hidden = put(s, 0, "destroyer", { x: hq0.x + 1, y: hq0.y });
    const enemy = put(s, 1, "cruiser", { x: hq0.x + 3, y: hq0.y });
    s = play(s, 0, "smoke", { shipId: hidden.id }).state;
    s = end(s);
    const r = applyAction(s, { type: "Attack", player: 1, shipId: enemy.id, targetId: hidden.id });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/煙幕/);
    s = end(s); // P0 の手番が始まると消える
    expect(s.effects).toEqual([]);
    expect(computeAttack(s, shipUnit(s.ships[enemy.id]!), shipUnit(s.ships[hidden.id]!)).legal).toBe(true);
  });

  it("増速: このターンだけ MOV+3", () => {
    let s = openSea();
    const d = put(s, 0, "destroyer", { x: 5, y: 5 });
    s = play(s, 0, "boost", { shipId: d.id }).state;
    expect(effectiveStats(s, s.ships[d.id]!).mov).toBe(SHIP_CLASSES.destroyer!.mov + 3);
    s = end(end(s));
    expect(effectiveStats(s, s.ships[d.id]!).mov).toBe(SHIP_CLASSES.destroyer!.mov);
  });

  it("徹甲弾: 次の攻撃 1 回だけ装甲無視。撃つと消える", () => {
    let s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const b = put(s, 0, "cruiser", { x: 5, y: 6 });
    const t = put(s, 1, "old_battleship", { x: 7, y: 5 }, { hp: 200 });
    s = play(s, 0, "armor_piercing", { shipId: a.id }).state;
    expect(dmg(s, s.ships[a.id]!, s.ships[t.id]!)).toBe(11); // 装甲 3 を無視
    expect(dmg(s, s.ships[b.id]!, s.ships[t.id]!)).toBe(8); // 他の艦には効かない
    s = act(s, { type: "Attack", player: 0, shipId: a.id, targetId: t.id }).state;
    expect(s.ships[t.id]!.hp).toBe(200 - 11);
    expect(s.effects).toEqual([]);
  });

  it("補給船団: 火薬 +20", () => {
    const s = play(openSea(), 0, "supply_convoy").state;
    expect(s.players[0]!.resources.powder).toBe(520);
  });

  it("臨時徴税: 金 +35、次の収入だけ 2/3", () => {
    let s = openSea();
    const full = incomeOf(s, 0);
    s = play(s, 0, "special_tax").state;
    expect(s.players[0]!.resources.gold).toBe(535);
    const cut = Math.floor((full.gold * 2) / 3);
    expect(incomeOf(s, 0).gold).toBe(cut);
    s = end(s);
    const before = s.players[0]!.resources.gold;
    s = end(s);
    expect(s.players[0]!.resources.gold).toBe(before + cut);
    expect(s.effects).toEqual([]);
    expect(incomeOf(s, 0)).toEqual(full);
  });
});

// ------------------------------------------------------------------ 機雷

describe("機雷", () => {
  function laid() {
    let s = openSea();
    const own = put(s, 0, "destroyer", { x: 10, y: 10 });
    const enemy = put(s, 1, "cruiser", { x: 14, y: 11 });
    s = play(s, 0, "mine_laying", { tile: { x: 12, y: 11 } }).state;
    return { s, own, enemy };
  }

  it("置ける場所: 自艦から距離 3 以内の、艦・鉱山・自分の機雷のない海か浅瀬", () => {
    const s = openSea();
    const own = put(s, 0, "destroyer", { x: 10, y: 10 });
    put(s, 1, "destroyer", { x: 11, y: 10 });
    s.map.terrain[idx(s.map, { x: 10, y: 12 })] = "island";
    s.mines[Object.keys(s.mines)[0]!]!.pos = { x: 9, y: 10 };
    const def = getCardDef("mine_laying")!;
    const tiles = cardTargets(s, 0, def).map((t) => (t && "tile" in t ? `${t.tile.x},${t.tile.y}` : ""));
    expect(tiles).not.toContain("11,10"); // 艦
    expect(tiles).not.toContain("10,12"); // 島
    expect(tiles).not.toContain("9,10"); // 鉱山
    expect(tiles).not.toContain("10,10"); // 自艦
    expect(tiles).not.toContain("13,11"); // 距離 4
    expect(tiles).toContain("13,10");
    expect(tiles).toHaveLength(24 - 3); // 菱形 24 マス − 艦・島・鉱山
    expect(own).toBeTruthy();
  });

  it("相手には見えない(viewFor・TrapPlaced)。経路の候補にも影響しない", () => {
    const { s, enemy } = laid();
    expect(Object.values(s.traps)).toEqual([expect.objectContaining({ owner: 0, pos: { x: 12, y: 11 }, damage: 15 })]);
    expect(viewFor(s, 1).traps).toEqual({});
    expect(Object.keys(viewFor(s, 0).traps)).toHaveLength(1);
    const placed = { type: "TrapPlaced", trapId: "t1", player: 0, pos: { x: 12, y: 12 } } as const;
    expect(eventVisibleTo(placed, 0)).toBe(true);
    expect(eventVisibleTo(placed, 1)).toBe(false);
    expect(eventVisibleTo(placed, null)).toBe(false);
    expect(reachableTiles(s, enemy.id).some((r) => r.pos.x === 11 && r.pos.y === 11)).toBe(true);
  });

  it("他人の艦が入ると 15 ダメージ(装甲無視)、そこで止まり、もう動けない。機雷は消える", () => {
    let { s, enemy } = laid();
    s = end(s);
    const { state, events } = act(s, {
      type: "MoveShip",
      player: 1,
      shipId: enemy.id,
      path: [{ x: 13, y: 11 }, { x: 12, y: 11 }, { x: 11, y: 11 }],
    });
    s = state;
    const e = s.ships[enemy.id]!;
    expect(e.pos).toEqual({ x: 12, y: 11 });
    expect(e.hp).toBe(36 - 15);
    expect(e.moveUsed).toBe(2);
    expect(s.traps).toEqual({});
    expect(events.map((x) => x.type)).toEqual(["ShipMoved", "TrapTriggered", "DamageDealt"]);
    expect(applyAction(s, { type: "MoveShip", player: 1, shipId: e.id, path: [{ x: 12, y: 12 }] }).ok).toBe(false);
    s = end(end(s)); // 次の手番には動ける
    expect(applyAction(s, { type: "MoveShip", player: 1, shipId: e.id, path: [{ x: 12, y: 12 }] }).ok).toBe(true);
  });

  it("持ち主の艦は踏まない。沈めたら持ち主の撃沈に数える", () => {
    let { s, own, enemy } = laid();
    s = act(s, { type: "MoveShip", player: 0, shipId: own.id, path: [{ x: 11, y: 10 }, { x: 12, y: 10 }, { x: 12, y: 11 }, { x: 12, y: 12 }] }).state;
    expect(Object.keys(s.traps)).toHaveLength(1);
    s = end(s);
    s.ships[enemy.id]!.hp = 10;
    s = act(s, { type: "MoveShip", player: 1, shipId: enemy.id, path: [{ x: 13, y: 11 }, { x: 12, y: 11 }] }).state;
    expect(s.ships[enemy.id]).toBeUndefined();
    expect(s.players[0]!.stats.sunkValue).toBeGreaterThan(0);
  });

  it("出撃マスには機雷のあるマスを選ばない", () => {
    const s = openSea();
    const p = s.players[0]!;
    const first = queries.findLaunchTile(s, p.hq.pos, p.quadrant)!;
    s.traps = { t: { id: "t", owner: 1, pos: first, damage: 15 } };
    const second = queries.findLaunchTile(s, p.hq.pos, p.quadrant)!;
    expect(second).not.toEqual(first);
  });
});

// ------------------------------------------------------------------ フィールド

describe("フィールドカード", () => {
  it("霧: 相手の艦だけ RNG−1(最低 1)。全天候艦は天候の影響を受けない", () => {
    let s = openSea();
    const c = put(s, 1, "cruiser", { x: 5, y: 5 });
    const v = put(s, 1, "vanguard", { x: 7, y: 5 });
    const own = put(s, 0, "cruiser", { x: 9, y: 5 });
    s = play(s, 0, "fog").state;
    expect(s.field).toEqual({ defId: "fog", owner: 0, remainingOwnerTurns: 3 });
    expect(effectiveStats(s, s.ships[c.id]!).rng).toBe(2);
    expect(effectiveStats(s, s.ships[own.id]!).rng).toBe(3);
    expect(effectiveStats(s, s.ships[v.id]!).rng).toBe(5);
    s.ships[c.id]!.classId = "destroyer"; // RNG 2 → 1
    expect(effectiveStats(s, s.ships[c.id]!).rng).toBe(1);
    const lowRng = compileMods("x", [{ on: "stats", rng: -5 }]);
    const st = { mov: 1, rng: 2, powder: 1 };
    lowRng.statMods!(s, s.ships[c.id]!, st);
    expect(st.rng).toBe(-3); // 下限は effectiveStats がかける
  });

  it("嵐: 相手の艦だけ MOV−1・浅瀬 3。凪: 自艦だけ MOV+1・浅瀬 1。上書きすると前のフィールドは消える", () => {
    let s = openSea();
    s.map.terrain[idx(s.map, { x: 6, y: 5 })] = "shoal";
    const b = put(s, 1, "bismarck", { x: 5, y: 5 });
    const v = put(s, 1, "vanguard", { x: 5, y: 6 });
    const own = put(s, 0, "bismarck", { x: 6, y: 6 });
    const costTo = (st: GameState, id: string) => reachableTiles(st, id).find((r) => r.pos.x === 6 && r.pos.y === 5)?.cost;
    s = play(s, 0, "storm").state;
    expect(effectiveStats(s, s.ships[b.id]!).mov).toBe(5);
    expect(effectiveStats(s, s.ships[own.id]!).mov).toBe(6);
    expect(costTo(s, b.id)).toBe(3);
    expect(costTo(s, own.id)).toBe(2);
    expect(costTo(s, v.id)).toBe(2); // 海 1 + 浅瀬 1(全天候)
    s = play(s, 0, "calm").state;
    expect(s.field?.defId).toBe("calm");
    expect(effectiveStats(s, s.ships[b.id]!).mov).toBe(6);
    expect(effectiveStats(s, s.ships[own.id]!).mov).toBe(7);
    expect(costTo(s, b.id)).toBe(2);
    expect(costTo(s, own.id)).toBe(1);
  });

  it("鉄不足: 相手だけ鉄 6。火薬景気: 火薬 +5、自分だけ火薬 1。Buy もその値段で払う", () => {
    let s = openSea();
    s = play(s, 0, "iron_shortage").state;
    expect(marketPrice(s, "iron", 0)).toBe(3);
    expect(marketPrice(s, "iron", 1)).toBe(6);
    expect(marketPrice(s, "iron")).toBe(3);
    s = act(s, { type: "Buy", player: 0, item: "iron", qty: 10 }).state;
    expect(s.players[0]!.resources.gold).toBe(500 - 15 - 30);
    s = play(s, 0, "powder_boom").state;
    expect(s.players[0]!.resources.powder).toBe(505);
    expect(marketPrice(s, "iron", 1)).toBe(3);
    expect(marketPrice(s, "powder", 0)).toBe(1);
    expect(marketPrice(s, "powder", 1)).toBe(2);
  });

  it("黄金の潮: 自分の金鉱山 1 つにつき収入 +8(相手は増えない)", () => {
    let s = openSea();
    const gold = Object.values(s.mines).filter((m) => m.kind === "gold").slice(0, 4);
    gold.slice(0, 2).forEach((m) => (s.mines[m.id]!.owner = 0));
    gold.slice(2).forEach((m) => (s.mines[m.id]!.owner = 1));
    const b0 = incomeOf(s, 0).gold, b1 = incomeOf(s, 1).gold;
    s = play(s, 0, "golden_tide").state;
    expect(incomeOf(s, 0).gold).toBe(b0 + 16);
    expect(incomeOf(s, 1).gold).toBe(b1);
  });

  it("潮流: 自艦だけ MOV+2", () => {
    let s = openSea();
    const d = put(s, 0, "destroyer", { x: 5, y: 5 });
    const e = put(s, 1, "destroyer", { x: 9, y: 9 });
    s = play(s, 0, "tidal_current").state;
    expect(effectiveStats(s, s.ships[d.id]!).mov).toBe(SHIP_CLASSES.destroyer!.mov + 2);
    expect(effectiveStats(s, s.ships[e.id]!).mov).toBe(SHIP_CLASSES.destroyer!.mov);
  });

  it("停戦交渉: 出した人の母港だけ攻撃できない(出した人は相手の母港を撃てる)", () => {
    let s = openSea();
    const hq1 = s.players[1]!.hq.pos, hq0 = s.players[0]!.hq.pos;
    const a = put(s, 0, "cruiser", { x: hq1.x - 1, y: hq1.y });
    const t = put(s, 1, "destroyer", { x: hq1.x - 2, y: hq1.y });
    const e = put(s, 1, "cruiser", { x: hq0.x + 1, y: hq0.y });
    s = play(s, 0, "ceasefire").state;
    expect(computeAttack(s, shipUnit(s.ships[a.id]!), hqUnit(1)).legal).toBe(true);
    expect(computeAttack(s, shipUnit(s.ships[a.id]!), shipUnit(s.ships[t.id]!)).legal).toBe(true);
    s = end(s);
    const pv = computeAttack(s, shipUnit(s.ships[e.id]!), hqUnit(0));
    expect(pv.legal).toBe(false);
    expect(pv.illegal?.message).toMatch(/停戦/);
    expect(computeAttack(s, hqUnit(1), shipUnit(s.ships[a.id]!)).legal).toBe(true);
  });

  it("大艦巨砲: 素の ATK 14 以上の自艦だけ +4", () => {
    let s = openSea();
    const y = put(s, 0, "old_battleship", { x: 5, y: 5 });
    const n = put(s, 0, "cruiser", { x: 5, y: 7 });
    const t = put(s, 1, "old_battleship", { x: 8, y: 5 }, { hp: 500 });
    const by = dmg(s, y, t), bn = dmg(s, n, t), be = dmg(s, t, y);
    s = play(s, 0, "big_guns").state;
    expect(dmg(s, s.ships[y.id]!, s.ships[t.id]!)).toBe(by + 4);
    expect(dmg(s, s.ships[n.id]!, s.ships[t.id]!)).toBe(bn);
    expect(dmg(s, s.ships[t.id]!, s.ships[y.id]!)).toBe(be);
  });

  it("水雷戦: 自艦の雷撃 +6、雷撃でない攻撃 +2。相手の艦には効かない", () => {
    let s = openSea();
    const d = put(s, 0, "destroyer", { x: 5, y: 5 });
    const t1 = put(s, 1, "old_battleship", { x: 6, y: 5 }, { hp: 500 });
    const t2 = put(s, 1, "old_battleship", { x: 5, y: 7 }, { hp: 500 });
    const ed = put(s, 1, "destroyer", { x: 4, y: 5 }, { hp: 500 });
    const b1 = dmg(s, d, t1), b2 = dmg(s, d, t2), be = dmg(s, ed, d);
    s = play(s, 0, "torpedo_warfare").state;
    expect(dmg(s, s.ships[d.id]!, s.ships[t1.id]!)).toBe(b1 + 6);
    expect(dmg(s, s.ships[d.id]!, s.ships[t2.id]!)).toBe(b2 + 2);
    expect(dmg(s, s.ships[ed.id]!, s.ships[d.id]!)).toBe(be);
  });

  it("フィールドは出した人の手番 3 回分続き、4 回目の始めに消える", () => {
    let s = openSea();
    s = play(s, 0, "tidal_current").state;
    for (let turn = 2; turn <= 3; turn++) {
      s = end(end(s));
      expect(s.field?.defId).toBe("tidal_current");
    }
    s = end(end(s));
    expect(s.field).toBeNull();
  });
});

// ------------------------------------------------------------------ 寿命・脱落

describe("効果の寿命", () => {
  it("艦が沈むと、その艦に付いた効果は消える", () => {
    let s = openSea();
    const a = put(s, 0, "destroyer", { x: 5, y: 5 }, { hp: 1 });
    s = play(s, 0, "armor_piercing", { shipId: a.id }).state;
    s = end(s);
    const k = put(s, 1, "cruiser", { x: 7, y: 5 });
    s = act(s, { type: "Attack", player: 1, shipId: k.id, targetId: a.id }).state;
    expect(s.effects).toEqual([]);
  });

  it("脱落すると、その人の効果・フィールド・機雷が消える", () => {
    let s = openSea(3);
    put(s, 0, "destroyer", { x: 10, y: 10 });
    s = play(s, 0, "salvo").state;
    s = play(s, 0, "special_tax").state;
    s = play(s, 0, "mine_laying", { tile: { x: 11, y: 10 } }).state;
    s = play(s, 0, "fog").state;
    expect(s.effects).toHaveLength(2);
    s = end(s);
    const hq0 = s.players[0]!.hq.pos;
    const killer = put(s, 1, "yamato", { x: hq0.x + 2, y: hq0.y });
    s.players[0]!.hq.hp = 1;
    s = act(s, { type: "Attack", player: 1, shipId: killer.id, targetId: { hq: 0 } }).state;
    expect(s.players[0]!.alive).toBe(false);
    expect(s.effects).toEqual([]);
    expect(s.field).toBeNull();
    expect(s.traps).toEqual({});
  });
});

// ------------------------------------------------------------------ getLegalActions

describe("getLegalActions とカード", () => {
  it("出せるカードを対象つきで列挙し、すべて受理される", () => {
    const s = openSea();
    put(s, 0, "cruiser", { x: 10, y: 10 }, { hp: 20 });
    for (const d of CARD_DEFS) give(s, 0, d.id);
    const cards = getLegalActions(s, 0).filter((a) => a.type === "PlayCard");
    const kinds = new Set(cards.map((a) => s.cards[(a as Extract<Action, { type: "PlayCard" }>).cardId]!.defId));
    expect(kinds.size).toBe(18);
    expect(cards.filter((a) => a.type === "PlayCard" && a.target && "tile" in a.target)).toHaveLength(24);
    for (const a of cards) expect(applyAction(s, a).ok).toBe(true);
  });

  it("資源が足りない・対象がないカードは列挙しない", () => {
    const s = openSea();
    s.players[0]!.resources = { gold: 0, iron: 0, powder: 0 };
    give(s, 0, "fog");
    give(s, 0, "emergency_repair");
    give(s, 0, "special_tax"); // 無料
    const defs = getLegalActions(s, 0)
      .filter((a) => a.type === "PlayCard")
      .map((a) => s.cards[(a as Extract<Action, { type: "PlayCard" }>).cardId]!.defId);
    expect(defs).toEqual(["special_tax"]);
  });
});

// ------------------------------------------------------------------ 再現性

describe("カードを使う試合の再現性", () => {
  it("カードを優先してランダムに進めた試合が、記録から同じ state に再生できる", () => {
    for (const seed of [11, 12]) {
      const rec = new Recorder({ players: [0, 1, 2].map((i) => ({ name: `P${i}`, kind: "ai" as const })), seed });
      const rng = { rng: seedRng(seed) };
      let played = 0;
      for (let step = 0; step < 300 && rec.state.status === "playing"; step++) {
        const cur = queries.currentPlayerId(rec.state);
        const legal = getLegalActions(rec.state, cur);
        const cards = legal.filter((a) => a.type === "PlayCard");
        const moves = legal.filter((a) => a.type === "MoveShip" || a.type === "Attack");
        const r = nextInt(rng, 0, 9);
        const pool = r < 4 && cards.length ? cards : r < 8 && moves.length ? moves : [{ type: "EndTurn", player: cur } as Action];
        const res = rec.apply(pool[nextInt(rng, 0, pool.length - 1)]!);
        expect(res.ok).toBe(true);
        if (pool === cards) played++;
      }
      expect(played).toBeGreaterThan(10);
      expect(replay(rec.record).state).toEqual(rec.state);
    }
  });
});

// ------------------------------------------------------------------ 売却

describe("SellCard", () => {
  it("手札を 1 枚捨てて金 +5。手札にない札は拒否。getLegalActions に種類ごと 1 つ並ぶ", () => {
    const s = openSea();
    const a = give(s, 0, "fog");
    give(s, 0, "fog");
    give(s, 0, "smoke");
    const sells = getLegalActions(s, 0).filter((x) => x.type === "SellCard");
    expect(sells).toHaveLength(2);
    const { state, events } = act(s, { type: "SellCard", player: 0, cardId: a });
    expect(state.players[0]!.hand).toHaveLength(2);
    expect(state.players[0]!.resources.gold).toBe(500 + RULES.cardSellGold);
    expect(state.discard).toContain(a);
    expect(events.map((e) => e.type)).toEqual(["CardSold", "ResourcesChanged"]);
    expect(applyAction(state, { type: "SellCard", player: 0, cardId: a }).ok).toBe(false);
    expect(applyAction(s, { type: "SellCard", player: 1, cardId: a }).ok).toBe(false); // 手番でない
  });
});
