import type { ActionOf } from "../actions";
import { type Ctx, fail } from "../context";
import { REFITTED_FLAG, refitCost } from "../data/refits";
import { refitProblem } from "../refit";
import type { GameState } from "../types";
import { pay } from "./economy";

/** 改装: 鉄 + 金を払い、艦の行動を使って、1 回だけの強化を付ける(移動はまだできる) */
export function handleRefitShip(state: GameState, a: ActionOf<"RefitShip">, ctx: Ctx): void {
  const ship = typeof a.shipId === "string" ? state.ships[a.shipId] : undefined;
  const bad = refitProblem(state, a.player, ship, a.refitId);
  if (bad) fail(bad.includes("足りません") ? "INSUFFICIENT_RESOURCES" : "INVALID_ACTION", bad);
  pay(state, a.player, refitCost(ship!.classId, a.refitId), ctx, "refit");
  ship!.refit = a.refitId;
  ship!.acted = true;
  ship!.traitState[REFITTED_FLAG] = 1;
  ctx.emit({ type: "ShipRefitted", shipId: ship!.id, player: a.player, refitId: a.refitId });
}
