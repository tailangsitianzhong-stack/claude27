/**
 * 艦船定義(design.md §6.2, §6.3)。
 * traits は特性 ID。効果の実装は M1-4(汎用艦)/ M3-1 の効果 DSL で行う。
 */

export type Rarity = "G" | "U" | "R" | "SR" | "LR";

export type TraitId =
  | "nimble" // 哨戒艇 身軽
  | "torpedo" // 駆逐艦 雷撃
  | "escort" // 巡洋艦 護衛
  | "t_crossing" // 三笠
  | "dreadnought_origin" // ドレッドノート
  | "veteran" // 金剛
  | "long_range_hit" // ウォースパイト
  | "battlecruiser" // フッド
  | "thin_deck" // フッド(弱点)
  | "combined_fleet_flagship" // 長門
  | "precision_fire" // ビスマルク
  | "all_weather" // ヴァンガード
  | "unsinkable" // 武蔵
  | "surrender_signing" // ミズーリ
  | "main_gun_46cm" // 大和
  | "fast_battleship"; // アイオワ

export type HullType = "patrol" | "destroyer" | "cruiser" | "battleship";

export interface ShipClassDef {
  id: string;
  name: string;
  rarity: Rarity;
  nation?: "JP" | "UK" | "US" | "DE";
  /** UI 用の史実フレーバー */
  flavor?: string;
  cost: { iron: number; gold: number };
  buildTurns: number;
  hp: number;
  atk: number;
  arm: number;
  rng: number;
  mov: number;
  /** 1 回の攻撃で消費する火薬 */
  powder: number;
  traits: TraitId[];
  /** プロシージャル 3D モデル用 */
  model: { hull: HullType; length: number; turrets: number };
}

type Row = [
  id: string, name: string, rarity: Rarity, nation: ShipClassDef["nation"],
  iron: number, gold: number, build: number,
  hp: number, atk: number, arm: number, rng: number, mov: number, powder: number,
  traits: TraitId[], hull: HullType, length: number, turrets: number, flavor?: string,
];

// prettier-ignore
const ROWS: Row[] = [
  // 汎用艦
  ["patrol",         "哨戒艇",       "G",  undefined, 5,  10,  1, 14, 5,  0, 2, 6, 1, ["nimble"],   "patrol",     0.5, 1],
  ["destroyer",      "駆逐艦",       "G",  undefined, 10, 15,  1, 22, 7,  0, 2, 5, 1, ["torpedo"],  "destroyer",  0.6, 2],
  ["cruiser",        "巡洋艦",       "G",  undefined, 18, 25,  2, 32, 10, 1, 3, 4, 2, ["escort"],   "cruiser",    0.75, 3],
  ["old_battleship", "旧式戦艦",     "G",  undefined, 30, 40,  2, 44, 14, 3, 4, 3, 3, [],           "battleship", 0.85, 3],
  // 名艦
  ["mikasa",      "三笠",           "U",  "JP", 28, 38,  2, 42, 14, 3, 4, 3, 2, ["t_crossing"],               "battleship", 0.8, 2, "1902 竣工、30.5cm 砲 4 門。日本海海戦の旗艦"],
  ["dreadnought", "ドレッドノート", "U",  "UK", 32, 40,  2, 46, 15, 3, 4, 4, 3, ["dreadnought_origin"],       "battleship", 0.85, 5, "1906、30.5cm 砲 10 門。「弩級」の語源"],
  ["kongo",       "金剛",           "U",  "JP", 30, 42,  2, 40, 14, 2, 4, 5, 3, ["veteran"],                  "battleship", 0.85, 4, "1913、35.6cm 砲 8 門。改装後 30 ノットの高速戦艦"],
  ["warspite",    "ウォースパイト", "R",  "UK", 42, 55,  3, 54, 17, 4, 5, 4, 3, ["long_range_hit"],           "battleship", 0.9, 4, "1915、38.1cm 砲 8 門。約 24km の遠距離命中記録"],
  ["hood",        "フッド",         "R",  "UK", 40, 55,  3, 50, 16, 2, 5, 5, 3, ["battlecruiser", "thin_deck"], "battleship", 0.95, 4, "1920、38.1cm 砲 8 門。31 ノットの巡洋戦艦"],
  ["nagato",      "長門",           "R",  "JP", 48, 58,  3, 58, 19, 4, 5, 3, 4, ["combined_fleet_flagship"],  "battleship", 0.9, 4, "1920、41cm 砲 8 門。連合艦隊旗艦"],
  ["bismarck",    "ビスマルク",     "R",  "DE", 50, 60,  3, 60, 18, 5, 5, 4, 4, ["precision_fire"],           "battleship", 0.95, 4, "1940、38cm 砲 8 門。フッドを撃沈"],
  ["vanguard",    "ヴァンガード",   "SR", "UK", 58, 72,  3, 62, 19, 5, 5, 5, 4, ["all_weather"],              "battleship", 0.95, 4, "1946、最後に完成した戦艦。優れた航洋性"],
  ["musashi",     "武蔵",           "SR", "JP", 70, 85,  4, 84, 24, 6, 6, 2, 5, ["unsinkable"],               "battleship", 1.0, 3, "1942、大和型 2 番艦。多数の被弾に耐えた"],
  ["missouri",    "ミズーリ",       "SR", "US", 66, 85,  4, 72, 22, 5, 6, 5, 5, ["surrender_signing"],        "battleship", 1.0, 3, "1944、アイオワ級。降伏文書調印の舞台"],
  ["yamato",      "大和",           "LR", "JP", 85, 105, 4, 80, 28, 7, 6, 2, 6, ["main_gun_46cm"],            "battleship", 1.0, 3, "1941、史上最大の 46cm 砲 9 門"],
  ["iowa",        "アイオワ",       "LR", "US", 75, 105, 4, 74, 24, 6, 6, 6, 5, ["fast_battleship"],          "battleship", 1.0, 3, "1943、40.6cm 砲 9 門。33 ノット最速の戦艦"],
];

export const SHIP_CLASSES: Readonly<Record<string, ShipClassDef>> = Object.freeze(
  Object.fromEntries(
    ROWS.map(([id, name, rarity, nation, iron, gold, buildTurns, hp, atk, arm, rng, mov, powder, traits, hull, length, turrets, flavor]) => [
      id,
      {
        id, name, rarity, cost: { iron, gold }, buildTurns, hp, atk, arm, rng, mov, powder, traits,
        model: { hull, length, turrets },
        ...(nation ? { nation } : {}),
        ...(flavor ? { flavor } : {}),
      } satisfies ShipClassDef,
    ]),
  ),
);

export function getShipClass(id: string): ShipClassDef | undefined {
  return SHIP_CLASSES[id];
}

export function isNamedShip(def: ShipClassDef): boolean {
  return def.rarity !== "G";
}

/** 試合開始時の設計図プール(名艦すべて) */
export const NAMED_SHIP_IDS: readonly string[] = Object.values(SHIP_CLASSES)
  .filter(isNamedShip)
  .map((d) => d.id);
