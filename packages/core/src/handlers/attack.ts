import type { ActionOf } from "../actions";
import { resolveAttack } from "../combat/apply";
import { computeAttack } from "../combat/compute";
import { hqUnit, shipUnit } from "../combat/units";
import { type Ctx, ensure, fail } from "../context";
import type { Unit } from "../traits/types";
import type { GameState, ShipId } from "../types";

function targetUnit(state: GameState, id: ShipId | { hq: number }): Unit {
  if (typeof id === "object" && id !== null && Number.isInteger(id.hq)) {
    ensure(state.players[id.hq], "INVALID_ACTION", "目標のプレイヤーが見つかりません");
    return hqUnit(id.hq);
  }
  const ship = typeof id === "string" ? state.ships[id] : undefined;
  ensure(ship, "INVALID_ACTION", "目標が見つかりません");
  return shipUnit(ship);
}

function run(state: GameState, ctx: Ctx, attacker: Unit, target: Unit): void {
  const preview = computeAttack(state, attacker, target);
  if (!preview.legal) fail(preview.illegal!.code, preview.illegal!.message);
  resolveAttack(state, ctx, attacker, target, preview);
}

export function handleAttack(state: GameState, a: ActionOf<"Attack">, ctx: Ctx): void {
  const ship = state.ships[a.shipId];
  ensure(ship && ship.owner === a.player, "INVALID_ACTION", "自分の艦を指定してください");
  run(state, ctx, shipUnit(ship), targetUnit(state, a.targetId));
}

export function handleHQFire(state: GameState, a: ActionOf<"HQFire">, ctx: Ctx): void {
  const target = targetUnit(state, a.targetId);
  ensure(target.kind === "ship", "INVALID_ACTION", "母港が攻撃できるのは艦だけです");
  run(state, ctx, hqUnit(a.player), target);
}
