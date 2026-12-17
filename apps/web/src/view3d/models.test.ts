import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SHIP_CLASSES, createGame, getShipClass } from "@kantai/core";
import type { Chest, Mine } from "@kantai/core";
import { buildEntities, buildStatics, headingFor } from "./models/entities";
import { buildFlag } from "./models/flag";
import { buildChest, buildHQ, buildMine } from "./models/props";
import { buildShip, shipDimensions } from "./models/ship";
import { buildGalleryState } from "../gallery";

function bbox(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
}
function noNaN(o: THREE.Object3D): boolean {
  let ok = true;
  o.traverse((c) => {
    const pos = (c as THREE.Mesh).geometry?.getAttribute("position");
    if (pos) for (const v of pos.array) if (!Number.isFinite(v)) ok = false;
  });
  return ok;
}

describe("艦のモデル", () => {
  const ids = Object.keys(SHIP_CLASSES);

  it("全 56 艦種が作れ、1 マスに収まり、数値が壊れていない", () => {
    expect(ids).toHaveLength(56);
    for (const id of ids) {
      for (const owner of [0, 1, 2, 3]) {
        const m = buildShip(id, owner);
        const b = bbox(m.body); // 航跡(薄い飾り)は 1 マスを少しはみ出してよい
        const s = b.getSize(new THREE.Vector3());
        expect(noNaN(m.object), id).toBe(true);
        expect(s.x, `${id} 長さ`).toBeLessThanOrEqual(1.0);
        expect(s.z, `${id} 幅`).toBeLessThanOrEqual(0.5);
        expect(s.y, `${id} 高さ`).toBeGreaterThan(0.1);
        expect(s.y, `${id} 高さ`).toBeLessThan(0.85);
        const hullLen = shipDimensions(SHIP_CLASSES[id]!).length;
        expect(s.x, `${id} 長さ`).toBeGreaterThanOrEqual(hullLen - 0.01);
        expect(s.x, `${id} 長さ`).toBeLessThan(hullLen + 0.1); // 砲身が艦首から少し出るのは許す
        m.update(1.23); // 揺れの更新で壊れない
        expect(noNaN(m.object)).toBe(true);
      }
    }
  });

  it("艦種が大きいほど長い(戦艦 > 巡洋艦 > 駆逐艦 > 哨戒艇)", () => {
    const len = (id: string) => shipDimensions(SHIP_CLASSES[id]!).length;
    expect(len("old_battleship")).toBeGreaterThan(len("cruiser"));
    expect(len("cruiser")).toBeGreaterThan(len("destroyer"));
    expect(len("destroyer")).toBeGreaterThan(len("patrol"));
    expect(len("yamato")).toBeGreaterThan(len("mikasa"));
  });

  it("大和型は他の戦艦より幅広い", () => {
    expect(shipDimensions(SHIP_CLASSES.yamato!).width).toBeGreaterThan(shipDimensions(SHIP_CLASSES.iowa!).width);
  });

  it("向きの指定で船首が正しい方向を向く", () => {
    const forward = (h: { dx: number; dz: number }) => {
      const m = buildShip("cruiser", 0, h);
      m.object.updateMatrixWorld(true);
      return new THREE.Vector3(1, 0, 0).transformDirection(m.object.matrixWorld);
    };
    const e = forward({ dx: 1, dz: 0 });
    expect([e.x, e.z]).toEqual([expect.closeTo(1), expect.closeTo(0)]);
    const s = forward({ dx: 0, dz: 1 });
    expect([s.x, s.z]).toEqual([expect.closeTo(0), expect.closeTo(1)]);
    const w = forward({ dx: -1, dz: 0 });
    expect(w.x).toBeCloseTo(-1);
  });

  it("艦の揺れは小さい(1 マスからはみ出さない)", () => {
    const m = buildShip("iowa", 1);
    for (let t = 0; t < 6; t += 0.37) {
      m.update(t);
      const b = bbox(m.body);
      expect(b.max.y).toBeLessThan(0.9);
      expect(b.min.y).toBeGreaterThan(-0.2);
    }
  });
});

