/**
 * マップ生成(design.md §4.3)。
 *
 * 象限 0(左上の 1/4)だけを乱数で作り、90° ずつ回転コピーして 4 象限にする。
 * よって島の形が毎回変わっても、4 人の条件は常に完全に同じ。
 * 六角マスの三角盤(3 人戦)は、角 (0,0) まわりの 1/3 を作って 120° ずつ回転コピーする。
 * 生成後に検証(到達可能性・宝箱の隣接)を行い、失敗したら同じ乱数の続きで作り直す。
 */
import { distance, idx, inBounds, neighbors, onBoard, toSeat } from "../geometry";
import { type RngHolder, chance, nextInt, pick } from "../rng";
import type { Coord, MapState, Quadrant, Terrain } from "../types";
import type { MapGenerator, MapGenMine, MapGenOutput } from "./types";

/** MAP_PARAMS は 20×20 を基準にした値。それより大きい盤面では距離や島の数を面積に合わせて広げる(40×40 なら距離 ×2、島 ×4) */
export const BASE_SIZE = 20;

export function scaledParams(size: number) {
  const k = size / BASE_SIZE;
  const sc = (v: number) => (v >= 99 ? v : Math.round(v * k));
  const rings: [number, number][] = MAP_PARAMS.neutralRings.map(([a, b]) => [a, b]);
  if (k > 1) rings.push([sc(7), sc(9)], [sc(10), sc(13)]); // 遠方にも中立鉱山のリングを足す
  return {
    islandCount: [Math.round(MAP_PARAMS.islandCount[0] * k * k), Math.round(MAP_PARAMS.islandCount[1] * k * k)] as const,
    islandSize: MAP_PARAMS.islandSize,
    richRange: [sc(MAP_PARAMS.richRange[0]), sc(MAP_PARAMS.richRange[1])] as const,
    richMinCoord: sc(MAP_PARAMS.richMinCoord),
    neutralRings: rings,
    tierRanges: MAP_PARAMS.tierRanges.map(([a, b]) => [sc(a), sc(b)] as const),
  };
}

export class MapGenError extends Error {}

const HQ0: Coord = { x: 2, y: 2 };
/** 母港からこの距離以内には島を置かない */
const SAFE_RADIUS = 4;
const ALL_QUADRANTS: Quadrant[] = [0, 1, 2, 3];
const MAX_ATTEMPTS = 200;

export const MAP_PARAMS = {
  islandCount: [4, 6],
  islandSize: [1, 6],
  shoalChance: 0.3,
  /** 初期鉱山(母港から距離 2) */
  initialGold: { x: 2, y: 4 },
  initialIron: { x: 4, y: 2 },
  /** 中立鉱山の母港からの距離。リングごとに 金 1 + 鉄 1 */
  neutralRings: [
    [6, 9],
    [10, 13],
  ],
  /** 大鉱脈(中央寄り)の候補: 母港からの距離 */
  richRange: [11, 12],
  richMinCoord: 6,
  /** 宝箱ティアごとの母港からの距離(T1, T2, T3) */
  tierRanges: [
    [5, 8],
    [9, 12],
    [13, 99],
  ],
} as const;

/**
 * 六角の三角盤(3 人戦)の値。距離は六角距離で、移動の手数がほぼ同じになるよう正方形 40×40 の値をなるべくそのまま使う。
 * 三角盤は正方形より中央までが近い(母港→中心 ≈ 23)ので、遠い方のリングと宝箱ティアだけ詰めている。
 */
export const HEX_PARAMS = {
  /** 母港(角 (0,0) から内側へ)。隣の母港までの距離は 55 - 3×7 = 34(正方形 4 人戦の隣は 35) */
  hq: { x: 7, y: 7 },
  initialGold: { x: 7, y: 9 },
  initialIron: { x: 9, y: 7 },
  /** 区画は 532 マスで正方形の象限(400)の約 1.33 倍 */
  islandCount: [21, 32],
  islandSize: MAP_PARAMS.islandSize,
  neutralRings: [
    [6, 9],
    [10, 13],
    [14, 17],
    [18, 22],
  ],
  richRange: [16, 18],
  richMinCoord: 11,
  tierRanges: [
    [8, 12],
    [13, 17],
    [18, 99],
  ],
} as const;

/** 席 0 の区画の作り方(正方形の象限 0 / 六角の三角盤の角 0 まわり) */
interface Layout {
  geo: Pick<MapState, "size" | "grid">;
  /** 席 0 の区画のマス(決定論的な順) */
  cells: Coord[];
  inSector: (c: Coord) => boolean;
  key: (c: Coord) => number;
  at: (k: number) => Coord;
  hq0: Coord;
  initialGold: Coord;
  initialIron: Coord;
  /** 回転コピーする席 */
  seats: Quadrant[];
  P: {
    islandCount: readonly [number, number];
    islandSize: readonly [number, number];
    richRange: readonly [number, number];
    richMinCoord: number;
    neutralRings: readonly (readonly [number, number])[];
    tierRanges: readonly (readonly [number, number])[];
  };
}

