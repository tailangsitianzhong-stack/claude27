/**
 * ダメージ計算(docs/m1-4-traits-design.md §3)。
 * 実際の攻撃・UI のダメージ予告・AI の評価はすべてこの関数を通す。state は書き換えない。
 */
import type { ErrorCode } from "../context";
import type { DamageBreakdown } from "../events";
import { distance } from "../geometry";
import { getPlayer } from "../queries";
import type { GameState, Ship } from "../types";
import type { AttackContext, AttackKind, AttackMods, Modifier, ModifierSource, Unit } from "../traits/types";
import {
  attackRange,
  baseArm,
  baseAtk,
  powderCost,
  sameUnit,
  unitHp,
  unitOwner,
  unitPos,
  unitSources,
} from "./units";
import { playerSources, sourcesFor } from "../traits/sources";
import { fogOn, shipVisibleTo } from "../fog";

export interface AttackPreview {
  /** いま撃てるか(射程・火薬・行動済みなど) */
  legal: boolean;
  illegal?: { code: ErrorCode; message: string };
  damage: number;
  powderCost: number;
  /** 不沈艦の発動も考慮したうえで、この攻撃で沈むか(母港なら HP が 0 になるか) */
  lethal: boolean;
  breakdown: DamageBreakdown;
  /** 大和の副次被害の予告 */
  splash: { target: Unit; damage: number }[];
}

export interface AttackOptions {
  kind?: AttackKind;
  /** kind = "splash" のときの ATK(主攻撃の ATK' × 割合) */
  splashAtk?: number;
}

/** 基本ダメージ式(design.md §7.2)。補正を除いた素の値 */
export function baseDamage(atk: number, arm: number): number {
  return Math.max(atk - arm, Math.ceil(atk / 3));
}

const sum = (mods: Modifier[]) => mods.reduce((s, m) => s + m.value, 0);

/** 同じ source の倍率は 1 つだけ数える(護衛が 2 隻いても ×0.5 は 1 回) */
function dedupeBySource(mods: Modifier[]): Modifier[] {
  const seen = new Set<string>();
  return mods.filter((m) => (seen.has(m.source) ? false : (seen.add(m.source), true)));
}

/** 攻撃できるか。できなければ理由を返す(ダメージ計算とは独立) */
export function checkAttackLegal(
  state: GameState,
  attacker: Unit,
  target: Unit,
): { code: ErrorCode; message: string } | null {
  if (state.status === "finished") return { code: "GAME_OVER", message: "ゲームは終了しています" };
  const ao = unitOwner(attacker), to = unitOwner(target);
  if (!getPlayer(state, ao).alive) return { code: "INVALID_ACTION", message: "攻撃側のプレイヤーは脱落しています" };
  if (!getPlayer(state, to).alive) return { code: "INVALID_ACTION", message: "目標のプレイヤーは脱落しています" };
  if (ao === to) return { code: "INVALID_ACTION", message: "味方は攻撃できません" };

  if (attacker.kind === "ship") {
    if (state.ships[attacker.ship.id] !== attacker.ship) return { code: "INVALID_ACTION", message: "その艦は存在しません" };
    if (attacker.ship.acted) return { code: "INVALID_ACTION", message: "この艦はすでに行動しました" };
  } else {
    if (target.kind !== "ship") return { code: "INVALID_ACTION", message: "母港が攻撃できるのは艦だけです" };
    if (getPlayer(state, ao).hq.firedThisTurn) return { code: "INVALID_ACTION", message: "母港はすでに砲撃しました" };
  }
  if (target.kind === "ship" && state.ships[target.ship.id] !== target.ship) {
    return { code: "INVALID_ACTION", message: "目標の艦は存在しません" };
  }

  if (target.kind === "ship" && fogOn(state) && !shipVisibleTo(state, target.ship, ao)) {
    return { code: "INVALID_ACTION", message: "霧で見えない艦は狙えません" };
  }
  if (target.kind === "ship" && sourcesFor(state, target.ship).some((s) => s.untargetable)) {
    return { code: "INVALID_ACTION", message: "その艦は煙幕に隠れていて狙えません" };
  }
  if (
    target.kind === "hq" &&
    (playerSources(state, ao).some((s) => s.forbidsHqAttack) || playerSources(state, target.owner).some((s) => s.protectsHq))
  ) {
    return { code: "INVALID_ACTION", message: "停戦交渉中は母港を攻撃できません" };
  }

  const d = distance(state.map, unitPos(state, attacker), unitPos(state, target));
  const range = attackRange(state, attacker);
  if (d < 1 || d > range) {
    return { code: "INVALID_ACTION", message: `射程外です(距離 ${d}、射程 ${range})` };
  }
  const cost = powderCost(state, attacker);
  const have = getPlayer(state, ao).resources.powder;
  if (have < cost) return { code: "INSUFFICIENT_RESOURCES", message: `火薬が足りません(必要 ${cost}、所持 ${have})` };
  return null;
}