describe("旗", () => {
  it("4 人のプレイヤーで旗の形が違う(○△□◇)", () => {
    const sigs = [0, 1, 2, 3].map((p) => {
      const mesh = buildFlag(p).object.children[0] as THREE.Mesh;
      const pos = mesh.geometry.getAttribute("position");
      return `${pos.count}:${Array.from(pos.array).map((v) => v.toFixed(3)).join(",")}`;
    });
    expect(new Set(sigs).size).toBe(4);
  });
});

describe("鉱山・宝箱・母港", () => {
  const mine = (kind: Mine["kind"], level: Mine["level"], owner: number | null, capture: Mine["capture"] = null): Mine => ({
    id: "m", kind, pos: { x: 3, y: 4 }, level, owner, capture,
  });
  const chest = (tier: Chest["tier"], opened: boolean): Chest => ({ id: "c", tier, pos: { x: 2, y: 2 }, opened });
  const within = (o: THREE.Object3D, half = 0.5) => {
    const b = bbox(o);
    expect(b.min.x).toBeGreaterThanOrEqual(-half);
    expect(b.max.x).toBeLessThanOrEqual(half);
    expect(b.min.z).toBeGreaterThanOrEqual(-half);
    expect(b.max.z).toBeLessThanOrEqual(half);
  };

  it("鉱山: 種類・レベル・所有・占領中のすべての組み合わせが作れる", () => {
    for (const kind of ["gold", "iron", "rich"] as const)
      for (const level of [1, 2, 3] as const)
        for (const owner of [null, 0, 3])
          for (const capture of [null, { by: 1, shipId: "s" }]) {
            const a = buildMine(mine(kind, level, owner, capture));
            expect(noNaN(a.object)).toBe(true);
            within(a.object);
            a.update(0.5);
          }
  });

  it("鉱山: レベルが上がると見た目の部品(やぐら・ランプ)が増える", () => {
    const h = (level: Mine["level"]) => bbox(buildMine(mine("gold", level, null)).object).getSize(new THREE.Vector3()).y;
    expect(h(2)).toBeGreaterThan(h(1));
  });

  it("鉱山: 占領中の旗は点滅する", () => {
    const a = buildMine(mine("iron", 1, null, { by: 2, shipId: "s" }));
    const seen = new Set<boolean>();
    for (let t = 0; t < 2; t += 0.1) {
      a.update(t);
      const flag = a.object.children[a.object.children.length - 1]!;
      seen.add(flag.visible);
    }
    expect(seen.size).toBe(2);
  });

  it("宝箱: 全ティアの未開封・開封済みが作れる。未開封の T2・T3 は光の柱が伸びる", () => {
    for (const tier of [1, 2, 3] as const)
      for (const opened of [false, true]) {
        const a = buildChest(chest(tier, opened));
        expect(noNaN(a.object)).toBe(true);
        a.update(1);
      }
    const h = (tier: Chest["tier"], opened: boolean) => bbox(buildChest(chest(tier, opened)).object).max.y;
    expect(h(3, false)).toBeGreaterThan(h(3, true) + 0.5);
    expect(h(3, false)).toBeGreaterThan(h(2, false));
  });

  it("母港: 4 人分が作れ、1 マスに収まる", () => {
    for (const owner of [0, 1, 2, 3]) {
      const a = buildHQ(owner);
      expect(noNaN(a.object)).toBe(true);
      within(a.object, 0.6);
      a.update(2);
    }
  });
});

