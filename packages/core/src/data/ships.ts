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

/** 史実の諸元(表示専用。ゲームの数値はここから計算しない。バランスは ROWS の数値で決める) */
export interface ShipHistory {
  /** 竣工(就役)年 */
  year: number;
  /** 排水量(トン)。資料により差があるため「約」。basis は計測条件 */
  displacement: number;
  basis: "常備" | "基準" | "満載";
  /** 主砲(口径 × 門数) */
  guns: { calibreCm: number; count: number };
  /** 公称の最大速力(ノット) */
  speedKn: number;
  /** 速力・排水量などの補足(改装後の値、資料の食い違いなど) */
  note?: string;
}

export interface ShipClassDef {
  id: string;
  name: string;
  rarity: Rarity;
  nation?: "JP" | "UK" | "US" | "DE";
  /** UI 用の史実フレーバー */
  flavor?: string;
  /** 史実の諸元(名艦のみ) */
  history?: ShipHistory;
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
  ["patrol",         "哨戒艇",       "G",  undefined, 5,  10,  1, 14, 5,  0, 2, 8, 1, ["nimble"],   "patrol",     0.5, 1],
  ["destroyer",      "駆逐艦",       "G",  undefined, 12, 18,  1, 22, 7,  0, 2, 7, 1, ["torpedo"],  "destroyer",  0.6, 2],
  ["cruiser",        "巡洋艦",       "G",  undefined, 18, 25,  2, 36, 11, 1, 3, 6, 2, ["escort"],   "cruiser",    0.75, 3],
  ["old_battleship", "旧式戦艦",     "G",  undefined, 28, 38,  2, 44, 14, 3, 4, 5, 3, [],           "battleship", 0.85, 3],
  // 名艦
  ["mikasa",      "三笠",           "U",  "JP", 30, 42,  2, 42, 14, 3, 4, 5, 2, ["t_crossing"],               "battleship", 0.8, 2, "1902 竣工、30.5cm 砲 4 門。日本海海戦の旗艦"],
  ["dreadnought", "ドレッドノート", "U",  "UK", 32, 40,  2, 46, 15, 3, 4, 6, 3, ["dreadnought_origin"],       "battleship", 0.85, 5, "1906、30.5cm 砲 10 門。「弩級」の語源"],
  ["kongo",       "金剛",           "U",  "JP", 30, 42,  2, 40, 14, 2, 4, 7, 3, ["veteran"],                  "battleship", 0.85, 4, "1913、35.6cm 砲 8 門。改装後 30 ノットの高速戦艦"],
  ["warspite",    "ウォースパイト", "R",  "UK", 44, 58,  3, 54, 17, 4, 5, 6, 3, ["long_range_hit"],           "battleship", 0.9, 4, "1915、38.1cm 砲 8 門。約 24km の遠距離命中記録"],
  ["hood",        "フッド",         "R",  "UK", 38, 52,  3, 50, 16, 2, 5, 7, 3, ["battlecruiser", "thin_deck"], "battleship", 0.95, 4, "1920、38.1cm 砲 8 門。31 ノットの巡洋戦艦"],
  ["nagato",      "長門",           "R",  "JP", 48, 58,  3, 58, 19, 4, 5, 5, 4, ["combined_fleet_flagship"],  "battleship", 0.9, 4, "1920、41cm 砲 8 門。連合艦隊旗艦"],
  ["bismarck",    "ビスマルク",     "R",  "DE", 50, 60,  3, 60, 18, 5, 5, 6, 4, ["precision_fire"],           "battleship", 0.95, 4, "1940、38cm 砲 8 門。フッドを撃沈"],
  ["vanguard",    "ヴァンガード",   "SR", "UK", 54, 68,  3, 62, 19, 5, 5, 7, 4, ["all_weather"],              "battleship", 0.95, 4, "1946、38.1cm 砲 8 門。最後に完成した戦艦。優れた航洋性"],
  ["musashi",     "武蔵",           "SR", "JP", 72, 88,  4, 84, 24, 6, 6, 4, 5, ["unsinkable"],               "battleship", 1.0, 3, "1942、46cm 砲 9 門。大和型 2 番艦。多数の被弾に耐えた"],
  ["missouri",    "ミズーリ",       "SR", "US", 66, 85,  4, 72, 22, 5, 6, 7, 5, ["surrender_signing"],        "battleship", 1.0, 3, "1944、40.6cm 砲 9 門。アイオワ級、降伏文書調印の舞台"],
  ["yamato",      "大和",           "LR", "JP", 85, 105, 4, 80, 28, 7, 6, 4, 6, ["main_gun_46cm"],            "battleship", 1.0, 3, "1941、史上最大の 46cm 砲 9 門"],
  ["iowa",        "アイオワ",       "LR", "US", 75, 105, 4, 74, 24, 6, 6, 8, 5, ["fast_battleship"],          "battleship", 1.0, 3, "1943、40.6cm 砲 9 門。33 ノット最速の戦艦"],
];