function squareLayout(size: number): Layout {
  if (size % 2 !== 0) throw new MapGenError("マップサイズは偶数にしてください");
  const half = size / 2;
  const cells: Coord[] = [];
  for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) cells.push({ x, y });
  return {
    geo: { size },
    cells,
    inSector: (c) => c.x >= 0 && c.y >= 0 && c.x < half && c.y < half,
    key: (c) => c.y * half + c.x,
    at: (k) => ({ x: k % half, y: Math.floor(k / half) }),
    hq0: HQ0,
    initialGold: MAP_PARAMS.initialGold,
    initialIron: MAP_PARAMS.initialIron,
    seats: ALL_QUADRANTS,
    P: scaledParams(size),
  };
}

/**
 * 六角の三角盤の席 0 の区画 = 重心座標 (a, b, c) = (x, y, n-1-x-y) で、120° 回転の 3 つの像のうち
 * (c, b) が辞書順で最大になるマス。角 (0,0)(c が最大)のまわりの 1/3 になる。
 */
export function inHexSector0(c: Coord, side: number): boolean {
  if (c.x < 0 || c.y < 0 || c.x + c.y >= side) return false;
  const a = c.x;
  const b = c.y;
  const t = side - 1 - a - b;
  const gt = (p: [number, number], q: [number, number]) => p[0] > q[0] || (p[0] === q[0] && p[1] > q[1]);
  return gt([t, b], [b, a]) && gt([t, b], [a, t]);
}

function hexLayout(size: number): Layout {
  if ((size - 1) % 3 === 0) throw new MapGenError("三角盤の 1 辺 - 1 は 3 の倍数にしないでください(中心のマスが余る)");
  const cells: Coord[] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (inHexSector0({ x, y }, size)) cells.push({ x, y });
  return {
    geo: { size, grid: "hex" },
    cells,
    inSector: (c) => inHexSector0(c, size),
    key: (c) => c.y * size + c.x,
    at: (k) => ({ x: k % size, y: Math.floor(k / size) }),
    hq0: HEX_PARAMS.hq,
    initialGold: HEX_PARAMS.initialGold,
    initialIron: HEX_PARAMS.initialIron,
    seats: [0, 1, 2],
    P: HEX_PARAMS,
  };
}

export const generateMap: MapGenerator = (rng, input) => {
  const layout = input.grid === "hex" ? hexLayout(input.size) : squareLayout(input.size);
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const out = attempt(rng, layout, input.activeQuadrants);
    if (out) return out;
  }
  throw new MapGenError(`${MAX_ATTEMPTS} 回試してもマップを生成できませんでした`);
};

