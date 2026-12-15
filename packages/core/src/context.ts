import type { GameEvent } from "./events";
import type { GameState } from "./types";

export type ErrorCode =
  | "GAME_OVER"
  | "NOT_YOUR_TURN"
  | "INVALID_ACTION"
  | "INSUFFICIENT_RESOURCES"
  | "LIMIT_REACHED"
  | "NOT_IMPLEMENTED";

/**
 * ルール違反。ハンドラはこれを throw して処理を中断する。
 * applyAction は draft を捨てて { ok: false } を返すので、元の state は変わらない。
 * RuleError 以外の例外はバグとして呼び出し元へそのまま伝わる。
 */
export class RuleError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RuleError";
  }
}

export function fail(code: ErrorCode, message: string): never {
  throw new RuleError(code, message);
}

export function ensure(cond: unknown, code: ErrorCode, message: string): asserts cond {
  if (!cond) fail(code, message);
}

/** ハンドラに渡す実行コンテキスト */
export interface Ctx {
  emit(event: GameEvent): void;
}

/** ID 採番(決定論) */
export function newId(state: GameState, prefix: string): string {
  return `${prefix}${state.nextId++}`;
}
