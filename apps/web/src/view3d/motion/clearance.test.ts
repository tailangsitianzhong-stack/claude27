import { describe, expect, it } from "vitest";
import { SHIP_CLASSES, type ShipClassDef } from "@kantai/core";
import { shipDimensions } from "../models/ship";
import { tileToWorld } from "../coords";
import { ENDPOINT_EXEMPT, footprint, hullClear } from "./clearance";
import { motionFor } from "./params";
import { type Pt, planTrajectory, yawOf } from "./trajectory";

const N = 14;
/** 乱数(再現できる) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const world = (blocked: Set<string>) => (x: number, z: number) => {
  const tx = Math.floor(x), ty = Math.floor(z);
  return tx >= 0 && ty >= 0 && tx < N && ty < N && !blocked.has(`${tx},${ty}`);
};
const dims = (def: ShipClassDef) => shipDimensions(def);

describe("船体の足跡で島を避ける", () => {
  it("足跡: 船首・船尾・両舷の点。長さ・幅に余裕を足す", () => {
    const f = footprint(1, 0.3);
    expect(f.length).toBe(8);
    expect(Math.max(...f.map(([a]) => a))).toBeGreaterThan(0.5);
    expect(Math.max(...f.map(([, b]) => b))).toBeGreaterThan(0.15);
  });

  it("中心が通れる場所でも、船体が島のマスに入るなら断る。始点・終点のそばは断らない", () => {
    const blocked = new Set(["5,5"]);
    const clear = hullClear({ pointClear: world(blocked), length: 1, width: 0.3, start: { x: 0.5, z: 0.5 }, end: { x: 9.5, z: 9.5 } });
    // マス (4,5) の右のへり(x = 4.95)で東を向く: 船首が x = 5.5 の島に入る
    expect(clear(4.95, 5.5, 0)).toBe(false);
    // 島から離れていればよい
    expect(clear(2.5, 2.5, 0)).toBe(true);
    // 島そのものの中は、始点のそばでも断る
    const near = hullClear({ pointClear: world(blocked), length: 1, width: 0.3, start: { x: 5.5, z: 5.5 }, end: { x: 9.5, z: 9.5 } });
    expect(near(5.5, 5.5, 0)).toBe(false);
    // 始点のそば(0.35 未満)は、向きが島を向いていても免除
    const start = hullClear({ pointClear: world(blocked), length: 1, width: 0.3, start: { x: 4.5, z: 5.5 }, end: { x: 0.5, z: 0.5 } });
    expect(Math.hypot(4.7 - 4.5, 0) < ENDPOINT_EXEMPT).toBe(true);
    expect(start(4.7, 5.5, 0)).toBe(true);
  });

  /** 島を乱数で(14×14 に 8 個。島が密なほど経路どおりへの切り替えは増える)置いた盤で、乱数の経路(経路のマスは海)を、全艦種で計画する */
  it("乱数の島と経路 1500 本: 旋回の軌跡の姿勢は、始点・終点のそば以外で、足跡が島に入らない", () => {
    const r = rng(7);
    const defs = Object.values(SHIP_CLASSES);
    let fallback = 0, shrunk = 0, planned = 0;
    for (let n = 0; n < 1500; n++) {
      const blocked = new Set<string>();
      for (let i = 0; i < 8; i++) blocked.add(`${Math.floor(r() * N)},${Math.floor(r() * N)}`);
      // 4 方向へ歩く経路(島を踏まない)
      let x = 1 + Math.floor(r() * (N - 2)), y = 1 + Math.floor(r() * (N - 2));
      blocked.delete(`${x},${y}`);
      const path: [number, number][] = [[x, y]];
      let dir = Math.floor(r() * 4);
      const steps = 1 + Math.floor(r() * 7);
      for (let k = 0; k < steps; k++) {
        if (r() < 0.3) dir = Math.floor(r() * 4);
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][dir]!;
        const nx = x + dx!, ny = y + dy!;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N || blocked.has(`${nx},${ny}`)) break;
        x = nx; y = ny;
        path.push([x, y]);
      }
      if (path.length < 2) continue;
      const def = defs[Math.floor(r() * defs.length)]!;
      const { length, width } = dims(def);
      const pts: Pt[] = path.map(([a, b]) => tileToWorld({ x: a, y: b }));
      const startYaw = (Math.floor(r() * 4) * Math.PI) / 2;
      const clear = hullClear({ pointClear: world(blocked), length, width, start: pts[0]!, end: pts[pts.length - 1]!, startYaw, tileKey: (a, b) => `${Math.floor(a)},${Math.floor(b)}` });
      const m = motionFor(def);
      const tr = planTrajectory(pts, startYaw, m, clear);
      planned++;
      if (tr.mode === "fallback") fallback++;
      else {
        if (tr.turnRadius < m.turnRadius - 1e-9) shrunk++;
        for (const q of tr.poses) expect(clear(q.x, q.z, q.yaw)).toBe(true);
      }
    }
    // 経路どおりへ切り替わる割合が多すぎない(多いと大回りの見た目が消える)
    expect(fallback / planned).toBeLessThan(0.1);
    console.log(`planned ${planned}, fallback ${fallback}, shrunk ${shrunk}`);
  });

  it("島の隣のマスでの 180° 旋回(画像の状況): 島の隣へ後ろ向きに 2 マス。足跡は島に入らない", () => {
    // 北向き(yaw = π/2)の戦艦が、2 マス南へ。西の隣のマス列は島
    const blocked = new Set(["3,4", "3,5", "3,6", "3,7"]);
    const def = SHIP_CLASSES.yamato!;
    const { length, width } = dims(def);
    const pts = [4, 5, 6].map((y) => tileToWorld({ x: 4, y }));
    const clear = hullClear({ pointClear: world(blocked), length, width, start: pts[0]!, end: pts[2]! });
    const tr = planTrajectory(pts, yawOf(0, -1), motionFor(def), clear);
    for (const q of tr.poses) expect(clear(q.x, q.z, q.yaw)).toBe(true);
    expect(tr.mode).not.toBe("still");
  });
});
