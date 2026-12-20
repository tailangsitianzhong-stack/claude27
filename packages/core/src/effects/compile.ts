/**
 * DSL(effects/dsl.ts)→ ModifierSource(traits/types.ts)の変換器。
 * 戦闘・移動・経済の処理は ModifierSource しか見ないので、DSL を足しても処理の側は変わらない。
 */
import { getShipClass, isNamedShip } from "../data/ships";
import { distance, sameLine } from "../geometry";
import type { AttackContext, AttackMods, ModifierSource, MutableStats } from "../traits/types";
import type { Coord, Ship } from "../types";
import type { Cond, Mod } from "./dsl";

const unitPosOf = (ctx: AttackContext, which: "attacker" | "target"): Coord => {
  const u = ctx[which];
  return u.kind === "ship" ? u.ship.pos : ctx.state.players[u.owner]!.hq.pos;
};

/** 攻撃側の素の ATK(母港は規則の値。大艦巨砲は艦だけが対象なので、母港は 0 とみなす) */
const attackerBaseAtk = (ctx: AttackContext): number =>
  ctx.attacker.kind === "ship" ? (getShipClass(ctx.attacker.ship.classId)?.atk ?? 0) : 0;

/** 条件をすべて満たすか */
export function test(ctx: AttackContext, when: readonly Cond[] | undefined): boolean {
  for (const c of when ?? []) {
    if ("distance" in c) {
      const { eq, min, max } = c.distance;
      if (eq !== undefined && ctx.distance !== (eq === "range" ? ctx.effectiveRange : eq)) return false;
      if (min !== undefined && ctx.distance < min) return false;
      if (max !== undefined && ctx.distance > max) return false;
    } else if ("sameLine" in c) {
      const a = unitPosOf(ctx, "attacker"), t = unitPosOf(ctx, "target");
      if (!sameLine(ctx.state.map, a, t)) return false;
    } else if ("movedAtLeast" in c) {
      if (ctx.attacker.kind !== "ship" || ctx.attacker.ship.moveUsed < c.movedAtLeast) return false;
    } else if ("target" in c) {
      if (ctx.target.kind !== c.target) return false;
    } else if ("attackerAtkAtLeast" in c) {
      if (attackerBaseAtk(ctx) < c.attackerAtkAtLeast) return false;
    } else if ("tag" in c) {
      if (!ctx.tags.has(c.tag)) return false;
    } else {
      throw new Error(`unknown condition ${JSON.stringify(c)}`);
    }
  }
  return true;
}

/** atk / arm / factor / ignoreArmor を補正の入れ物へ積む */
function push(mods: AttackMods, label: string, m: { atk?: number; arm?: number; factor?: number; ignoreArmor?: true }): void {
  if (m.atk) mods.atkFlat.push({ source: label, value: m.atk });
  if (m.arm) mods.armFlat.push({ source: label, value: m.arm });
  if (m.ignoreArmor) mods.ignoreArmor.push({ source: label, value: 1 });
  if (m.factor !== undefined && m.factor !== 1) mods.damageFactor.push({ source: label, value: m.factor });
}

const attackerShip = (ctx: AttackContext): Ship | null => (ctx.attacker.kind === "ship" ? ctx.attacker.ship : null);
const targetShip = (ctx: AttackContext): Ship | null => (ctx.target.kind === "ship" ? ctx.target.ship : null);

/** 「self の半径 radius 以内の、self 以外の味方艦か」 */
const isNearAlly = (ctx: AttackContext, self: Ship, other: Ship | null, radius: number): boolean =>
  !!other && other.id !== self.id && other.owner === self.owner && distance(ctx.state.map, other.pos, self.pos) <= radius;

/**
 * DSL の補正の並びを、1 つの ModifierSource にまとめる。
 * label は内訳表示に出る名前(特性名・カード名)。
 */
