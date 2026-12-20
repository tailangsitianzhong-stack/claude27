import type { ModifierInfo } from "../events";
import type { ShipClassDef } from "../data/ships";
import type { FieldTag } from "../effects/dsl";
import type { GameState, Mine, PlayerId, Resources, Ship, Terrain } from "../types";

/** 戦闘の当事者。母港も攻撃し・攻撃される */
export type Unit = { kind: "ship"; ship: Ship } | { kind: "hq"; owner: PlayerId };

/** main = 通常の攻撃、splash = 大和の副次被害 */
export type AttackKind = "main" | "splash";
/** 攻撃に付く印。護衛が「雷撃か」を見るのに使う */
export type { AttackTag } from "../effects/dsl";
import type { AttackTag } from "../effects/dsl";

export type Modifier = ModifierInfo;

/** 攻撃 1 回の状況(読み取り専用。tags だけ attackerMods が書き込んでよい) */
export interface AttackContext {
  state: GameState;
  attacker: Unit;
  target: Unit;
  kind: AttackKind;
  /** 攻撃側と目標の距離(盤面の種類に応じたマス数) */
  distance: number;
  /** 攻撃側の有効射程(補正後) */
  effectiveRange: number;
  tags: Set<AttackTag>;
}

/** 補正を積み上げる入れ物。計算の途中だけ使い、state には保存しない */
export interface AttackMods {
  /** ATK への加算 */
  atkFlat: Modifier[];
  /** 装甲への加算 */
  armFlat: Modifier[];
  /** 1 つでもあれば装甲を 0 として扱う */
  ignoreArmor: Modifier[];
  /** 最終ダメージへの倍率(同じ source は 1 回だけ数える) */
  damageFactor: Modifier[];
}

export interface MutableStats {
  mov: number;
  rng: number;
  powder: number;
}

/**
 * 補正の発生源。特性・指揮官(M4)・フィールド(M3)・一時効果(M3)が同じ形で差し込む。
 * フックはすべて省略できる。state を書き換えてよいのは afterAttack と preventSinking.consume だけ。
 */
export interface ModifierSource {
  /** UI に出す名前 */
  label: string;

  // 攻撃側として
  attackerMods?(ctx: AttackContext, mods: AttackMods): void;
  /** 通常の攻撃が解決した後(戦歴 +1 など)。副次被害では呼ばない */
  afterAttack?(state: GameState, ship: Ship): void;
  /** 副次被害を起こす割合(主攻撃の ATK' に対する割合) */
  splashFactor?: number;
  /** 副次被害をすでに持つ艦なら、その割合に足す分(三式弾。この発生源の splashFactor は持たない艦のための下限) */
  splashBoost?: number;

  // 防御側として
  defenderMods?(ctx: AttackContext, mods: AttackMods): void;
  /** 撃沈されるダメージを受けたとき HP 1 で残る(武蔵)。available は純粋、consume は使用済みにする */
  preventSinking?: { available(state: GameState, ship: Ship): boolean; consume(ship: Ship): void };

  // 周囲の味方として。self はこの発生源を持つ艦
  /** 味方艦が攻撃されたとき(護衛)。距離の判定は発生源の側で行う */
  allyDefenderMods?(ctx: AttackContext, self: Ship, mods: AttackMods): void;
  /** 味方艦が攻撃するとき(長門の旗艦オーラ)。距離の判定は発生源の側で行う */
  allyAttackerMods?(ctx: AttackContext, self: Ship, mods: AttackMods): void;

  // 能力値・移動
  statMods?(state: GameState, ship: Ship, stats: MutableStats): void;
  moveCost?(ship: Ship, terrain: Terrain, base: number): number;
  /** 行動(攻撃・探索)した後も移動できる(アイオワ) */
  canMoveAfterAction?: boolean;

  // 経済・脱落
  buildCostRate?(state: GameState, owner: PlayerId, def: ShipClassDef): number;
  /** この艦がとどめを刺して母港を破壊したときの略奪率 */
  eliminationLootRate?: number;

  // M3-1(効果 DSL)で追加
  /** 攻撃・母港砲の対象にできない(煙幕) */
  untargetable?: boolean;
  /** このタグのフィールドの効果を受けない(全天候艦) */
  ignoreFieldTags?: readonly FieldTag[];
  /** 市場で買う値段(base は規則の値、または前の発生源が決めた値) */
  marketPrice?(item: "iron" | "powder", base: number): number;
  /** 鉱山 1 つの収入への加算(黄金の潮) */
  mineIncome?(mine: Mine, income: Resources): void;
  /** 収入全体への倍率(臨時徴税の次の手番) */
  incomeRate?: number;
  /** 母港への攻撃を禁じる(停戦交渉) */
  forbidsHqAttack?: boolean;
  /** この人の母港を攻撃できない(M12 停戦交渉: 出した人の母港だけ守る) */
  protectsHq?: boolean;

  // M4-1(指揮官)で追加
  /** 宝箱で設計図が出る確率に足す %(智将) */
  chestBlueprintBonus?: number;
  /** 敵艦を沈めるたびに得る金(海賊上がり) */
  sinkGold?: number;
}
