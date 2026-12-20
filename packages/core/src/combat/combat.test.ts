import { describe, expect, it } from "vitest";
import {
  type Action,
  type GameEvent,
  type GameState,
  type Ship,
  SHIP_CLASSES,
  applyAction,
  attackableTargets,
  baseDamage,
  buildCost,
  computeAttack,
  createGame,
  hqUnit,
  queries,
  reachableTiles,
  shipUnit,
} from "../index";
import { newId } from "../context";
import { idx } from "../geometry";
import type { Coord } from "../types";

// ------------------------------------------------------------------ テスト用の盤面

/** 全面が海の n 人戦。艦は初期配置のまま(場所は後で上書きする) */
function openSea(n = 2, seed = 1): GameState {
  const s = createGame({
    players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })),
    seed,
  }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = s.players.map((p) => p.id); // 手番はプレイヤー 0 から(テストを読みやすくするため固定)
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id]; // 初期艦は消して、必要な艦だけ置く
  for (const m of Object.values(s.mines)) m.pos = { x: 0, y: 0 }; // 鉱山は邪魔にならない場所へ(使わない)
  for (const p of s.players) p.resources = { gold: 500, iron: 500, powder: 500 };
  return s;
}

let counter = 0;
/** 艦を直接置く(ID は newId を使う) */
function put(s: GameState, owner: number, classId: string, pos: Coord, patch: Partial<Ship> = {}): Ship {
  const def = SHIP_CLASSES[classId]!;
  const ship: Ship = { id: newId(s, "s"), owner, classId, pos: { ...pos }, hp: def.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  counter++;
  return ship;
}
const cur = (s: GameState) => queries.currentPlayerId(s);
const other = (s: GameState) => s.players.find((p) => p.id !== cur(s))!.id;

function act(s: GameState, a: Action): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`${a.type} failed: ${r.error.code} ${r.error.message}`);
  return r;
}
const dmg = (s: GameState, a: Ship, t: Ship) => computeAttack(s, shipUnit(a), shipUnit(t)).damage;
const preview = (s: GameState, a: Ship, t: Ship) => computeAttack(s, shipUnit(a), shipUnit(t));

// ------------------------------------------------------------------ 設計値の再現

describe("基本ダメージ式と design.md §6.4 の撃沈発数表", () => {
  it("baseDamage = max(ATK−ARM, ceil(ATK/3))", () => {
    expect(baseDamage(10, 3)).toBe(7);
    expect(baseDamage(7, 7)).toBe(3);
    expect(baseDamage(5, 0)).toBe(5);
  });

  const attackers = ["destroyer", "cruiser", "old_battleship", "bismarck", "yamato"];
  const defenders = ["destroyer", "cruiser", "old_battleship", "mikasa", "bismarck", "musashi", "yamato", "iowa"];
  // design.md §6.4(行 = 攻撃側、列 = 防御側 + 母港)
  const table: Record<string, number[]> = {
    destroyer: [4, 6, 11, 11, 20, 28, 27, 25, 50],
    cruiser: [2, 4, 6, 6, 10, 17, 20, 15, 22],
    old_battleship: [2, 3, 4, 4, 7, 11, 12, 10, 15],
    bismarck: [2, 3, 3, 3, 5, 7, 8, 7, 11],
    yamato: [1, 2, 2, 2, 3, 4, 4, 4, 7],
  };
  it.each(attackers)("%s の撃沈発数が表どおり(素の値)", (a) => {
    const row = defenders.map((d) => Math.ceil(SHIP_CLASSES[d]!.hp / baseDamage(SHIP_CLASSES[a]!.atk, SHIP_CLASSES[d]!.arm)));
    row.push(Math.ceil(150 / baseDamage(SHIP_CLASSES[a]!.atk, 4)));
    expect(row).toEqual(table[a]);
  });

  it("特性のない艦どうしでは computeAttack = 素のダメージ", () => {
    const s = openSea();
    const a = put(s, 0, "old_battleship", { x: 5, y: 5 });
    const t = put(s, 1, "cruiser", { x: 7, y: 6 });
    expect(dmg(s, a, t)).toBe(baseDamage(14, 1));
    expect(preview(s, a, t).breakdown).toEqual({ atk: [], arm: [], ignoreArmor: [], factor: [] });
  });
});

// ------------------------------------------------------------------ 特性(境界値)

