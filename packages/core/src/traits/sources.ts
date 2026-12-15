import { getShipClass } from "../data/ships";
import { shipsOf } from "../queries";
import type { GameState, PlayerId, Ship } from "../types";
import { TRAIT_REGISTRY } from "./registry";
import type { ModifierSource, MutableStats } from "./types";

/**
 * その艦に効く補正の発生源を、決まった順で返す。
 * M3・M4 では、ここに指揮官・フィールド・一時効果の発生源を足す(詳細は docs/m1-4-traits-design.md §2.2)。
 */
export function sourcesFor(_state: GameState, ship: Ship): ModifierSource[] {
  const def = getShipClass(ship.classId);
  if (!def) throw new Error(`unknown ship class ${ship.classId}`);
  return def.traits.map((t) => TRAIT_REGISTRY[t]);
}

/** プレイヤーの全艦の発生源(建造費の割引など、艦ごとでなくプレイヤー単位で効くもの用) */
export function ownerSources(state: GameState, owner: PlayerId): ModifierSource[] {
  return shipsOf(state, owner).flatMap((s) => sourcesFor(state, s));
}

/** 特性などによる補正後の能力値(移動力・射程・火薬消費) */
export function effectiveStats(state: GameState, ship: Ship): MutableStats {
  const def = getShipClass(ship.classId);
  if (!def) throw new Error(`unknown ship class ${ship.classId}`);
  const stats: MutableStats = { mov: def.mov, rng: def.rng, powder: def.powder };
  for (const s of sourcesFor(state, ship)) s.statMods?.(state, ship, stats);
  return stats;
}
