import type { Mod } from "../effects/dsl";
import type { Ship } from "../types";

/**
 * 艦の勲章(docs/m15-medals-refit.md §2)。とどめを刺した敵艦の数(Ship.kills)で段階が上がり、効果は積み重なる。
 * 数値はここだけ。効果は DSL の Mod で書き、補正の発生源(traits/sources.ts)として艦に足す。
 */
export interface MedalDef {
  rank: 1 | 2 | 3;
  id: "bronze" | "silver" | "gold";
  name: string;
  /** この段階になる撃沈数 */
  kills: number;
  /** この段階で増える効果(下の段階の分も残る) */
  mods: readonly Mod[];
  text: string;
}

export const MEDALS: readonly MedalDef[] = [
  { rank: 1, id: "bronze", name: "銅の勲章", kills: 1, mods: [{ on: "attack", atk: 1 }], text: "ATK+1" },
  { rank: 2, id: "silver", name: "銀の勲章", kills: 3, mods: [{ on: "defend", arm: 1 }], text: "ARM+1" },
  { rank: 3, id: "gold", name: "金の勲章", kills: 6, mods: [{ on: "stats", mov: 1 }], text: "MOV+1" },
];

/** 在籍がこのラウンド数に達した艦は「古参」(見た目だけ。能力は変わらない) */
export const VETERAN_ROUNDS = 8;

/** 撃沈数 → 勲章の段階(0 = なし) */
export function medalRank(kills: number): 0 | 1 | 2 | 3 {
  let r: 0 | 1 | 2 | 3 = 0;
  for (const m of MEDALS) if (kills >= m.kills) r = m.rank;
  return r;
}

/** 段階までの効果をまとめた Mod の配列(段階ごとに同じ配列を返す。発生源のキャッシュの鍵になる) */
const CUMULATIVE: readonly (readonly Mod[])[] = [0, 1, 2, 3].map((r) => MEDALS.filter((m) => m.rank <= r).flatMap((m) => m.mods));
export function medalMods(rank: number): readonly Mod[] {
  return CUMULATIVE[Math.max(0, Math.min(3, rank))]!;
}

export const shipKills = (ship: Pick<Ship, "kills">): number => ship.kills ?? 0;

/** 古参か(state.round と、出撃したラウンドから) */
export function isVeteran(ship: Pick<Ship, "bornRound">, round: number): boolean {
  return ship.bornRound !== undefined && round - ship.bornRound >= VETERAN_ROUNDS;
}
