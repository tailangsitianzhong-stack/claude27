/**
 * 効果 DSL の型(docs/m3-1-effects-dsl.md)。
 * すべて JSON にできる値だけで書く(関数を含めない)。state に保存でき、リプレイ・通信にそのまま乗る。
 * DSL は effects/compile.ts で ModifierSource(traits/types.ts)に変換してから使う。
 */
import type { Coord, MineKind, PlayerId, Resources, ShipId, Terrain } from "../types";

/** 攻撃に付く印(雷撃が付け、護衛・水雷戦が見る) */
export type AttackTag = "torpedo";

/** 攻撃の状況に対する条件。配列で並べると AND */
export type Cond =
  | { distance: { eq?: number | "range"; min?: number; max?: number } }
  | { sameLine: true }
  | { movedAtLeast: number }
  | { target: "hq" | "ship" }
  | { attackerAtkAtLeast: number }
  | { tag: AttackTag };

/** 補正 1 つ。on ごとに ModifierSource のフック 1 つに対応する */
export type Mod =
  | { on: "attack"; when?: Cond[]; atk?: number; ignoreArmor?: true; factor?: number; addTag?: AttackTag }
  | { on: "defend"; when?: Cond[]; arm?: number; factor?: number }
  | { on: "allyAttack"; radius: number; when?: Cond[]; atk?: number }
  | { on: "allyDefend"; radius: number; when?: Cond[]; arm?: number; factor?: number }
  | { on: "stats"; mov?: number; rng?: number; powder?: number }
  | { on: "moveCost"; terrain: Terrain; set?: number; max?: number; add?: number }
  | { on: "splash"; factor: number }
  | { on: "untargetable" }
  | { on: "moveAfterAction" }
  | { on: "ignoreFieldTags"; tags: FieldTag[] }
  | { on: "market"; item: "iron" | "powder"; price: number }
  | { on: "income"; mineKind?: MineKind; gold?: number; iron?: number; rate?: number }
  | { on: "buildCost"; rate: number; generalOnly?: true }
  | { on: "lootRate"; rate: number }
  | { on: "rule"; noHqAttack?: true };

export type FieldTag = "weather";

/** 残る効果の持続 */
export type Duration =
  | { kind: "thisTurn" }
  | { kind: "untilOwnerTurnStart" }
  | { kind: "uses"; n: number; consumedBy: "attack" | "income" };

/** 使ったときにすぐ起きること */
export type Instant = { heal: number } | { gain: Partial<Resources> } | { placeTrap: { damage: number } };

export type CardTargetKind = "none" | "ownShip" | "seaTile";
export type CardTarget = { shipId: ShipId } | { tile: Coord };

export interface CardDef {
  id: string;
  name: string;
  kind: "tactic" | "field";
  cost: Partial<Resources>;
  target: CardTargetKind;
  onPlay?: Instant[];
  /** 残る効果。scope: target = 対象の艦、ownShips = 出した人の全艦、self = 出した人(経済) */
  effect?: { scope: "target" | "ownShips" | "self"; duration: Duration; mods: Mod[] };
  /** フィールドカードの効果(全艦・全員に効く) */
  field?: { mods: Mod[]; tags?: FieldTag[] };
  /** 山札に入る枚数 */
  copies: number;
  /** UI の説明文 */
  text: string;
}

/** state.effects に保存する、効いている効果 */
export type EffectScope = { ship: ShipId } | { ownShips: PlayerId } | { player: PlayerId };

export interface ActiveEffect {
  id: string;
  /** 出したカード(指揮官のスキルは M4 で足す) */
  source: { card: string };
  /** UI と内訳表示に使う名前 */
  label: string;
  owner: PlayerId;
  scope: EffectScope;
  duration: Duration;
  /** duration が uses のときの残り回数 */
  usesLeft?: number;
  mods: Mod[];
}
