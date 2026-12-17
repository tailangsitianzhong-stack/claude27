import { CARD_DEFS, CHEST_DROP, CHEST_RESOURCE, CHEST_TIER_MULTIPLIER, type GameEvent, type GameState, type PlayerId, type Rarity, SHIP_CLASSES, chestProbabilities, getShipClass } from "@kantai/core";

/**
 * 宝箱のルーレット(docs/m10-chest-roulette.md)に出す中身。開けた本人にだけ作る。
 * 何が出たかは、出来事(資源の増減・設計図の入手)と手札の差(カード)から取り出す。ルールには触れない。
 */
export type ChestItem =
  | { kind: "resource"; res: "gold" | "iron" | "powder"; amount: number }
  | { kind: "card"; defId: string }
  | { kind: "blueprint"; classId: string; rarity: Rarity };

export interface ChestReveal {
  chestId: string;
  tier: 1 | 2 | 3;
  /** 本当の結果 */
  item: ChestItem;
  /** ルーレットに流す駒の並び。strip[stopIndex] が本当の結果 */
  strip: ChestItem[];
  stopIndex: number;
}

/** 流す駒の数と、止まる位置(終わりの少し手前。止まった後ろにも駒が見える) */
export const STRIP_LENGTH = 44;
export const STOP_INDEX = 36;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** 開けた本人が見る中身。ほかの人(result が伏せられたイベント)・開けていない手では null */
export function chestRevealFor(events: readonly GameEvent[], before: GameState, after: GameState, viewer: PlayerId | null): ChestReveal | null {
  if (viewer === null) return null;
  const opened = events.find((e) => e.type === "ChestOpened" && e.player === viewer);
  if (!opened || opened.type !== "ChestOpened" || !opened.result) return null;
  let item: ChestItem | null = null;
  if (opened.result === "resources") {
    const ch = events.find((e) => e.type === "ResourcesChanged" && e.player === viewer && e.reason === "chest");
    if (ch?.type === "ResourcesChanged") {
      for (const res of ["gold", "iron", "powder"] as const) {
        const amount = ch.delta[res] ?? 0;
        if (amount > 0) item = { kind: "resource", res, amount };
      }
    }
  } else if (opened.result === "blueprint") {
    const bp = events.find((e) => e.type === "BlueprintAcquired" && e.player === viewer);
    if (bp?.type === "BlueprintAcquired") item = { kind: "blueprint", classId: bp.classId, rarity: getShipClass(bp.classId)?.rarity ?? "U" };
  } else {
    const had = new Set(before.players[viewer]?.hand ?? []);
    const id = (after.players[viewer]?.hand ?? []).find((c) => !had.has(c));
    const defId = id ? after.cards[id]?.defId : undefined;
    if (defId) item = { kind: "card", defId };
  }
  if (!item) return null;
  const tier = opened.tier;
  const r = rng(hash(opened.chestId) ^ (after.round * 7919));
  const bonus = before.players[viewer]?.pityBonus ?? 0;
  const strip = Array.from({ length: STRIP_LENGTH }, (_, i) => (i === STOP_INDEX ? item! : decoy(r, tier, bonus, after, item!)));
  return { chestId: opened.chestId, tier, item, strip, stopIndex: STOP_INDEX };
}

/** 見た目だけの駒。種類は実際の確率に沿う(惜しい演出はしない)。本当の結果と同じ駒が続けて並ばないようにはしない */
function decoy(r: () => number, tier: 1 | 2 | 3, pity: number, state: GameState, real: ChestItem): ChestItem {
  const p = chestProbabilities(tier, pity);
  const x = r();
  if (x < p.resource) {
    const res = (["gold", "iron", "powder"] as const)[Math.floor(r() * 3)]!;
    return { kind: "resource", res, amount: CHEST_RESOURCE[res] * CHEST_TIER_MULTIPLIER[tier] };
  }
  if (x < p.resource + p.card) return { kind: "card", defId: CARD_DEFS[Math.floor(r() * CARD_DEFS.length)]!.id };
  const rarities = Object.entries(CHEST_DROP[tier].rarity) as [Rarity, number][];
  let y = r() * rarities.reduce((s, [, w]) => s + w, 0);
  let rarity = rarities[0]![0];
  for (const [k, w] of rarities) {
    if ((y -= w) <= 0) {
      rarity = k;
      break;
    }
  }
  const pool = [...state.blueprintPool, ...(real.kind === "blueprint" ? [real.classId] : [])].filter((id) => SHIP_CLASSES[id]?.rarity === rarity);
  const all = Object.values(SHIP_CLASSES).filter((c) => c.rarity === rarity);
  const pick = pool.length > 0 ? pool[Math.floor(r() * pool.length)]! : all[Math.floor(r() * all.length)]?.id;
  return pick ? { kind: "blueprint", classId: pick, rarity } : { kind: "resource", res: "gold", amount: CHEST_RESOURCE.gold * CHEST_TIER_MULTIPLIER[tier] };
}
