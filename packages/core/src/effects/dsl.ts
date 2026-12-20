/**
 * 効果 DSL の型(docs/m3-1-effects-dsl.md)。
 * すべて JSON にできる値だけで書く(関数を含めない)。state に保存でき、リプレイ・通信にそのまま乗る。
 * DSL は effects/compile.ts で ModifierSource(traits/types.ts)に変換してから使う。
 */
import type { HullType } from "../data/ships";
import type { CommanderDefId, Coord, MineKind, PlayerId, Resources, ShipId, Terrain } from "../types";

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
  /** 移動コスト。hulls = その種類の艦だけ(フランス「沿岸機動」) */
  | { on: "moveCost"; terrain: Terrain; set?: number; max?: number; add?: number; hulls?: HullType[] }
  /** 副次被害。boost = ほかの発生源ですでに副次被害を持つ艦なら、その割合に足す分(三式弾) */
  | { on: "splash"; factor: number; boost?: number }
  | { on: "untargetable" }
  | { on: "moveAfterAction" }
  | { on: "ignoreFieldTags"; tags: FieldTag[] }
  | { on: "market"; item: "iron" | "powder"; price: number }
  | { on: "income"; mineKind?: MineKind; gold?: number; iron?: number; rate?: number }
  /** 建造費の倍率。generalOnly = 名艦には効かない / hulls = その種類の艦だけ(中国「人海」) */
  | { on: "buildCost"; rate: number; generalOnly?: true; hulls?: HullType[] }
  | { on: "lootRate"; rate: number }
  | { on: "rule"; noHqAttack?: true; protectHq?: true }
  /** 宝箱で設計図が出る確率に足す(%。智将) */
  | { on: "chest"; blueprint: number }
  /** 敵艦を沈めるたびに得る金(海賊上がり) */
  | { on: "bounty"; gold: number };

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
  /**
   * フィールドカードの効果。mods = 全艦・全員、owner = 出した人(とその艦)だけ、
   * others = 出した人以外(とその艦)だけ(M12 K1)
   */
  field?: { mods?: Mod[]; owner?: Mod[]; others?: Mod[]; tags?: FieldTag[] };
  /** 山札に入る枚数 */
  copies: number;
  /** UI の説明文 */
  text: string;
}

/**
 * 指揮官のスキルで、すぐ起きること(カードの Instant に加えて)。
 * refreshFlagship = 旗艦をもう一度行動できるようにする / draw = カードを引く /
 * hasten = 建造中の艦を n ターン早める / captureMine = 対象の鉱山をすぐ占領する
 */
export type SkillInstant = Instant | { refreshFlagship: true } | { draw: number } | { hasten: number } | { captureMine: true };

/** 指揮官のスキルの対象。mine = 旗艦から距離 1 以内の、自分のもの以外の鉱山 */
export type SkillTargetKind = "none" | "mine";

export interface CommanderDef {
  id: CommanderDefId;
  name: string;
  /** 系統(UI の分類) */
  theme: "攻撃" | "経済" | "機動" | "防御" | "情報" | "奇襲";
  /** オーラ: 旗艦から距離 auraRadius 以内の味方艦(旗艦を含む)に効く補正 */
  aura?: Mod[];
  /** オーラの半径への加減(強いオーラは狭くして釣り合いを取る) */
  auraRadiusDelta?: number;
  /** 本人(プレイヤー単位)に効く補正: 収入・宝箱・撃沈の報酬 */
  passive?: Mod[];
  skill: {
    name: string;
    /** 使ってから次に使えるまでの、自分の手番の回数 */
    cooldown: number;
    target: SkillTargetKind;
    /** 旗艦に乗っていないと使えない */
    needsFlagship: boolean;
    /** 旗艦がこのターンに行動済みでないと使えない(連続攻撃) */
    needsFlagshipActed?: true;
    /** 建造中の艦がないと使えない(突貫工事) */
    needsBuildQueue?: true;
    onUse?: SkillInstant[];
    /** 残る効果。flagship = 旗艦、ownShips = 自艦すべて、self = 本人 */
    effect?: { scope: "flagship" | "ownShips" | "self"; duration: Duration; mods: Mod[] };
    text: string;
  };
  /** パッシブの説明 */
  text: string;
}

/** state.effects に保存する、効いている効果 */
export type EffectScope = { ship: ShipId } | { ownShips: PlayerId } | { player: PlayerId };

export interface ActiveEffect {
  id: string;
  /** 出したカード、または指揮官のスキル */
  source: { card: string } | { commander: CommanderDefId };
  /** UI と内訳表示に使う名前 */
  label: string;
  owner: PlayerId;
  scope: EffectScope;
  duration: Duration;
  /** duration が uses のときの残り回数 */
  usesLeft?: number;
  mods: Mod[];
}

/** 効果の元になったカード・指揮官の定義 ID */
export const effectDefId = (e: Pick<ActiveEffect, "source">): string => ("card" in e.source ? e.source.card : e.source.commander);
