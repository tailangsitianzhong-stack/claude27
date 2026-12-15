import { RULES } from "../data/rules";
import { getShipClass } from "../data/ships";
import type { ShipId } from "../types";
import type { Coord, GameState, PlayerId, Ship } from "../types";
import { effectiveStats, sourcesFor } from "../traits/sources";
import type { ModifierSource, Unit } from "../traits/types";

export const shipUnit = (ship: Ship): Unit => ({ kind: "ship", ship });
export const hqUnit = (owner: PlayerId): Unit => ({ kind: "hq", owner });

export const unitOwner = (u: Unit): PlayerId => (u.kind === "ship" ? u.ship.owner : u.owner);
export const unitRef = (u: Unit): ShipId | { hq: PlayerId } => (u.kind === "ship" ? u.ship.id : { hq: u.owner });
export const sameUnit = (a: Unit, b: Unit): boolean =>
  a.kind === b.kind && (a.kind === "ship" ? a.ship.id === (b as typeof a).ship.id : a.owner === (b as typeof a).owner);

export function unitPos(state: GameState, u: Unit): Coord {
  return u.kind === "ship" ? u.ship.pos : state.players[u.owner]!.hq.pos;
}

export function unitHp(state: GameState, u: Unit): number {
  return u.kind === "ship" ? u.ship.hp : state.players[u.owner]!.hq.hp;
}

function def(ship: Ship) {
  const d = getShipClass(ship.classId);
  if (!d) throw new Error(`unknown ship class ${ship.classId}`);
  return d;
}

export const baseAtk = (u: Unit): number => (u.kind === "ship" ? def(u.ship).atk : RULES.hq.atk);
export const baseArm = (u: Unit): number => (u.kind === "ship" ? def(u.ship).arm : RULES.hq.arm);

export function attackRange(state: GameState, u: Unit): number {
  return u.kind === "ship" ? effectiveStats(state, u.ship).rng : RULES.hq.rng;
}

export function powderCost(state: GameState, u: Unit): number {
  return u.kind === "ship" ? effectiveStats(state, u.ship).powder : RULES.hq.powder;
}

/** 母港は特性を持たない(M1-4 時点) */
export function unitSources(state: GameState, u: Unit): ModifierSource[] {
  return u.kind === "ship" ? sourcesFor(state, u.ship) : [];
}
