/**
 * 宝箱の抽選(design.md §8)。state を書き換えない純粋な関数で、乱数だけを進める。
 * 結果を state に反映するのは handlers/explore.ts。
 */
import {
  CHEST_DROP,
  CHEST_RESOURCE,
  CHEST_TIER_MULTIPLIER,
  EXHAUSTED_MULTIPLIER,
  RARITY_DOWN,
} from "./data/chests";
import { TACTICAL_CARDS } from "./data/cards";
import { type Rarity, getShipClass } from "./data/ships";
import { type RngHolder, pick, pickWeighted } from "./rng";
import type { Resources, ShipClassId } from "./types";

export type ChestTier = 1 | 2 | 3;

export type ChestOutcome =
  | { kind: "resources"; resources: Partial<Resources>; exhausted?: boolean }
  | { kind: "card"; defId: string }
  | { kind: "blueprint"; classId: ShipClassId; rarity: Rarity };

/**
 * 救済ボーナス込みの確率。設計図の確率が上がった分は、資源とカードの確率から比例して減らす。
 * 例: T2 + 救済 30% → 設計図 60%、資源 約 23%、カード 約 17%
 */
export function chestProbabilities(tier: ChestTier, pityBonusPct: number) {
  const t = CHEST_DROP[tier];
  const blueprint = Math.min(1, t.blueprint + pityBonusPct / 100);
  const rest = t.resource + t.card;
  const scale = rest > 0 ? (1 - blueprint) / rest : 0;
  return { resource: t.resource * scale, card: t.card * scale, blueprint };
}

function rollResources(rng: RngHolder, tier: ChestTier, multiplier = 1): ChestOutcome {
  const kind = pick(rng, ["gold", "iron", "powder"] as const);
  return {
    kind: "resources",
    resources: { [kind]: CHEST_RESOURCE[kind] * CHEST_TIER_MULTIPLIER[tier] * multiplier },
    ...(multiplier > 1 ? { exhausted: true } : {}),
  };
}

/**
 * 宝箱 1 つの中身を決める。
 * `pool` は残っている名艦設計図の ID(試合内で唯一なので、取った設計図は呼び出し側が取り除く)。
 */
export function rollChest(
  rng: RngHolder,
  tier: ChestTier,
  pityBonusPct: number,
  pool: readonly ShipClassId[],
): ChestOutcome {
  const p = chestProbabilities(tier, pityBonusPct);
  const category = pickWeighted(rng, [
    { item: "resource" as const, weight: p.resource },
    { item: "card" as const, weight: p.card },
    { item: "blueprint" as const, weight: p.blueprint },
  ]);

  if (category === "resource") return rollResources(rng, tier);
  if (category === "card") return { kind: "card", defId: pick(rng, TACTICAL_CARDS).id };

  const rarityWeights = Object.entries(CHEST_DROP[tier].rarity) as [Rarity, number][];
  let rarity: Rarity | undefined = pickWeighted(
    rng,
    rarityWeights.map(([item, weight]) => ({ item, weight })),
  );
  while (rarity) {
    const candidates = pool.filter((id) => getShipClass(id)?.rarity === rarity);
    if (candidates.length > 0) return { kind: "blueprint", classId: pick(rng, candidates), rarity };
    rarity = RARITY_DOWN[rarity];
  }
  return rollResources(rng, tier, EXHAUSTED_MULTIPLIER);
}
