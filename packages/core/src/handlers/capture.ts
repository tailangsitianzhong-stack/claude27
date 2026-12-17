import type { ActionOf } from "../actions";
import { type Ctx, ensure } from "../context";
import { distance } from "../geometry";
import type { GameState } from "../types";

/**
 * 占領(docs/m7b-mine-capture.md §2、design.md §7.4): 鉱山に隣接する自艦が、行動として占領を始める。
 * 鉱山のマスには入れない。次の自分の開始フェーズに、艦が生きていて、まだ隣にいれば所有権が移る(turn.ts の resolveCaptures)。
 * すでに誰かが占領中の鉱山は、ほかの人は占領を始められない(先に始めた人のもの)。
 */
export function handleCaptureMine(state: GameState, a: ActionOf<"CaptureMine">, ctx: Ctx): void {
  const ship = state.ships[a.shipId];
  ensure(ship && ship.owner === a.player, "INVALID_ACTION", "自分の艦を指定してください");
  const mine = state.mines[a.mineId];
  ensure(mine, "INVALID_ACTION", "鉱山が見つかりません");
  ensure(mine.owner !== a.player, "INVALID_ACTION", "自分の鉱山は占領できません");
  ensure(mine.capture === null, "INVALID_ACTION", "その鉱山はすでに占領中です");
  ensure(distance(state.map, ship.pos, mine.pos) === 1, "INVALID_ACTION", "鉱山に隣接していません");
  ensure(!ship.acted, "INVALID_ACTION", "この艦はすでに行動しました");

  ship.acted = true;
  mine.capture = { by: a.player, shipId: ship.id };
  ctx.emit({ type: "CaptureStarted", mineId: mine.id, player: a.player, shipId: ship.id });
}