// 史実の諸元。出典: Wikipedia、Navypedia、NavWeaps、各種解説記事など(排水量は資料ごとに数%〜1 割ほど差がある)。
// 主砲の「門数」は搭載数で、同時に撃てる数とは限らない(ドレッドノートは舷側 8 門)。
// prettier-ignore
const HISTORY: Record<string, ShipHistory> = {
  mikasa:      { year: 1902, displacement: 15140, basis: "常備", guns: { calibreCm: 30.5, count: 4 },  speedKn: 18,   note: "日露戦争の日本海海戦(1905)で連合艦隊旗艦。副砲 15.2cm 14 門" },
  dreadnought: { year: 1906, displacement: 18100, basis: "常備", guns: { calibreCm: 30.5, count: 10 }, speedKn: 21,   note: "蒸気タービンと単一口径の主砲で戦艦の基準を変えた(資料により 17,900〜18,200t)" },
  kongo:       { year: 1913, displacement: 26330, basis: "常備", guns: { calibreCm: 35.6, count: 8 },  speedKn: 27.5, note: "英国ヴィッカース社で建造された巡洋戦艦。2 度の改装で戦艦となり約 30 ノットに" },
  warspite:    { year: 1915, displacement: 33000, basis: "満載", guns: { calibreCm: 38.1, count: 8 },  speedKn: 24,   note: "1940 年カラブリア沖海戦で、約 24km の距離からイタリア戦艦に命中弾" },
  hood:        { year: 1920, displacement: 42000, basis: "常備", guns: { calibreCm: 38.1, count: 8 },  speedKn: 31,   note: "試運転で約 32 ノット。1941 年デンマーク海峡でビスマルクの砲撃により爆沈" },
  nagato:      { year: 1920, displacement: 33800, basis: "常備", guns: { calibreCm: 41,   count: 8 },  speedKn: 26.5, note: "世界で初めて 41cm 砲を搭載。長く連合艦隊旗艦を務めた" },
  bismarck:    { year: 1940, displacement: 41700, basis: "基準", guns: { calibreCm: 38,   count: 8 },  speedKn: 30.8, note: "1941 年デンマーク海峡海戦でフッドを撃沈。満載 50,000t 超" },
  vanguard:    { year: 1946, displacement: 44500, basis: "基準", guns: { calibreCm: 38.1, count: 8 },  speedKn: 30,   note: "英国最後の戦艦。旧型艦の 15 インチ砲塔を流用" },
  musashi:     { year: 1942, displacement: 64000, basis: "基準", guns: { calibreCm: 46,   count: 9 },  speedKn: 27,   note: "大和型 2 番艦。1944 年レイテ沖で魚雷・爆弾を多数受けて沈没" },
  missouri:    { year: 1944, displacement: 45000, basis: "基準", guns: { calibreCm: 40.6, count: 9 },  speedKn: 33,   note: "1945 年 9 月 2 日、東京湾上で日本の降伏文書の調印式が行われた" },
  yamato:      { year: 1941, displacement: 64000, basis: "基準", guns: { calibreCm: 46,   count: 9 },  speedKn: 27,   note: "史上最大の戦艦。1945 年 4 月、沖縄への出撃途中で沈没" },
  iowa:        { year: 1943, displacement: 45000, basis: "基準", guns: { calibreCm: 40.6, count: 9 },  speedKn: 33,   note: "アイオワ級の 1 番艦。最速級の戦艦" },
};

export const SHIP_CLASSES: Readonly<Record<string, ShipClassDef>> = Object.freeze(
  Object.fromEntries(
    ROWS.map(([id, name, rarity, nation, iron, gold, buildTurns, hp, atk, arm, rng, mov, powder, traits, hull, length, turrets, flavor]) => [
      id,
      {
        id, name, rarity, cost: { iron, gold }, buildTurns, hp, atk, arm, rng, mov, powder, traits,
        model: { hull, length, turrets },
        ...(nation ? { nation } : {}),
        ...(flavor ? { flavor } : {}),
        ...(HISTORY[id] ? { history: HISTORY[id] } : {}),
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
