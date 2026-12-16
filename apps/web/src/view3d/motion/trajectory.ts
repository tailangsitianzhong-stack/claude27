/**
 * 艦の移動の軌跡(docs/m7-ship-motion-plan.md §3-1, §8-3)。three に依存しない純粋な計算。
 *
 * 経路(マスの中心の折れ線)をそのままなぞるのではなく、「旋回率 ≤ 速さ / 旋回半径」の制約のある艦として
 * 経路の少し先の目標点を追いかけさせる(純粋追従)。その場では回れないので、曲がり角は弧になり、
 * 後ろへ戻る経路は大きく膨らんで U ターンする。階段状の経路は斜めにまっすぐ進む。
 * 最後は手前から減速して終点に止まる。向きは着いたときのまま(その場では回らない)。
 *
 * 向きの規約: yaw = atan2(-dz, dx)(three の rotation.y と同じ。前方 = (cos yaw, -sin yaw))。
 * 記録する yaw は連続(±2π で折り返さない)。比べるときは wrapAngle を使う。
 */
import {
  CORNER_SPEED_RATIO,
  LOOKAHEAD_MAX,
  LOOKAHEAD_MIN,
  LOOKAHEAD_PER_RADIUS,
  MAX_MOVE_SECONDS,
  MIN_TURN_RADIUS_RATIO,
  MOTION_DT,
  TURN_RADIUS_RATIO,
  TURN_RADIUS_SHRINK,
} from "./params";

export interface Pt {
  x: number;
  z: number;
}

/** 艦の動きの性能 */
export interface ShipMotion {
  /** 旋回半径(マス) */
  turnRadius: number;
  /** 島に食い込むときに縮めてよい下限。省略時は turnRadius × MIN_TURN_RADIUS_RATIO / TURN_RADIUS_RATIO */
  minTurnRadius?: number;
  /** 最高速(マス/秒) */
  maxSpeed: number;
  /** 加速・減速(マス/秒²) */
  accel: number;
  decel: number;
}

/** ある時刻の姿勢 */
export interface Pose {
  t: number;
  x: number;
  z: number;
  /** 連続な向き(ラジアン) */
  yaw: number;
  /** 速さ(マス/秒) */
  speed: number;
  /** 向きの変化率(ラジアン/秒。左回り = 正) */
  turnRate: number;
  /** 加速度(マス/秒²) */
  accel: number;
}

export interface Trajectory {
  poses: Pose[];
  duration: number;
  /** 姿勢の時間の刻み(上限で速めたときは MOTION_DT より短い) */
  dt: number;
  /** pursuit = 旋回する軌跡、fallback = 経路どおり(食い込みを避けられなかった)、still = 動かない */
  mode: "pursuit" | "fallback" | "still";
  /** 実際に使った旋回半径 */
  turnRadius: number;
  /** 上限に収めるために速めた倍率(1 = そのまま) */
  speedUp: number;
  /** 追従で着いたときに残っていた終点までの距離(最後に滑らせて寄せた分) */
  arriveError: number;
}

// ------------------------------------------------------------------ 角度と折れ線

export const yawOf = (dx: number, dz: number): number => Math.atan2(-dz, dx);
/** (-π, π] に折り返す */
export function wrapAngle(a: number): number {
  const w = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return w <= -Math.PI ? w + 2 * Math.PI : w;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/** 折れ線。s = 始点からの道のり */
class Polyline {
  readonly cum: number[] = [0];
  readonly total: number;
  constructor(readonly pts: Pt[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1]! + dist(pts[i - 1]!, pts[i]!));
    this.total = this.cum[this.cum.length - 1]!;
  }
  /** s を含む区間の番号 */
  private seg(s: number): number {
    for (let i = 1; i < this.cum.length; i++) if (s <= this.cum[i]! || i === this.cum.length - 1) return i - 1;
    return 0;
  }
  at(s: number): Pt {
    const c = clamp(s, 0, this.total);
    const i = this.seg(c);
    const a = this.pts[i]!, b = this.pts[i + 1]!;
    const len = this.cum[i + 1]! - this.cum[i]!;
    const u = len > 0 ? (c - this.cum[i]!) / len : 0;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  }
  /** 区間 i の向き */
  dir(i: number): number {
    const a = this.pts[i]!, b = this.pts[i + 1]!;
    return yawOf(b.x - a.x, b.z - a.z);
  }
  /** p に最も近い点の s(s が [from, to] の範囲で探す) */
  project(p: Pt, from: number, to: number): number {
    let best = from;
    let bestD = Infinity;
    for (let i = 0; i < this.pts.length - 1; i++) {
      const s0 = this.cum[i]!, s1 = this.cum[i + 1]!;
      if (s1 < from || s0 > to) continue;
      const a = this.pts[i]!, b = this.pts[i + 1]!;
      const len = s1 - s0;
      const u = len > 0 ? ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len) : 0;
      const s = clamp(s0 + clamp(u, 0, 1) * len, from, to);
      const d = dist(p, this.at(s));
      if (d < bestD - 1e-12) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
}

/** 続けて同じ点を除く */
function dedup(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1]!, p) > 1e-9) out.push({ x: p.x, z: p.z });
  return out;
}

