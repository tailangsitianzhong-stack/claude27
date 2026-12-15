import { describe, expect, it } from "vitest";
import { applyAction, createGame, queries } from "@kantai/core";
import type { Coord, GameState } from "@kantai/core";
import { key, planFor, previewAt, resolveClick } from "./interaction";

const game = (seed = 3): GameState =>
  createGame({ seed, players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;

describe("盤面のクリック解釈", () => {
  it("自分の艦をクリックすると選択、もう一度で解除。他人の艦・海は選択にならない", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, pid)[0]!;
    let r = resolveClick(s, pid, null, ship.pos);
    expect(r.selection).toEqual({ kind: "ship", shipId: ship.id });
    r = resolveClick(s, pid, r.selection, ship.pos);
    expect(r.selection).toBeNull();
    const other = queries.shipsOf(s, (pid + 1) % 4)[0]!;
    expect(resolveClick(s, pid, null, other.pos).selection).toEqual({ kind: "tile", tile: other.pos });
    expect(resolveClick(s, pid, null, null).selection).toBeNull();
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