describe("特性", () => {
  it("雷撃: 距離 1 だけ ATK+6・装甲無視。距離 2 では素の値。母港にも効く", () => {
    const s = openSea();
    const t = put(s, 1, "old_battleship", { x: 5, y: 5 });
    const near = put(s, 0, "destroyer", { x: 4, y: 5 });
    const far = put(s, 0, "destroyer", { x: 3, y: 5 });
    expect(dmg(s, near, t)).toBe(13); // 7+6、ARM 無視
    expect(dmg(s, far, t)).toBe(baseDamage(7, 3)); // 4
    const hq = s.players[1]!.hq.pos;
    const byHq = put(s, 0, "destroyer", { x: hq.x - 1, y: hq.y });
    expect(computeAttack(s, shipUnit(byHq), hqUnit(1)).damage).toBe(13);
  });

  it("護衛: 隣接する味方が受ける雷撃だけ半減。2 隻いても 1 回。護衛自身と通常攻撃は対象外", () => {
    const s = openSea();
    const target = put(s, 1, "old_battleship", { x: 5, y: 5 });
    const tor = put(s, 0, "destroyer", { x: 4, y: 5 });
    expect(dmg(s, tor, target)).toBe(13);
    const e1 = put(s, 1, "cruiser", { x: 5, y: 6 });
    expect(dmg(s, tor, target)).toBe(6); // floor(13 × 0.5)
    put(s, 1, "cruiser", { x: 6, y: 5 });
    expect(dmg(s, tor, target)).toBe(6); // 2 隻目でも 1 回
    // 護衛艦自身は守られない(自分の隣に別の護衛がいなければ)
    const tor2 = put(s, 0, "destroyer", { x: 5, y: 7 });
    expect(dmg(s, tor2, e1)).toBe(13); // 隣にいる護衛(e1 自身)は守られない
    // 雷撃でない(距離 2)攻撃は半減されない
    const gun = put(s, 0, "old_battleship", { x: 3, y: 5 });
    expect(dmg(s, gun, target)).toBe(baseDamage(14, 3));
  });

  it("T字戦法: 同じ行または列なら ATK+5。ずれていれば素の値", () => {
    const s = openSea();
    const t = put(s, 1, "destroyer", { x: 8, y: 5 });
    const aligned = put(s, 0, "mikasa", { x: 5, y: 5 });
    const off = put(s, 0, "mikasa", { x: 6, y: 6 });
    expect(dmg(s, aligned, t)).toBe(19);
    expect(dmg(s, off, t)).toBe(14);
  });

  it("弩級の祖: 就役中は汎用艦の建造費 −20%。名艦は割引なし", () => {
    const s = openSea();
    const me = cur(s);
    expect(buildCost(s, me, SHIP_CLASSES.destroyer!)).toEqual({ iron: 12, gold: 18 });
    put(s, me, "dreadnought", { x: 5, y: 5 });
    expect(buildCost(s, me, SHIP_CLASSES.destroyer!)).toEqual({ iron: 9, gold: 14 }); // floor(12×0.8), floor(18×0.8)
    expect(buildCost(s, me, SHIP_CLASSES.mikasa!)).toEqual({ iron: 30, gold: 42 });
    expect(buildCost(s, other(s), SHIP_CLASSES.destroyer!)).toEqual({ iron: 12, gold: 18 }); // 相手には無関係
  });

  it("歴戦: 攻撃前の戦歴 2 → 素、3 → +2、6 → +4。攻撃すると戦歴が 1 増える", () => {
    const s = openSea();
    const t = put(s, 1, "destroyer", { x: 8, y: 5 });
    const k = put(s, 0, "kongo", { x: 5, y: 5 });
    for (const [record, expected] of [[0, 14], [2, 14], [3, 16], [5, 16], [6, 18]] as const) {
      k.traitState.battleRecord = record;
      expect(dmg(s, k, t)).toBe(expected);
    }
    k.traitState.battleRecord = 2;
    t.hp = 100;
    const after = act(s, { type: "Attack", player: cur(s), shipId: k.id, targetId: t.id }).state;
    expect(after.ships[k.id]!.traitState.battleRecord).toBe(3);
  });

  it("遠距離命中: ちょうど最大射程(5)なら ATK+5。射程 −1 では素の値", () => {
    const s = openSea();
    const t = put(s, 1, "destroyer", { x: 10, y: 5 });
    const exact = put(s, 0, "warspite", { x: 5, y: 5 });
    const less = put(s, 0, "warspite", { x: 6, y: 5 });
    expect(dmg(s, exact, t)).toBe(22);
    expect(dmg(s, less, t)).toBe(17);
  });

  it("巡洋戦艦: 移動量 5 以上で ATK+3、4 では素の値", () => {
    const s = openSea();
    const t = put(s, 1, "destroyer", { x: 9, y: 5 });
    const hood = put(s, 0, "hood", { x: 6, y: 5 });
    hood.moveUsed = 4;
    expect(dmg(s, hood, t)).toBe(16);
    hood.moveUsed = 5;
    expect(dmg(s, hood, t)).toBe(19);
  });

  it("薄い甲板: 距離 4 以上から受けるダメージ ×1.3(切り捨て)。距離 3 では素の値", () => {
    const s = openSea();
    const hood = put(s, 1, "hood", { x: 10, y: 5 });
    const at4 = put(s, 0, "old_battleship", { x: 6, y: 5 });
    const at3 = put(s, 0, "old_battleship", { x: 7, y: 5 });
    expect(dmg(s, at3, hood)).toBe(12); // 14 − 2
    expect(dmg(s, at4, hood)).toBe(15); // floor(12 × 1.3) = 15
    expect(preview(s, at4, hood).breakdown.factor).toEqual([{ source: "薄い甲板", value: 1.3 }]);
  });

  it("精密射撃: 距離 4 以上の敵への攻撃は装甲無視、距離 3 では通常", () => {
    const s = openSea();
    const far = put(s, 1, "musashi", { x: 9, y: 5 });
    const near = put(s, 1, "musashi", { x: 5, y: 8 });
    const b = put(s, 0, "bismarck", { x: 5, y: 5 });
    expect(dmg(s, b, far)).toBe(18);
    expect(preview(s, b, far).breakdown.ignoreArmor).toEqual([{ source: "精密射撃", value: 1 }]);
    expect(dmg(s, b, near)).toBe(12); // 18 − 6
  });

  it("連合艦隊旗艦: 長門から距離 2 以内の味方艦は ATK+2。距離 3・長門自身・敵には効かない", () => {
    const s = openSea();
    const t = put(s, 1, "old_battleship", { x: 9, y: 9 });
    const n = put(s, 0, "nagato", { x: 5, y: 5 });
    const ally = put(s, 0, "old_battleship", { x: 6, y: 6 }); // 長門まで距離 2
    expect(dmg(s, ally, t)).toBe(13); // 14 + 2 − 3
    expect(preview(s, ally, t).breakdown.atk).toEqual([{ source: "連合艦隊旗艦", value: 2 }]);
    ally.pos = { x: 7, y: 6 }; // 長門まで距離 3
    expect(dmg(s, ally, t)).toBe(11); // 14 − 3
    expect(preview(s, n, t).breakdown.atk).toEqual([]); // 長門自身には効かない
    const enemy = put(s, 1, "old_battleship", { x: 5, y: 6 }); // 長門の隣の敵艦
    expect(dmg(s, enemy, n)).toBe(10); // 14 − 4、オーラなし
  });

  it("攻撃回数のカウンタ: 攻撃すると増え、次の手番で戻る", () => {
    let s = openSea();
    const t = put(s, 1, "musashi", { x: 8, y: 5 });
    const b = put(s, 0, "bismarck", { x: 5, y: 5 });
    s = act(s, { type: "Attack", player: cur(s), shipId: b.id, targetId: t.id }).state;
    expect(s.ships[b.id]!.traitState.attacksThisTurn).toBe(1);
    s = act(s, { type: "EndTurn", player: cur(s) }).state;
    s = act(s, { type: "EndTurn", player: cur(s) }).state;
    expect(s.ships[b.id]!.traitState.attacksThisTurn).toBeUndefined();
  });

  it("不沈艦: 1 回目の撃沈は HP 1 で残り、2 回目は沈む。予告の lethal も追随する", () => {
    let s = openSea();
    const m = put(s, 1, "musashi", { x: 8, y: 5 }, { hp: 5 });
    const a = put(s, 0, "yamato", { x: 5, y: 5 });
    expect(preview(s, a, m).lethal).toBe(false); // 不沈艦が使える
    let r = act(s, { type: "Attack", player: cur(s), shipId: a.id, targetId: m.id });
    s = r.state;
    expect(s.ships[m.id]!.hp).toBe(1);
    expect(r.events).toContainEqual({ type: "ShipSurvived", shipId: m.id });
    expect(r.events.some((e) => e.type === "ShipSunk")).toBe(false);
    // 2 回目
    const a2 = put(s, 0, "yamato", { x: 5, y: 6 });
    expect(computeAttack(s, shipUnit(a2), shipUnit(s.ships[m.id]!)).lethal).toBe(true);
    r = act(s, { type: "Attack", player: cur(s), shipId: a2.id, targetId: m.id });
    expect(r.state.ships[m.id]).toBeUndefined();
    expect(r.events).toContainEqual({ type: "ShipSunk", shipId: m.id, by: cur(s) });
  });

  it("46cm 主砲: 目標に隣接する敵艦に ATK の半分の副次被害。味方・火薬・戦歴には影響しない", () => {
    let s = openSea(3);
    const me = cur(s);
    const [o1, o2] = s.players.filter((p) => p.id !== me).map((p) => p.id) as [number, number];
    const y = put(s, me, "yamato", { x: 5, y: 5 });
    const target = put(s, o1, "destroyer", { x: 9, y: 5 }, { hp: 100 });
    const neighbor = put(s, o2, "cruiser", { x: 9, y: 6 }, { hp: 100 });
    const friend = put(s, me, "destroyer", { x: 8, y: 5 }, { hp: 100 });
    const far = put(s, o1, "cruiser", { x: 9, y: 8 }, { hp: 100 });
    const pv = preview(s, y, target);
    expect(pv.damage).toBe(28);
    expect(pv.splash.map((x) => (x.target.kind === "ship" ? x.target.ship.id : "?"))).toEqual([neighbor.id]);
    expect(pv.splash[0]!.damage).toBe(Math.max(14 - 1, Math.ceil(14 / 3))); // 巡洋艦 ARM 1
    const powder = s.players[me]!.resources.powder;
    const r = act(s, { type: "Attack", player: me, shipId: y.id, targetId: target.id });
    s = r.state;
    expect(s.ships[neighbor.id]!.hp).toBe(100 - 13);
    expect(s.ships[friend.id]!.hp).toBe(100);
    expect(s.ships[far.id]!.hp).toBe(100);
    expect(s.players[me]!.resources.powder).toBe(powder - 6);
    const splashEvents = r.events.filter((e) => e.type === "DamageDealt" && e.kind === "splash");
    expect(splashEvents).toHaveLength(1);
  });

  it("46cm 主砲: 副次被害で沈めた艦は撃沈数に数える。連鎖はしない。不沈艦にも効く", () => {
    let s = openSea(3);
    const me = cur(s);
    const [o1, o2] = s.players.filter((p) => p.id !== me).map((p) => p.id) as [number, number];
    const y = put(s, me, "yamato", { x: 5, y: 5 });
    const target = put(s, o1, "destroyer", { x: 9, y: 5 });
    const weak = put(s, o2, "destroyer", { x: 9, y: 6 }, { hp: 3 });
    const m = put(s, o2, "musashi", { x: 10, y: 5 }, { hp: 2 });
    const chain = put(s, o1, "destroyer", { x: 11, y: 5 }, { hp: 3 }); // 副次被害を受ける艦の隣(連鎖しない)
    s = act(s, { type: "Attack", player: me, shipId: y.id, targetId: target.id }).state;
    expect(s.ships[weak.id]).toBeUndefined();
    expect(s.ships[m.id]!.hp).toBe(1); // 不沈艦が発動
    expect(s.ships[chain.id]!.hp).toBe(3);
    // 沈んだのは駆逐艦 2 隻(主目標と副次被害の weak)。金換算は 1 隻 18 + 12×3 = 54
    expect(s.players[me]!.stats.sunkValue).toBe(108);
  });

  it("降伏調印: 母港への攻撃 ATK+3。母港を壊すと脱落者の資源を 100% 得る", () => {
    let s = openSea(2);
    const me = cur(s);
    const victim = other(s);
    s.players[victim]!.hq.hp = 10;
    s.players[victim]!.resources = { gold: 101, iron: 55, powder: 7 };
    s.players[me]!.resources = { gold: 0, iron: 0, powder: 50 };
    const hq = s.players[victim]!.hq.pos;
    const mo = put(s, me, "missouri", { x: hq.x - 1, y: hq.y });
    const pv = computeAttack(s, shipUnit(mo), hqUnit(victim));
    expect(pv.damage).toBe(21); // 22+3−4
    s = act(s, { type: "Attack", player: me, shipId: mo.id, targetId: { hq: victim } }).state;
    expect(s.players[me]!.resources).toMatchObject({ gold: 101, iron: 55, powder: 50 - 5 + 7 });
  });

  it("高速戦艦: 攻撃した後も残りの移動力で移動できる。他の艦は不可", () => {
    let s = openSea();
    const t = put(s, 1, "destroyer", { x: 10, y: 5 }, { hp: 100 });
    const iowa = put(s, 0, "iowa", { x: 5, y: 5 });
    const nag = put(s, 0, "nagato", { x: 7, y: 6 });
    s = act(s, { type: "Attack", player: cur(s), shipId: iowa.id, targetId: t.id }).state;
    s = act(s, { type: "Attack", player: cur(s), shipId: nag.id, targetId: t.id }).state;
    s = act(s, { type: "MoveShip", player: cur(s), shipId: iowa.id, path: [{ x: 5, y: 4 }, { x: 5, y: 3 }] }).state;
    expect(s.ships[iowa.id]!.pos).toEqual({ x: 5, y: 3 });
    const rejected = applyAction(s, { type: "MoveShip", player: cur(s), shipId: nag.id, path: [{ x: 7, y: 7 }] });
    expect(rejected.ok).toBe(false);
  });

  it("全天候艦: 浅瀬の移動コストが 1。他の艦は 2", () => {
    const s = openSea();
    s.map.terrain[idx(s.map, { x: 6, y: 5 })] = "shoal";
    const v = put(s, 0, "vanguard", { x: 5, y: 5 });
    const o = put(s, 0, "bismarck", { x: 5, y: 6 });
    const costTo = (id: string, x: number, y: number) => reachableTiles(s, id).find((r) => r.pos.x === x && r.pos.y === y)?.cost;
    expect(costTo(v.id, 6, 5)).toBe(1); // ヴァンガード: 浅瀬も 1
    expect(costTo(o.id, 6, 5)).toBe(3); // ビスマルク (5,6) → 海 1 + 浅瀬 2
  });

  it("探索した哨戒艇は移動できないが、攻撃はできる", () => {
    let s = openSea();
    const p = put(s, 0, "patrol", { x: 5, y: 5 }, { traitState: { explored: 1 } });
    const t = put(s, 1, "destroyer", { x: 6, y: 5 });
    const mv = applyAction(s, { type: "MoveShip", player: cur(s), shipId: p.id, path: [{ x: 5, y: 4 }] });
    expect(mv.ok).toBe(false);
    s = act(s, { type: "Attack", player: cur(s), shipId: p.id, targetId: t.id }).state;
    expect(s.ships[t.id]!.hp).toBe(22 - 5);
  });
});

