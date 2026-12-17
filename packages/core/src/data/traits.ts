/**
 * 名艦の固有特性の数値(design.md §6.3)。バランス調整はここだけ触る。
 * 条件の判定ロジックは traits/registry.ts。
 */
export const TRAIT_PARAMS = {
  /** 駆逐艦: 距離 1 の攻撃は ATK+6、装甲無視 */
  torpedo: { distance: 1, atkBonus: 6 },
  /** 巡洋艦: 隣接する味方が受ける雷撃ダメージを半減 */
  escort: { factor: 0.5 },
  /** 三笠: 同じ行または列の敵への攻撃 ATK+5 */
  t_crossing: { atkBonus: 5 },
  /** ドレッドノート: 汎用艦の建造コスト −20% */
  dreadnought_origin: { costRate: 0.8 },
  /** 金剛: 戦歴(攻撃回数)が minRecord 以上になるたびに ATK+atkBonus(累積) */
  veteran: {
    tiers: [
      { minRecord: 3, atkBonus: 2 },
      { minRecord: 6, atkBonus: 2 },
    ],
  },
  /** ウォースパイト: ちょうど最大射程の敵への攻撃 ATK+5 */
  long_range_hit: { atkBonus: 5 },
  /** フッド: そのターンの移動量が minMove 以上で攻撃すると ATK+3 */
  battlecruiser: { minMove: 5, atkBonus: 3 },
  /** フッド(弱点): 距離 minDistance 以上から受けるダメージ ×1.3 */
  thin_deck: { minDistance: 4, factor: 1.3 },
  /** 長門: 距離 radius 以内の味方艦(長門自身を除く)の攻撃 ATK+atkBonus。指揮官を乗せるとオーラ半径 +1・スキルのクールダウン −1 */
  combined_fleet_flagship: { radius: 2, atkBonus: 2, commanderAuraBonus: 1, commanderCooldownCut: 1 },
  /** ビスマルク: 距離 minDistance 以上の敵への攻撃は装甲無視 */
  precision_fire: { minDistance: 4 },
  /** ヴァンガード: 浅瀬の移動コスト */
  all_weather: { shoalCost: 1 },
  /** ミズーリ: 母港への攻撃 ATK+3。母港を破壊したときの略奪率 */
  surrender_signing: { hqAtkBonus: 3, lootRate: 1 },
  /** 大和: 目標に隣接する敵艦への副次被害(主攻撃の ATK' の割合) */
  main_gun_46cm: { splashFactor: 0.5 },
  /** 日本の駆逐艦(M13): 雷撃の ATK にさらに加える */
  oxygen_torpedo: { atkBonus: 2 },
} as const;

/** traitState のキー */
export const TS = {
  /** 金剛の戦歴 */
  battleRecord: "battleRecord",
  /** そのターンに行った攻撃の回数(手番開始で消える) */
  attacksThisTurn: "attacksThisTurn",
  /** 武蔵の不沈艦を使ったか */
  unsinkableUsed: "unsinkableUsed",
} as const;
