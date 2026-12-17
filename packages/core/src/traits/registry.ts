import { TS, TRAIT_PARAMS as P } from "../data/traits";
import type { TraitId } from "../data/ships";
import type { Mod } from "../effects/dsl";
import { compileMods } from "../effects/compile";
import type { Ship } from "../types";
import type { AttackContext, ModifierSource } from "./types";

const attackerShip = (ctx: AttackContext): Ship | null => (ctx.attacker.kind === "ship" ? ctx.attacker.ship : null);
const num = (ship: Ship, key: string) => ship.traitState[key] ?? 0;

/**
 * 特性の効果 DSL(docs/m3-1-effects-dsl.md)。数値は data/traits.ts の TRAIT_PARAMS。
 * DSL で書けない特性(状態を持つもの)だけ、下の TRAIT_HOOKS にフックで書く。
 */
export const TRAIT_MODS: Partial<Record<TraitId, { label: string; mods: Mod[] }>> = {
  torpedo: {
    label: "雷撃",
    mods: [{ on: "attack", when: [{ distance: { eq: P.torpedo.distance } }], atk: P.torpedo.atkBonus, ignoreArmor: true, addTag: "torpedo" }],
  },
  escort: { label: "護衛", mods: [{ on: "allyDefend", radius: 1, when: [{ tag: "torpedo" }], factor: P.escort.factor }] },
  t_crossing: { label: "T字戦法", mods: [{ on: "attack", when: [{ sameLine: true }], atk: P.t_crossing.atkBonus }] },
  dreadnought_origin: { label: "弩級の祖", mods: [{ on: "buildCost", rate: P.dreadnought_origin.costRate, generalOnly: true }] },
  long_range_hit: { label: "遠距離命中", mods: [{ on: "attack", when: [{ distance: { eq: "range" } }], atk: P.long_range_hit.atkBonus }] },
  battlecruiser: { label: "巡洋戦艦", mods: [{ on: "attack", when: [{ movedAtLeast: P.battlecruiser.minMove }], atk: P.battlecruiser.atkBonus }] },
  thin_deck: { label: "薄い甲板", mods: [{ on: "defend", when: [{ distance: { min: P.thin_deck.minDistance } }], factor: P.thin_deck.factor }] },
  // 指揮官まわりの効果(オーラ範囲 +1、スキルの CD −1)は M4 で足す
  combined_fleet_flagship: {
    label: "連合艦隊旗艦",
    mods: [{ on: "allyAttack", radius: P.combined_fleet_flagship.radius, atk: P.combined_fleet_flagship.atkBonus }],
  },
  precision_fire: { label: "精密射撃", mods: [{ on: "attack", when: [{ distance: { min: P.precision_fire.minDistance } }], ignoreArmor: true }] },
  all_weather: {
    label: "全天候艦",
    mods: [
      { on: "moveCost", terrain: "shoal", max: P.all_weather.shoalCost },
      { on: "ignoreFieldTags", tags: ["weather"] },
    ],
  },
  surrender_signing: {
    label: "降伏調印",
    mods: [
      { on: "attack", when: [{ target: "hq" }], atk: P.surrender_signing.hqAtkBonus },
      { on: "lootRate", rate: P.surrender_signing.lootRate },
    ],
  },
  main_gun_46cm: { label: "46cm主砲", mods: [{ on: "splash", factor: P.main_gun_46cm.splashFactor }] },
  fast_battleship: { label: "高速戦艦", mods: [{ on: "moveAfterAction" }] },
  // 雷撃の印は同じ艦の torpedo が先に付ける(特性は並び順に評価される)
  oxygen_torpedo: { label: "酸素魚雷", mods: [{ on: "attack", when: [{ tag: "torpedo" }], atk: P.oxygen_torpedo.atkBonus }] },
};

/** DSL で書けない特性(状態を持つもの・他のハンドラの規則) */
const TRAIT_HOOKS: Partial<Record<TraitId, ModifierSource>> = {
  // 探索ハンドラ側で実装(handlers/explore.ts)
  nimble: { label: "身軽" },

  veteran: {
    label: "歴戦",
    attackerMods(ctx, mods) {
      const ship = attackerShip(ctx);
      if (!ship || ctx.kind !== "main") return;
      const record = num(ship, TS.battleRecord);
      for (const tier of P.veteran.tiers) {
        if (record >= tier.minRecord) mods.atkFlat.push({ source: `歴戦(戦歴${tier.minRecord}以上)`, value: tier.atkBonus });
      }
    },
    afterAttack(_state, ship) {
      ship.traitState[TS.battleRecord] = num(ship, TS.battleRecord) + 1;
    },
  },

  unsinkable: {
    label: "不沈艦",
    preventSinking: {
      available: (_state, ship) => num(ship, TS.unsinkableUsed) === 0,
      consume: (ship) => {
        ship.traitState[TS.unsinkableUsed] = 1;
      },
    },
  },
};

/** 特性 ID → 補正の発生源 */
export const TRAIT_REGISTRY = Object.fromEntries(
  [...Object.entries(TRAIT_MODS).map(([id, t]) => [id, compileMods(t!.label, t!.mods)] as const), ...Object.entries(TRAIT_HOOKS)],
) as Record<TraitId, ModifierSource>;