// ------------------------------------------------------------------ 追従(旋回する軌跡)

/** 終点に着いたとみなす距離 */
const ARRIVE_EPS = 0.03;
/** 目標点が旋回円の内側に入った(ESCAPE_IN)/ はっきり外に出た(ESCAPE_OUT)とみなす、半径に対する比 */
const ESCAPE_IN = 0.98;
const ESCAPE_OUT = 1.15;
/** 終点へ位置を寄せる時間(ずれが 0.1 マス以上のとき。小さければ比例して短く) */
const SETTLE_SECONDS = 0.2;
/** 目標が真後ろから、この角度(ラジアン)以内にあるとき、回る向きを選べる */
const TURN_AROUND = 0.6;
/** 追従の打ち切り(これより長くかかるなら失敗) */
const MAX_SECONDS = 8;

function pose(t: number, p: Pt, yaw: number, speed: number, turnRate: number, accel: number): Pose {
  return { t, x: p.x, z: p.z, yaw, speed, turnRate, accel };
}

/**
 * 着いたら位置だけを終点(マスの中心)に寄せる。ずれは小さい(ARRIVE_EPS〜0.3 マス)ので、短い時間で目立たない。
 * 向きは着いたときのまま(その場で回ると不自然なため。階段状の経路では斜めを向いて止まる)。
 */
function settle(poses: Pose[], end: Pt, dt: number): number {
  const last = poses[poses.length - 1]!;
  const error = dist(last, end);
  if (dist(last, end) > 1e-6) {
    // ずれが小さければ短く(0.1 マスで SETTLE_SECONDS)
    const n = Math.max(1, Math.round((SETTLE_SECONDS * Math.min(1, error / 0.1)) / dt));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const e = u * u * (3 - 2 * u); // なめらかに
      const prev = poses[poses.length - 1]!;
      const p = { x: last.x + (end.x - last.x) * e, z: last.z + (end.z - last.z) * e };
      const speed = dist(prev, p) / dt;
      poses.push(pose(prev.t + dt, p, last.yaw, speed, 0, (speed - prev.speed) / dt));
    }
  }
  const fin = poses[poses.length - 1]!;
  fin.x = end.x;
  fin.z = end.z;
  fin.speed = 0;
  fin.accel = 0;
  return error;
}

