import { TS, TRAIT_PARAMS as P } from "../data/traits";
import { type TraitId, isNamedShip } from "../data/ships";
import { manhattan } from "../geometry";
import type { Ship } from "../types";
import type { AttackContext, ModifierSource } from "./types";

const attackerShip = (ctx: AttackContext): Ship | null => (ctx.attacker.kind === "ship" ? ctx.attacker.ship : null);
const sharesLine = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x || a.y === b.y;
const num = (ship: Ship, key: string) => ship.traitState[key] ?? 0;

/** 特性 ID → 補正の発生源。数値は data/traits.ts */
export const TRAIT_REGISTRY: Record<TraitId, ModifierSource> = {
  // 探索ハンドラ側で実装(handlers/explore.ts)
  nimble: { label: "身軽" },

  torpedo: {
    label: "雷撃",
    attackerMods(ctx, mods) {
      if (ctx.kind !== "main" || ctx.distance !== P.torpedo.distance) return;
      mods.atkFlat.push({ source: "雷撃", value: P.torpedo.atkBonus });
      mods.ignoreArmor.push({ source: "雷撃", value: 1 });
      ctx.tags.add("torpedo");
    },
  },

  escort: {
    label: "護衛",
    allyDefenderMods(ctx, _self, mods) {
      if (ctx.tags.has("torpedo")) mods.damageFactor.push({ source: "護衛", value: P.escort.factor });
    },
  },

  t_crossing: {
    label: "T字戦法",
    attackerMods(ctx, mods) {
      const ship = attackerShip(ctx);
      if (!ship || ctx.kind !== "main") return;
      const targetPos = ctx.target.kind === "ship" ? ctx.target.ship.pos : ctx.state.players[ctx.target.owner]!.hq.pos;
      if (sharesLine(ship.pos, targetPos)) mods.atkFlat.push({ source: "T字戦法", value: P.t_crossing.atkBonus });
    },
  },

  dreadnought_origin: {
    label: "弩級の祖",
    buildCostRate: (_state, _owner, def) => (isNamedShip(def) ? 1 : P.dreadnought_origin.costRate),
  },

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

  long_range_hit: {
    label: "遠距離命中",
    attackerMods(ctx, mods) {
      if (ctx.kind === "main" && ctx.distance === ctx.effectiveRange) {
        mods.atkFlat.push({ source: "遠距離命中", value: P.long_range_hit.atkBonus });
      }
    },
  },

  battlecruiser: {
    label: "巡洋戦艦",
    attackerMods(ctx, mods) {
      const ship = attackerShip(ctx);
      if (ship && ctx.kind === "main" && ship.moveUsed >= P.battlecruiser.minMove) {
        mods.atkFlat.push({ source: "巡洋戦艦", value: P.battlecruiser.atkBonus });
      }
    },
  },

  thin_deck: {
    label: "薄い甲板",
    defenderMods(ctx, mods) {
      if (ctx.distance >= P.thin_deck.minDistance) mods.damageFactor.push({ source: "薄い甲板", value: P.thin_deck.factor });
    },
  },

  // 指揮官まわりの効果(オーラ範囲 +1、スキルの CD −1)は M4 で足す
  combined_fleet_flagship: {
    label: "連合艦隊旗艦",
    allyAttackerMods(ctx, self, mods) {
      const ship = attackerShip(ctx);
      if (!ship || ctx.kind !== "main" || ship.id === self.id || ship.owner !== self.owner) return;
      if (manhattan(ship.pos, self.pos) > P.combined_fleet_flagship.radius) return;
      mods.atkFlat.push({ source: "連合艦隊旗艦", value: P.combined_fleet_flagship.atkBonus });
    },
  },

  precision_fire: {
    label: "精密射撃",
    attackerMods(ctx, mods) {
      if (ctx.kind === "main" && ctx.distance >= P.precision_fire.minDistance) {
        mods.ignoreArmor.push({ source: "精密射撃", value: 1 });
      }
    },
  },

  all_weather: {
    label: "全天候艦",
    moveCost: (_ship, terrain, base) => (terrain === "shoal" ? Math.min(base, P.all_weather.shoalCost) : base),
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

  surrender_signing: {
    label: "降伏調印",
    attackerMods(ctx, mods) {
      if (ctx.kind === "main" && ctx.target.kind === "hq") {
        mods.atkFlat.push({ source: "降伏調印", value: P.surrender_signing.hqAtkBonus });
      }
    },
    eliminationLootRate: P.surrender_signing.lootRate,
  },

  main_gun_46cm: { label: "46cm主砲", splashFactor: P.main_gun_46cm.splashFactor },

  fast_battleship: { label: "高速戦艦", canMoveAfterAction: true },
};
