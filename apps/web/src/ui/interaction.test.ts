import { describe, expect, it } from "vitest";
import { applyAction, createGame, distance, effectiveStats, neighborsOf, queries } from "@kantai/core";
import type { Coord, GameState } from "@kantai/core";
import { captureOffer, key, planFor, previewAt, resolveClick, threatTiles } from "./interaction";
import { captureHtml, placePopup } from "./capturePopup";

const game = (seed = 3): GameState =>
  createGame({ seed, players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;

describe("盤面のクリック解釈", () => {
  it("自分の艦をクリックすると選択、もう一度で解除。他人の艦は「調べる」選択(射程が出る)、海はマスの選択", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, pid)[0]!;
    let r = resolveClick(s, pid, null, ship.pos);
    expect(r.selection).toEqual({ kind: "ship", shipId: ship.id });
    r = resolveClick(s, pid, r.selection, ship.pos);
    expect(r.selection).toBeNull();
    const other = queries.shipsOf(s, (pid + 1) % 4)[0]!;
    let e = resolveClick(s, pid, null, other.pos);
    expect(e).toEqual({ action: null, selection: { kind: "ship", shipId: other.id } });
    // 調べている間に、自分の艦をタップすれば自分の艦の選択に切り替わる。もう一度同じ敵艦で解除
    expect(resolveClick(s, pid, e.selection, ship.pos).selection).toEqual({ kind: "ship", shipId: ship.id });
    expect(resolveClick(s, pid, e.selection, other.pos).selection).toBeNull();
    // 調べているだけでは、自分の行動(移動・攻撃)にならない
    expect(planFor(s, pid, e.selection).moves.size).toBe(0);
    expect(resolveClick(s, pid, e.selection, { x: other.pos.x, y: other.pos.y + 1 }).action).toBeNull();
    const sea = { x: 0, y: 0 };
    expect(resolveClick(s, pid, null, sea).selection).toEqual({ kind: "tile", tile: sea });
    expect(resolveClick(s, pid, null, null).selection).toBeNull();
  });

  it("threatTiles: 敵艦の射程(距離 1〜RNG)のマスだけ。自分のマスは含まない", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const other = queries.shipsOf(s, (pid + 1) % 4)[0]!;
    const tiles = threatTiles(s, other);
    const rng = effectiveStats(s, other).rng;
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((c) => distance(s.map, other.pos, c) >= 1 && distance(s.map, other.pos, c) <= rng)).toBe(true);
    expect(tiles.some((c) => c.x === other.pos.x && c.y === other.pos.y)).toBe(false);
  });

  it("母港をクリックすると母港を選択", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    expect(resolveClick(s, pid, null, queries.getPlayer(s, pid).hq.pos).selection).toEqual({ kind: "hq" });
  });

  it("移動先をクリックすると MoveShip(経路つき)。適用すると艦が動く", () => {
    let s = game();
    const pid = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, pid)[0]!;
    const sel = { kind: "ship", shipId: ship.id } as const;
    const plan = planFor(s, pid, sel);
    expect(plan.moves.size).toBeGreaterThan(5);
    const dest = [...plan.moves.values()].find((m) => m.cost >= 2)!;
    const r = resolveClick(s, pid, sel, dest.pos);
    expect(r.action).toMatchObject({ type: "MoveShip", shipId: ship.id });
    const res = applyAction(s, r.action!);
    expect(res.ok).toBe(true);
    if (res.ok) {
      s = res.state;
      expect(s.ships[ship.id]!.pos).toEqual(dest.pos);
      // 移動後も選択は同じ艦で、残りの移動力の範囲に絞られる
      expect(planFor(s, pid, r.selection).moves.size).toBeLessThan(plan.moves.size);
    }
  });

  it("移動できないマス・自艦のマスでは MoveShip を出さない", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, pid)[0]!;
    const sel = { kind: "ship", shipId: ship.id } as const;
    const far: Coord = { x: 19, y: 19 };
    expect(resolveClick(s, pid, sel, far).action).toBeNull();
  });

  it("敵が射程にいれば Attack、母港は HQFire。予告ダメージは computeAttack と同じ", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const enemy = (pid + 1) % 4;
    const mine = queries.shipsOf(s, pid)[0]!;
    const foe = queries.shipsOf(s, enemy)[0]!;
    mine.pos = { x: 20, y: 20 };
    foe.pos = { x: 21, y: 20 };
    mine.moveUsed = 0;
    const sel = { kind: "ship", shipId: mine.id } as const;
    const r = resolveClick(s, pid, sel, foe.pos);
    expect(r.action).toEqual({ type: "Attack", player: pid, shipId: mine.id, targetId: foe.id });
    expect(previewAt(s, pid, sel, foe.pos)?.damage).toBeGreaterThan(0);
    expect(previewAt(s, pid, sel, { x: 0, y: 0 })).toBeNull();
    expect(applyAction(s, r.action!).ok).toBe(true);

    // 母港の砲撃
    const s2 = game();
    const p2 = queries.currentPlayerId(s2);
    const hq = queries.getPlayer(s2, p2).hq.pos;
    const f2 = queries.shipsOf(s2, (p2 + 1) % 4)[0]!;
    f2.pos = { x: hq.x + 1, y: hq.y + 1 };
    const r2 = resolveClick(s2, p2, { kind: "hq" }, f2.pos);
    expect(r2.action).toEqual({ type: "HQFire", player: p2, targetId: f2.id });
    expect(applyAction(s2, r2.action!).ok).toBe(true);
  });

  it("宝箱に隣接する艦は探索できる(Explore)。行動済みなら出ない", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, pid)[0]!;
    const chest = Object.values(s.chests).find((c) => !c.opened)!;
    // 宝箱の隣の航行できるマスへ置く
    const side = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ x: chest.pos.x + dx!, y: chest.pos.y + dy! }))
      .find((c) => queries.isFreeTile(s, c))!;
    ship.pos = side;
    const sel = { kind: "ship", shipId: ship.id } as const;
    const r = resolveClick(s, pid, sel, chest.pos);
    expect(r.action).toEqual({ type: "Explore", player: pid, shipId: ship.id, chestId: chest.id });
    expect(applyAction(s, r.action!).ok).toBe(true);
    ship.acted = true;
    expect(planFor(s, pid, sel).explores.size).toBe(0);
  });

  it("計画の移動・攻撃・探索のマスは、すべて core が受理する行動になる(全艦・複数 seed)", () => {
    for (const seed of [1, 2, 3]) {
      const s = game(seed);
      const pid = queries.currentPlayerId(s);
      for (const ship of queries.shipsOf(s, pid)) {
        const sel = { kind: "ship", shipId: ship.id } as const;
        for (const [, m] of planFor(s, pid, sel).moves) {
          const r = resolveClick(s, pid, sel, m.pos);
          expect(applyAction(s, r.action!).ok, `${seed} ${key(m.pos)}`).toBe(true);
        }
      }
    }
  });
});

