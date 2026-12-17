import type { NationId, Rarity, TraitId } from "@kantai/core";

export const RARITY_LABEL: Record<Rarity, string> = { G: "汎用", U: "U", R: "R", SR: "SR", LR: "LR" };
export const NATION_NAME: Record<NationId, string> = { JP: "日本", UK: "英国", US: "米国", DE: "ドイツ", FR: "フランス", IT: "イタリア", RU: "ソ連", CN: "中国", KR: "韓国", IN: "インド" };

/** 特性の表示名と説明(design.md §6.2・§6.3 と同じ内容) */
export const TRAIT_TEXT: Record<TraitId, { name: string; desc: string }> = {
  nimble: { name: "身軽", desc: "探索した同じターンに攻撃もできる" },
  torpedo: { name: "雷撃", desc: "距離 1 の敵への攻撃は ATK+6、装甲無視" },
  oxygen_torpedo: { name: "酸素魚雷", desc: "雷撃の ATK がさらに +2" },
  escort: { name: "護衛", desc: "隣接する味方艦が受ける雷撃ダメージを半減" },
  t_crossing: { name: "T字戦法", desc: "自艦と同じ行・列(六角マスでは 3 方向の列)の敵への攻撃は ATK+5" },
  dreadnought_origin: { name: "弩級の祖", desc: "就役中、汎用艦の建造コスト −20%" },
  veteran: { name: "歴戦", desc: "攻撃するたび戦歴+1。3 で ATK+2、6 でさらに ATK+2" },
  long_range_hit: { name: "遠距離命中", desc: "ちょうど最大射程の敵への攻撃は ATK+5" },
  battlecruiser: { name: "巡洋戦艦", desc: "3 マス以上移動してから攻撃すると ATK+3" },
  thin_deck: { name: "薄い甲板(弱点)", desc: "距離 4 以上から受けるダメージ +30%" },
  combined_fleet_flagship: { name: "連合艦隊旗艦", desc: "距離 2 以内の味方艦の ATK+2(指揮官を乗せた効果は M4)" },
  precision_fire: { name: "精密射撃", desc: "距離 4 以上の敵への攻撃は装甲を無視" },
  all_weather: { name: "全天候艦", desc: "天候の悪影響を受けず、浅瀬の移動コストが 1" },
  unsinkable: { name: "不沈艦", desc: "1 試合に 1 度、撃沈される攻撃を HP 1 で耐える" },
  surrender_signing: { name: "降伏調印", desc: "母港への攻撃は ATK+3。母港を破壊すると脱落者の資源を 100% 得る" },
  main_gun_46cm: { name: "46cm 主砲", desc: "目標の隣接 4 方向の敵艦にも ATK の 50% で砲撃" },
  fast_battleship: { name: "高速戦艦", desc: "攻撃した後も、残りの移動力で移動できる" },
};

export function esc(s: string | number): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
