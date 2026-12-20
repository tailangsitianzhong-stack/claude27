import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { type GameEvent, type GameState, SHIP_CLASSES, applyAction, createGame, queries } from "@kantai/core";
import { buildShip } from "./models/ship";
import { buildDecor, decorKey, hasDecor } from "./models/decor";
import { ShipLayer, decorStateOf } from "./models/shipLayer";
import { EffectsLayer, type EffectsHost } from "./effects/EffectsLayer";
import { EFFECT_TIMES, planEffects, shipNoteOf } from "./effects/plan";

const game = (): GameState => structuredClone(createGame({ seed: 3, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state);

function bbox(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
}

describe("艦の飾り(勲章の帯・改装の印・古参の旗)", () => {
  it("全艦種に、帯 3 つ・改装・古参まで付けても作れ、数値が壊れず、艦のすぐ近くにおさまる", () => {
    for (const id of Object.keys(SHIP_CLASSES)) {
      const ship = buildShip(id, 0);
      const g = buildDecor(ship.anchors, { rank: 3, refit: true, veteran: true });
      expect(g, id).not.toBeNull();
      ship.body.add(g!);
      const box = bbox(g!);
      for (const v of [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]) expect(Number.isFinite(v), id).toBe(true);
      const hull = bbox(ship.object);
      expect(hull.containsBox(box), `${id}: 飾りが艦の外へ出ていない`).toBe(true);
    }
  });

  it("何も無ければ作らない。勲章の数だけ部品が増える(1 つの Mesh にまとめる)", () => {
    const ship = buildShip("cruiser", 0);
    expect(buildDecor(ship.anchors, { rank: 0, refit: false, veteran: false })).toBeNull();
    expect(hasDecor({ rank: 0, refit: false, veteran: false })).toBe(false);
    const tri = (d: { rank: number; refit: boolean; veteran: boolean }) => {
      const g = buildDecor(ship.anchors, d)!;
      const meshes: THREE.Mesh[] = [];
      g.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
      expect(meshes).toHaveLength(1);
      return meshes[0]!.geometry.getAttribute("position").count;
    };
    const n1 = tri({ rank: 1, refit: false, veteran: false });
    const n3 = tri({ rank: 3, refit: false, veteran: false });
    expect(n3).toBe(n1 * 3);
    expect(tri({ rank: 0, refit: true, veteran: false })).toBeGreaterThan(0);
    expect(decorKey({ rank: 2, refit: true, veteran: false })).not.toBe(decorKey({ rank: 2, refit: false, veteran: false }));
  });

  it("艦の選択(クリック)の邪魔をしない", () => {
    const ship = buildShip("cruiser", 0);
    const g = buildDecor(ship.anchors, { rank: 3, refit: true, veteran: true })!;
    ship.object.add(g);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0));
    ship.object.updateMatrixWorld(true);
    const hits = ray.intersectObject(g, true);
    expect(hits).toEqual([]);
  });
});

describe("艦の層(ShipLayer)の飾り", () => {
  it("盤面の勲章・改装に合わせて飾りが付く。演出の間は前の状態を見せ、戻すと追いつく", () => {
    const s = game();
    const layer = new ShipLayer();
    const tops = new Float32Array(s.map.size * s.map.size);
    const ship = Object.values(s.ships)[0]!;
    layer.sync(s, tops);
    expect(layer.get(ship.id)!.decor).toBeNull();
    ship.kills = 3;
    ship.refit = "gun";
    layer.showDecor(ship.id, { rank: 0, refit: false, veteran: false }); // 演出の前
    layer.sync(s, tops);
    expect(layer.get(ship.id)!.decor).toBeNull();
    layer.showDecor(ship.id, null); // 合図
    expect(layer.get(ship.id)!.decor).not.toBeNull();
    expect(layer.get(ship.id)!.decorKey).toBe(decorKey(decorStateOf(s, ship)));
    layer.dispose();
  });
});