/** 純粋追従で軌跡を作る。打ち切りまでに着かなければ null */
function pursue(line: Polyline, startYaw: number, m: ShipMotion, R: number, side: 0 | 1 | -1 = 0): { poses: Pose[]; arriveError: number } | null {
  const dt = MOTION_DT;
  const end = line.pts[line.pts.length - 1]!;
  const lookahead = clamp(LOOKAHEAD_PER_RADIUS * R, LOOKAHEAD_MIN, LOOKAHEAD_MAX);
  let p: Pt = { ...line.pts[0]! };
  let yaw = startYaw;
  let v = 0;
  let sProj = 0;
  let minEnd = Infinity;
  let escaping = false;
  const poses: Pose[] = [pose(0, p, yaw, 0, 0, 0)];

  for (let k = 1; k * dt <= MAX_SECONDS; k++) {
    // 経路の上の自分の位置(後戻りしない)と、その少し先の目標点
    sProj = Math.max(sProj, line.project(p, sProj, Math.min(line.total, sProj + lookahead + 0.5)));
    const sC = Math.min(line.total, sProj + lookahead);
    const c = line.at(sC);
    const toC = dist(p, c);
    const remaining = line.total - sC + toC;
    let err = toC > 1e-9 ? wrapAngle(yawOf(c.x - p.x, c.z - p.z) - yaw) : 0;
    // ほぼ真後ろを向くとき(Uターン)は、回る向きを指定できる(島のある側を避けて反対へ回るため)
    if (side !== 0 && Math.abs(err) > Math.PI - TURN_AROUND) err = side * Math.abs(err);

    // 速さ: 曲がり角では落とし、終点の手前から止まれるように減速する
    const vCorner = m.maxSpeed * (1 - (1 - CORNER_SPEED_RATIO) * Math.min(1, Math.abs(err) / (Math.PI / 2)));
    const vStop = Math.sqrt(2 * m.decel * Math.max(0, remaining - ARRIVE_EPS / 2));
    const vT = Math.min(vCorner, vStop);
    const v1 = vT > v ? Math.min(vT, v + m.accel * dt) : Math.max(vT, v - m.decel * dt);

    // 向き: 旋回率の上限(速さ / 旋回半径)の範囲で目標点へ向ける
    const rateMax = v1 / R;
    let w = clamp(err / dt, -rateMax, rateMax);
    // 目標点が旋回円の内側にあると、回り続けても届かない。円の外へはっきり出るまで、まっすぐ進んで距離を取る
    // (出入りの境目でまっすぐと旋回を繰り返して周回しないよう、出る側の判定を広くする)
    if (err !== 0) {
      const sg = Math.sign(err);
      const cx = p.x - sg * R * Math.sin(yaw), cz = p.z - sg * R * Math.cos(yaw);
      const dc = Math.hypot(c.x - cx, c.z - cz);
      if (escaping ? dc < R * ESCAPE_OUT : dc < R * ESCAPE_IN) {
        escaping = true;
        w = 0;
      } else escaping = false;
    } else escaping = false;
    yaw += w * dt;
    p = { x: p.x + v1 * Math.cos(yaw) * dt, z: p.z - v1 * Math.sin(yaw) * dt };
    poses.push(pose(k * dt, p, yaw, v1, w, (v1 - v) / dt));
    v = v1;

    if (sC >= line.total - 1e-9) {
      const dEnd = dist(p, end);
      const ahead = (end.x - p.x) * Math.cos(yaw) - (end.z - p.z) * Math.sin(yaw);
      minEnd = Math.min(minEnd, dEnd);
      // 着いた / 終点を通り過ぎた(前方から外れた)/ 終点のすぐ近くで止まった
      if (dEnd < ARRIVE_EPS || (dEnd < 0.3 && ahead < 0) || (dEnd < 0.3 && v < 0.05) || (minEnd < 0.3 && dEnd > minEnd + 0.05)) {
        if (dEnd > 0.3) return null;
        return { poses, arriveError: settle(poses, end, dt) };
      }
    }
  }
  return null;
}

// ------------------------------------------------------------------ 経路どおり(食い込みを避けられないとき)

/** 角でだけ向きを変える区間の長さ(角の前後それぞれ) */
const CORNER_BLEND = 0.2;

function followExactly(line: Polyline, startYaw: number, m: ShipMotion, R: number): Pose[] {
  // その場で向き直る速さと角の旋回率の上限は R から決める
  const dt = MOTION_DT;
  const poses: Pose[] = [pose(0, line.pts[0]!, startYaw, 0, 0, 0)];
  // 1. 最初の区間の向きへ、その場でゆっくり向き直る
  let yaw = startYaw;
  const first = startYaw + wrapAngle(line.dir(0) - startYaw);
  const rate = m.maxSpeed / R / 3;
  while (Math.abs(first - yaw) > 1e-9) {
    const w = clamp((first - yaw) / dt, -rate, rate);
    yaw += w * dt;
    poses.push(pose(poses.length * dt, line.pts[0]!, yaw, 0, w, 0));
  }
  // 2. 折れ線の上を進む。向きは角の前後でなめらかに変える
  const corners = line.pts.slice(1, -1).map((_, i) => ({ s: line.cum[i + 1]!, from: line.dir(i), to: line.dir(i + 1) }));
  const dirAt = (s: number): number => {
    for (const c of corners) {
      if (Math.abs(s - c.s) <= CORNER_BLEND) {
        const u = (s - c.s + CORNER_BLEND) / (2 * CORNER_BLEND);
        return c.from + wrapAngle(c.to - c.from) * u;
      }
    }
    let i = 0;
    while (i < line.pts.length - 2 && s > line.cum[i + 1]!) i++;
    return line.dir(i);
  };
  // 向きは角の前後で目標の向きへ寄せる。急に回らないよう、旋回率に上限(最高速 / 半径)を付ける
  const turn = m.maxSpeed / R;
  const steer = (from: number, to: number) => from + clamp(wrapAngle(to - from), -turn * dt, turn * dt);
  let s = 0;
  let v = 0;
  for (let guard = 0; s < line.total - 1e-6 && guard < MAX_SECONDS / dt; guard++) {
    const v1 = Math.min(m.maxSpeed, v + m.accel * dt, Math.sqrt(2 * m.decel * (line.total - s)) + 1e-3);
    s = Math.min(line.total, s + v1 * dt);
    const prev = poses[poses.length - 1]!;
    const y = steer(prev.yaw, dirAt(s));
    poses.push(pose(prev.t + dt, line.at(s), y, v1, (y - prev.yaw) / dt, (v1 - v) / dt));
    v = v1;
  }
  // 向きが追いついていなければ、止まってから合わせる
  const lastDir = line.dir(line.pts.length - 2);
  for (let guard = 0; guard < 120; guard++) {
    const prev = poses[poses.length - 1]!;
    if (Math.abs(wrapAngle(lastDir - prev.yaw)) < 1e-6) break;
    const y = steer(prev.yaw, lastDir);
    poses.push(pose(prev.t + dt, prev, y, 0, (y - prev.yaw) / dt, 0));
  }
  const fin = poses[poses.length - 1]!;
  fin.speed = 0;
  return poses;
}

