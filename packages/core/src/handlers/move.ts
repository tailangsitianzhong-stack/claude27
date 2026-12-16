import type { ActionOf } from "../actions";
import { applyDamage } from "../combat/apply";
import { shipUnit } from "../combat/units";
import { type Ctx, ensure } from "../context";
import { fogOn, reveal } from "../fog";
import { AMBUSH_STOP_FLAG, TRAP_STOP_FLAG, tileCost, validateMovePath } from "../movement";
import { shipAt, trapAt } from "../queries";
import type { Coord, GameState } from "../types";

/**
 * 移動(design.md §7.3)。1 ターンに何回に分けてもよく、合計が移動力まで。
 * 経路の途中に他人の機雷があれば、そのマスで止まって機雷が爆発する(docs/m3-1-effects-dsl.md §3.4)。
 * 経路の検証は機雷を見ない(見えないものを避けられないように)。
 * 霧(docs/m6-fog.md §3): 経路の途中に見えていなかった敵艦がいれば、その手前で止まり、その敵艦を発見する。残りの移動力は失う。
 */
export function handleMove(state: GameState, a: ActionOf<"MoveShip">, ctx: Ctx): void {
  const ship = state.ships[a.shipId];
  ensure(ship && ship.owner === a.player, "INVALID_ACTION", "自分の艦を指定してください");
  const total = validateMovePath(state, ship, a.path);
  const from: Coord = { ...ship.pos };

  let path = a.path.map((c) => ({ x: c.x, y: c.y }));
  let cost = total;
  const trapHit = path.findIndex((c) => trapAt(state, c, ship.owner) !== undefined);
  // 検証は見えている艦だけを見るので、ここで見つかる敵艦は霧で見えていなかった艦
  const enemyHit = fogOn(state) ? path.findIndex((c) => { const o = shipAt(state, c); return !!o && o.owner !== ship.owner; }) : -1;
  const ambush = enemyHit >= 0 && (trapHit < 0 || enemyHit <= trapHit);
  const hit = ambush ? -1 : trapHit;
  const spotted = ambush ? shipAt(state, path[enemyHit]!)! : undefined;
  if (ambush) {
    path = path.slice(0, enemyHit);
    // 味方艦のいるマスには止まれないので、空いているマスまで戻る
    while (path.length > 0 && shipAt(state, path[path.length - 1]!)) path.pop();
  } else if (hit >= 0) path = path.slice(0, hit + 1);
  if (ambush || hit >= 0) cost = path.reduce((sum, c) => sum + (tileCost(state, ship, c) ?? 0), 0);

  if (path.length > 0) {
    const last = path[path.length - 1]!;
    ship.pos = { ...last };
    ship.moveUsed += cost;
    ctx.emit({ type: "ShipMoved", shipId: ship.id, from, path });
  }

  if (spotted) {
    ship.traitState[AMBUSH_STOP_FLAG] = 1;
    reveal(state, spotted, ship.owner);
    ctx.emit({ type: "EnemySpotted", player: ship.owner, shipId: ship.id, spotted: spotted.id, pos: { ...spotted.pos } });
  }

  if (hit >= 0) {
    const last = path[path.length - 1]!;
    const trap = trapAt(state, last, ship.owner)!;
    delete state.traps[trap.id];
    ship.traitState[TRAP_STOP_FLAG] = 1;
    ctx.emit({ type: "TrapTriggered", trapId: trap.id, owner: trap.owner, shipId: ship.id, pos: { ...last }, damage: trap.damage });
    applyDamage(state, ctx, shipUnit(ship), trap.damage, { player: trap.owner }, "trap");
  }
}