describe("鉱山の占領(隣のマスの艦。ポップアップで実行)", () => {
  /** 手番の人の艦を 2 隻、同じ中立の鉱山の隣へ置く */
  const setup = () => {
    const s = structuredClone(game());
    const pid = queries.currentPlayerId(s);
    const mine = Object.values(s.mines).find((m) => m.owner === null && neighborsOf(s.map, m.pos, 0).filter((c) => queries.isFreeTile(s, c)).length >= 2)!;
    const spots = neighborsOf(s.map, mine.pos, 0).filter((c) => queries.isFreeTile(s, c));
    const [a, b] = queries.shipsOf(s, pid);
    a!.pos = spots[0]!;
    b!.pos = spots[1]!;
    a!.hp = 5;
    b!.hp = 9;
    return { s, pid, mine, a: a!, b: b! };
  };

  it("艦を選ぶと、占領できる鉱山が計画に入る。タップは行動にならず(ポップアップで実行)、選択はそのまま", () => {
    const { s, pid, mine, a } = setup();
    const sel = { kind: "ship", shipId: a.id } as const;
    expect([...planFor(s, pid, sel).captures]).toEqual([[key(mine.pos), mine.id]]);
    const r = resolveClick(s, pid, sel, mine.pos);
    expect(r.action).toBeNull();
    expect(r.selection).toEqual(sel);
  });

  it("ポップアップの中身: 占領できる艦は HP の高い順。ボタンの行動は core が受理し、実行すると艦は行動済みで候補から外れる", () => {
    const { s, pid, mine, a, b } = setup();
    const offer = captureOffer(s, pid, mine.pos)!;
    expect(offer.ships.map((x) => x.id)).toEqual([b.id, a.id]); // b の HP が高い
    const act = { type: "CaptureMine", player: pid, shipId: offer.ships[0]!.id, mineId: mine.id } as const;
    const res = applyAction(s, act);
    expect(res.ok).toBe(true);
    if (res.ok) expect(captureOffer(res.state, pid, mine.pos)).toBeNull(); // 占領中の鉱山はもう始められない
  });

  it("占領できないとき(隣にいない・自分の鉱山・行動済み)は null", () => {
    const { s, pid, mine, a, b } = setup();
    a.acted = true;
    b.acted = true;
    expect(captureOffer(s, pid, mine.pos)).toBeNull();
    const far = structuredClone(game());
    expect(captureOffer(far, queries.currentPlayerId(far), Object.values(far.mines)[0]!.pos)).toBeNull();
    expect(captureOffer(far, queries.currentPlayerId(far), { x: 0, y: 0 })).toBeNull();
    expect(captureOffer(far, queries.currentPlayerId(far), null)).toBeNull();
  });

  it("ポップアップの HTML: 艦が 2 隻なら選択ボタン、1 隻なら 1 行。ボタンに鉱山と艦の ID が入る。絵文字は使わない", () => {
    const { s, pid, mine, a, b } = setup();
    const two = captureHtml(s, captureOffer(s, pid, mine.pos)!, a.id);
    expect(two.match(/data-act="cp-pick"/g)).toHaveLength(2);
    expect(two).toContain(`data-act="cp-go" data-ship="${a.id}" data-mine="${mine.id}"`);
    b.acted = true;
    const one = captureHtml(s, captureOffer(s, pid, mine.pos)!, a.id);
    expect(one).not.toContain("cp-pick");
    expect(one).toContain("占領する");
    expect(/\p{Extended_Pictographic}/u.test(one.replace(/<svg[\s\S]*?<\/svg>/g, ""))).toBe(false);
  });

  it("ポップアップの位置: 鉱山の上に出し、上に入らなければ下。端とタッチバーで見切れない", () => {
    const size = { w: 232, h: 160 };
    const view = { w: 390, h: 800, bottomInset: 64 };
    expect(placePopup({ x: 200, y: 400 }, size, view)).toEqual({ left: 84, top: 210 });
    expect(placePopup({ x: 5, y: 400 }, size, view).left).toBe(8);
    expect(placePopup({ x: 385, y: 400 }, size, view).left).toBe(390 - 232 - 8);
    expect(placePopup({ x: 200, y: 60 }, size, view).top).toBe(90); // 上に入らない → 下
    expect(placePopup({ x: 200, y: 790 }, size, view).top).toBeLessThanOrEqual(800 - 64 - 160);
  });
});