// ------------------------------------------------------------------ 公開

/** 上限の時間に収める(時間を縮め、速さ・旋回率・加速度を合わせて上げる) */
function fit(poses: Pose[], mode: Trajectory["mode"], turnRadius: number, arriveError = 0): Trajectory {
  const raw = poses[poses.length - 1]!.t;
  const k = raw > MAX_MOVE_SECONDS ? raw / MAX_MOVE_SECONDS : 1;
  if (k !== 1) {
    for (const p of poses) {
      p.t /= k;
      p.speed *= k;
      p.turnRate *= k;
      p.accel *= k * k;
    }
  }
  return { poses, duration: poses[poses.length - 1]!.t, dt: MOTION_DT / k, mode, turnRadius, speedUp: k, arriveError };
}

/**
 * 経路の軌跡を作る。
 * @param waypoints 現在地を含む、マスの中心のワールド座標
 * @param startYaw いまの向き
 * @param isClear その姿勢(中心と向き)で島などに当たらないか(motion/clearance.ts の hullClear)。省略時は検査しない
 */
export function planTrajectory(waypoints: readonly Pt[], startYaw: number, m: ShipMotion, isClear?: (x: number, z: number, yaw: number) => boolean): Trajectory {
  const pts = dedup(waypoints);
  if (pts.length < 2) {
    const p = pts[0] ?? { x: 0, z: 0 };
    return { poses: [pose(0, p, startYaw, 0, 0, 0)], duration: 0, dt: MOTION_DT, mode: "still", turnRadius: m.turnRadius, speedUp: 1, arriveError: 0 };
  }
  const line = new Polyline(pts);
  const rMin = m.minTurnRadius ?? (m.turnRadius * MIN_TURN_RADIUS_RATIO) / TURN_RADIUS_RATIO;
  // 回る向きは、まず自然な向き。島に当たるなら、半径を縮める前に反対回りも試す(大回りのまま避けられる)
  const sides: (0 | 1 | -1)[] = isClear ? [0, 1, -1] : [0];
  for (let R = m.turnRadius; ; R = Math.max(rMin, R * TURN_RADIUS_SHRINK)) {
    for (const side of sides) {
      const r = pursue(line, startYaw, m, R, side);
      if (r && (!isClear || r.poses.every((q) => isClear(q.x, q.z, q.yaw)))) return fit(r.poses, "pursuit", R, r.arriveError);
    }
    if (R <= rMin + 1e-9) break;
  }
  return fit(followExactly(line, startYaw, m, rMin), "fallback", rMin);
}

/** 時刻 t の姿勢(範囲外は端の姿勢)。隣の 2 つを線形に補間する */
export function sampleAt(tr: Trajectory, t: number): Pose {
  const ps = tr.poses;
  if (t <= 0 || ps.length === 1) return { ...ps[0]! };
  if (t >= tr.duration) return { ...ps[ps.length - 1]! };
  const i = Math.min(ps.length - 2, Math.floor(t / tr.dt));
  const a = ps[i]!, b = ps[i + 1]!;
  const u = clamp((t - a.t) / Math.max(1e-12, b.t - a.t), 0, 1);
  const mix = (x: number, y: number) => x + (y - x) * u;
  return { t, x: mix(a.x, b.x), z: mix(a.z, b.z), yaw: mix(a.yaw, b.yaw), speed: mix(a.speed, b.speed), turnRate: mix(a.turnRate, b.turnRate), accel: mix(a.accel, b.accel) };
}