// ------------------------------------------------------------------ 攻撃の合法性

describe("Attack の検証", () => {
  it("射程外・行動済み・火薬不足・味方・他人の艦は拒否され、state は不変", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 }); // 射程 3
    const far = put(s, 1, "destroyer", { x: 5, y: 9 });
    const near = put(s, 1, "destroyer", { x: 5, y: 7 });
    const friend = put(s, 0, "destroyer", { x: 5, y: 6 });
    const theirs = put(s, 1, "destroyer", { x: 9, y: 9 });
    const before = structuredClone(s);
    const me = cur(s);
    const bad = (a2: Action, code?: string) => {
      const r = applyAction(s, a2);
      expect(r.ok).toBe(false);
      if (code && !r.ok) expect(r.error.code).toBe(code);
    };
    bad({ type: "Attack", player: me, shipId: a.id, targetId: far.id });
    bad({ type: "Attack", player: me, shipId: a.id, targetId: friend.id });
    bad({ type: "Attack", player: me, shipId: theirs.id, targetId: near.id });
    bad({ type: "Attack", player: me, shipId: a.id, targetId: "nope" });
    s.players[me]!.resources.powder = 1; // 巡洋艦は 2 必要
    bad({ type: "Attack", player: me, shipId: a.id, targetId: near.id }, "INSUFFICIENT_RESOURCES");
    s.players[me]!.resources.powder = 500;
    a.acted = true;
    bad({ type: "Attack", player: me, shipId: a.id, targetId: near.id });
    a.acted = false;
    s.players[me]!.resources.powder = before.players[me]!.resources.powder;
    expect(applyAction(s, { type: "Attack", player: me, shipId: a.id, targetId: near.id }).ok).toBe(true);
    s.players[me]!.resources.powder = 500;
    // 拒否したアクションで state が変わっていない(ここまでで書き換えたのはテスト自身だけ)
    expect(s.ships[near.id]!.hp).toBe(22);
  });

  it("攻撃すると火薬が減り、艦は行動済みになり、同じ艦はもう撃てない", () => {
    let s = openSea();
    const a = put(s, 0, "old_battleship", { x: 5, y: 5 });
    const t = put(s, 1, "destroyer", { x: 5, y: 8 }, { hp: 100 });
    const me = cur(s);
    const p0 = s.players[me]!.resources.powder;
    s = act(s, { type: "Attack", player: me, shipId: a.id, targetId: t.id }).state;
    expect(s.players[me]!.resources.powder).toBe(p0 - 3);
    expect(s.ships[a.id]!.acted).toBe(true);
    expect(s.ships[t.id]!.hp).toBe(100 - 14);
    expect(applyAction(s, { type: "Attack", player: me, shipId: a.id, targetId: t.id }).ok).toBe(false);
  });

  it("撃沈すると艦が消え、撃沈数(金換算)が加算され、イベントが出る", () => {
    const s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "destroyer", { x: 5, y: 6 }, { hp: 5 });
    const r = act(s, { type: "Attack", player: cur(s), shipId: a.id, targetId: t.id });
    expect(r.state.ships[t.id]).toBeUndefined();
    expect(r.state.players[cur(s)]!.stats.sunkValue).toBe(54); // 18 + 12×3
    expect(r.events.map((e) => e.type)).toEqual(["ResourcesChanged", "ShotFired", "DamageDealt", "ShipSunk", "ShipDecorated"]);
    expect(r.state.ships[a.id]!.kills).toBe(1); // 勲章(M15): 初めての撃沈で銅
  });

  it("母港砲撃: 射程 3・火薬 2・ATK 12。1 ターン 1 回", () => {
    let s = openSea();
    const me = cur(s);
    const hq = s.players[me]!.hq.pos;
    const t = put(s, 1, "old_battleship", { x: hq.x + 3, y: hq.y }, { hp: 100 });
    const p0 = s.players[me]!.resources.powder;
    s = act(s, { type: "HQFire", player: me, targetId: t.id }).state;
    expect(s.ships[t.id]!.hp).toBe(100 - 9); // 12 − 3
    expect(s.players[me]!.resources.powder).toBe(p0 - 2);
    expect(applyAction(s, { type: "HQFire", player: me, targetId: t.id }).ok).toBe(false);
    // 射程外
    const s2 = openSea();
    const hq2 = s2.players[cur(s2)]!.hq.pos;
    const t2 = put(s2, 1, "destroyer", { x: hq2.x + 4, y: hq2.y });
    expect(applyAction(s2, { type: "HQFire", player: cur(s2), targetId: t2.id }).ok).toBe(false);
  });

  it("attackableTargets は撃てる相手だけを、予告つきで返す", () => {
    const s = openSea(3);
    const me = cur(s);
    const a = put(s, me, "cruiser", { x: 5, y: 5 });
    const [o1, o2] = s.players.filter((p) => p.id !== me).map((p) => p.id) as [number, number];
    const near = put(s, o1, "destroyer", { x: 5, y: 7 });
    put(s, o2, "destroyer", { x: 5, y: 12 });
    const list = attackableTargets(s, shipUnit(a));
    expect(list).toHaveLength(1);
    expect(list[0]!.target.kind === "ship" && list[0]!.target.ship.id).toBe(near.id);
    expect(list[0]!.preview.damage).toBe(11);
  });
});

