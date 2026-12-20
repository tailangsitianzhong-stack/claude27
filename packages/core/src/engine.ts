import type { Action, ActionOf, ActionType } from "./actions";
import { type Ctx, type ErrorCode, RuleError, fail } from "./context";
import type { GameEvent } from "./events";
import {
  handleBuild,
  handleBuy,
  handleCancelBuild,
  handleExpandDock,
  handleSell,
  handleUpgradeMine,
} from "./handlers/economy";
import { handleAttack, handleHQFire } from "./handlers/attack";
import { handlePlayCard, handleSellCard } from "./handlers/cards";
import { handleAssignCommander, handleChooseCommander, handleCommanderSkill } from "./handlers/commander";
import { handleExplore } from "./handlers/explore";
import { handleCaptureMine } from "./handlers/capture";
import { handleMove } from "./handlers/move";
import { handleRefitShip } from "./handlers/refit";
import { currentPlayerId } from "./queries";
import { endTurn } from "./turn";
import type { GameState } from "./types";

export type ApplyResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: { code: ErrorCode; message: string } };

type Handler<T extends ActionType> = (state: GameState, action: ActionOf<T>, ctx: Ctx) => void;

const notYet =
  (milestone: string) =>
  (_s: GameState, a: Action): void =>
    fail("NOT_IMPLEMENTED", `${a.type} は ${milestone} で実装予定です`);

/**
 * アクション種別 → ハンドラ。新しいアクションはここに登録する。
 * ハンドラの約束:
 * - 受け取った state(draft)を直接書き換えてよい。
 * - ルール違反は fail()/ensure() で RuleError を投げる(途中まで書き換えていても破棄される)。
 * - 乱数は rng.ts、ID は newId() だけを使う。
 * - 起きたことは ctx.emit() で通知する。
 */
const HANDLERS: { [T in ActionType]: Handler<T> } = {
  MoveShip: handleMove,
  Attack: handleAttack,
  Explore: handleExplore,
  CaptureMine: handleCaptureMine,
  HQFire: handleHQFire,
  Buy: handleBuy,
  Sell: handleSell,
  Build: handleBuild,
  CancelBuild: handleCancelBuild,
  UpgradeMine: handleUpgradeMine,
  ExpandDock: handleExpandDock,
  PlayCard: handlePlayCard,
  SellCard: handleSellCard,
  ChooseCommander: handleChooseCommander,
  AssignCommander: handleAssignCommander,
  CommanderSkill: handleCommanderSkill,
  RefitShip: handleRefitShip,
  EndTurn: (s, a, ctx) => endTurn(s, ctx, a.reason ?? "manual"),
};

/**
 * アクションを 1 つ適用する。元の state は決して変更しない(成功時は新しい state を返す)。
 */
export function applyAction(state: GameState, action: Action): ApplyResult {
  if (state.status === "finished") {
    return { ok: false, error: { code: "GAME_OVER", message: "ゲームは終了しています" } };
  }
  const handler = HANDLERS[action?.type] as Handler<ActionType> | undefined;
  if (!handler) {
    return { ok: false, error: { code: "INVALID_ACTION", message: `未知のアクションです: ${String(action?.type)}` } };
  }
  if (action.player !== currentPlayerId(state)) {
    return { ok: false, error: { code: "NOT_YOUR_TURN", message: "手番ではありません" } };
  }

  const draft = structuredClone(state);
  const events: GameEvent[] = [];
  try {
    handler(draft, action, { emit: (e) => events.push(e) });
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, error: { code: e.code, message: e.message } };
    throw e;
  }
  return { ok: true, state: draft, events };
}
