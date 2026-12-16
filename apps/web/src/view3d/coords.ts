/**
 * マス座標とワールド座標の変換。three.js に依存しない純粋関数。
 * 正方形: x 軸 = マスの x、z 軸 = マスの y、y 軸 = 高さ(上)。1 マス = 1 ユニット。
 * 六角(3 人戦の三角盤): 軸座標 (q, r) = (x, y) の「頂点が ±z を向く」六角形。隣のマスの中心どうしは距離 1。
 *   ワールド x = q + r/2、z = r × √3/2(どちらも +0.5 して、角のマスが原点の少し内側に来るようにする)。
 */
import type { Grid } from "@kantai/core";

export interface Tile {
  x: number;
  y: number;
}

/** 盤面の形(MapState のうち描画に要る部分) */
export interface BoardGeo {
  size: number;
  grid?: Grid;
}

export const HEX_ROW = Math.sqrt(3) / 2;
/** 六角マスの外接円の半径(隣との間隔 1 のとき) */
export const HEX_RADIUS = 1 / Math.sqrt(3);

const isHex = (g?: Pick<BoardGeo, "grid">): boolean => g?.grid === "hex";

/** マスの中心のワールド座標(高さ 0) */
export function tileToWorld(t: Tile, geo?: Pick<BoardGeo, "grid">): { x: number; z: number } {
  if (isHex(geo)) return { x: t.x + t.y / 2 + 0.5, z: t.y * HEX_ROW + 0.5 };
  return { x: t.x + 0.5, z: t.y + 0.5 };
}

/** ワールド座標が属するマス。盤面の外なら null。geo に数を渡すと正方形の 1 辺 */
export function worldToTile(wx: number, wz: number, geo: number | BoardGeo): Tile | null {
  const g: BoardGeo = typeof geo === "number" ? { size: geo } : geo;
  if (!isHex(g)) {
    const x = Math.floor(wx);
    const y = Math.floor(wz);
    return x >= 0 && y >= 0 && x < g.size && y < g.size ? { x, y } : null;
  }
  // 軸座標の小数値 → 立方座標で丸める
  const r = (wz - 0.5) / HEX_ROW;
  const q = wx - 0.5 - r / 2;
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return rq >= 0 && rr >= 0 && rq + rr < g.size ? { x: rq + 0, y: rr + 0 } : null; // +0 で -0 を消す
}

/** 盤面のマスの中心が収まる範囲(ワールド XZ)と、カメラを向ける中心 */
export interface BoardBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function boardBounds(geo: number | BoardGeo): BoardBounds {
  const g: BoardGeo = typeof geo === "number" ? { size: geo } : geo;
  if (isHex(g)) return { minX: 0, maxX: g.size, minZ: 0, maxZ: (g.size - 1) * HEX_ROW + 1 };
  return { minX: 0, maxX: g.size, minZ: 0, maxZ: g.size };
}

export const boundsCenter = (b: BoardBounds): { x: number; z: number } => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });
/** 範囲の長い方の辺 */
export const boundsSpan = (b: BoardBounds): number => Math.max(b.maxX - b.minX, b.maxZ - b.minZ);

export const tileIndex = (t: Tile, size: number): number => t.y * size + t.x;
export const indexToTile = (i: number, size: number): Tile => ({ x: i % size, y: Math.floor(i / size) });

/** 位置から決まる 0〜1 の擬似乱数(見た目のばらつき用。ルールには使わない) */
export function hash01(x: number, y: number, salt = 0): number {
  let h = (Math.imul(x + 73856093, 19349663) ^ Math.imul(y + 83492791, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
