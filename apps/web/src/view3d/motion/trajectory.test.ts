import { describe, expect, it } from "vitest";
import { SHIP_CLASSES } from "@kantai/core";
import { MAX_MOVE_SECONDS, motionFor, shipLength } from "./params";
import { type Pt, type ShipMotion, type Trajectory, planTrajectory, sampleAt, wrapAngle } from "./trajectory";
import { tileToWorld } from "../coords";

// 戦艦(大和: 長さ 0.95)と哨戒艇
const BB = motionFor(SHIP_CLASSES.yamato!);
const PT = motionFor(SHIP_CLASSES.patrol!);
/** 四角マスの経路(マスの座標 → 中心のワールド座標) */
const tiles = (pts: [number, number][]): Pt[] => pts.map(([x, y]) => tileToWorld({ x, y }));
const straight = (n: number): Pt[] => tiles(Array.from({ length: n + 1 }, (_, i) => [i, 0] as [number, number]));

/** 台形(または三角)の速さの形で、距離 D を止まった状態から止まるまで進む時間 */
function idealTime(m: ShipMotion, D: number): number {
  const da = (m.maxSpeed * m.maxSpeed) / (2 * m.accel);
  const dd = (m.maxSpeed * m.maxSpeed) / (2 * m.decel);
  if (da + dd <= D) return m.maxSpeed / m.accel + m.maxSpeed / m.decel + (D - da - dd) / m.maxSpeed;
  const vp = Math.sqrt((2 * D * m.accel * m.decel) / (m.accel + m.decel));
  return vp / m.accel + vp / m.decel;
}
/** 旋回率が「速さ / 旋回半径」を超えていないか(最大の比) */
function maxTurnRatio(tr: Trajectory): number {
  let r = 0;
  for (const p of tr.poses) if (p.speed > 0.05) r = Math.max(r, Math.abs(p.turnRate) / (p.speed / tr.turnRadius));
  return r;
}
/** 1 刻みの向きの変化の最大 */
const maxYawStep = (tr: Trajectory) => Math.max(...tr.poses.slice(1).map((p, i) => Math.abs(p.yaw - tr.poses[i]!.yaw)));
const closest = (tr: Trajectory, w: Pt) => Math.min(...tr.poses.map((p) => Math.hypot(p.x - w.x, p.z - w.z)));
const end = (tr: Trajectory) => tr.poses[tr.poses.length - 1]!;

describe("艦の動きの数値", () => {
  it("旋回半径は艦の長さ、最高速と加速は艦種ごと。8 マスの直進はおよそ 1.5〜1.9 秒", () => {
    for (const id of ["patrol", "destroyer", "cruiser", "old_battleship", "yamato"]) {
      const def = SHIP_CLASSES[id]!;
      const m = motionFor(def);
      expect(m.turnRadius).toBeCloseTo(shipLength(def));
      expect(m.minTurnRadius).toBeCloseTo(shipLength(def) * 0.55);
      const t = idealTime(m, 8);
      expect(t).toBeGreaterThan(1.4);
      expect(t).toBeLessThan(MAX_MOVE_SECONDS);
    }
  });
});

