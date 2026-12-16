/**
 * 残る効果(state.effects)・フィールド・機雷の寿命(docs/m3-1-effects-dsl.md §5)。draft を直接書き換える。
 */
import type { Ctx } from "../context";
import type { GameState, PlayerId, ShipId } from "../types";
import { type ActiveEffect, type Duration, effectDefId } from "./dsl";

export function addEffect(state: GameState, ctx: Ctx, effect: ActiveEffect): void {
  state.effects.push(effect);
  ctx.emit({ type: "EffectAdded", effectId: effect.id, defId: effectDefId(effect), owner: effect.owner, scope: effect.scope });
}

/** 条件に合う効果を消す */
export function removeEffects(state: GameState, ctx: Ctx, pred: (e: ActiveEffect) => boolean): void {
  const keep: ActiveEffect[] = [];
  for (const e of state.effects) {
    if (pred(e)) ctx.emit({ type: "EffectExpired", effectId: e.id });
    else keep.push(e);
  }
  state.effects = keep;
}

/** 持続の種類で消す(手番の始め・終わり) */
export function expireByDuration(state: GameState, ctx: Ctx, owner: PlayerId, kind: Duration["kind"]): void {
  removeEffects(state, ctx, (e) => e.owner === owner && e.duration.kind === kind);
}

/** 回数つきの効果を 1 回使う。対象は pred で絞る */
export function consumeUses(
  state: GameState,
  ctx: Ctx,
  by: "attack" | "income",
  pred: (e: ActiveEffect) => boolean,
): void {
  for (const e of state.effects) {
    if (e.duration.kind !== "uses" || e.duration.consumedBy !== by || !pred(e)) continue;
    e.usesLeft = (e.usesLeft ?? e.duration.n) - 1;
  }
  removeEffects(state, ctx, (e) => e.duration.kind === "uses" && (e.usesLeft ?? 1) <= 0);
}

/** 艦が沈んだ: その艦に付いた効果を消す */
export function onShipGone(state: GameState, ctx: Ctx, shipId: ShipId): void {
  removeEffects(state, ctx, (e) => "ship" in e.scope && e.scope.ship === shipId);
}

/** 脱落: その人が出した効果・フィールド・機雷を消す */
export function onPlayerEliminated(state: GameState, ctx: Ctx, pid: PlayerId): void {
  removeEffects(state, ctx, (e) => e.owner === pid);
  if (state.field?.owner === pid) {
    state.field = null;
    ctx.emit({ type: "FieldChanged", defId: null, owner: null });
  }
  for (const [id, t] of Object.entries(state.traps)) if (t.owner === pid) delete state.traps[id];
}
