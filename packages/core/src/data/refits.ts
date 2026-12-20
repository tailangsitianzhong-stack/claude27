import type { Mod } from "../effects/dsl";
import type { HullType } from "./ships";
import { getShipClass } from "./ships";
import type { Resources, Ship } from "../types";

/**
 * 艦の改装(docs/m15-medals-refit.md §3)。母港に隣接した自艦に、1 隻 1 回だけ小さな強化を付ける。
 * 数値はここだけ。効果は DSL の Mod(補正の発生源、traits/sources.ts)で書く。視界だけは霧(fog.ts)が読む。
 */
export type RefitId = "gun" | "armor" | "engine" | "longgun" | "magazine" | "optics";

export interface RefitDef {
  id: RefitId;
  name: string;
  /** 一覧に出す短い効果 */
  text: string;
  /** 鉄の基本額(船体の係数をかける。金も同じ数) */
  base: number;
  mods: readonly Mod[];
  /** 視界 +n(霧のルール) */
  vision?: number;
  /** この船体だけ(R3 の専用改装用。無ければ全船体) */
  hulls?: readonly HullType[];
}

export const REFITS: Readonly<Record<RefitId, RefitDef>> = {
  gun: { id: "gun", name: "主砲換装", text: "ATK+2", base: 8, mods: [{ on: "attack", atk: 2 }] },
  armor: { id: "armor", name: "装甲増設", text: "ARM+1", base: 8, mods: [{ on: "defend", arm: 1 }] },
  engine: { id: "engine", name: "機関強化", text: "MOV+1", base: 6, mods: [{ on: "stats", mov: 1 }] },
  longgun: { id: "longgun", name: "長砲身", text: "RNG+1", base: 14, mods: [{ on: "stats", rng: 1 }] },
  magazine: { id: "magazine", name: "弾薬庫改良", text: "火薬消費−1(最低 1)", base: 6, mods: [{ on: "stats", powder: -1 }] },
  optics: { id: "optics", name: "観測装置", text: "視界+1", base: 5, mods: [], vision: 1 },
};

/** この手番に改装した印(行動は使うが、移動はまだできる。手番の始めに消す) */
export const REFITTED_FLAG = "refitted";

/** 一覧に並べる順 */
export const REFIT_IDS: readonly RefitId[] = ["gun", "armor", "engine", "longgun", "magazine", "optics"];

/** 船体の係数(大きい艦ほど高い。端数は切り上げ) */
export const REFIT_HULL_FACTOR: Readonly<Record<HullType, number>> = { patrol: 1, destroyer: 1, cruiser: 1.5, battleship: 2 };

export function getRefitDef(id: unknown): RefitDef | undefined {
  return typeof id === "string" && Object.hasOwn(REFITS, id) ? REFITS[id as RefitId] : undefined;
}

/** その艦種に付ける費用(鉄 = 基本額 × 係数、金 = 鉄と同じ) */
export function refitCost(classId: string, id: RefitId): Resources {
  const hull = getShipClass(classId)?.model.hull ?? "cruiser";
  const iron = Math.ceil(REFITS[id].base * REFIT_HULL_FACTOR[hull]);
  return { iron, gold: iron, powder: 0 };
}

/** その艦種に付けられる改装(船体専用を含む) */
export function refitsFor(classId: string): RefitDef[] {
  const hull = getShipClass(classId)?.model.hull;
  return REFIT_IDS.map((id) => REFITS[id]).filter((d) => !d.hulls || (hull !== undefined && d.hulls.includes(hull)));
}

/** 艦に付いている改装(無ければ undefined) */
export const shipRefit = (ship: Pick<Ship, "refit">): RefitDef | undefined => getRefitDef(ship.refit);
