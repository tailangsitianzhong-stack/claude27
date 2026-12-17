import type { ActionOf } from "../actions";
import { type Ctx, ensure } from "../context";
import { RULES } from "../data/rules";
import { type ShipClassDef, getShipClass, isNamedShip } from "../data/ships";
import { nationShips } from "../data/nations";
import { fleetCount, getPlayer, shipsOf } from "../queries";
import { fieldSource, playerSources } from "../traits/sources";
import type { GameState, PlayerId, Resources } from "../types";

function isPositiveInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
}

export function pay(state: GameState, pid: PlayerId, cost: Partial<Resources>, ctx: Ctx, reason: string): void {
  const r = getPlayer(state, pid).resources;
  for (const k of ["gold", "iron", "powder"] as const) {
    ensure((cost[k] ?? 0) <= r[k], "INSUFFICIENT_RESOURCES", `${k} が足りません(必要 ${cost[k]}、所持 ${r[k]})`);
  }
  for (const k of ["gold", "iron", "powder"] as const) r[k] -= cost[k] ?? 0;
  ctx.emit({
    type: "ResourcesChanged",
    player: pid,
    delta: { gold: -(cost.gold ?? 0), iron: -(cost.iron ?? 0), powder: -(cost.powder ?? 0) },
    reason,
  });
}

export function gain(state: GameState, pid: PlayerId, amount: Partial<Resources>, ctx: Ctx, reason: string): void {
  const r = getPlayer(state, pid).resources;
  for (const k of ["gold", "iron", "powder"] as const) r[k] += amount[k] ?? 0;
  ctx.emit({ type: "ResourcesChanged", player: pid, delta: amount, reason });
}

/**
 * 市場で買う値段。フィールド(鉄不足・火薬景気)などの marketPrice フックを順に通す。
 * pid を渡すと、その人だけに効く効果(M4 の指揮官など)も含める。
 */
export function marketPrice(state: GameState, item: "iron" | "powder", pid?: PlayerId): number {
  const base: number = item === "iron" ? RULES.market.ironPrice : RULES.market.powderPrice;
  const field = fieldSource(state, null);
  const sources = pid !== undefined ? playerSources(state, pid) : field ? [field.source] : [];
  return sources.reduce((p, s) => s.marketPrice?.(item, p) ?? p, base);
}

/** 建造費。ドレッドノート「弩級の祖」などの割引は、就役中の艦の特性(buildCostRate)から集める */
export function buildCost(state: GameState, pid: PlayerId, def: ShipClassDef): { iron: number; gold: number } {
  const rate = playerSources(state, pid).reduce((r, s) => r * (s.buildCostRate?.(state, pid, def) ?? 1), 1);
  return { iron: Math.floor(def.cost.iron * rate), gold: Math.floor(def.cost.gold * rate) };
}

export function handleBuy(state: GameState, a: ActionOf<"Buy">, ctx: Ctx): void {
  ensure(a.item === "iron" || a.item === "powder", "INVALID_ACTION", "購入できるのは鉄と火薬だけです");
  ensure(isPositiveInt(a.qty), "INVALID_ACTION", "数量は 1 以上の整数で指定してください");
  pay(state, a.player, { gold: marketPrice(state, a.item, a.player) * a.qty }, ctx, `buy:${a.item}`);
  gain(state, a.player, { [a.item]: a.qty }, ctx, `buy:${a.item}`);
}

export function handleSell(state: GameState, a: ActionOf<"Sell">, ctx: Ctx): void {
  ensure(isPositiveInt(a.qty), "INVALID_ACTION", "数量は 1 以上の整数で指定してください");
  pay(state, a.player, { iron: a.qty }, ctx, "sell:iron");
  gain(state, a.player, { gold: RULES.market.ironSellPrice * a.qty }, ctx, "sell:iron");
}

export function handleBuild(state: GameState, a: ActionOf<"Build">, ctx: Ctx): void {
  const def = getShipClass(a.classId);
  ensure(def, "INVALID_ACTION", `未知の艦種です: ${a.classId}`);
  const player = getPlayer(state, a.player);
  if (isNamedShip(def)) {
    ensure(player.blueprints.includes(def.id), "INVALID_ACTION", `${def.name} の設計図を持っていません`);
    const alreadyExists =
      shipsOf(state, a.player).some((s) => s.classId === def.id) ||
      player.dock.queue.some((o) => o.classId === def.id);
    ensure(!alreadyExists, "LIMIT_REACHED", `${def.name} は同時に 1 隻までです`);
  } else {
    ensure(Object.values(nationShips(player.nation)).includes(def.id), "INVALID_ACTION", `${def.name} は自国の艦ではありません`);
  }
  ensure(player.dock.queue.length < player.dock.slots, "LIMIT_REACHED", "ドックに空きがありません");
  ensure(fleetCount(state, a.player) < RULES.fleetCap, "LIMIT_REACHED", `艦隊上限 ${RULES.fleetCap} 隻に達しています`);
  const cost = buildCost(state, a.player, def);
  pay(state, a.player, cost, ctx, `build:${def.id}`);
  player.dock.queue.push({ classId: def.id, remaining: def.buildTurns, paid: cost });
  ctx.emit({ type: "BuildStarted", player: a.player, classId: def.id });
}

export function handleCancelBuild(state: GameState, a: ActionOf<"CancelBuild">, ctx: Ctx): void {
  const dock = getPlayer(state, a.player).dock;
  const order = Number.isInteger(a.index) ? dock.queue[a.index] : undefined;
  ensure(order, "INVALID_ACTION", "取り消す建造がありません");
  dock.queue.splice(a.index, 1);
  const rate = RULES.buildCancelRefundRate;
  const refund = { iron: Math.floor(order.paid.iron * rate), gold: Math.floor(order.paid.gold * rate) };
  gain(state, a.player, refund, ctx, "build:cancel");
  ctx.emit({ type: "BuildCancelled", player: a.player, classId: order.classId, refund });
}

export function handleUpgradeMine(state: GameState, a: ActionOf<"UpgradeMine">, ctx: Ctx): void {
  const mine = state.mines[a.mineId];
  ensure(mine, "INVALID_ACTION", "鉱山が見つかりません");
  ensure(mine.owner === a.player, "INVALID_ACTION", "自分の鉱山だけ強化できます");
  ensure(mine.kind !== "rich", "INVALID_ACTION", "大鉱脈は強化できません");
  ensure(mine.level < 3, "LIMIT_REACHED", "最大レベルです");
  const next = (mine.level + 1) as 2 | 3;
  pay(state, a.player, { gold: RULES.mineUpgradeCost[next] ?? 0 }, ctx, "mine:upgrade");
  mine.level = next;
  ctx.emit({ type: "MineUpgraded", mineId: mine.id, level: next });
}

export function handleExpandDock(state: GameState, a: ActionOf<"ExpandDock">, ctx: Ctx): void {
  const dock = getPlayer(state, a.player).dock;
  ensure(dock.slots < RULES.dock.maxSlots, "LIMIT_REACHED", "ドックはこれ以上拡張できません");
  pay(state, a.player, { gold: RULES.dock.expandCost }, ctx, "dock:expand");
  dock.slots += 1;
  ctx.emit({ type: "DockExpanded", player: a.player, slots: dock.slots });
}
