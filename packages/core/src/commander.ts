/**
 * 指揮官の判定と寿命(design.md §9.3、docs/m4-1-commanders.md)。
 * 判定(〜Of / is〜 / skillProblem など)は state を変えない。onShipSunk・recoverCommander は draft を書き換える。
 */
import type { Ctx } from "./context";
import { getCommanderDef } from "./data/commanders";
import { RULES } from "./data/rules";
import { getShipClass } from "./data/ships";
import { TRAIT_PARAMS } from "./data/traits";
import type { CommanderDef } from "./effects/dsl";
import { distance } from "./geometry";
import { getPlayer, isAdjacentToHq } from "./queries";
import type { CommanderState, GameState, Mine, PlayerId, Ship } from "./types";

const C = RULES.commander;
const NAGATO = TRAIT_PARAMS.combined_fleet_flagship;

/** 負傷していない指揮官(母港にいても可)。選んでいない・負傷中・脱落なら null */
export function activeCommander(state: GameState, pid: PlayerId): { cmd: CommanderState; def: CommanderDef } | null {
  const p = getPlayer(state, pid);
  const cmd = p.commander;
  if (!p.alive || !cmd || cmd.injuredTurns > 0) return null;
  const def = getCommanderDef(cmd.defId);
  return def ? { cmd, def } : null;
}

/** 指揮官が乗っている艦(負傷中・母港なら null) */
export function flagshipOf(state: GameState, pid: PlayerId): Ship | null {
  const a = activeCommander(state, pid);
  if (!a || a.cmd.shipId === null) return null;
  return state.ships[a.cmd.shipId] ?? null;
}

const isNagato = (ship: Ship): boolean => getShipClass(ship.classId)?.traits.includes("combined_fleet_flagship") ?? false;

/** 撃沈数からのレベル(1〜3) */
export function commanderLevel(cmd: Pick<CommanderState, "kills">): 1 | 2 | 3 {
  if (cmd.kills >= C.levelKills[1]!) return 3;
  if (cmd.kills >= C.levelKills[0]!) return 2;
  return 1;
}

/** オーラの半径(Lv3 と長門で広がる) */
export function auraRadius(state: GameState, pid: PlayerId): number {
  const a = activeCommander(state, pid);
  const flag = flagshipOf(state, pid);
  if (!a || !flag) return 0;
  return C.auraRadius + (a.def.auraRadiusDelta ?? 0) + (commanderLevel(a.cmd) >= 3 ? C.lv3AuraBonus : 0) + (isNagato(flag) ? NAGATO.commanderAuraBonus : 0);
}

/** その艦が自分の指揮官のオーラの中にいるか(旗艦自身を含む) */
export function inCommanderAura(state: GameState, ship: Ship): boolean {
  const flag = flagshipOf(state, ship.owner);
  return !!flag && distance(state.map, flag.pos, ship.pos) <= auraRadius(state, ship.owner);
}

/** 使ったあとに付くクールダウン(Lv2 と長門で短くなる。下限あり) */
export function skillCooldown(state: GameState, pid: PlayerId): number {
  const a = activeCommander(state, pid);
  if (!a) return 0;
  const flag = flagshipOf(state, pid);
  const cut = (commanderLevel(a.cmd) >= 2 ? C.lv2CooldownCut : 0) + (flag && isNagato(flag) ? NAGATO.commanderCooldownCut : 0);
  return Math.max(C.minCooldown, a.def.skill.cooldown - cut);
}

/** 強奪の対象にできる鉱山(旗艦から距離 1 以内、自分のもの以外)。座標順 */
export function skillMineTargets(state: GameState, pid: PlayerId): Mine[] {
  const flag = flagshipOf(state, pid);
  if (!flag) return [];
  return Object.values(state.mines)
    .filter((m) => m.owner !== pid && distance(state.map, flag.pos, m.pos) <= 1)
    .sort((a, b) => a.pos.y - b.pos.y || a.pos.x - b.pos.x);
}