function attempt(rng: RngHolder, L: Layout, activeQuadrants: Quadrant[]): MapGenOutput | null {
  const { geo, P, key, at, hq0: HQ } = L;
  const size = geo.size;
  const inQ0 = L.inSector;
  const dist = (c: Coord) => distance(geo, c, HQ);
  const nbs = (c: Coord) => neighbors(geo, c);
  const q0Cells = L.cells;

  const taken = new Set<number>([key(HQ)]);
  const islands = new Set<number>();
  const shoals = new Set<number>();
  const hasIslandNeighbor = (c: Coord) => nbs(c).some((n) => inQ0(n) && islands.has(key(n)));

  // 初期鉱山
  const q0Mines: { kind: "gold" | "iron" | "rich"; pos: Coord; initial: boolean }[] = [
    { kind: "gold", pos: L.initialGold, initial: true },
    { kind: "iron", pos: L.initialIron, initial: true },
  ];
  q0Mines.forEach((m) => taken.add(key(m.pos)));

  // 大鉱脈
  const richCandidates = q0Cells.filter(
    (c) =>
      dist(c) >= P.richRange[0] &&
      dist(c) <= P.richRange[1] &&
      c.x >= P.richMinCoord &&
      c.y >= P.richMinCoord &&
      !taken.has(key(c)),
  );
  const rich = pick(rng, richCandidates);
  q0Mines.push({ kind: "rich", pos: rich, initial: false });
  taken.add(key(rich));

  // 島(ランダムウォークで成長)
  const canIsland = (c: Coord) => inQ0(c) && dist(c) > SAFE_RADIUS && !taken.has(key(c)) && !islands.has(key(c));
  const islandCount = nextInt(rng, P.islandCount[0], P.islandCount[1]);
  for (let i = 0; i < islandCount; i++) {
    const seeds = q0Cells.filter(canIsland);
    if (seeds.length === 0) break;
    const blob = [pick(rng, seeds)];
    islands.add(key(blob[0]!));
    const target = nextInt(rng, P.islandSize[0], P.islandSize[1]);
    while (blob.length < target) {
      const options = blob.flatMap((c) => nbs(c).filter(canIsland));
      if (options.length === 0) break;
      const next = pick(rng, options);
      islands.add(key(next));
      blob.push(next);
    }
  }

  // 各ティアの宝箱を置ける島マスが無ければ、1 マスの島を足す
  for (const [lo, hi] of P.tierRanges) {
    const inRange = (c: Coord) => dist(c) >= lo && dist(c) <= hi;
    if ([...islands].some((k) => inRange(at(k)))) continue;
    const options = q0Cells.filter((c) => canIsland(c) && inRange(c));
    if (options.length === 0) return null;
    islands.add(key(pick(rng, options)));
  }

  // 浅瀬(島に隣接する海マスの 30%)
  for (const c of q0Cells) {
    if (islands.has(key(c)) || taken.has(key(c)) || !hasIslandNeighbor(c)) continue;
    if (chance(rng, MAP_PARAMS.shoalChance)) shoals.add(key(c));
  }

  // 中立鉱山(島に隣接する海マスを優先)
  for (const [lo, hi] of P.neutralRings) {
    for (const kind of ["gold", "iron"] as const) {
      const candidates = q0Cells.filter(
        (c) => dist(c) >= lo && dist(c) <= hi && !islands.has(key(c)) && !shoals.has(key(c)) && !taken.has(key(c)),
      );
      if (candidates.length === 0) return null;
      const preferred = candidates.filter(hasIslandNeighbor);
      const pos = pick(rng, preferred.length > 0 ? preferred : candidates);
      q0Mines.push({ kind, pos, initial: false });
      taken.add(key(pos));
    }
  }

  // 回転コピーで全体の地形を作る
  const terrain: Terrain[] = new Array<Terrain>(size * size).fill("sea");
  const map: MapState = geo.grid === "hex" ? { size, grid: "hex", terrain } : { size, terrain };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!onBoard(map, { x, y })) terrain[idx(map, { x, y })] = "void";
  const rot = (c: Coord, q: Quadrant) => toSeat(geo, c, q);
  for (const q of L.seats) {
    for (const k of islands) terrain[idx(map, rot(at(k), q))] = "island";
    for (const k of shoals) terrain[idx(map, rot(at(k), q))] = "shoal";
    if (activeQuadrants.includes(q)) terrain[idx(map, rot(HQ, q))] = "hq";
  }
  const mines: MapGenMine[] = [];
  for (const q of L.seats) {
    for (const m of q0Mines) {
      mines.push({ kind: m.kind, level: 1, pos: rot(m.pos, q), homeOf: m.initial ? q : null });
    }
  }
  // 鉱山のマスには入れない(隣のマスから占領する。docs/m7b-mine-capture.md)
  const mineKeys = new Set(mines.map((m) => idx(map, m.pos)));
  const isNav = (c: Coord) =>
    inBounds(map, c) && (terrain[idx(map, c)] === "sea" || terrain[idx(map, c)] === "shoal") && !mineKeys.has(idx(map, c));

  // 検証 1: 航行できるマスがすべてつながっている(囲まれた海域がない)
  if (!isConnected(map, isNav)) return null;
  // 検証 2: どの鉱山にも、航行できる隣のマスがある(そこから占領する)
  if (mines.some((m) => !nbs(m.pos).some(isNav))) return null;

  // 宝箱: ティアごとに 1 つ。隣に航行できるマスがある島マスだけを候補にする
  const chests: MapGenOutput["chests"] = [];
  const sortedIslands = [...islands].sort((a, b) => a - b).map(at);
  for (const [i, [lo, hi]] of P.tierRanges.entries()) {
    const candidates = sortedIslands.filter((c) => dist(c) >= lo && dist(c) <= hi && nbs(c).some(isNav));
    if (candidates.length === 0) return null;
    const pos = pick(rng, candidates);
    for (const q of L.seats) {
      chests.push({ tier: (i + 1) as 1 | 2 | 3, pos: rot(pos, q) });
    }
  }

  const hqs: MapGenOutput["hqs"] = {};
  for (const q of L.seats) hqs[q] = rot(HQ, q);
  return { map, hqs, mines, chests };
}

function isConnected(map: MapState, isNav: (c: Coord) => boolean): boolean {
  const all: Coord[] = [];
  for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) if (isNav({ x, y })) all.push({ x, y });
  if (all.length === 0) return false;
  const seen = new Set<number>([idx(map, all[0]!)]);
  const stack = [all[0]!];
  while (stack.length > 0) {
    const c = stack.pop()!;
    for (const n of neighbors(map, c)) {
      if (!isNav(n) || seen.has(idx(map, n))) continue;
      seen.add(idx(map, n));
      stack.push(n);
    }
  }
  return seen.size === all.length;
}
