/**
 * マス座標とワールド座標の変換。three.js に依存しない純粋関数。
 * ワールド: x 軸 = マスの x、z 軸 = マスの y、y 軸 = 高さ(上)。1 マス = 1 ユニット。
 */
export interface Tile {
  x: number;
  y: number;
}

/** マスの中心のワールド座標(高さ 0) */
export function tileToWorld(t: Tile): { x: number; z: number } {
  return { x: t.x + 0.5, z: t.y + 0.5 };
}

/** ワールド座標が属するマス。盤面の外なら null */
export function worldToTile(wx: number, wz: number, size: number): Tile | null {
  const x = Math.floor(wx);
  const y = Math.floor(wz);
  return x >= 0 && y >= 0 && x < size && y < size ? { x, y } : null;
}

export const tileIndex = (t: Tile, size: number): number => t.y * size + t.x;
export const indexToTile = (i: number, size: number): Tile => ({ x: i % size, y: Math.floor(i / size) });

/** 位置から決まる 0〜1 の擬似乱数(見た目のばらつき用。ルールには使わない) */
export function hash01(x: number, y: number, salt = 0): number {
  let h = (Math.imul(x + 73856093, 19349663) ^ Math.imul(y + 83492791, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
