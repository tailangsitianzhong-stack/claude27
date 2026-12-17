/**
 * AI の指揮官の使い方(M4-2)。
 *
 * - 選ぶ: 配られた 3 人から、POLICY.commanderRank の順位が高い人。
 * - 乗せる: 母港に隣接した艦のうち、いちばん価値の高い艦(長門は +、少し強い艦が来たら乗せ替える)。
 * - スキル: 指揮官ごとに「使うと得な場面」だけで使う(下の各関数)。
 *   - early(カード・戦闘の前): 情報収集・突貫工事・強奪
 *   - 戦闘の直前: 集中砲火(旗艦の攻撃が、その手番の最良の攻撃のとき)・連続攻撃(旗艦が行動済みで、もう一度撃てるとき)
 *   - late(移動のあと): 鉄壁・強奪
 */
import {
  type Action,
  type AttackPreview,
  type NationId,
  NATION_IDS,
  randomNation,
  type Coord,
  type GameState,
  type PlayerId,
  type PlayerState,
  type Ship,
  type Unit,
  RULES,
  activeCommander,
  assignProblem,
  attackableTargets,
  distance,
  effectiveStats,
  flagshipOf,
  getCommanderDef,
  getShipClass,
  goldEquivalent,
  skillMineTargets,
  skillProblem,
  shipUnit,
} from "@kantai/core";
import type { Policy } from "./policy";

/** policy.ts の Ctx が満たす、指揮官の判断に必要な部分 */
export interface CommanderCtx {
  readonly state: GameState;
  readonly pid: PlayerId;
  readonly me: PlayerState;
  readonly ships: Ship[];
  readonly enemies: PlayerId[];
  readonly p: Readonly<Policy>;
  attackValue(target: Unit, pv: AttackPreview, attacker: Ship | null): number;
}

const shipCost = (s: Ship): number => goldEquivalent(getShipClass(s.classId)!.cost);
const idNum = (id: string) => Number(id.replace(/\D/g, "")) || 0;

// ------------------------------------------------------------------ 選ぶ・乗せる

/** 配られた候補から選ぶ(commander が "none" なら選ばない) */
export function chooseCommander(c: CommanderCtx): Action | null {
  if (c.me.commander !== null || c.me.commanderOffers.length === 0 || c.p.commander === "none") return null;
  const offers = c.me.commanderOffers;
  const rank = (id: string) => {
    if (id === c.p.commander) return -1; // 実験用に指定されていればそれを最優先
    const r = c.p.commanderRank.indexOf(id);
    return r < 0 ? 99 : r;
  };
  const best = [...offers].sort((a, b) => rank(a) - rank(b))[0]!;
  return { type: "ChooseCommander", player: c.pid, defId: best };
}

/** 旗艦にしたい艦の価値。長門はオーラとクールダウンが伸びるので上乗せ */
function flagValue(s: Ship): number {
  const traits = getShipClass(s.classId)?.traits ?? [];
  return shipCost(s) + (traits.includes("combined_fleet_flagship") ? 40 : 0);
}

/** 指揮官を艦に乗せる(まだ乗っていないとき、またはずっと価値の高い艦が母港に隣接したとき) */
export function assignCommander(c: CommanderCtx): Action | null {
  const cmd = c.me.commander;
  if (!cmd || cmd.injuredTurns > 0) return null;
  const cur = cmd.shipId === null ? null : c.state.ships[cmd.shipId];
  let best: Ship | null = null;
  for (const s of c.ships) {
    if (assignProblem(c.state, c.pid, s) !== null) continue;
    if (!best || flagValue(s) > flagValue(best) || (flagValue(s) === flagValue(best) && idNum(s.id) < idNum(best.id))) best = s;
  }
  if (!best) return null;
  if (cur && flagValue(best) < flagValue(cur) * c.p.flagshipSwapMul) return null;
  return { type: "AssignCommander", player: c.pid, shipId: best.id };
}

// ------------------------------------------------------------------ スキル

const skill = (c: CommanderCtx, mineId?: string): Action => ({ type: "CommanderSkill", player: c.pid, ...(mineId ? { mineId } : {}) });

/** そのスキルを今使えるか(クールダウン・旗艦・対象の条件) */
const ready = (c: CommanderCtx): string | null => {
  if (c.p.commander === "none" || !c.me.commander) return null;
  if (skillProblem(c.state, c.pid) !== null) return null;
  return activeCommander(c.state, c.pid)?.def.id ?? null;
};

/** 強奪で取る鉱山(敵のもの > 中立、大鉱脈 > 金 > 鉄、レベルが高いほど) */
function pirateTarget(c: CommanderCtx): string | null {
  let best: { id: string; v: number } | null = null;
  for (const m of skillMineTargets(c.state, c.pid)) {
    const v = c.p.mineValue[m.kind] * (1 + 0.2 * (m.level - 1)) * (m.owner !== null ? c.p.enemyMineBonus : 1);
    if (!best || v > best.v) best = { id: m.id, v };
  }
  return best?.id ?? null;
}