export function compileMods(label: string, mods: readonly Mod[]): ModifierSource {
  const src: ModifierSource = { label };
  const attack: Extract<Mod, { on: "attack" }>[] = [];
  const defend: Extract<Mod, { on: "defend" }>[] = [];
  const allyAttack: Extract<Mod, { on: "allyAttack" }>[] = [];
  const allyDefend: Extract<Mod, { on: "allyDefend" }>[] = [];
  const stats: Extract<Mod, { on: "stats" }>[] = [];
  const moveCost: Extract<Mod, { on: "moveCost" }>[] = [];
  const market: Extract<Mod, { on: "market" }>[] = [];
  const mineIncome: Extract<Mod, { on: "income" }>[] = [];

  for (const m of mods) {
    switch (m.on) {
      case "attack": attack.push(m); break;
      case "defend": defend.push(m); break;
      case "allyAttack": allyAttack.push(m); break;
      case "allyDefend": allyDefend.push(m); break;
      case "stats": stats.push(m); break;
      case "moveCost": moveCost.push(m); break;
      case "market": market.push(m); break;
      case "income":
        if (m.mineKind) mineIncome.push(m);
        if (m.rate !== undefined) src.incomeRate = (src.incomeRate ?? 1) * m.rate;
        break;
      case "splash":
        src.splashFactor = Math.max(src.splashFactor ?? 0, m.factor);
        if (m.boost) src.splashBoost = (src.splashBoost ?? 0) + m.boost;
        break;
      case "untargetable": src.untargetable = true; break;
      case "moveAfterAction": src.canMoveAfterAction = true; break;
      case "ignoreFieldTags": src.ignoreFieldTags = [...(src.ignoreFieldTags ?? []), ...m.tags]; break;
      case "buildCost": {
        const { rate, generalOnly, hulls } = m;
        src.buildCostRate = (_s, _o, def) => ((generalOnly && isNamedShip(def)) || (hulls && !hulls.includes(def.model.hull)) ? 1 : rate);
        break;
      }
      case "lootRate": src.eliminationLootRate = Math.max(src.eliminationLootRate ?? 0, m.rate); break;
      case "rule":
        if (m.noHqAttack) src.forbidsHqAttack = true;
        if (m.protectHq) src.protectsHq = true;
        break;
      case "chest": src.chestBlueprintBonus = (src.chestBlueprintBonus ?? 0) + m.blueprint; break;
      case "bounty": src.sinkGold = (src.sinkGold ?? 0) + m.gold; break;
      default: throw new Error(`unknown mod ${JSON.stringify(m)}`);
    }
  }

  if (attack.length) {
    src.attackerMods = (ctx, out) => {
      if (ctx.kind !== "main") return;
      for (const m of attack) {
        if (!test(ctx, m.when)) continue;
        push(out, label, m);
        if (m.addTag) ctx.tags.add(m.addTag);
      }
    };
  }
  if (defend.length) {
    src.defenderMods = (ctx, out) => {
      for (const m of defend) if (test(ctx, m.when)) push(out, label, m);
    };
  }
  if (allyAttack.length) {
    src.allyAttackerMods = (ctx, self, out) => {
      if (ctx.kind !== "main") return;
      for (const m of allyAttack) if (isNearAlly(ctx, self, attackerShip(ctx), m.radius) && test(ctx, m.when)) push(out, label, m);
    };
  }
  if (allyDefend.length) {
    src.allyDefenderMods = (ctx, self, out) => {
      for (const m of allyDefend) if (isNearAlly(ctx, self, targetShip(ctx), m.radius) && test(ctx, m.when)) push(out, label, m);
    };
  }
  if (stats.length) {
    src.statMods = (_state, _ship, s: MutableStats) => {
      for (const m of stats) {
        s.mov += m.mov ?? 0;
        s.rng += m.rng ?? 0;
        s.powder += m.powder ?? 0;
      }
    };
  }
  if (moveCost.length) {
    src.moveCost = (ship, terrain, base) => {
      let cost = base;
      for (const m of moveCost) {
        if (m.terrain !== terrain) continue;
        if (m.hulls && !m.hulls.includes(getShipClass(ship.classId)?.model.hull ?? "battleship")) continue;
        if (m.set !== undefined) cost = m.set;
        if (m.max !== undefined) cost = Math.min(cost, m.max);
        if (m.add !== undefined) cost += m.add;
      }
      return Math.max(1, cost);
    };
  }
  if (market.length) {
    src.marketPrice = (item, base) => market.reduce((p, m) => (m.item === item ? m.price : p), base);
  }
  if (mineIncome.length) {
    src.mineIncome = (mine, inc) => {
      for (const m of mineIncome) {
        if (m.mineKind !== mine.kind) continue;
        inc.gold += m.gold ?? 0;
        inc.iron += m.iron ?? 0;
      }
    };
  }
  return src;
}
