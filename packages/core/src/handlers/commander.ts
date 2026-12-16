import type { ActionOf } from "../actions";
import { assignProblem, flagshipOf, skillCooldown, skillMineTargets, skillProblem } from "../commander";
import { type Ctx, ensure, fail, newId } from "../context";
import { getCommanderDef } from "../data/commanders";
import { getShipClass } from "../data/ships";
import type { ActiveEffect, CommanderDef, EffectScope, SkillInstant } from "../effects/dsl";
import { addEffect } from "../effects/lifecycle";
import { getPlayer } from "../queries";
import { drawCard, spawnShip } from "../turn";
import type { GameState, PlayerId } from "../types";
import { EXPLORED_FLAG } from "./explore";
import { gain } from "./economy";

/** 配られた候補から指揮官を選ぶ。選んだ指揮官は母港にいる(艦に乗せるのは AssignCommander) */
export function handleChooseCommander(state: GameState, a: ActionOf<"ChooseCommander">, ctx: Ctx): void {
  const p = getPlayer(state, a.player);
  ensure(p.commander === null, "INVALID_ACTION", "指揮官はもう選んでいます");
  ensure(typeof a.defId === "string" && p.commanderOffers.includes(a.defId), "INVALID_ACTION", "その指揮官は候補にありません");
  p.commander = { defId: a.defId, shipId: null, injuredTurns: 0, cooldown: 0, kills: 0 };
  p.commanderOffers = [];
  ctx.emit({ type: "CommanderChosen", player: a.player, defId: a.defId });
}

/** 指揮官を艦に乗せる(行動は消費しない) */
export function handleAssignCommander(state: GameState, a: ActionOf<"AssignCommander">, ctx: Ctx): void {
  const p = getPlayer(state, a.player);
  const ship = typeof a.shipId === "string" ? state.ships[a.shipId] : undefined;
  const bad = assignProblem(state, a.player, ship);
  if (bad) fail("INVALID_ACTION", bad);
  const cmd = p.commander!;
  const from = cmd.shipId;
  cmd.shipId = ship!.id;
  ctx.emit({ type: "CommanderAssigned", player: a.player, defId: cmd.defId, shipId: ship!.id, from });
}

/** 指揮官のスキルを使う: 条件 → 対象 → すぐ起きること → 残る効果 → クールダウン */
export function handleCommanderSkill(state: GameState, a: ActionOf<"CommanderSkill">, ctx: Ctx): void {
  const bad = skillProblem(state, a.player);
  if (bad) fail("INVALID_ACTION", bad);
  const p = getPlayer(state, a.player);
  const cmd = p.commander!;
  const def = getCommanderDef(cmd.defId)!;
  const sk = def.skill;
  let mineId: string | undefined;
  if (sk.target === "mine") {
    ensure(typeof a.mineId === "string", "INVALID_ACTION", "対象の鉱山を選んでください");
    ensure(skillMineTargets(state, a.player).some((m) => m.id === a.mineId), "INVALID_ACTION", "その鉱山は対象にできません");
    mineId = a.mineId;
  }

  // クールダウンは使う前の状態(長門・レベル)で決める
  const cooldown = skillCooldown(state, a.player);
  ctx.emit({ type: "CommanderSkillUsed", player: a.player, defId: def.id, ...(mineId ? { mineId } : {}) });
  for (const inst of sk.onUse ?? []) runSkillInstant(state, ctx, a.player, def, inst, mineId);

  if (sk.effect) {
    const d = sk.effect.duration;
    const effect: ActiveEffect = {
      id: newId(state, "e"),
      source: { commander: def.id },
      label: `${def.name}「${sk.name}」`,
      owner: a.player,
      scope: skillScope(state, a.player, sk.effect.scope),
      duration: { ...d },
      ...(d.kind === "uses" ? { usesLeft: d.n } : {}),
      mods: structuredClone(sk.effect.mods) as ActiveEffect["mods"],
    };
    addEffect(state, ctx, effect);
  }
  cmd.cooldown = cooldown;
}

function skillScope(state: GameState, pid: PlayerId, scope: "flagship" | "ownShips" | "self"): EffectScope {
  if (scope === "ownShips") return { ownShips: pid };
  if (scope === "self") return { player: pid };
  const flag = flagshipOf(state, pid);
  if (!flag) throw new Error("skill scope 'flagship' needs a flagship");
  return { ship: flag.id };
}

function runSkillInstant(state: GameState, ctx: Ctx, pid: PlayerId, def: CommanderDef, inst: SkillInstant, mineId: string | undefined): void {
  const p = getPlayer(state, pid);
  if ("refreshFlagship" in inst) {
    const flag = flagshipOf(state, pid)!;
    flag.acted = false;
    delete flag.traitState[EXPLORED_FLAG];
  } else if ("draw" in inst) {
    for (let i = 0; i < inst.draw; i++) drawCard(state, ctx, pid);
  } else if ("hasten" in inst) {
    ctx.emit({ type: "BuildHastened", player: pid, turns: inst.hasten });
    const rest = [];
    for (const order of p.dock.queue) {
      order.remaining = Math.max(0, order.remaining - inst.hasten);
      if (order.remaining === 0 && spawnShip(state, ctx, pid, order.classId)) continue;
      rest.push(order); // 未完成、または出撃位置なし(次の開始フェーズに再試行)
    }
    p.dock.queue = rest;
  } else if ("captureMine" in inst) {
    const mine = state.mines[mineId!]!;
    const previousOwner = mine.owner;
    mine.owner = pid;
    mine.capture = null;
    ctx.emit({ type: "MineCaptured", mineId: mine.id, player: pid, previousOwner });
  } else if ("gain" in inst) {
    gain(state, pid, inst.gain, ctx, `commander:${def.id}`);
  } else if ("heal" in inst) {
    const flag = flagshipOf(state, pid)!;
    const max = getShipClass(flag.classId)?.hp ?? flag.hp;
    const amount = Math.min(inst.heal, max - flag.hp);
    flag.hp += amount;
    ctx.emit({ type: "ShipRepaired", shipId: flag.id, amount, ironSpent: 0 });
  } else {
    throw new Error(`${def.id}: unsupported skill instant ${JSON.stringify(inst)}`);
  }
}