/** カード・戦闘より先に使うスキル */
export function commanderEarly(c: CommanderCtx): Action | null {
  const id = ready(c);
  if (id === null) return null;
  switch (id) {
    case "intel":
      // 2 枚引いて手札の上限を超えないとき
      return c.me.hand.length <= RULES.handLimit - 2 ? skill(c) : null;
    case "supply":
      return skill(c);
    case "pirate": {
      const m = pirateTarget(c);
      return m ? skill(c, m) : null;
    }
    default:
      return null;
  }
}

/** 旗艦が今撃てる攻撃の最良の評価 */
function flagshipBest(c: CommanderCtx, flag: Ship): number {
  let best = 0;
  for (const t of attackableTargets(c.state, shipUnit(flag))) best = Math.max(best, c.attackValue(t.target, t.preview, flag));
  return best;
}

/**
 * 戦闘の直前に使うスキル。topAttacker = いま最良の攻撃をする艦(なければ null)、topScore = その評価。
 * - 集中砲火: 旗艦の攻撃がそれなら、先に使う(使うと評価が上がるので、そのまま旗艦が撃つ)
 * - 連続攻撃: 旗艦が行動済みで、もう一度撃てるなら使う
 */
export function commanderBeforeBattle(c: CommanderCtx, topAttacker: string | null, topScore: number): Action | null {
  const id = ready(c);
  if (id === null) return null;
  const flag = flagshipOf(c.state, c.pid);
  if (!flag) return null;
  if (id === "gunnery") {
    if (flag.acted || topAttacker !== flag.id || topScore < c.p.skillMinAttack) return null;
    return skill(c);
  }
  if (id === "assault") {
    if (!flag.acted) return null;
    // 行動済みの印を消した盤面で、旗艦がもう一度撃てるか
    const traitState = { ...flag.traitState };
    delete traitState.explored;
    const again: Ship = { ...flag, acted: false, traitState };
    const probe: GameState = { ...c.state, ships: { ...c.state.ships, [flag.id]: again } };
    let best = 0;
    for (const t of attackableTargets(probe, shipUnit(again))) {
      const pv = t.preview;
      const dealt = t.target.kind === "ship" ? (Math.min(pv.damage, t.target.ship.hp) / t.target.ship.hp) * shipCost(t.target.ship) : pv.damage * c.p.hqHpValue;
      best = Math.max(best, dealt - pv.powderCost * c.p.powderGold);
    }
    return best >= c.p.skillMinAttack ? skill(c) : null;
  }
  void flagshipBest;
  return null;
}

/** 移動のあとに使うスキル */
export function commanderLate(c: CommanderCtx): Action | null {
  const id = ready(c);
  if (id === null) return null;
  const flag = flagshipOf(c.state, c.pid);
  if (id === "pirate") {
    const m = pirateTarget(c);
    return m ? skill(c, m) : null;
  }
  if (id === "defense" && flag) {
    // 敵艦が次の手番に旗艦を撃てる距離にいる(敵艦の移動力 + 射程)
    const threatened = Object.values(c.state.ships).some((e) => {
      if (e.owner === c.pid || !c.enemies.includes(e.owner)) return false;
      const st = effectiveStats(c.state, e);
      return distance(c.state.map, e.pos, flag.pos) <= st.mov + st.rng;
    });
    return threatened ? skill(c) : null;
  }
  return null;
}

/** 指揮官が乗っている艦(UI・テスト用) */
export const flagshipPos = (state: GameState, pid: PlayerId): Coord | null => flagshipOf(state, pid)?.pos ?? null;
export const commanderName = (state: GameState, pid: PlayerId): string | null => {
  const cmd = state.players[pid]?.commander;
  return cmd ? (getCommanderDef(cmd.defId)?.name ?? null) : null;
};

/** 試合前の準備(M11)で CPU が選ぶ指揮官: 候補のうち commanderRank の順位がいちばん高い人(policy には POLICY を渡す) */
export function pickPrematchCommander(offers: readonly string[], policy: Readonly<{ commanderRank: readonly string[] }>): string {
  const rank = (id: string) => {
    const r = policy.commanderRank.indexOf(id);
    return r < 0 ? 99 : r;
  };
  return [...offers].sort((a, b) => rank(a) - rank(b))[0]!;
}

/**
 * 試合前の準備(M13)で CPU が選ぶ国。weights(国 → 重み)があれば重みつき、無ければ選べる国から均等に選ぶ。
 * rand は 0 以上 1 未満(オンラインは Math.random、自己対戦は seed から作った乱数)。
 */
export function pickPrematchNation(rand: () => number, weights: Readonly<Partial<Record<NationId, number>>> = {}): NationId {
  const ws = NATION_IDS.map((n) => Math.max(0, weights[n] ?? 1));
  const total = ws.reduce((a, b) => a + b, 0);
  if (total <= 0) return randomNation(rand);
  let x = rand() * total;
  for (let i = 0; i < NATION_IDS.length; i++) {
    x -= ws[i]!;
    if (x < 0) return NATION_IDS[i]!;
  }
  return NATION_IDS[NATION_IDS.length - 1]!;
}