describe("盤面全体", () => {
  it("実際のゲーム(seed 1〜5)から全エンティティを作れる", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const state = createGame({ seed, players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
      const tops = new Float32Array(state.map.size * state.map.size);
      const e = buildEntities(state, tops);
      expect(e.group.children.length).toBeGreaterThanOrEqual(4 + Object.keys(state.mines).length + Object.keys(state.chests).length);
      expect(noNaN(e.group)).toBe(true);
      e.update(3.3);
    }
  });

  it("ギャラリーの偽の盤面から全部作れる(艦 56 + 鉱山 7 + 宝箱 6 + 母港 4 + 島)", () => {
    const state = buildGalleryState();
    expect(Object.keys(state.ships)).toHaveLength(56);
    const e = buildEntities(state, new Float32Array(state.map.size * state.map.size));
    // 艦以外 + 艦の層(1 つのグループに 56 隻)
    expect(e.group.children.length).toBe(7 + 6 + 4 + 1 + 1 + 4 + 7); // + 母港と鉱山の光の柱
    const ships = e.group.children.find((c) => c.children.some((x) => x.userData.shipId))!;
    expect(ships.children).toHaveLength(56);
    expect(noNaN(e.group)).toBe(true);
  });

  it("艦の向きは最寄りの敵の母港の方向(縦横のうち遠い軸)", () => {
    const state = createGame({ seed: 1, players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
    for (const p of state.players) {
      const h = headingFor(state, p.id, p.hq.pos);
      expect(Math.abs(h.dx) + Math.abs(h.dz)).toBe(1);
      // 向きの先に、自分以外の母港が近づく
      const others = state.players.filter((q) => q.id !== p.id);
      const before = Math.min(...others.map((q) => Math.abs(q.hq.pos.x - p.hq.pos.x) + Math.abs(q.hq.pos.y - p.hq.pos.y)));
      const after = Math.min(...others.map((q) => Math.abs(q.hq.pos.x - (p.hq.pos.x + h.dx)) + Math.abs(q.hq.pos.y - (p.hq.pos.y + h.dz))));
      expect(after).toBeLessThan(before);
    }
  });
});

describe("頭上の HP の棒", () => {
  it("満タンなら出さない。減ると、背景 + 残りの長さの棒。色は残りで緑→黄→赤", async () => {
    const { buildHpBar, hpColor } = await import("./models/hpBar");
    expect(buildHpBar(20, 20, 1)).toBeNull();
    const half = buildHpBar(10, 20, 1)!;
    expect(half.children).toHaveLength(2);
    const fill = half.children[1] as THREE.Sprite;
    expect(fill.scale.x).toBeCloseTo((half.children[0] as THREE.Sprite).scale.x * 0.5 - 0.025, 2);
    expect(fill.center.x * fill.scale.x).toBeCloseTo(0.35, 5); // 左端がそろう
    expect(buildHpBar(0, 20, 1)!.children).toHaveLength(1);
    expect([hpColor(0.9), hpColor(0.5), hpColor(0.2)]).toEqual([0x4caf50, 0xfbc02d, 0xe53935]);
  });

  it("減った艦と母港にだけ棒が付く", () => {
    const state = buildGalleryState(); // ギャラリーの艦は HP 10(減っている)
    const e = buildEntities(state, new Float32Array(state.map.size * state.map.size));
    let bars = 0;
    e.group.traverse((o) => { if ((o as THREE.Sprite).isSprite && (o as THREE.Sprite).renderOrder === 20) bars++; });
    const hurtHq = state.players.filter((p) => p.hq.hp < 100).length;
    expect(bars).toBe(Object.keys(SHIP_CLASSES).length + hurtHq);
  });
});

describe("艦の層(ShipLayer: 艦の物を ID ごとに持ち続ける)", () => {
  const game = () => {
    const state = createGame({ seed: 2, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
    return { state, tops: new Float32Array(state.map.size * state.map.size).fill(0.1) };
  };
  const clone = <T,>(x: T): T => structuredClone(x);

  it("盤面の艦と同じ数を、マスの位置・高さに置く", async () => {
    const { ShipLayer } = await import("./models/shipLayer");
    const { state, tops } = game();
    const layer = new ShipLayer();
    layer.sync(state, tops);
    expect(layer.ids().sort()).toEqual(Object.keys(state.ships).sort());
    for (const s of Object.values(state.ships)) {
      const o = layer.get(s.id)!.model.object;
      expect([o.position.x, o.position.y, o.position.z]).toEqual([s.pos.x + 0.5, expect.closeTo(0.1, 5), s.pos.y + 0.5]);
    }
  });

  it("移動しても同じ物を使い回し、位置だけ変わる。沈んだ艦は消え、新しい艦は足される", async () => {
    const { ShipLayer } = await import("./models/shipLayer");
    const { state, tops } = game();
    const layer = new ShipLayer();
    layer.sync(state, tops);
    const [a, b] = Object.values(state.ships);
    const objA = layer.get(a!.id)!.model.object;
    const next = clone(state);
    next.ships[a!.id]!.pos = { x: a!.pos.x + 1, y: a!.pos.y };
    delete next.ships[b!.id];
    next.ships.s999 = { ...clone(a!), id: "s999", pos: { x: 1, y: 1 } };
    layer.sync(next, tops);
    expect(layer.get(a!.id)!.model.object).toBe(objA);
    expect(objA.position.x).toBe(a!.pos.x + 1.5);
    expect(layer.get(b!.id)).toBeUndefined();
    expect(layer.get("s999")).toBeDefined();
    expect(layer.group.children).toHaveLength(Object.keys(next.ships).length);
  });

  it("HP の棒は HP が変わったときだけ作り直す。旗艦の輪は艦の子で、外れたら消える", async () => {
    const { ShipLayer } = await import("./models/shipLayer");
    const { state, tops } = game();
    const layer = new ShipLayer();
    const s = Object.values(state.ships)[0]!;
    layer.sync(state, tops);
    expect(layer.get(s.id)!.bar).toBeNull();
    const hurt = clone(state);
    hurt.ships[s.id]!.hp = 1;
    hurt.players[s.owner]!.commander = { defId: "x", shipId: s.id, injuredTurns: 0, cooldown: 0, kills: 0 };
    layer.sync(hurt, tops);
    const e = layer.get(s.id)!;
    const bar = e.bar;
    expect(bar).not.toBeNull();
    expect(e.ring?.parent).toBe(e.model.object);
    layer.sync(hurt, tops);
    expect(layer.get(s.id)!.bar).toBe(bar); // 変わっていなければそのまま
    const off = clone(hurt);
    off.players[s.owner]!.commander = null;
    layer.sync(off, tops);
    expect(layer.get(s.id)!.ring).toBeNull();
  });

  it("向き: 覚えた向きがあればそれ、なければ最寄りの敵の母港の方向。沈んだ艦の向きは忘れる", async () => {
    const { ShipLayer } = await import("./models/shipLayer");
    const { state, tops } = game();
    const layer = new ShipLayer();
    layer.sync(state, tops);
    const s = Object.values(state.ships)[0]!;
    const h = headingFor(state, s.owner, s.pos);
    expect(layer.yawOf(s.id)).toBeCloseTo(Math.atan2(-h.dz, h.dx));
    layer.setYaw(s.id, 1.234);
    const moved = clone(state);
    moved.ships[s.id]!.pos = { x: s.pos.x, y: s.pos.y + 1 };
    layer.sync(moved, tops);
    expect(layer.yawOf(s.id)).toBeCloseTo(1.234);
    const gone = clone(moved);
    delete gone.ships[s.id];
    layer.sync(gone, tops);
    layer.sync(moved, tops); // 同じ ID が戻ってきても(起きないが)向きは最初から
    const h2 = headingFor(moved, s.owner, moved.ships[s.id]!.pos);
    expect(layer.yawOf(s.id)).toBeCloseTo(Math.atan2(-h2.dz, h2.dx), 5);
  });

  it("clear で全部消える", async () => {
    const { ShipLayer } = await import("./models/shipLayer");
    const { state, tops } = game();
    const layer = new ShipLayer();
    layer.sync(state, tops);
    layer.clear();
    expect(layer.group.children).toHaveLength(0);
    expect(layer.ids()).toEqual([]);
  });
  describe("水の表現(傾き・船首の波・航跡リボン)", () => {
    it("左回りでは右舷が下がる向きに傾き(最大 7°)、加速で船首が上がる(最大 1.5°)。止まると戻る", () => {
      const m = buildShip("destroyer", 0);
      m.update(0);
      m.setDynamics({ lateral: 1, accel: 1, speed: 8 });
      for (let t = 0.1; t < 3; t += 0.1) m.update(t);
      expect(m.body.rotation.x).toBeGreaterThan((7 * Math.PI) / 180 - 0.03);
      expect(m.body.rotation.x).toBeLessThan((7 * Math.PI) / 180 + 0.03);
      expect(m.body.rotation.z).toBeGreaterThan((1.5 * Math.PI) / 180 - 0.025);
      m.setDynamics({ lateral: 0, accel: 0, speed: 0 });
      for (let t = 3; t < 8; t += 0.1) m.update(t);
      expect(Math.abs(m.body.rotation.x)).toBeLessThan(0.03);
    });

    it("傾きは時間をかけて追う(1 フレームでは目標まで届かない)", () => {
      const m = buildShip("destroyer", 0);
      m.update(0);
      m.setDynamics({ lateral: 1, accel: 0, speed: 0 });
      m.update(1 / 60);
      expect(m.body.rotation.x).toBeLessThan((3 * Math.PI) / 180);
    });

    it("船首の波は動いている間だけ見える", () => {
      const m = buildShip("cruiser", 0);
      const wave = m.object.children.find((c) => (c as THREE.Mesh).renderOrder === 2 && (c as THREE.Mesh).position.x > 0.2)!;
      m.update(0);
      expect(wave.visible).toBe(false);
      m.setDynamics({ lateral: 0, accel: 0, speed: 8 });
      for (let t = 0.1; t < 2; t += 0.1) m.update(t);
      expect(wave.visible).toBe(true);
      m.setDynamics({ lateral: 0, accel: 0, speed: 0 });
      for (let t = 2; t < 6; t += 0.1) m.update(t);
      expect(wave.visible).toBe(false);
    });

    it("航跡リボン: 点は 32 まで、1.2 秒で消え、空になると update が true を返す", async () => {
      const { WakeRibbon } = await import("./models/wake");
      const w = new WakeRibbon(0.2);
      for (let i = 0; i < 50; i++) w.add(i * 0.1, 0, 0, 1, i * 0.04, 0.01);
      expect(w.length).toBe(32);
      expect(w.update(1.96)).toBe(false);
      expect(w.mesh.geometry.drawRange.count).toBe((w.length - 1) * 6);
      expect(w.length).toBeGreaterThan(20);
      const pos = w.mesh.geometry.getAttribute("position").array;
      expect([...pos].every(Number.isFinite)).toBe(true);
      expect(w.update(1.96 + 1.2)).toBe(true);
      w.dispose();
    });

    it("艦を動かすと航跡ができ、止まって 1.2 秒たつと消える", async () => {
      const { ShipLayer } = await import("./models/shipLayer");
      const { planTrajectory } = await import("./motion/trajectory");
      const { motionFor } = await import("./motion/params");
      const { state, tops } = game();
      const layer = new ShipLayer();
      layer.sync(state, tops);
      const s = Object.values(state.ships)[0]!;
      const pts = [0, 1, 2, 3].map((i) => ({ x: s.pos.x + i + 0.5, z: s.pos.y + 0.5 }));
      const tr = planTrajectory(pts, 0, motionFor(getShipClass(s.classId)!));
      const before = layer.group.children.length;
      const p = layer.startMove(s.id, tr);
      for (let t = 0; t < tr.duration; t += 1 / 30) layer.update(t);
      expect(layer.group.children.length).toBe(before + 1); // 航跡の帯が足される
      layer.update(tr.duration + 0.01);
      await p;
      layer.update(tr.duration + 0.5);
      expect(layer.group.children.length).toBe(before + 1); // まだ残っている
      layer.update(tr.duration + 3);
      expect(layer.group.children.length).toBe(before);
    });
  });

  describe("移動のアニメーション(startMove)", () => {
    /** 艦 s を東へ 3 マス動かした盤面と、その軌跡 */
    const setup = async () => {
      const { ShipLayer } = await import("./models/shipLayer");
      const { planTrajectory } = await import("./motion/trajectory");
      const { motionFor } = await import("./motion/params");
      const { state, tops } = game();
      const layer = new ShipLayer();
      layer.sync(state, tops);
      const s = Object.values(state.ships)[0]!;
      const to = { x: s.pos.x + 3, y: s.pos.y };
      const moved = clone(state);
      moved.ships[s.id]!.pos = to;
      const pts = [s.pos, { x: s.pos.x + 1, y: s.pos.y }, { x: s.pos.x + 2, y: s.pos.y }, to].map((c) => ({ x: c.x + 0.5, z: c.y + 0.5 }));
      const tr = planTrajectory(pts, 0, motionFor(getShipClass(s.classId)!));
      return { layer, state, moved, tops, s, to, tr };
    };

    it("元の位置から動き出し、途中は経路の上、終わるとマスの中心で止まって向きを覚える", async () => {
      const { layer, moved, tops, s, to, tr } = await setup();
      layer.sync(moved, tops, new Set([s.id])); // 盤面は先に行き先へ(ルールは即座)
      let done = false;
      const p = layer.startMove(s.id, tr).then(() => (done = true));
      const o = layer.get(s.id)!.model.object;
      expect(o.position.x).toBeCloseTo(s.pos.x + 0.5, 5); // 表示はまだ元の位置
      expect(layer.isMoving(s.id)).toBe(true);
      layer.update(10); // 最初の update が動き出しの時刻
      layer.sync(moved, tops); // 動いている間の sync は位置を上書きしない
      layer.update(10 + tr.duration / 2);
      expect(o.position.x).toBeGreaterThan(s.pos.x + 0.6);
      expect(o.position.x).toBeLessThan(to.x + 0.4);
      expect(o.position.z).toBeCloseTo(s.pos.y + 0.5, 1);
      expect(o.position.y).toBeCloseTo(0.1, 5);
      layer.update(10 + tr.duration + 0.01);
      await p;
      expect(done).toBe(true);
      expect(layer.isMoving(s.id)).toBe(false);
      expect([o.position.x, o.position.z]).toEqual([to.x + 0.5, to.y + 0.5]);
      expect(o.rotation.y).toBeCloseTo(tr.poses[tr.poses.length - 1]!.yaw, 5);
      layer.sync(moved, tops);
      expect(o.rotation.y).toBeCloseTo(tr.poses[tr.poses.length - 1]!.yaw, 5); // 以後も覚えた向き
    });

    it("速さの倍率で早く終わる。finishAll で打ち切ると終点に置いて解決する", async () => {
      const { layer, moved, tops, s, to, tr } = await setup();
      layer.sync(moved, tops, new Set([s.id]));
      const p = layer.startMove(s.id, tr, 2);
      layer.update(0);
      layer.update(tr.duration / 2 + 0.01);
      await p;
      const q = layer.startMove(s.id, tr);
      layer.update(5);
      layer.finishAll();
      await q;
      expect(layer.get(s.id)!.model.object.position.x).toBe(to.x + 0.5);
    });

    it("盤面から消えた艦(霧に入った・機雷で沈んだ)は、動き終わるまで残してから消す", async () => {
      const { layer, state, tops, s, tr } = await setup();
      const gone = clone(state);
      delete gone.ships[s.id];
      layer.sync(gone, tops, new Set([s.id]));
      expect(layer.get(s.id)).toBeDefined();
      const p = layer.startMove(s.id, tr, 1, true);
      layer.update(0);
      layer.sync(gone, tops); // 動いている間は残る
      expect(layer.get(s.id)).toBeDefined();
      layer.update(tr.duration + 0.01);
      await p;
      expect(layer.get(s.id)).toBeUndefined();
      expect(layer.group.children).toHaveLength(Object.keys(gone.ships).length);
    });

    it("速さ 0(アニメーションなし)はすぐ終点に置く", async () => {
      const { layer, moved, tops, s, to, tr } = await setup();
      layer.sync(moved, tops, new Set([s.id]));
      await layer.startMove(s.id, tr, 0);
      expect(layer.isMoving(s.id)).toBe(false);
      expect(layer.get(s.id)!.model.object.position.x).toBe(to.x + 0.5);
    });
  });
});

describe("陥落した母港", () => {
  const hqKids = (g: THREE.Object3D) => g.children.length;
  it("脱落した母港は廃墟(光の柱・HP の棒なし)。演出中(hqIntact)は元の姿で、ruinHq で廃墟に差し替わる", () => {
    const state = createGame({ seed: 2, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
    const tops = new Float32Array(state.map.size * state.map.size);
    const alive = buildStatics(state, tops);
    state.players[1]!.alive = false;
    const ruined = buildStatics(state, tops);
    expect(hqKids(ruined.group)).toBeLessThan(hqKids(alive.group)); // 母港 + 光の柱 → 廃墟だけ
    const intact = buildStatics(state, tops, [], new Map(), new Map(), new Set([1]));
    expect(hqKids(intact.group)).toBe(hqKids(alive.group));
    expect(intact.hqObject?.(1)).not.toBeNull();
    intact.ruinHq?.(1);
    expect(intact.hqObject?.(1)).toBeNull();
    expect(hqKids(intact.group)).toBe(hqKids(ruined.group));
  });
});