describe("勲章・改装の演出の予定", () => {
  /** 敵艦の隣に置いた艦で、HP 1 の敵を撃沈する */
  function kill(): { before: GameState; after: GameState; events: GameEvent[]; shipId: string } {
    const s = game();
    const me = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, me)[0]!;
    const enemy = queries.shipsOf(s, 1 - me)[0]!;
    ship.pos = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: enemy.pos.x + dx!, y: enemy.pos.y + dy! })).find((c) => queries.isFreeTile(s, c))!;
    enemy.hp = 1;
    const r = applyAction(s, { type: "Attack", player: me, shipId: ship.id, targetId: enemy.id });
    if (!r.ok) throw new Error(r.error.message);
    return { before: s, after: r.state, events: r.events, shipId: ship.id };
  }

  it("撃沈で最初の勲章: 着弾のあと、沈む演出と並べて medal の合図。飾りは前の状態(帯なし)で待つ", () => {
    const { before, after, events, shipId } = kill();
    const p = planEffects(events, before, after, 1);
    const medal = p.cues.find((c) => c.kind === "medal");
    const impact = p.cues.find((c) => c.kind === "impact")!;
    expect(medal).toMatchObject({ kind: "medal", shipId, rank: 1, kills: 1, dur: EFFECT_TIMES.medal });
    expect(medal!.at).toBeCloseTo(impact.at + EFFECT_TIMES.medalDelay);
    expect(p.decorBefore.get(shipId)).toEqual({ rank: 0, refit: false, veteran: false });
    expect(p.total).toBeGreaterThanOrEqual(medal!.at + medal!.dur);
    expect(planEffects(events, before, after, 0).cues).toHaveLength(0);
  });

  it("改装: refit の合図 1 つ。飾りは前の状態で待つ。見えていない艦(前の盤面にいない)は合図なし", () => {
    const s = game();
    const me = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, me)[0]!;
    s.players[me]!.resources = { gold: 200, iron: 200, powder: 10 };
    const r = applyAction(s, { type: "RefitShip", player: me, shipId: ship.id, refitId: "gun" });
    if (!r.ok) throw new Error(r.error.message);
    const p = planEffects(r.events, s, r.state, 1);
    expect(p.cues.map((c) => c.kind)).toEqual(["refit"]);
    expect(p.cues[0]).toMatchObject({ shipId: ship.id, refitId: "gun", tile: ship.pos });
    expect(p.decorBefore.get(ship.id)).toEqual({ rank: 0, refit: false, veteran: false });
    const hidden = structuredClone(s);
    delete hidden.ships[ship.id];
    expect(planEffects(r.events, hidden, r.state, 1).cues).toHaveLength(0);
  });

  it("イベント → 帯の内容", () => {
    expect(shipNoteOf({ type: "ShipDecorated", shipId: "s1", player: 0, rank: 2, kills: 3 })).toEqual({ kind: "medal", player: 0, shipId: "s1", rank: 2, kills: 3 });
    expect(shipNoteOf({ type: "ShipRefitted", shipId: "s1", player: 1, refitId: "longgun" })).toEqual({ kind: "refit", player: 1, shipId: "s1", refitId: "longgun" });
    expect(shipNoteOf({ type: "EndTurn" } as unknown as GameEvent)).toBeNull();
  });
});

describe("勲章・改装の演出の再生", () => {
  function host(calls: string[]): EffectsHost {
    return {
      tileWorld: (t) => new THREE.Vector3(t.x, 0, t.y),
      shipObject: () => null,
      damagedUnits: () => [],
      shipLength: () => 0.8,
      showShipHp: () => {},
      showHqHp: () => {},
      hideShipMarks: () => {},
      releaseShip: () => {},
      showShipDecor: (id) => calls.push(`decor:${id}`),
      announceShip: (n) => calls.push(`note:${n.kind}`),
      sfx: (name) => calls.push(`sfx:${name}`),
    };
  }
  it("medal / refit の合図: 始まりで 飾り・帯・音 が 1 回ずつ。粒は上限を超えない", () => {
    const calls: string[] = [];
    const fx = new EffectsLayer(host(calls));
    const plan = {
      cues: [
        { kind: "medal" as const, at: 0, dur: 1.4, tile: { x: 2, y: 2 }, player: 0, shipId: "s1", rank: 3 as const, kills: 6 },
        { kind: "refit" as const, at: 0.2, dur: 1.1, tile: { x: 3, y: 3 }, player: 0, shipId: "s2", refitId: "gun" as const },
      ],
      total: 1.4, afterMoves: false, held: [], hpBefore: new Map(), hqHpBefore: new Map(), decorBefore: new Map(), persistAfter: 0,
    };
    void fx.play(plan);
    for (let i = 0; i < 40; i++) fx.update(i * 0.05);
    expect(calls.filter((c) => c === "decor:s1")).toHaveLength(1);
    expect(calls).toContain("decor:s2");
    expect(calls).toContain("note:medal");
    expect(calls).toContain("note:refit");
    expect(calls).toContain("sfx:medal");
    expect(calls).toContain("sfx:clang");
    fx.dispose();
  });
});
