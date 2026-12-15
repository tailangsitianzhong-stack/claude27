/**
 * カード定義(仮)。M3-1 でカード効果 DSL を決めるときに、効果・コストなどを足して拡張する。
 * いまは宝箱の抽選と手札の管理に必要な ID と名前だけを持つ(design.md §9.2 の戦術カード 8 種)。
 */
export interface CardDefStub {
  id: string;
  name: string;
  kind: "tactic";
}

export const TACTICAL_CARDS: readonly CardDefStub[] = [
  { id: "emergency_repair", name: "緊急修理", kind: "tactic" },
  { id: "salvo", name: "一斉射撃", kind: "tactic" },
  { id: "smoke", name: "煙幕", kind: "tactic" },
  { id: "boost", name: "増速", kind: "tactic" },
  { id: "armor_piercing", name: "徹甲弾", kind: "tactic" },
  { id: "supply_convoy", name: "補給船団", kind: "tactic" },
  { id: "mine_laying", name: "機雷敷設", kind: "tactic" },
  { id: "special_tax", name: "臨時徴税", kind: "tactic" },
];
