import { activeCommander, inCommanderAura } from "../commander";
import { getCardDef } from "../data/cards";
import { getCommanderDef } from "../data/commanders";
import { getNationDef } from "../data/nations";
import { getShipClass } from "../data/ships";
import { MEDALS, medalMods, medalRank, shipKills } from "../data/medals";
import { shipRefit } from "../data/refits";
import type { ActiveEffect, FieldTag, Mod } from "../effects/dsl";
import { compileMods } from "../effects/compile";
import { shipsOf } from "../queries";
import type { GameState, PlayerId, Ship } from "../types";
import { TRAIT_REGISTRY } from "./registry";
import type { ModifierSource, MutableStats } from "./types";

/**
 * 補正の発生源の集め方(docs/m3-1-effects-dsl.md §4)。
 *   艦の発生源       = 特性 → 勲章 → 改装 → 国のパッシブ(ship)→ フィールド(無視するタグを除く)→ その艦に効く効果(ship / ownShips)→ 指揮官のオーラ
 *   プレイヤーの発生源 = 自艦の特性 → 国のパッシブ(player)→ フィールド → その人に効く効果(player)→ 指揮官のパッシブ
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

/**
 * 場のフィールドの、pid(その人・その人の艦)に効く発生源(無ければ null)。pid = null は全員に効く分だけ。
 * 全員に効く mods と、出した人だけの owner / 出した人以外の others を、その人に合わせて選ぶ。
 */
export function fieldSource(state: GameState, pid: PlayerId | null): { source: ModifierSource; tags: readonly FieldTag[] } | null {
  if (!state.field) return null;
  const def = getCardDef(state.field.defId);
  if (!def?.field) return null;
  const f = def.field;
  const scoped = pid === null ? undefined : pid === state.field.owner ? f.owner : f.others;
  const mods = !scoped?.length ? f.mods : !f.mods?.length ? scoped : mergedCached(f.mods, scoped);
  if (!mods?.length) return null;
  return { source: compileCached(def.name, mods), tags: f.tags ?? [] };
}

/** mods + scoped の連結(同じ組なら同じ配列。compileCached の鍵にするため) */
const merged = new WeakMap<readonly Mod[], WeakMap<readonly Mod[], Mod[]>>();
function mergedCached(a: readonly Mod[], b: readonly Mod[]): Mod[] {
  let inner = merged.get(a);
  if (!inner) merged.set(a, (inner = new WeakMap()));
  let m = inner.get(b);
  if (!m) inner.set(b, (m = [...a, ...b]));
  return m;
}

function effectSource(e: ActiveEffect): ModifierSource {
  return compileCached(e.label, e.mods);
}

function traitSources(ship: Ship): ModifierSource[] {
  const def = getShipClass(ship.classId);
  if (!def) throw new Error(`unknown ship class ${ship.classId}`);
  return def.traits.map((t) => TRAIT_REGISTRY[t]);
}

/** 勲章の発生源(勲章が無ければ null)。段階までの効果をまとめた 1 つ */
function medalSource(ship: Ship): ModifierSource | null {
  const rank = medalRank(shipKills(ship));
  return rank === 0 ? null : compileCached(MEDALS[rank - 1]!.name, medalMods(rank));
}

/** 国のパッシブの発生源(国なし・その種類のパッシブが無ければ null) */
function nationSource(state: GameState, pid: PlayerId, kind: "ship" | "player"): ModifierSource | null {
  const def = getNationDef(state.players[pid]?.nation);
  const mods = def?.passive[kind];
  return def && mods?.length ? compileCached(def.passive.name, mods) : null;
}

/** その艦に効く補正の発生源を、決まった順で返す */
export function sourcesFor(state: GameState, ship: Ship): ModifierSource[] {
  const out = traitSources(ship);
  const ignored = new Set(out.flatMap((s) => s.ignoreFieldTags ?? []));
  const medal = medalSource(ship);
  if (medal) out.push(medal);
  const refit = shipRefit(ship);
  if (refit?.mods.length) out.push(compileCached(refit.name, refit.mods));
  const n = nationSource(state, ship.owner, "ship");
  if (n) out.push(n);
  const f = fieldSource(state, ship.owner);
  if (f) {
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
  const n = nationSource(state, pid, "player");
  if (n) out.push(n);
  const f = fieldSource(state, pid);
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
