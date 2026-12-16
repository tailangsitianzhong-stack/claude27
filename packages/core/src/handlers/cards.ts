import type { ActionOf } from "../actions";
import { checkCardTarget } from "../cards";
import { type Ctx, ensure, fail, newId } from "../context";
import { FIELD_OWNER_TURNS, getCardDef } from "../data/cards";
import { RULES } from "../data/rules";
import { getShipClass } from "../data/ships";
import type { ActiveEffect, CardDef, CardTarget, EffectScope } from "../effects/dsl";
import { addEffect } from "../effects/lifecycle";
import { getPlayer } from "../queries";
import type { GameState, PlayerId } from "../types";
import { gain, pay } from "./economy";

/**
 * カードを出す(docs/m3-1-effects-dsl.md §3.6)。
 * 手札にあるか → 対象 → コスト → onPlay → 残る効果 / フィールド → 捨て札
 */
export function handlePlayCard(state: GameState, a: ActionOf<"PlayCard">, ctx: Ctx): void {
  const player = getPlayer(state, a.player);
  ensure(typeof a.cardId === "string" && player.hand.includes(a.cardId), "INVALID_ACTION", "そのカードは手札にありません");
  const def = getCardDef(state.cards[a.cardId]?.defId ?? "");
  ensure(def, "INVALID_ACTION", "未知のカードです");
  const bad = checkCardTarget(state, a.player, def, a.target);
  if (bad) fail("INVALID_ACTION", bad);

  pay(state, a.player, def.cost, ctx, `card:${def.id}`);
  player.hand = player.hand.filter((id) => id !== a.cardId);
  ctx.emit({
    type: "CardPlayed",
    player: a.player,
    cardId: a.cardId,
    defId: def.id,
    ...(a.target && "shipId" in a.target ? { target: { shipId: a.target.shipId } } : {}),
  });

  for (const inst of def.onPlay ?? []) runInstant(state, ctx, a.player, def, a.target, inst);

  if (def.effect) {
    const scope = effectScope(a.player, def.effect.scope, a.target);
    const d = def.effect.duration;
    const effect: ActiveEffect = {
      id: newId(state, "e"),
      source: { card: def.id },
      label: def.name,
      owner: a.player,
      scope,
      duration: { ...d },
      ...(d.kind === "uses" ? { usesLeft: d.n } : {}),
      mods: structuredClone(def.effect.mods) as ActiveEffect["mods"],
    };
    addEffect(state, ctx, effect);
  }

  if (def.field) {
    state.field = { defId: def.id, owner: a.player, remainingOwnerTurns: FIELD_OWNER_TURNS };
    ctx.emit({ type: "FieldChanged", defId: def.id, owner: a.player });
  }

  state.discard.push(a.cardId);
}

function effectScope(pid: PlayerId, scope: "target" | "ownShips" | "self", target: CardTarget | undefined): EffectScope {
  if (scope === "ownShips") return { ownShips: pid };
  if (scope === "self") return { player: pid };
  if (!target || !("shipId" in target)) throw new Error("effect scope 'target' needs a ship target");
  return { ship: target.shipId };
}

function runInstant(
  state: GameState,
  ctx: Ctx,
  pid: PlayerId,
  def: CardDef,
  target: CardTarget | undefined,
  inst: NonNullable<CardDef["onPlay"]>[number],
): void {
  if ("heal" in inst) {
    if (!target || !("shipId" in target)) throw new Error(`${def.id}: heal needs a ship target`);
    const ship = state.ships[target.shipId]!;
    const max = getShipClass(ship.classId)?.hp ?? ship.hp;
    const amount = Math.min(inst.heal, max - ship.hp);
    ship.hp += amount;
    ctx.emit({ type: "ShipRepaired", shipId: ship.id, amount, ironSpent: 0 });
  } else if ("gain" in inst) {
    gain(state, pid, inst.gain, ctx, `card:${def.id}`);
  } else if ("placeTrap" in inst) {
    if (!target || !("tile" in target)) throw new Error(`${def.id}: placeTrap needs a tile target`);
    const id = newId(state, "t");
    const pos = { x: target.tile.x, y: target.tile.y };
    state.traps[id] = { id, owner: pid, pos, damage: inst.placeTrap.damage };
    ctx.emit({ type: "TrapPlaced", trapId: id, player: pid, pos });
  }
}

/** 手札を 1 枚売る: 捨て札にして金を得る。対象・コストの条件は無い */
export function handleSellCard(state: GameState, a: ActionOf<"SellCard">, ctx: Ctx): void {
  const player = getPlayer(state, a.player);
  ensure(typeof a.cardId === "string" && player.hand.includes(a.cardId), "INVALID_ACTION", "そのカードは手札にありません");
  const defId = state.cards[a.cardId]?.defId ?? "";
  player.hand = player.hand.filter((id) => id !== a.cardId);
  state.discard.push(a.cardId);
  ctx.emit({ type: "CardSold", player: a.player, cardId: a.cardId, defId, gold: RULES.cardSellGold });
  gain(state, a.player, { gold: RULES.cardSellGold }, ctx, "card:sell");
}