export function computeAttack(
  state: GameState,
  attacker: Unit,
  target: Unit,
  opts: AttackOptions = {},
): AttackPreview {
  const kind = opts.kind ?? "main";
  const aPos = unitPos(state, attacker);
  const tPos = unitPos(state, target);
  const ctx: AttackContext = {
    state,
    attacker,
    target,
    kind,
    distance: distance(state.map, aPos, tPos),
    effectiveRange: attackRange(state, attacker),
    tags: new Set(),
  };

  const mods: AttackMods = { atkFlat: [], armFlat: [], ignoreArmor: [], damageFactor: [] };
  if (kind === "main") {
    for (const s of unitSources(state, attacker)) s.attackerMods?.(ctx, mods); // 雷撃がタグを付ける
    // 味方艦からの支援(長門の旗艦オーラ)。距離などの条件は発生源が判定する
    if (attacker.kind === "ship") {
      for (const ally of Object.values(state.ships)) {
        if (ally.owner !== attacker.ship.owner || ally.id === attacker.ship.id) continue;
        for (const s of sourcesFor(state, ally)) s.allyAttackerMods?.(ctx, ally, mods);
      }
    }
  }
  for (const s of unitSources(state, target)) s.defenderMods?.(ctx, mods);
  if (target.kind === "ship") {
    // 目標の味方艦(目標自身は含まない)からの支援(護衛)。距離などの条件は発生源が判定する
    for (const ally of Object.values(state.ships)) {
      if (ally.owner !== target.ship.owner || ally.id === target.ship.id) continue;
      for (const s of sourcesFor(state, ally)) s.allyDefenderMods?.(ctx, ally, mods);
    }
  }

  const baseA = kind === "splash" ? (opts.splashAtk ?? 0) : baseAtk(attacker);
  const atk = baseA + sum(mods.atkFlat);
  const arm = mods.ignoreArmor.length > 0 ? 0 : Math.max(0, baseArm(target) + sum(mods.armFlat));
  const factors = dedupeBySource(mods.damageFactor);
  const factor = factors.reduce((f, m) => f * m.value, 1);
  // 倍率は全部掛けてから 1 回だけ切り捨て、最低 1(浮動小数点の誤差を 1e-9 で吸収)
  const damage = Math.max(1, Math.floor(baseDamage(atk, arm) * factor + 1e-9));

  const illegal = kind === "main" ? checkAttackLegal(state, attacker, target) : null;

  const survives = target.kind === "ship" && unitSources(state, target).some((s) => s.preventSinking?.available(state, target.ship));
  const lethal = damage >= unitHp(state, target) && !survives;

  // 副次被害(大和): 目標に隣接する「攻撃側以外のプレイヤーの艦」
  const splash: AttackPreview["splash"] = [];
  const splashFactor = kind === "main" ? splashFactorOf(unitSources(state, attacker)) : 0;
  if (splashFactor > 0) {
    const splashAtk = Math.floor(atk * splashFactor);
    for (const ship of Object.values(state.ships)) {
      if (ship.owner === unitOwner(attacker) || sameUnit({ kind: "ship", ship }, target)) continue;
      if (distance(state.map, ship.pos, tPos) !== 1) continue;
      const u: Unit = { kind: "ship", ship };
      splash.push({ target: u, damage: computeAttack(state, attacker, u, { kind: "splash", splashAtk }).damage });
    }
  }

  return {
    legal: illegal === null,
    ...(illegal ? { illegal } : {}),
    damage,
    powderCost: powderCost(state, attacker),
    lethal,
    breakdown: {
      atk: mods.atkFlat,
      arm: mods.armFlat,
      ignoreArmor: mods.ignoreArmor,
      factor: factors,
    },
    splash,
  };
}

/** 攻撃側が今撃てる目標の一覧(射程・火薬・行動済みを満たすものだけ)。UI・AI 用 */
export function attackableTargets(state: GameState, attacker: Unit): { target: Unit; preview: AttackPreview }[] {
  const out: { target: Unit; preview: AttackPreview }[] = [];
  const owner = unitOwner(attacker);
  for (const ship of Object.values(state.ships)) {
    if (ship.owner === owner) continue;
    const target: Unit = { kind: "ship", ship };
    const preview = computeAttack(state, attacker, target);
    if (preview.legal) out.push({ target, preview });
  }
  if (attacker.kind === "ship") {
    for (const p of state.players) {
      if (p.id === owner || !p.alive) continue;
      const target: Unit = { kind: "hq", owner: p.id };
      const preview = computeAttack(state, attacker, target);
      if (preview.legal) out.push({ target, preview });
    }
  }
  return out;
}

export type { Ship };

/**
 * 副次被害の割合。基本は発生源の最大(大和 0.5)。
 * 三式弾(splashBoost を持つ発生源)は、ほかに副次被害があればその割合に足し、無ければ自分の割合(下限)を使う。
 */
export function splashFactorOf(sources: readonly ModifierSource[]): number {
  const own = Math.max(0, ...sources.filter((s) => !s.splashBoost).map((s) => s.splashFactor ?? 0));
  const boost = sources.reduce((t, s) => t + (s.splashBoost ?? 0), 0);
  if (own > 0) return own + boost;
  return Math.max(0, ...sources.map((s) => s.splashFactor ?? 0));
}
