/**
 * マップ生成(design.md §4.3)。
 *
 * 象限 0(左上の 10×10)だけを乱数で作り、90° ずつ回転コピーして 4 象限にする。
 * よって島の形が毎回変わっても、4 人の条件は常に完全に同じ。
 * 生成後に検証(到達可能性・宝箱の隣接)を行い、失敗したら同じ乱数の続きで作り直す。
 */
import { idx, inBounds, manhattan, neighbors4, toQuadrant } from "../geometry";
import { type RngHolder, chance, nextInt, pick } from "../rng";
import type { Coord, Quadrant, Terrain } from "../types";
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

export const generateMap: MapGenerator = (rng, input) => {
  if (input.size % 2 !== 0) throw new MapGenError("マップサイズは偶数にしてください");
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const out = attempt(rng, input.size, input.activeQuadrants);
    if (out) return out;
  }
  throw new MapGenError(`${MAX_ATTEMPTS} 回試してもマップを生成できませんでした`);
};

function attempt(rng: RngHolder, size: number, activeQuadrants: Quadrant[]): MapGenOutput | null {
  const half = size / 2;
  const P = scaledParams(size);
  const inQ0 = (c: Coord) => c.x >= 0 && c.y >= 0 && c.x < half && c.y < half;
  const key = (c: Coord) => c.y * half + c.x;
  const dist = (c: Coord) => manhattan(c, HQ0);
  const q0Cells: Coord[] = [];
  for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) q0Cells.push({ x, y });

  const taken = new Set<number>([key(HQ0)]);
  const islands = new Set<number>();
  const shoals = new Set<number>();
  const at = (k: number): Coord => ({ x: k % half, y: Math.floor(k / half) });
  const hasIslandNeighbor = (c: Coord) => neighbors4(c).some((n) => inQ0(n) && islands.has(key(n)));

  // 初期鉱山
  const q0Mines: { kind: "gold" | "iron" | "rich"; pos: Coord; initial: boolean }[] = [
    { kind: "gold", pos: MAP_PARAMS.initialGold, initial: true },
    { kind: "iron", pos: MAP_PARAMS.initialIron, initial: true },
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
      const options = blob.flatMap((c) => neighbors4(c).filter(canIsland));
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
  const map = { size, terrain };
  for (const q of ALL_QUADRANTS) {
    for (const k of islands) terrain[idx(map, toQuadrant(at(k), q, size))] = "island";
    for (const k of shoals) terrain[idx(map, toQuadrant(at(k), q, size))] = "shoal";
    if (activeQuadrants.includes(q)) terrain[idx(map, toQuadrant(HQ0, q, size))] = "hq";
  }
  const isNav = (c: Coord) => inBounds(map, c) && (terrain[idx(map, c)] === "sea" || terrain[idx(map, c)] === "shoal");

  // 検証 1: 航行できるマスがすべてつながっている(囲まれた海域がない)
  if (!isConnected(map, isNav)) return null;

  // 宝箱: ティアごとに 1 つ。隣に航行できるマスがある島マスだけを候補にする
  const chests: MapGenOutput["chests"] = [];
  const sortedIslands = [...islands].sort((a, b) => a - b).map(at);
  for (const [i, [lo, hi]] of P.tierRanges.entries()) {
    const candidates = sortedIslands.filter(
      (c) => dist(c) >= lo && dist(c) <= hi && neighbors4(c).some(isNav),
    );
    if (candidates.length === 0) return null;
    const pos = pick(rng, candidates);
    for (const q of ALL_QUADRANTS) {
      chests.push({ tier: (i + 1) as 1 | 2 | 3, pos: toQuadrant(pos, q, size) });
    }
  }

  const mines: MapGenMine[] = [];
  for (const q of ALL_QUADRANTS) {
    for (const m of q0Mines) {
      mines.push({ kind: m.kind, level: 1, pos: toQuadrant(m.pos, q, size), homeOf: m.initial ? q : null });
    }
  }
  const hqs = Object.fromEntries(ALL_QUADRANTS.map((q) => [q, toQuadrant(HQ0, q, size)])) as Record<Quadrant, Coord>;
  return { map, hqs, mines, chests };
}

function isConnected(map: { size: number }, isNav: (c: Coord) => boolean): boolean {
  const all: Coord[] = [];
  for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) if (isNav({ x, y })) all.push({ x, y });
  if (all.length === 0) return false;
  const seen = new Set<number>([idx(map, all[0]!)]);
  const stack = [all[0]!];
  while (stack.length > 0) {
    const c = stack.pop()!;
    for (const n of neighbors4(c)) {
      if (!isNav(n) || seen.has(idx(map, n))) continue;
      seen.add(idx(map, n));
      stack.push(n);
    }
  }
  return seen.size === all.length;
}
