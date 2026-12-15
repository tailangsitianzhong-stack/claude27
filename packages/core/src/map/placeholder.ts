import { idx, toQuadrant } from "../geometry";
import type { Quadrant, Terrain } from "../types";
import type { MapGenerator, MapGenMine } from "./types";

/**
 * 仮のマップ生成器(M1-2 で本実装に置き換える)。
 * 全面が海で、母港と初期鉱山だけを回転対称に置く。島・中立鉱山・宝箱はなし。
 */
export const placeholderMap: MapGenerator = (_rng, { size, activeQuadrants }) => {
  const terrain: Terrain[] = new Array(size * size).fill("sea");
  const quadrants: Quadrant[] = [0, 1, 2, 3];
  const hqs = Object.fromEntries(
    quadrants.map((q) => [q, toQuadrant({ x: 2, y: 2 }, q, size)]),
  ) as Record<Quadrant, { x: number; y: number }>;

  const mines: MapGenMine[] = [];
  for (const q of quadrants) {
    if (activeQuadrants.includes(q)) terrain[idx({ size }, hqs[q])] = "hq";
    mines.push(
      { kind: "gold", level: 1, pos: toQuadrant({ x: 2, y: 4 }, q, size), homeOf: q },
      { kind: "iron", level: 1, pos: toQuadrant({ x: 4, y: 2 }, q, size), homeOf: q },
    );
  }
  return { map: { size, terrain }, hqs, mines, chests: [] };
};