// ------------------------------------------------------------------ 予告と実際の一致(性質テスト)

describe("予告と実際の一致", () => {
  it("ランダムな局面で、computeAttack の予告ダメージ = 実際に減った HP(副次被害込み)", () => {
    const classes = Object.keys(SHIP_CLASSES);
    let checked = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = openSea(3, seed);
      const me = cur(s);
      const [o1, o2] = s.players.filter((p) => p.id !== me).map((p) => p.id) as [number, number];
      // 疑似乱数(テスト用の単純な線形合同)
      let x = seed * 2654435761 >>> 0;
      const rnd = (n: number) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) >>> 8) % n;
      const ships: Ship[] = [];
      const taken = new Set<string>();
      const place = (owner: number) => {
        let pos: Coord;
        do pos = { x: 5 + rnd(8), y: 5 + rnd(8) }; while (taken.has(`${pos.x},${pos.y}`));
        taken.add(`${pos.x},${pos.y}`);
        const classId = classes[rnd(classes.length)]!;
        const ship = put(s, owner, classId, pos, { hp: 1 + rnd(SHIP_CLASSES[classId]!.hp * 2) });
        ship.moveUsed = rnd(5);
        ship.traitState.battleRecord = rnd(8);
        ship.traitState.attacksThisTurn = rnd(2);
        ships.push(ship);
      };
      place(me); place(me);
      for (let i = 0; i < 5; i++) place(i % 2 ? o1 : o2);
      for (const a of ships.filter((sh) => sh.owner === me)) {
        for (const { target, preview: pv } of attackableTargets(s, shipUnit(a))) {
          if (target.kind !== "ship") continue;
          const r = applyAction(s, { type: "Attack", player: me, shipId: a.id, targetId: target.ship.id });
          expect(r.ok).toBe(true);
          if (!r.ok) continue;
          const before = target.ship.hp;
          const after = r.state.ships[target.ship.id];
          // 沈む(lethal)・不沈艦で HP 1 が残る・通常のダメージ、のどれかを予告どおりに満たす
          if (pv.lethal) expect(after).toBeUndefined();
          else if (pv.damage >= before) expect(after!.hp).toBe(1);
          else expect(after!.hp).toBe(before - pv.damage);
          // 副次被害の予告も一致
          for (const sp of pv.splash) {
            if (sp.target.kind !== "ship") continue;
            const sb = sp.target.ship.hp;
            const sa = r.state.ships[sp.target.ship.id];
            const unsinkable = sp.target.ship.classId === "musashi" && !sp.target.ship.traitState.unsinkableUsed;
            if (sp.damage < sb) expect(sa!.hp).toBe(sb - sp.damage);
            else if (unsinkable) expect(sa!.hp).toBe(1);
            else expect(sa).toBeUndefined();
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });
});

// ------------------------------------------------------------------ 移動

describe("移動", () => {
  it("移動力の範囲で動け、分割もできる。コストの合計が moveUsed に積まれる", () => {
    let s = openSea();
    const d = put(s, 0, "destroyer", { x: 5, y: 5 }); // MOV 7
    s = act(s, { type: "MoveShip", player: cur(s), shipId: d.id, path: [{ x: 6, y: 5 }, { x: 7, y: 5 }] }).state;
    expect(s.ships[d.id]!.moveUsed).toBe(2);
    s = act(s, { type: "MoveShip", player: cur(s), shipId: d.id, path: [{ x: 7, y: 6 }, { x: 7, y: 7 }, { x: 7, y: 8 }, { x: 7, y: 9 }, { x: 7, y: 10 }] }).state;
    expect(s.ships[d.id]).toMatchObject({ pos: { x: 7, y: 10 }, moveUsed: 7 });
    const more = applyAction(s, { type: "MoveShip", player: cur(s), shipId: d.id, path: [{ x: 7, y: 11 }] });
    expect(more.ok).toBe(false);
  });

  it("浅瀬は 2、島・範囲外・斜め・飛び越し・同じマスは拒否", () => {
    const s = openSea();
    s.map.terrain[idx(s.map, { x: 6, y: 5 })] = "shoal";
    s.map.terrain[idx(s.map, { x: 5, y: 4 })] = "island";
    const d = put(s, 0, "destroyer", { x: 5, y: 5 });
    const me = cur(s);
    const move = (path: Coord[]) => applyAction(s, { type: "MoveShip", player: me, shipId: d.id, path });
    const ok = move([{ x: 6, y: 5 }]);
    expect(ok.ok && ok.state.ships[d.id]!.moveUsed).toBe(2);
    expect(move([{ x: 5, y: 4 }]).ok).toBe(false); // 島
    expect(move([{ x: 6, y: 6 }]).ok).toBe(false); // 斜め
    expect(move([{ x: 5, y: 7 }]).ok).toBe(false); // 飛び越し
    expect(move([{ x: 5, y: 6 }, { x: 5, y: 5 }]).ok).toBe(false); // 元のマスに戻る
    expect(move([]).ok).toBe(false);
    expect(move([{ x: -1, y: 5 }]).ok).toBe(false);
    expect(move([{ x: 5.5, y: 5 }]).ok).toBe(false);
    expect(move([5, 6, 7, 8, 9, 10, 11, 12].map((y) => ({ x: 5, y }))).ok).toBe(false); // 8 > MOV 7
  });

  it("敵艦は通れず、味方艦は通過できるが止まれない", () => {
    const s = openSea();
    const d = put(s, 0, "destroyer", { x: 5, y: 5 });
    put(s, 1, "destroyer", { x: 6, y: 5 });
    put(s, 0, "destroyer", { x: 5, y: 6 });
    const me = cur(s);
    const move = (path: Coord[]) => applyAction(s, { type: "MoveShip", player: me, shipId: d.id, path });
    expect(move([{ x: 6, y: 5 }]).ok).toBe(false);
    expect(move([{ x: 6, y: 5 }, { x: 7, y: 5 }]).ok).toBe(false); // 敵の上を通れない
    expect(move([{ x: 5, y: 6 }]).ok).toBe(false); // 味方の上には止まれない
    expect(move([{ x: 5, y: 6 }, { x: 5, y: 7 }]).ok).toBe(true); // 味方の上は通れる
  });

  it("行動した艦は移動できない。移動してから攻撃はできる", () => {
    let s = openSea();
    const a = put(s, 0, "cruiser", { x: 5, y: 5 });
    const t = put(s, 1, "destroyer", { x: 5, y: 9 }, { hp: 100 });
    s = act(s, { type: "MoveShip", player: cur(s), shipId: a.id, path: [{ x: 5, y: 6 }] }).state;
    s = act(s, { type: "Attack", player: cur(s), shipId: a.id, targetId: t.id }).state;
    const after = applyAction(s, { type: "MoveShip", player: cur(s), shipId: a.id, path: [{ x: 5, y: 5 }] });
    expect(after.ok).toBe(false);
  });

  it("reachableTiles の経路はそのまま MoveShip に使え、コストが一致する", () => {
    const s = openSea();
    s.map.terrain[idx(s.map, { x: 6, y: 5 })] = "shoal";
    s.map.terrain[idx(s.map, { x: 5, y: 6 })] = "island";
    put(s, 1, "destroyer", { x: 4, y: 5 });
    put(s, 0, "destroyer", { x: 5, y: 4 });
    const c = put(s, 0, "cruiser", { x: 5, y: 5 }); // MOV 4
    const list = reachableTiles(s, c.id);
    expect(list.length).toBeGreaterThan(10);
    for (const r of list) {
      const res = applyAction(s, { type: "MoveShip", player: cur(s), shipId: c.id, path: r.path });
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.state.ships[c.id]!.moveUsed).toBe(r.cost);
    }
    // 敵のいる (4,5)・味方のいる (5,4)・島 (5,6) には止まれない
    const stops = new Set(list.map((r) => `${r.pos.x},${r.pos.y}`));
    for (const k of ["4,5", "5,4", "5,6", "5,5"]) expect(stops.has(k)).toBe(false);
  });
});

