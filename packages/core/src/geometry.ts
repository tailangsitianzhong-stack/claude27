import type { Coord, Grid, MapState, Quadrant } from "./types";

export const MAP_SIZE = 40;
/**
 * 六角マス(3 人戦)の盤面の 1 辺のマス数。正三角形で 56×57/2 = 1596 マス(正方形 40×40 = 1600 とほぼ同じ)。
 * 55 が 3 で割り切れないので、120° 回転で動かないマス(中心)は無い。
 */
export const HEX_SIDE = 56;

type Geo = Pick<MapState, "size" | "grid">;
export const gridOf = (map: Pick<MapState, "grid">): Grid => map.grid ?? "square";

export function idx(map: Pick<MapState, "size">, c: Coord): number {
  return c.y * map.size + c.x;
}

export function inBounds(map: Pick<MapState, "size">, c: Coord): boolean {
  return c.x >= 0 && c.y >= 0 && c.x < map.size && c.y < map.size;
}

export function sameCoord(a: Coord, b: Coord): boolean {
  return a.x === b.x && a.y === b.y;
}

/** マンハッタン距離(射程・移動の基準) */
export function manhattan(a: Coord, b: Coord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** 上下左右(並び順は固定: 決定論のため) */
export function neighbors4(c: Coord): Coord[] {
  return [
    { x: c.x, y: c.y - 1 },
    { x: c.x + 1, y: c.y },
    { x: c.x, y: c.y + 1 },
    { x: c.x - 1, y: c.y },
  ];
}

/** 六角マスの軸座標 (q, r) = (x, y) での距離 */
export function hexDistance(a: Coord, b: Coord): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return (Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)) / 2;
}

/** 六角マスの 6 方向(席 0 から見た並び。決定論のため固定) */
const HEX_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];
const SQUARE_DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** 盤面の種類に応じた距離(正方形 = マンハッタン、六角 = 六角距離) */
export function distance(map: Pick<MapState, "grid">, a: Coord, b: Coord): number {
  return gridOf(map) === "hex" ? hexDistance(a, b) : manhattan(a, b);
}

/** 同じ列に並んでいるか(正方形 = 縦か横、六角 = 3 本の軸のどれか) */
export function sameLine(map: Pick<MapState, "grid">, a: Coord, b: Coord): boolean {
  if (a.x === b.x || a.y === b.y) return true;
  return gridOf(map) === "hex" && a.x + a.y === b.x + b.y;
}

export function isAdjacent(map: Pick<MapState, "grid">, a: Coord, b: Coord): boolean {
  return distance(map, a, b) === 1;
}

/** 盤面の種類に応じた隣接マス(固定順)。盤外のマスも含む */
export function neighbors(map: Pick<MapState, "grid">, c: Coord): Coord[] {
  return neighborsOf(map, c, 0);
}

/**
 * 席 q から見た順の隣接マス(席 0 の並びを回転したもの)。
 * 「最初に見つかったマス」を選ぶ処理をこの順で行うと、どの席でも同じ選び方になる(盤面の回転対称を崩さない)。
 */
export function neighborsOf(map: Pick<MapState, "grid">, c: Coord, q: Quadrant): Coord[] {
  const hex = gridOf(map) === "hex";
  const out: Coord[] = [];
  for (const [dx0, dy0] of hex ? HEX_DIRS : SQUARE_DIRS) {
    let dx: number = dx0;
    let dy: number = dy0;
    for (let i = 0; i < q; i++) [dx, dy] = hex ? [-dx - dy, dx] : [-dy, dx];
    out.push({ x: c.x + dx, y: c.y + dy });
  }
  return out;
}

/** 盤面の回転対称の次数(正方形 4、六角の三角盤 3) */
export function seatSymmetry(map: Pick<MapState, "grid">): number {
  return gridOf(map) === "hex" ? 3 : 4;
}

/**
 * 六角の三角盤の 120° 回転を 1 回: (x, y) → (n-1-x-y, x)。
 * 重心座標 (x, y, n-1-x-y) を巡回させるので、角 (0,0) → (n-1,0) → (0,n-1) → (0,0) と移る。
 */
export function rotate120(c: Coord, side: number): Coord {
  return { x: side - 1 - c.x - c.y, y: c.x };
}

/** 席 0 の座標を席 q の位置へ写す(盤面の種類に応じて 90° / 120° 回転) */
export function toSeat(map: Geo, c: Coord, q: Quadrant): Coord {
  if (gridOf(map) === "square") return toQuadrant(c, q, map.size);
  let r = c;
  for (let i = 0; i < q % 3; i++) r = rotate120(r, map.size);
  return r;
}

/** 席 q の座標を席 0 へ戻す(toSeat の逆) */
export function fromSeat(map: Geo, c: Coord, q: Quadrant): Coord {
  const n = seatSymmetry(map);
  return toSeat(map, c, ((n - (q % n)) % n) as Quadrant);
}

/** マスが盤面の中か(六角の三角盤では x + y < 1 辺) */
export function onBoard(map: Geo, c: Coord): boolean {
  if (!inBounds(map, c)) return false;
  return gridOf(map) === "square" || c.x + c.y < map.size;
}

/** 中心まわりの 90° 回転を 1 回: (x, y) → (size-1-y, x) */
export function rotate90(c: Coord, size = MAP_SIZE): Coord {
  return { x: size - 1 - c.y, y: c.x };
}

/** 象限 0 の座標を象限 q へ写す */
export function toQuadrant(c: Coord, q: Quadrant, size = MAP_SIZE): Coord {
  let r = c;
  for (let i = 0; i < q; i++) r = rotate90(r, size);
  return r;
}

/** 象限 q の座標を象限 0 へ戻す(toQuadrant の逆) */
export function fromQuadrant(c: Coord, q: Quadrant, size = MAP_SIZE): Coord {
  return toQuadrant(c, ((4 - q) % 4) as Quadrant, size);
}

/**
 * 象限 q から見た上下左右の順の隣接マス(象限 0 の neighbors4 を回転したもの)。
 * 「最初に見つかったマス」を選ぶ処理をこの順で行うと、どの象限でも同じ選び方になる(盤面の回転対称を崩さない)。
 */
export function neighbors4Of(c: Coord, q: Quadrant): Coord[] {
  return neighborsOf({}, c, q);
}

/** 人数ごとに使う象限(design.md §3.3)。六角の三角盤(3 人戦)は席 0,1,2 = 3 つの角 */
export const SEAT_QUADRANTS: Record<number, Quadrant[]> = {
  2: [0, 2],
  3: [0, 1, 2],
  4: [0, 1, 2, 3],
};

/** 六角の三角盤(3 人戦)で、プレイヤー 0,1,2 に割り当てる席(角) */
export const HEX_SEATS: Quadrant[] = [0, 1, 2];