describe("planTrajectory", () => {
  it("1. 直進: 終点に止まり、向きは進行方向、時間は台形の速さの形どおり(±8%: 刻みの誤差)", () => {
    for (const m of [BB, PT]) {
      const pts = straight(4);
      const tr = planTrajectory(pts, 0, m);
      expect(tr.mode).toBe("pursuit");
      expect(end(tr)).toMatchObject({ x: pts[4]!.x, z: pts[4]!.z, speed: 0 });
      expect(wrapAngle(end(tr).yaw)).toBeCloseTo(0, 6);
      expect(Math.abs(tr.duration / idealTime(m, 4) - 1)).toBeLessThan(0.08);
      expect(tr.poses[0]).toMatchObject({ t: 0, speed: 0 });
    }
  });

  it("2. 直角・階段状(斜め): 旋回率は速さ / 旋回半径を超えず、経由点から旋回半径以内を通る", () => {
    const paths = [
      tiles([[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [2, 3]]),
      tiles([[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3]]),
      tiles([[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0]]), // コの字
    ];
    for (const m of [BB, PT]) {
      for (const pts of paths) {
        const tr = planTrajectory(pts, wrapAngle(Math.atan2(-(pts[1]!.z - pts[0]!.z), pts[1]!.x - pts[0]!.x)), m);
        expect(tr.mode).toBe("pursuit");
        expect(maxTurnRatio(tr)).toBeLessThanOrEqual(1 + 1e-9);
        for (const w of pts) expect(closest(tr, w)).toBeLessThanOrEqual(m.turnRadius);
        expect(end(tr)).toMatchObject({ x: pts[pts.length - 1]!.x, z: pts[pts.length - 1]!.z });
      }
    }
  });

  it("3. U ターン: その場では回らず、幅 2R 前後に膨らんで戻り、終点に着く", () => {
    for (const m of [BB, PT]) {
      const pts = tiles([[0, 0], [-1, 0], [-2, 0], [-3, 0], [-4, 0]]);
      const tr = planTrajectory(pts, 0, m); // 前(+x)を向いたまま、後ろ(-x)へ
      expect(tr.poses[0]!.yaw).toBe(0);
      expect(maxTurnRatio(tr)).toBeLessThanOrEqual(1 + 1e-9);
      expect(maxYawStep(tr)).toBeLessThan(0.25); // 向きが飛ばない
      // 最初は前へ出る(その場で回っていない)
      expect(Math.max(...tr.poses.map((p) => p.x))).toBeGreaterThan(pts[0]!.x + 0.5 * tr.turnRadius);
      const width = Math.max(...tr.poses.map((p) => Math.abs(p.z - pts[0]!.z)));
      expect(width).toBeGreaterThan(1.2 * tr.turnRadius);
      expect(width).toBeLessThan(2.4 * tr.turnRadius);
      expect(end(tr)).toMatchObject({ x: pts[4]!.x, z: pts[4]!.z, speed: 0 });
      expect(Math.abs(wrapAngle(end(tr).yaw))).toBeGreaterThan(Math.PI / 2); // 後ろ向きに進んで着いた
    }
  });

  it("4. 六角マス: 6 方向に回しても同じ軌跡(回転対称)。六角の経路でも終点に着く", () => {
    const hex = (pts: [number, number][]) => pts.map(([x, y]) => tileToWorld({ x, y }, { grid: "hex" }));
    const base = hex([[5, 5], [6, 5], [7, 5], [7, 6], [7, 7], [6, 8]]);
    const c = base[0]!;
    const rot = (p: Pt, a: number): Pt => {
      const dx = p.x - c.x, dz = p.z - c.z;
      // yaw の規約(前方 = (cos, -sin))で +a 回すのは、(x, z) を -a 回すのと同じ
      return { x: c.x + dx * Math.cos(a) + dz * Math.sin(a), z: c.z - dx * Math.sin(a) + dz * Math.cos(a) };
    };
    const ref = planTrajectory(base, 0.3, BB);
    expect(ref.mode).toBe("pursuit");
    expect(end(ref)).toMatchObject({ x: base[5]!.x, z: base[5]!.z });
    for (let k = 1; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const tr = planTrajectory(base.map((p) => rot(p, a)), 0.3 + a, BB);
      expect(tr.poses.length).toBe(ref.poses.length);
      tr.poses.forEach((p, i) => {
        const q = rot(ref.poses[i]!, a);
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1e-6);
        expect(p.yaw - ref.poses[i]!.yaw).toBeCloseTo(a, 6);
      });
    }
  });

  it("5. 食い込み検査: 弧が島に入るなら旋回半径を縮め、下限でも入るなら経路どおりに進む", () => {
    // U ターン(前を向いたまま後ろへ): 弧が経路の外のマスへ膨らむ
    const pts = tiles([[0, 0], [-1, 0], [-2, 0], [-3, 0], [-4, 0], [-5, 0]]);
    const free = planTrajectory(pts, 0, BB);
    // 経路のマス以外で、軌跡が通ったマスを島にする
    const onPath = new Set(pts.map((p) => `${Math.floor(p.x)},${Math.floor(p.z)}`));
    const cut = free.poses.map((p) => `${Math.floor(p.x)},${Math.floor(p.z)}`).find((k) => !onPath.has(k));
    expect(cut).toBeDefined();
    const isClear = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}` !== cut;
    const tr = planTrajectory(pts, 0, BB, isClear);
    expect(tr.turnRadius).toBeLessThan(free.turnRadius);
    expect(tr.poses.every((p) => isClear(p.x, p.z))).toBe(true);
    expect(end(tr)).toMatchObject({ x: pts[5]!.x, z: pts[5]!.z });

    // 経路の線の上しか通れない → どの半径でも無理 → 経路どおり(その場で向き直ってから進む)
    const lpts = tiles([[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [2, 3]]);
    const onLine = (x: number, z: number) => lpts.slice(1).some((b, i) => {
      const a = lpts[i]!;
      const len2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
      const u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len2));
      return Math.hypot(x - (a.x + (b.x - a.x) * u), z - (a.z + (b.z - a.z) * u)) < 1e-6;
    });
    const fb = planTrajectory(lpts, Math.PI, BB, onLine); // 後ろ向きから
    expect(fb.mode).toBe("fallback");
    expect(fb.turnRadius).toBeCloseTo(BB.minTurnRadius!);
    expect(fb.poses.every((p) => onLine(p.x, p.z))).toBe(true);
    expect(maxYawStep(fb)).toBeLessThan(0.25);
    expect(end(fb)).toMatchObject({ x: lpts[5]!.x, z: lpts[5]!.z, speed: 0 });
  });

  it("6. 長い経路は 2.0 秒に収める(全体を速める。旋回の制約はそのまま)", () => {
    const pts = tiles([[0, 0], [-1, 0], [-2, 0], [-3, 0], [-3, 1], [-3, 2], [-2, 2], [-1, 2], [0, 2]]);
    const tr = planTrajectory(pts, 0, BB);
    expect(tr.speedUp).toBeGreaterThan(1);
    expect(tr.duration).toBeCloseTo(MAX_MOVE_SECONDS, 9);
    expect(maxTurnRatio(tr)).toBeLessThanOrEqual(1 + 1e-9);
    expect(tr.dt * tr.speedUp).toBeCloseTo(1 / 60, 12);
  });

  it("7. 決定的: 同じ入力は同じ出力", () => {
    const pts = tiles([[0, 0], [0, 1], [1, 1], [1, 0], [2, 0]]);
    expect(planTrajectory(pts, 1, PT)).toEqual(planTrajectory(pts, 1, PT));
  });

  it("8. sampleAt: 範囲外は端の姿勢、途中は隣の姿勢の間", () => {
    const tr = planTrajectory(straight(3), 0, PT);
    expect(sampleAt(tr, -1)).toEqual(tr.poses[0]);
    expect(sampleAt(tr, tr.duration + 5)).toEqual(end(tr));
    const i = Math.floor(tr.poses.length / 2);
    const a = tr.poses[i]!, b = tr.poses[i + 1]!;
    const mid = sampleAt(tr, (a.t + b.t) / 2);
    expect(mid.x).toBeCloseTo((a.x + b.x) / 2, 9);
    expect(mid.speed).toBeCloseTo((a.speed + b.speed) / 2, 9);
  });

  it("動かない経路(現在地だけ)は still", () => {
    const tr = planTrajectory(tiles([[3, 3]]), 1.2, BB);
    expect(tr).toMatchObject({ mode: "still", duration: 0 });
    expect(sampleAt(tr, 0.5)).toMatchObject({ x: 3.5, z: 3.5, yaw: 1.2 });
  });

  it("ランダムな経路 2000 本: 全部旋回で着き、旋回の制約を守り、ほとんどは終点の 0.03 マス以内で止まる", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const dirs: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (const m of [BB, PT]) {
      const errs: number[] = [];
      for (let n = 0; n < 1000; n++) {
        const pts: [number, number][] = [[0, 0]];
        const seen = new Set(["0,0"]);
        const len = 1 + Math.floor(rnd() * 8);
        for (let k = 0; k < len; k++) {
          const [x, y] = pts[pts.length - 1]!;
          const opts = dirs.map(([dx, dy]) => [x + dx, y + dy] as [number, number]).filter(([a, b]) => !seen.has(`${a},${b}`));
          if (!opts.length) break;
          const c = opts[Math.floor(rnd() * opts.length)]!;
          pts.push(c);
          seen.add(`${c[0]},${c[1]}`);
        }
        const w = tiles(pts);
        const tr = planTrajectory(w, Math.floor(rnd() * 4) * (Math.PI / 2), m);
        expect(tr.mode).toBe("pursuit");
        expect(maxTurnRatio(tr)).toBeLessThanOrEqual(1 + 1e-9);
        expect(tr.duration).toBeLessThanOrEqual(MAX_MOVE_SECONDS + 1e-9);
        expect(end(tr)).toMatchObject({ x: w[w.length - 1]!.x, z: w[w.length - 1]!.z, speed: 0 });
        expect(tr.arriveError).toBeLessThan(0.35);
        errs.push(tr.arriveError);
      }
      errs.sort((a, b) => a - b);
      expect(errs[Math.floor(errs.length * 0.95)]!).toBeLessThanOrEqual(0.031);
    }
  });
});
