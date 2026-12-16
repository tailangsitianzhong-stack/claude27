import { activeCommander, inCommanderAura } from "../commander";
import { getCardDef } from "../data/cards";
import { getCommanderDef } from "../data/commanders";
import { getShipClass } from "../data/ships";
import type { ActiveEffect, FieldTag, Mod } from "../effects/dsl";
import { compileMods } from "../effects/compile";
import { shipsOf } from "../queries";
import type { GameState, PlayerId, Ship } from "../types";
import { TRAIT_REGISTRY } from "./registry";
import type { ModifierSource, MutableStats } from "./types";

/**
 * 補正の発生源の集め方(docs/m3-1-effects-dsl.md §4)。
 *   艦の発生源       = 特性 → フィールド(無視するタグを除く)→ その艦に効く効果(ship / ownShips)→ 指揮官のオーラ
 *   プレイヤーの発生源 = 自艦の特性 → フィールド → その人に効く効果(player)→ 指揮官のパッシブ
 */

/** DSL のコンパイル結果のキャッシュ(同じ配列なら同じ発生源) */
const compiled = new WeakMap<readonly Mod[], ModifierSource>();
function compileCached(label: string, mods: readonly Mod[]): ModifierSource {
  let src = compiled.get(mods);
  if (!src) {
    src = compileMods(label, mods);
    compiled.set(mods, src);
  }
  return src;
}

/** 場のフィールドの発生源(無ければ null) */
export function fieldSource(state: GameState): { source: ModifierSource; tags: readonly FieldTag[] } | null {
  if (!state.field) return null;
  const def = getCardDef(state.field.defId);
  if (!def?.field) return null;
  return { source: compileCached(def.name, def.field.mods), tags: def.field.tags ?? [] };
}

function effectSource(e: ActiveEffect): ModifierSource {
  return compileCached(e.label, e.mods);
}

function traitSources(ship: Ship): ModifierSource[] {
  const def = getShipClass(ship.classId);
  if (!def) throw new Error(`unknown ship class ${ship.classId}`);
  return def.traits.map((t) => TRAIT_REGISTRY[t]);
}

/** その艦に効く補正の発生源を、決まった順で返す */
export function sourcesFor(state: GameState, ship: Ship): ModifierSource[] {
  const out = traitSources(ship);
  const f = fieldSource(state);
  if (f) {
    const ignored = new Set(out.flatMap((s) => s.ignoreFieldTags ?? []));
    if (!f.tags.some((t) => ignored.has(t))) out.push(f.source);
  }
  for (const e of state.effects ?? []) {
    const sc = e.scope;
    if (("ship" in sc && sc.ship === ship.id) || ("ownShips" in sc && sc.ownShips === ship.owner)) out.push(effectSource(e));
  }
  const aura = commanderAura(state, ship);
  if (aura) out.push(aura);
  return out;
}

/**
 * プレイヤー単位で効く発生源(建造費・市場価格・収入)。
 * 自艦の特性(弩級の祖など)→ フィールド → その人の経済に効く効果。
 */
export function playerSources(state: GameState, pid: PlayerId): ModifierSource[] {
  const out = shipsOf(state, pid).flatMap(traitSources);
  const f = fieldSource(state);
  if (f) out.push(f.source);
  for (const e of state.effects ?? []) if ("player" in e.scope && e.scope.player === pid) out.push(effectSource(e));
  const a = state.players[pid]?.commander ? activeCommander(state, pid) : null;
  if (a?.def.passive) out.push(compileCached(a.def.name, a.def.passive));
  return out;
}

/** その艦に効く、自分の指揮官のオーラ(オーラの外・負傷中・母港なら null) */
function commanderAura(state: GameState, ship: Ship): ModifierSource | null {
  const cmd = state.players[ship.owner]?.commander;
  if (!cmd || cmd.shipId === null) return null;
  const def = getCommanderDef(cmd.defId);
  if (!def?.aura || !inCommanderAura(state, ship)) return null;
  return compileCached(def.name, def.aura);
}

/** 特性・フィールド・効果による補正後の能力値(移動力・射程・火薬消費)。下限は MOV 0・RNG 1・火薬 1 */
export function effectiveStats(state: GameState, ship: Ship): MutableStats {
  const def = getShipClass(ship.classId);
  if (!def) throw new Error(`unknown ship class ${ship.classId}`);
  const stats: MutableStats = { mov: def.mov, rng: def.rng, powder: def.powder };
  for (const s of sourcesFor(state, ship)) s.statMods?.(state, ship, stats);
  stats.mov = Math.max(0, stats.mov);
  stats.rng = Math.max(1, stats.rng);
  stats.powder = Math.max(1, stats.powder);
  return stats;
}
