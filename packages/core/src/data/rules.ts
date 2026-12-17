import type { MineKind, Resources } from "../types";

/**
 * ルール定数(design.md の初期値)。バランス調整はここと ships.ts を触る。
 * コード側に数値を直書きしないこと。
 */
export const RULES = {
  startResources: { gold: 100, iron: 30, powder: 20 } satisfies Resources,
  /** 手番順の 1〜4 番手に加える金(§3.2) */
  turnOrderGoldBonus: [0, 10, 20, 30],
  /** 初期艦の枠(M13 から、国の艦に読み替える) */
  startShips: ["destroyer", "patrol"] as const,
  startHandSize: 3,
  handLimit: 5,
  /** 手札を 1 枚売ったときに得る金 */
  cardSellGold: 5,

  roundLimit: 40,
  turnTimeSec: 120,
  /** オンライン時、この回数連続でタイムアウトしたら AI 代行(core は回数を数えるだけ) */
  timeoutsBeforeAi: 3,

  hq: { hp: 100, arm: 4, atk: 12, rng: 3, powder: 2, goldIncome: 5 },
  dock: { initialSlots: 1, maxSlots: 2, expandCost: 100 },
  fleetCap: 6,
  buildCancelRefundRate: 0.5,

  /** 鉱山収入 [Lv1, Lv2, Lv3] */
  mineIncome: {
    gold: [{ gold: 7 }, { gold: 11 }, { gold: 15 }],
    iron: [{ iron: 3 }, { iron: 5 }, { iron: 7 }],
    rich: [{ gold: 7, iron: 3 }],
  } satisfies Record<MineKind, Partial<Resources>[]>,
  /** 強化費用(金)。index = 強化後のレベル */
  mineUpgradeCost: { 2: 50, 3: 100 } as Record<number, number>,

  market: { ironPrice: 3, powderPrice: 2, ironSellPrice: 1 },

  /** 劣勢補正: 生存者がこの人数以上のとき、スコア最下位の収入を増やす */
  underdog: { minAlive: 3, incomeRate: 0.2 },

  /** 脱落者の資源のうち、とどめを刺した側が得る割合 */
  eliminationLootRate: 0.5,

  repair: { rate: 0.25, hpPerIron: 5 },

  score: { mineLevel: 20, fleetValue: 0.2, sunkValue: 0.3, hqHp: 0.5 },

  /** 指揮官(design.md §9.3、docs/m4-1-commanders.md) */
  commander: {
    /** 開始時に配られる候補の数 */
    offers: 3,
    /** オーラの半径(旗艦からの距離) */
    auraRadius: 2,
    /** 旗艦が沈んだときの負傷: 自分の手番がこの回数始まると母港で復帰 */
    injuryTurns: 3,
    /** レベルが上がる撃沈数 [Lv2, Lv3] */
    levelKills: [2, 5],
    /** Lv2 以上: スキルのクールダウン −1 */
    lv2CooldownCut: 1,
    /** Lv3: オーラの半径 +1 */
    lv3AuraBonus: 1,
    /** クールダウンの下限 */
    minCooldown: 1,
  },
} as const;

/** 金換算 = 金 + 鉄 × 鉄の購入価格 */
export function goldEquivalent(cost: { iron: number; gold: number }): number {
  return cost.gold + cost.iron * RULES.market.ironPrice;
}
