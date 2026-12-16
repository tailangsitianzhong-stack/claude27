/**
 * 艦の動きの数値(docs/m7-ship-motion-plan.md §8-2)。調整はここだけで行う。
 * 単位: 長さ = マス(ワールド座標の 1)、時間 = 秒、角度 = ラジアン。
 */
import type { HullType, ShipClassDef } from "@kantai/core";
import type { ShipMotion } from "./trajectory";

/** 最高速(マス/秒)と加速(マス/秒²)。減速は加速の DECEL_RATIO 倍(止まるのは手前から素早く) */
export const HULL_SPEED: Readonly<Record<HullType, { maxSpeed: number; accel: number }>> = {
  patrol: { maxSpeed: 9, accel: 12 },
  destroyer: { maxSpeed: 8, accel: 11 },
  cruiser: { maxSpeed: 7.5, accel: 10 },
  battleship: { maxSpeed: 7, accel: 8 },
};
export const DECEL_RATIO = 1.4;

/** 旋回半径 = 艦の長さ × TURN_RADIUS_RATIO(大回り)。食い込むときは MIN_TURN_RADIUS_RATIO まで縮める */
export const TURN_RADIUS_RATIO = 1.0;
export const MIN_TURN_RADIUS_RATIO = 0.55;
/** 縮めるときの 1 回の倍率 */
export const TURN_RADIUS_SHRINK = 0.85;

/** 曲がり角では最高速のこの割合まで落とす */
export const CORNER_SPEED_RATIO = 0.6;
/** 追いかける目標点を、経路の上で何マス先に置くか(旋回半径に比例。範囲で切る) */
export const LOOKAHEAD_PER_RADIUS = 1.4;
export const LOOKAHEAD_MIN = 0.5;
export const LOOKAHEAD_MAX = 1.5;

/** 1 回の移動の上限(秒)。超えるなら全体を速める */
export const MAX_MOVE_SECONDS = 2.0;
/** 姿勢を記録する時間の刻み */
export const MOTION_DT = 1 / 60;

/** 艦の長さ(models/ship.ts の shipDimensions と同じ式) */
export const shipLength = (def: Pick<ShipClassDef, "model">): number => 0.4 + def.model.length * 0.55;

/** 艦種の動きの性能 */
export function motionFor(def: Pick<ShipClassDef, "model">): ShipMotion {
  const { maxSpeed, accel } = HULL_SPEED[def.model.hull];
  const L = shipLength(def);
  return { turnRadius: L * TURN_RADIUS_RATIO, minTurnRadius: L * MIN_TURN_RADIUS_RATIO, maxSpeed, accel, decel: accel * DECEL_RATIO };
}
