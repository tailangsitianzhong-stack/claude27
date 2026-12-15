import type { Resources } from "../types";
import type { Rarity } from "./ships";

/** 宝箱のドロップテーブル(design.md §8.1)。バランス調整はここだけ触る */
export const CHEST_DROP: Record<
  1 | 2 | 3,
  { resource: number; card: number; blueprint: number; rarity: Partial<Record<Rarity, number>> }
> = {
  1: { resource: 0.6, card: 0.3, blueprint: 0.1, rarity: { U: 1 } },
  2: { resource: 0.4, card: 0.3, blueprint: 0.3, rarity: { U: 0.5, R: 0.4, SR: 0.1 } },
  3: { resource: 0.2, card: 0.2, blueprint: 0.6, rarity: { R: 0.4, SR: 0.4, LR: 0.2 } },
};

/** T1 の資源量。T2 は 2 倍、T3 は 3 倍。種類は 1 つだけランダムに出る */
export const CHEST_RESOURCE: Resources = { gold: 30, iron: 10, powder: 10 };
export const CHEST_TIER_MULTIPLIER: Record<1 | 2 | 3, number> = { 1: 1, 2: 2, 3: 3 };

/** 抽選したレアリティの設計図が尽きたとき、1 段下のレアリティで引き直す */
export const RARITY_DOWN: Partial<Record<Rarity, Rarity>> = { LR: "SR", SR: "R", R: "U" };

/** 設計図が 1 枚も残っていないとき、資源の量にかける倍率 */
export const EXHAUSTED_MULTIPLIER = 3;

/** 救済: 設計図以外が出るたびに設計図の確率が上がる(%)。設計図を得るとリセット */
export const PITY = { step: 10, cap: 30 };
