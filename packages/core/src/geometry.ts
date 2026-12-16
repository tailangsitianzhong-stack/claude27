import type { Coord, MapState, Quadrant } from "./types";

export const MAP_SIZE = 40;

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
  const out: Coord[] = [];
  for (const [dx0, dy0] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    let dx: number = dx0;
    let dy: number = dy0;
    for (let i = 0; i < q; i++) [dx, dy] = [-dy, dx];
    out.push({ x: c.x + dx, y: c.y + dy });
  }
  return out;
}

/** 人数ごとに使う象限(design.md §3.3) */
export const SEAT_QUADRANTS: Record<number, Quadrant[]> = {
  2: [0, 2],
  3: [0, 1, 2],
  4: [0, 1, 2, 3],
};