import { edgeTargets, idleShips, placeOnEdge } from "./edgeMarkers";

describe("画面の端の目印・あと N 隻", () => {
  it("動き終えて行動済みの艦は、「あと N 隻」に数えない", () => {
    const s = structuredClone(game());
    const pid = queries.currentPlayerId(s);
    const ships = queries.shipsOf(s, pid);
    expect(idleShips(s, pid)).toHaveLength(ships.length);
    ships[0]!.acted = true;
    expect(idleShips(s, pid)).toHaveLength(ships.length); // 行動済みでも移動力が残っていれば動ける
    ships[0]!.moveUsed = 999;
    expect(idleShips(s, pid)).toHaveLength(ships.length - 1);
    expect(edgeTargets(s, pid)[0]).toMatchObject({ id: "hq", isHq: true });
  });

  it("見える範囲の中なら null、外なら縁の点と向き", () => {
    const v = { w: 400, h: 800, top: 100, bottom: 60 };
    expect(placeOnEdge({ x: 200, y: 400 }, v, 20)).toBeNull();
    const right = placeOnEdge({ x: 900, y: 440 }, v, 20)!;
    expect(right.x).toBeCloseTo(380);
    expect(right.angle).toBeCloseTo(0, 1);
    const top = placeOnEdge({ x: 200, y: -500 }, v, 20)!;
    expect(top.y).toBeCloseTo(120);
    expect(top.angle).toBeCloseTo(-Math.PI / 2);
    const corner = placeOnEdge({ x: 5000, y: 5000 }, v, 20)!;
    expect(corner.x).toBeLessThanOrEqual(380);
    expect(corner.y).toBeLessThanOrEqual(720);
  });
});
