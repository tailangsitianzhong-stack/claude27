import type { ActionOf } from "../actions";
import { type Ctx, ensure } from "../context";
import { validateMovePath } from "../movement";
import type { Coord, GameState } from "../types";

/** 移動(design.md §7.3)。1 ターンに何回に分けてもよく、合計が移動力まで */
export function handleMove(state: GameState, a: ActionOf<"MoveShip">, ctx: Ctx): void {
  const ship = state.ships[a.shipId];
  ensure(ship && ship.owner === a.player, "INVALID_ACTION", "自分の艦を指定してください");
  const cost = validateMovePath(state, ship, a.path);
  const from: Coord = { ...ship.pos };
  const last = a.path[a.path.length - 1]!;
  ship.pos = { x: last.x, y: last.y };
  ship.moveUsed += cost;
  ctx.emit({ type: "ShipMoved", shipId: ship.id, from, path: a.path.map((c) => ({ x: c.x, y: c.y })) });
}
