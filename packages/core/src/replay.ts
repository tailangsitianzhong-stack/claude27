import type { Action } from "./actions";
import { applyAction } from "./engine";
import type { GameEvent } from "./events";
import { createGame } from "./setup";
import type { GameConfig, GameState } from "./types";
import { RULES_VERSION } from "./version";

/** 1 試合の完全な記録。これだけで試合を再現できる */
export interface GameRecord {
  rulesVersion: number;
  config: GameConfig;
  actions: Action[];
}

export class ReplayError extends Error {}

/** 試合の記録係。成功したアクションだけを記録する */
export class Recorder {
  readonly record: GameRecord;
  state: GameState;

  constructor(config: GameConfig) {
    this.state = createGame(config).state;
    this.record = { rulesVersion: RULES_VERSION, config: structuredClone(config), actions: [] };
  }

  apply(action: Action) {
    const result = applyAction(this.state, action);
    if (result.ok) {
      this.state = result.state;
      this.record.actions.push(structuredClone(action));
    }
    return result;
  }
}

/**
 * 記録を最初から再生する。ルールのバージョン違いや、途中で失敗するアクションがあれば ReplayError。
 * `upTo` を指定すると、その数のアクションまで適用した時点の状態を返す(巻き戻し表示用)。
 */
export function replay(record: GameRecord, upTo = record.actions.length): { state: GameState; events: GameEvent[][] } {
  if (record.rulesVersion !== RULES_VERSION) {
    throw new ReplayError(`ルールのバージョンが違います(記録 v${record.rulesVersion}、現行 v${RULES_VERSION})`);
  }
  const initial = createGame(record.config);
  let state = initial.state;
  const events: GameEvent[][] = [initial.events];
  for (const [i, action] of record.actions.slice(0, upTo).entries()) {
    const r = applyAction(state, action);
    if (!r.ok) throw new ReplayError(`アクション #${i} (${action.type}) が失敗しました: ${r.error.message}`);
    state = r.state;
    events.push(r.events);
  }
  return { state, events };
}
