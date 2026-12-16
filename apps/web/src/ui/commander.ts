import {
  type Coord,
  type GameState,
  type Mine,
  type PlayerId,
  RULES,
  type Ship,
  assignProblem,
  auraRadius,
  commanderLevel,
  distance,
  flagshipOf,
  getCommanderDef,
  getShipClass,
  inBounds,
  onBoard,
  queries,
  skillCooldown,
  skillMineTargets,
  skillProblem,
} from "@kantai/core";

/** 指揮官タブの表示用の情報(判定は core に任せ、ここは並べ替えるだけ) */
export interface CommanderView {
  /** まだ選んでいないときの候補 */
  offers: { defId: string; name: string; theme: string; passive: string; skill: string; skillText: string; cooldown: number }[];
  /** 選んだあと */
  chosen: null | {
    defId: string;
    name: string;
    theme: string;
    passiveText: string;
    level: 1 | 2 | 3;
    kills: number;
    /** 次のレベルまであと何隻(最大なら null) */
    toNext: number | null;
    /** 旗艦の名前(母港にいる・負傷中なら null) */
    flagship: string | null;
    injuredTurns: number;
    aura: number;
    skill: { name: string; text: string; cooldown: number; cooldownNow: number; nextCooldown: number; problem: string | null; needsMine: boolean; mines: { id: string; label: string }[] };
    /** 母港に隣接した自艦と、乗せられない理由(乗せられるなら null) */
    assignable: { shipId: string; classId: string; name: string; hp: string; current: boolean; reason: string | null }[];
  };
}

const KIND = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" } as const;
const mineLabel = (m: Mine) => `${KIND[m.kind]} Lv${m.level}(${m.pos.x}, ${m.pos.y})${m.owner === null ? "・中立" : ""}`;
const shipName = (s: Ship) => getShipClass(s.classId)?.name ?? s.classId;

export function commanderView(state: GameState, pid: PlayerId): CommanderView {
  const p = queries.getPlayer(state, pid);
  const view: CommanderView = { offers: [], chosen: null };
  if (!p.commander) {
    for (const id of p.commanderOffers) {
      const d = getCommanderDef(id);
      if (d) view.offers.push({ defId: d.id, name: d.name, theme: d.theme, passive: d.text, skill: d.skill.name, skillText: d.skill.text, cooldown: d.skill.cooldown });
    }
    return view;
  }
  const cmd = p.commander;
  const def = getCommanderDef(cmd.defId)!;
  const lv = commanderLevel(cmd);
  const flag = flagshipOf(state, pid);
  const next = lv >= 3 ? null : RULES.commander.levelKills[lv - 1]! - cmd.kills;
  const ships = queries.shipsOf(state, pid).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  view.chosen = {
    defId: def.id,
    name: def.name,
    theme: def.theme,
    passiveText: def.text,
    level: lv,
    kills: cmd.kills,
    toNext: next,
    flagship: flag ? shipName(flag) : null,
    injuredTurns: cmd.injuredTurns,
    aura: auraRadius(state, pid),
    skill: {
      name: def.skill.name,
      text: def.skill.text,
      cooldown: def.skill.cooldown,
      cooldownNow: cmd.cooldown,
      nextCooldown: skillCooldown(state, pid),
      problem: skillProblem(state, pid),
      needsMine: def.skill.target === "mine",
      mines: skillMineTargets(state, pid).map((m) => ({ id: m.id, label: mineLabel(m) })),
    },
    assignable: ships
      .filter((s) => s.id === cmd.shipId || queries.isAdjacentToHq(state, s))
      .map((s) => ({ shipId: s.id, classId: s.classId, name: shipName(s), hp: `${s.hp}/${getShipClass(s.classId)?.hp ?? "?"}`, current: s.id === cmd.shipId, reason: assignProblem(state, pid, s) })),
  };
  return view;
}

/** 旗艦のオーラが届くマス(旗艦を含む) */
export function auraTiles(state: GameState, pid: PlayerId): Coord[] {
  const flag = flagshipOf(state, pid);
  if (!flag) return [];
  const r = auraRadius(state, pid);
  const out: Coord[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const c = { x: flag.pos.x + dx, y: flag.pos.y + dy };
      if (inBounds(state.map, c) && onBoard(state.map, c) && distance(state.map, flag.pos, c) <= r) out.push(c);
    }
  }
  return out;
}

/** 情報パネルの 1 行 */
export function commanderSummary(state: GameState, pid: PlayerId): string | null {
  const p = queries.getPlayer(state, pid);
  if (!p.commander) return p.commanderOffers.length > 0 ? "未選択(指揮官タブで選んでください)" : null;
  const v = commanderView(state, pid).chosen!;
  const where = v.injuredTurns > 0 ? `負傷中(あと ${v.injuredTurns} 手番)` : v.flagship ? `旗艦 ${v.flagship}` : "母港(艦に乗せてください)";
  const cd = v.skill.cooldownNow > 0 ? `スキル あと ${v.skill.cooldownNow}` : "スキル使用可";
  return `${v.name} Lv${v.level}・${where}・${cd}`;
}
