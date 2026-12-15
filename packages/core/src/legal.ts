import type { Action } from "./actions";
import { attackableTargets } from "./combat/compute";
import { hqUnit, shipUnit } from "./combat/units";
import { RULES } from "./data/rules";
import { manhattan } from "./geometry";
import { currentPlayerId, getPlayer, shipsOf } from "./queries";
import { reachableTiles } from "./movement";
import { listBuildOptions, marketLimits } from "./shop";
import type { GameState, PlayerId } from "./types";

/** 数量つきの行動で試す数量(1・5・10 と、買える/売れる最大) */
function quantities(max: number): number[] {
  return [...new Set([1, 5, 10, max].filter((n) => n >= 1 && n <= max))].sort((a, b) => a - b);
}

/**
 * 手番のプレイヤーが「いま」出せる行動をすべて返す(AI・テスト・UI の候補表示用)。
 * ここに載る行動は必ず applyAction が受理する(legal.test.ts で全状態を検証)。
 * 手番でないプレイヤー・終了後のゲームでは空。
 * 数量つきの行動(Buy・Sell)は、代表的な数量(1・5・10・最大)だけを列挙する。
 * カード・指揮官(M3・M4)の行動は、実装したらここに足す。
 */
export function getLegalActions(state: GameState, pid: PlayerId): Action[] {
  if (state.status !== "playing" || currentPlayerId(state) !== pid) return [];
  const player = getPlayer(state, pid);
  if (!player.alive) return [];
  const out: Action[] = [];

  // 経済
  const lim = marketLimits(state, pid);
  for (const qty of quantities(lim.ironBuy)) out.push({ type: "Buy", player: pid, item: "iron", qty });
  for (const qty of quantities(lim.powderBuy)) out.push({ type: "Buy", player: pid, item: "powder", qty });
  for (const qty of quantities(lim.ironSell)) out.push({ type: "Sell", player: pid, qty });
  for (const o of listBuildOptions(state, pid)) if (o.canBuild) out.push({ type: "Build", player: pid, classId: o.classId });
  player.dock.queue.forEach((_, index) => out.push({ type: "CancelBuild", player: pid, index }));
  if (player.dock.slots < RULES.dock.maxSlots && player.resources.gold >= RULES.dock.expandCost) {
    out.push({ type: "ExpandDock", player: pid });
  }
  for (const m of Object.values(state.mines)) {
    if (m.owner !== pid || m.kind === "rich" || m.level >= 3) continue;
    if (player.resources.gold >= (RULES.mineUpgradeCost[m.level + 1] ?? Infinity)) out.push({ type: "UpgradeMine", player: pid, mineId: m.id });
  }

  // 艦
  for (const ship of shipsOf(state, pid)) {
    for (const r of reachableTiles(state, ship.id)) out.push({ type: "MoveShip", player: pid, shipId: ship.id, path: r.path });
    for (const t of attackableTargets(state, shipUnit(ship))) {
      out.push({
        type: "Attack",
        player: pid,
        shipId: ship.id,
        targetId: t.target.kind === "ship" ? t.target.ship.id : { hq: t.target.owner },
      });
    }
    if (!ship.acted && !ship.traitState.explored) {
      for (const c of Object.values(state.chests)) {
        if (!c.opened && manhattan(ship.pos, c.pos) === 1) out.push({ type: "Explore", player: pid, shipId: ship.id, chestId: c.id });
      }
    }
  }
  // 母港の砲撃
  for (const t of attackableTargets(state, hqUnit(pid))) {
    if (t.target.kind === "ship") out.push({ type: "HQFire", player: pid, targetId: t.target.ship.id });
  }

  out.push({ type: "EndTurn", player: pid, reason: "manual" });
  return out;
}
