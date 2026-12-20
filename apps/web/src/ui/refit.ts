import {
  type GameState,
  type MedalDef,
  type Mod,
  type PlayerId,
  type RefitDef,
  type RefitId,
  type Ship,
  MEDALS,
  getShipClass,
  isVeteran,
  medalMods,
  medalRank,
  refitCost,
  refitProblem,
  refitsFor,
  shipKills,
  shipRefit,
} from "@kantai/core";

/** 艦の勲章・古参・改装の表示用(パネルの行) */
export interface ShipBadges {
  medal: MedalDef | null;
  kills: number;
  /** 次の勲章まであと何隻(金なら null) */
  toNext: number | null;
  veteran: boolean;
  refit: RefitDef | null;
  /** 勲章・改装で常に上がる ATK / ARM(条件つきの補正は含めない) */
  atkBonus: number;
  armBonus: number;
}

const flat = (mods: readonly Mod[], on: "attack" | "defend") =>
  mods.reduce((t, m) => (m.on === on && !m.when ? t + (on === "attack" ? ((m as { atk?: number }).atk ?? 0) : ((m as { arm?: number }).arm ?? 0)) : t), 0);

export function shipBadges(state: GameState, ship: Ship): ShipBadges {
  const kills = shipKills(ship);
  const rank = medalRank(kills);
  const next = MEDALS[rank];
  const refit = shipRefit(ship) ?? null;
  const mods = [...medalMods(rank), ...(refit?.mods ?? [])];
  return {
    medal: rank === 0 ? null : MEDALS[rank - 1]!,
    kills,
    toNext: next ? next.kills - kills : null,
    veteran: isVeteran(ship, state.round),
    refit,
    atkBonus: flat(mods, "attack"),
    armBonus: flat(mods, "defend"),
  };
}

/** 造船タブの「改装」欄の表示用。判定は core の refitProblem に任せる */
export interface RefitView {
  /** 母港の隣にいて、改装できる状態の自艦 */
  ships: { shipId: string; classId: string; name: string }[];
  /** 項目を並べている艦(選択中の艦か、先頭) */
  focus: string | null;
  items: { id: RefitId; name: string; text: string; iron: number; gold: number; special: boolean; problem: string | null }[];
}

export function refitView(state: GameState, pid: PlayerId, selectedShipId: string | null): RefitView {
  const ships = Object.values(state.ships)
    .filter((s) => refitProblem(state, pid, s) === null)
    .sort((a, b) => (Number(a.id.replace(/\D/g, "")) || 0) - (Number(b.id.replace(/\D/g, "")) || 0));
  const focusShip = ships.find((s) => s.id === selectedShipId) ?? ships[0];
  if (!focusShip) return { ships: [], focus: null, items: [] };
  const items = refitsFor(focusShip.classId).map((d) => {
    const c = refitCost(focusShip.classId, d.id);
    return { id: d.id, name: d.name, text: d.text, iron: c.iron, gold: c.gold, special: !!(d.hulls || d.needsTrait), problem: refitProblem(state, pid, focusShip, d.id) };
  });
  return {
    ships: ships.map((s) => ({ shipId: s.id, classId: s.classId, name: getShipClass(s.classId)?.name ?? s.classId })),
    focus: focusShip.id,
    items,
  };
}
