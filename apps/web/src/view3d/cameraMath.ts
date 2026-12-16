/** カメラの位置計算。three.js に依存しない純粋関数(テスト用に分離) */
import { type BoardBounds, boardBounds } from "./coords";

export const CAMERA = {
  /** 仰角(度)。design.md §12.6: 約 50° */
  elevationDeg: 50,
  minDistance: 8,
  maxDistance: 100,
  /** 20×20 のとき全体が収まる距離。盤面が大きいときは defaultDistanceFor を使う */
  defaultDistance: 32,
  /** 注視点が盤面の外へどれだけはみ出してよいか */
  panMargin: 2,
  /** 90° 回転にかかる時間の目安(秒)。指数的に近づける */
  rotateSmoothing: 10,
} as const;

/** 注視点・方位角・仰角・距離からカメラ位置を求める。方位角 0 は +z 側(画面の手前が y 大)から見下ろす */
export function cameraPosition(
  target: { x: number; z: number },
  azimuth: number,
  elevationRad: number,
  distance: number,
): { x: number; y: number; z: number } {
  const horizontal = Math.cos(elevationRad) * distance;
  return {
    x: target.x + Math.sin(azimuth) * horizontal,
    y: Math.sin(elevationRad) * distance,
    z: target.z + Math.cos(azimuth) * horizontal,
  };
}

/** 画面上の移動量(右・奥)を、方位角を考慮したワールドの x・z の移動量に直す */
export function panDelta(right: number, forward: number, azimuth: number): { x: number; z: number } {
  // 画面の「右」= (cosθ, -sinθ)、「奥」= (-sinθ, -cosθ)
  return {
    x: right * Math.cos(azimuth) - forward * Math.sin(azimuth),
    z: -right * Math.sin(azimuth) - forward * Math.cos(azimuth),
  };
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 注視点を盤面(+余白)の範囲に収める。数を渡すと正方形の 1 辺 */
export function clampTarget(t: { x: number; z: number }, board: number | BoardBounds): { x: number; z: number } {
  const b = typeof board === "number" ? boardBounds(board) : board;
  const m = CAMERA.panMargin;
  return { x: clamp(t.x, b.minX - m, b.maxX + m), z: clamp(t.z, b.minZ - m, b.maxZ + m) };
}

/** 角度を −π..π に正規化 */
export function normalizeAngle(a: number): number {
  const twoPi = Math.PI * 2;
  return a - twoPi * Math.round(a / twoPi);
}

/** 盤面の一辺に応じた初期の距離(40×40 なら 1 辺の約 1.2 倍。全体は引いて見る) */
export function defaultDistanceFor(size: number): number {
  return size <= 20 ? CAMERA.defaultDistance : Math.min(CAMERA.maxDistance, Math.round(size * 1.2));
}
