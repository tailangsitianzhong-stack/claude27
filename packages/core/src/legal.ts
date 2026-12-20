import type { Action } from "./actions";
import { cardPlayability, cardTargets } from "./cards";
import { assignProblem, skillMineTargets, skillProblem } from "./commander";
import { getCommanderDef } from "./data/commanders";
import { attackableTargets } from "./combat/compute";
import { hqUnit, shipUnit } from "./combat/units";
import { RULES } from "./data/rules";
import { distance } from "./geometry";
import { capturableMines, currentPlayerId, getPlayer, shipsOf } from "./queries";
import { reachableTiles } from "./movement";
import { refitsFor } from "./data/refits";
import { refitProblem } from "./refit";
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
 * カードは、出せる手札 × 正しい対象をすべて列挙する(機雷は置けるマスすべて)。
 * 指揮官は、選ぶ(候補ごと)・乗せる(乗せられる艦ごと)・スキル(強奪は対象の鉱山ごと)を列挙する。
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
        if (!c.opened && distance(state.map, ship.pos, c.pos) === 1) out.push({ type: "Explore", player: pid, shipId: ship.id, chestId: c.id });
      }
    }
    for (const m of capturableMines(state, ship)) out.push({ type: "CaptureMine", player: pid, shipId: ship.id, mineId: m.id });
    if (refitProblem(state, pid, ship) === null) {
      for (const d of refitsFor(ship.classId)) {
        if (refitProblem(state, pid, ship, d.id) === null) out.push({ type: "RefitShip", player: pid, shipId: ship.id, refitId: d.id });
      }
    }
  }
  // 母港の砲撃
  for (const t of attackableTargets(state, hqUnit(pid))) {
    if (t.target.kind === "ship") out.push({ type: "HQFire", player: pid, targetId: t.target.ship.id });
  }

  // カード(同じ種類のカードが手札に何枚あっても、1 枚分だけ列挙する)
  const seenDefs = new Set<string>();
  for (const cardId of player.hand) {
    const p = cardPlayability(state, pid, cardId);
    if (!p || p.reason !== null || seenDefs.has(p.def.id)) continue;
    seenDefs.add(p.def.id);
    for (const target of cardTargets(state, pid, p.def)) {
      out.push(target === undefined ? { type: "PlayCard", player: pid, cardId } : { type: "PlayCard", player: pid, cardId, target });
    }
  }

  // 指揮官
  if (player.commander === null) {
    for (const defId of player.commanderOffers) out.push({ type: "ChooseCommander", player: pid, defId });
  } else {
    for (const ship of shipsOf(state, pid)) {
      if (assignProblem(state, pid, ship) === null) out.push({ type: "AssignCommander", player: pid, shipId: ship.id });
    }
    if (skillProblem(state, pid) === null) {
      const def = getCommanderDef(player.commander.defId);
      if (def?.skill.target === "mine") {
        for (const m of skillMineTargets(state, pid)) out.push({ type: "CommanderSkill", player: pid, mineId: m.id });
      } else {
        out.push({ type: "CommanderSkill", player: pid });
      }
    }
  }

  // カードの売却(同じ種類は 1 枚分だけ)
  const sellDefs = new Set<string>();
  for (const cardId of player.hand) {
    const d = state.cards[cardId]?.defId;
    if (d === undefined || sellDefs.has(d)) continue;
    sellDefs.add(d);
    out.push({ type: "SellCard", player: pid, cardId });
  }

  out.push({ type: "EndTurn", player: pid, reason: "manual" });
  return out;
}
