import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SHIP_CLASSES, createGame } from "@kantai/core";
import type { Chest, Mine } from "@kantai/core";
import { buildEntities, headingFor } from "./models/entities";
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

  it("全 16 艦種が作れ、1 マスに収まり、数値が壊れていない", () => {
    expect(ids).toHaveLength(16);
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

  it("ギャラリーの偽の盤面から全部作れる(艦 16 + 鉱山 7 + 宝箱 6 + 母港 4 + 島)", () => {
    const state = buildGalleryState();
    expect(Object.keys(state.ships)).toHaveLength(16);
    const e = buildEntities(state, new Float32Array(state.map.size * state.map.size));
    expect(e.group.children.length).toBe(16 + 7 + 6 + 4 + 1);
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
    expect(bars).toBe(16 + hurtHq);
  });
});
