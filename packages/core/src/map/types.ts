import type { RngHolder } from "../rng";
import type { Chest, Coord, Grid, MapState, Mine, Quadrant } from "../types";

export interface MapGenInput {
  size: number;
  /** 省略時は square */
  grid?: Grid;
  /** 母港を置く象限。置かない象限の初期鉱山は中立になる */
  activeQuadrants: Quadrant[];
}

export interface MapGenMine extends Pick<Mine, "kind" | "pos" | "level"> {
  /** 初期鉱山ならその象限。中立鉱山は null */
  homeOf: Quadrant | null;
}

export interface MapGenOutput {
  map: MapState;
  /** 全席分の母港位置(使わない象限の位置も返す)。六角の三角盤は席 0〜2 */
  hqs: Partial<Record<Quadrant, Coord>>;
  mines: MapGenMine[];
  chests: Pick<Chest, "tier" | "pos">[];
}

/**
 * マップ生成器。乱数は必ず引数の rng から取ること(決定論)。
 * 生成器を変えたら rulesVersion を上げる(古いリプレイが再現できなくなるため)。
 */
export type MapGenerator = (rng: RngHolder, input: MapGenInput) => MapGenOutput;
