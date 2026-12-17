import { CHEST_DROP, PITY, chestProbabilities } from "@kantai/core";

export type ChestTierNo = 1 | 2 | 3;

export interface ChestOdds {
  tier: ChestTierNo;
  /** 全体に対する割合(%。整数に丸める) */
  resource: number;
  card: number;
  blueprint: number;
  /** 設計図のレア度ごとの、全体に対する割合(%) */
  rarity: { rarity: string; pct: number }[];
  /** 救済ボーナス(%)。設計図が出るまで外れるたびに増える */
  pity: number;
  pityCap: number;
}

/** 宝箱の確率表(救済ボーナス込み。実際の抽選と同じ chestProbabilities から出す) */
export function chestOdds(tier: ChestTierNo, pityBonusPct: number): ChestOdds {
  const p = chestProbabilities(tier, pityBonusPct);
  const weights = Object.entries(CHEST_DROP[tier].rarity) as [string, number][];
  const sum = weights.reduce((a, [, w]) => a + w, 0) || 1;
  return {
    tier,
    resource: Math.round(p.resource * 100),
    card: Math.round(p.card * 100),
    blueprint: Math.round(p.blueprint * 100),
    rarity: weights.map(([rarity, w]) => ({ rarity, pct: Math.round((p.blueprint * w * 100) / sum) })),
    pity: pityBonusPct,
    pityCap: PITY.cap,
  };
}