// ------------------------------------------------------------------ 脱落と勝利

describe("母港破壊と脱落", () => {
  function setupKill(n: number) {
    const s = openSea(n);
    const me = cur(s);
    const victim = s.players.find((p) => p.id !== me)!.id;
    const v = s.players[victim]!;
    v.hq.hp = 5;
    v.resources = { gold: 101, iron: 55, powder: 7 };
    v.blueprints = ["mikasa", "yamato"];
    v.dock.queue = [{ classId: "cruiser", remaining: 1, paid: { iron: 1, gold: 1 } }];
    s.players[me]!.resources = { gold: 0, iron: 0, powder: 50 };
    const hq = v.hq.pos;
    const a = put(s, me, "cruiser", { x: hq.x - 1, y: hq.y });
    const v1 = put(s, victim, "destroyer", { x: 9, y: 9 });
    const mine = Object.values(s.mines)[0]!;
    mine.owner = victim;
    mine.level = 3;
    return { s, me, victim, a, v1, mine };
  }

  it("2 人戦: 母港を壊すと脱落し、勝者が決まる。略奪・設計図の移動・鉱山の中立化", () => {
    const { s, me, victim, v1, a, mine } = setupKill(2);
    const r = act(s, { type: "Attack", player: me, shipId: a.id, targetId: { hq: victim } });
    const st = r.state;
    expect(st.players[victim]!.alive).toBe(false);
    expect(st.ships[v1.id]).toBeUndefined();
    expect(st.mines[mine.id]).toMatchObject({ owner: null, level: 3 });
    expect(st.players[me]!.resources).toEqual({ gold: 50, iron: 27, powder: 50 - 2 + 3 }); // 50%(切り捨て)
    expect(st.players[me]!.blueprints.sort()).toEqual(["mikasa", "yamato"]);
    expect(st.players[victim]!.blueprints).toEqual([]);
    expect(st.players[victim]!.dock.queue).toEqual([]);
    expect(st.status).toBe("finished");
    expect(st.winner).toBe(me);
    const types = r.events.map((e) => e.type);
    expect(types).toContain("PlayerEliminated");
    expect(types.at(-1)).toBe("GameOver");
    // 母港の残骸は地形として残る(通行不可)
    expect(st.map.terrain[idx(st.map, st.players[victim]!.hq.pos)]).toBe("hq");
    // 脱落した艦は撃沈数に数えない
    expect(st.players[me]!.stats.sunkValue).toBe(0);
  });

  it("3 人戦: 1 人脱落してもゲームは続き、手番は脱落者を飛ばす", () => {
    const { s, me, victim, a } = setupKill(3);
    let st = act(s, { type: "Attack", player: me, shipId: a.id, targetId: { hq: victim } }).state;
    expect(st.status).toBe("playing");
    expect(st.players.filter((p) => p.alive)).toHaveLength(2);
    for (let i = 0; i < 6; i++) {
      st = act(st, { type: "EndTurn", player: cur(st) }).state;
      expect(cur(st)).not.toBe(victim);
    }
  });

  it("とどめを刺す者がいない場合の設計図はプールに戻る(関数単体)", async () => {
    const { s, victim } = setupKill(3);
    const { eliminatePlayer } = await import("./apply");
    const events: GameEvent[] = [];
    const st = structuredClone(s);
    eliminatePlayer(st, { emit: (e) => events.push(e) }, victim, null);
    expect(st.blueprintPool).toEqual(expect.arrayContaining(["mikasa", "yamato"]));
  });

  it("勝敗が決まった後のアクションは拒否される", () => {
    const { s, me, victim, a } = setupKill(2);
    const st = act(s, { type: "Attack", player: me, shipId: a.id, targetId: { hq: victim } }).state;
    const r = applyAction(st, { type: "EndTurn", player: cur(st) });
    expect(r.ok === false && r.error.code).toBe("GAME_OVER");
  });
});