/** スキルを使えない理由(対象は見ない)。使えるなら null */
export function skillProblem(state: GameState, pid: PlayerId): string | null {
  const p = getPlayer(state, pid);
  if (!p.commander) return "指揮官を選んでいません";
  if (p.commander.injuredTurns > 0) return `指揮官は負傷中です(あと ${p.commander.injuredTurns} 手番)`;
  const a = activeCommander(state, pid);
  if (!a) return "未知の指揮官です";
  if (a.cmd.cooldown > 0) return `スキルはあと ${a.cmd.cooldown} 手番で使えます`;
  const sk = a.def.skill;
  const flag = flagshipOf(state, pid);
  if (sk.needsFlagship && !flag) return "指揮官を艦に乗せていません";
  if (sk.needsFlagshipActed && !flag?.acted) return "旗艦がこのターンにまだ行動していません";
  if (sk.needsBuildQueue && p.dock.queue.length === 0) return "建造中の艦がありません";
  if (sk.target === "mine" && skillMineTargets(state, pid).length === 0) return "旗艦の近くに占領できる鉱山がありません";
  return null;
}

/**
 * 指揮官を乗せられるか。乗せる艦は母港に隣接していること。
 * 別の艦から乗せ替えるときは、今の旗艦も母港に隣接していること(design.md §9.3)。
 */
export function assignProblem(state: GameState, pid: PlayerId, ship: Ship | undefined): string | null {
  const p = getPlayer(state, pid);
  const cmd = p.commander;
  if (!cmd) return "指揮官を選んでいません";
  if (cmd.injuredTurns > 0) return "指揮官は負傷中です";
  if (!ship || ship.owner !== pid) return "自分の艦を選んでください";
  if (cmd.shipId === ship.id) return "すでにその艦に乗っています";
  if (!isAdjacentToHq(state, ship)) return "母港に隣接した艦にだけ乗せられます";
  const cur = cmd.shipId === null ? null : state.ships[cmd.shipId];
  if (cur && !isAdjacentToHq(state, cur)) return "乗せ替えは、今の旗艦が母港に隣接しているときだけできます";
  return null;
}

// ---------------------------------------------------------------- 寿命(draft を書き換える)

/**
 * 艦が沈んだとき(sinkShip から呼ぶ):
 * - 旗艦なら、持ち主の指揮官は負傷して母港へ。
 * - 沈めた艦が旗艦かオーラ内なら、沈めた側の指揮官の撃沈数 +1(レベルが上がれば通知)。
 * byShip のオーラ判定は、沈んだ艦を盤面から消した後に行う(沈めた側の艦はまだ盤面にいる)。
 */
export function onShipSunk(state: GameState, ctx: Ctx, ship: Ship, by: PlayerId | null, byShip?: Ship): void {
  const owner = getPlayer(state, ship.owner);
  if (owner.commander && owner.commander.shipId === ship.id) {
    owner.commander.shipId = null;
    owner.commander.injuredTurns = C.injuryTurns;
    ctx.emit({ type: "CommanderInjured", player: owner.id, defId: owner.commander.defId, turns: C.injuryTurns });
  }
  if (by === null || by === ship.owner || !byShip || !state.ships[byShip.id]) return;
  const a = activeCommander(state, by);
  if (!a || !inCommanderAura(state, byShip)) return;
  const before = commanderLevel(a.cmd);
  a.cmd.kills += 1;
  const after = commanderLevel(a.cmd);
  if (after > before) ctx.emit({ type: "CommanderLevelUp", player: by, defId: a.cmd.defId, level: after as 2 | 3 });
}

/** 手番の始め: クールダウンと負傷を 1 進める */
export function tickCommander(state: GameState, ctx: Ctx, pid: PlayerId): void {
  const cmd = getPlayer(state, pid).commander;
  if (!cmd) return;
  cmd.cooldown = Math.max(0, cmd.cooldown - 1);
  if (cmd.injuredTurns > 0) {
    cmd.injuredTurns -= 1;
    if (cmd.injuredTurns === 0) ctx.emit({ type: "CommanderRecovered", player: pid, defId: cmd.defId });
  }
}
