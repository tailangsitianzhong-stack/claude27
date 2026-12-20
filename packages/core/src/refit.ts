import { type RefitId, getRefitDef, refitCost, refitsFor } from "./data/refits";
import { EXPLORED_FLAG } from "./handlers/explore";
import { getPlayer, isAdjacentToHq } from "./queries";
import type { GameState, PlayerId, Ship } from "./types";

/**
 * 改装できない理由(できるなら null)。ハンドラ・合法手の列挙・画面が同じ判定を使う。
 * refitId を省くと「この艦はどれかを改装できる位置・状態か」だけを見る(費用は見ない)。
 */
export function refitProblem(state: GameState, pid: PlayerId, ship: Ship | undefined, refitId?: RefitId): string | null {
  if (!ship || ship.owner !== pid) return "自分の艦を選んでください";
  if (ship.refit !== undefined) return "この艦はもう改装しています(1 隻 1 回)";
  if (ship.acted || ship.traitState[EXPLORED_FLAG]) return "この艦はすでに行動しました";
  if (!isAdjacentToHq(state, ship)) return "母港に隣接した艦だけ改装できます";
  if (refitId === undefined) return null;
  const def = getRefitDef(refitId);
  if (!def || !refitsFor(ship.classId).some((d) => d.id === def.id)) return "この艦には付けられない改装です";
  const cost = refitCost(ship.classId, def.id);
  const r = getPlayer(state, pid).resources;
  if (r.iron < cost.iron) return `鉄が足りません(必要 ${cost.iron})`;
  if (r.gold < cost.gold) return `金が足りません(必要 ${cost.gold})`;
  return null;
}
