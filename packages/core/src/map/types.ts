import type { RngHolder } from "../rng";
import type { Chest, Coord, MapState, Mine, Quadrant } from "../types";

export interface MapGenInput {
  size: number;
  /** 母港を置く象限。置かない象限の初期鉱山は中立になる */
  activeQuadrants: Quadrant[];
}

export interface MapGenMine extends Pick<Mine, "kind" | "pos" | "level"> {
  /** 初期鉱山ならその象限。中立鉱山は null */
  homeOf: Quadrant | null;
}

export interface MapGenOutput {
  map: MapState;
  /** 全 4 象限分の母港位置(使わない象限の位置も返す) */
  hqs: Record<Quadrant, Coord>;
  mines: MapGenMine[];
  chests: Pick<Chest, "tier" | "pos">[];
}

/**
 * マップ生成器。乱数は必ず引数の rng から取ること(決定論)。
 * 生成器を変えたら rulesVersion を上げる(古いリプレイが再現できなくなるため)。
 */
export type MapGenerator = (rng: RngHolder, input: MapGenInput) => MapGenOutput;
