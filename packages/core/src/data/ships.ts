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
  | "fast_battleship" // アイオワ
  | "oxygen_torpedo"; // 日本の駆逐艦(M13)

/** 国(M13、docs/m13-nations.md)。いま選べるのは NATION_IDS(data/nations.ts) */
export type NationId = "JP" | "US" | "UK" | "DE" | "FR" | "IT" | "RU" | "CN" | "KR" | "IN";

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
  nation?: NationId;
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

  // 国の汎用艦(M13、docs/m13-nations.md §3)。rarity G・国つき。自国の 4 枠だけ造れる
  // 日本: 雷撃と夜戦
  ["jp_patrol",     "千鳥型水雷艇",   "G", "JP", 5,  10, 1, 13, 6,  0, 2, 8, 1, ["nimble"],                    "patrol",     0.5,  1, "1933、小さな船体に魚雷と砲を積んだ水雷艇"],
  ["jp_destroyer",  "吹雪型駆逐艦",   "G", "JP", 13, 19, 1, 20, 7,  0, 2, 7, 1, ["torpedo", "oxygen_torpedo"], "destroyer",  0.6,  2, "1928、「特型」。航跡の少ない酸素魚雷を積んだ"],
  ["jp_cruiser",    "妙高型重巡洋艦", "G", "JP", 19, 27, 2, 34, 12, 1, 3, 6, 2, ["escort"],                    "cruiser",    0.75, 3, "1929、20cm 砲 10 門の重巡洋艦"],
  ["jp_battleship", "扶桑型戦艦",     "G", "JP", 28, 38, 2, 42, 15, 2, 4, 5, 3, [],                            "battleship", 0.85, 3, "1915、35.6cm 砲 12 門。重武装だが防御は薄め"],
  // 米国: 量産と補給
  ["us_patrol",     "PT ボート",          "G", "US",  5, 11, 1, 11, 3, 0, 2, 9, 1, ["nimble", "torpedo"], "patrol",     0.5,  1, "1941、エルコ型の高速魚雷艇"],
  ["us_destroyer",  "フレッチャー級駆逐艦", "G", "US", 12, 18, 1, 23, 7,  0, 2, 7, 1, ["torpedo"],           "destroyer",  0.6,  2, "1942、175 隻が造られた量産駆逐艦"],
  ["us_cruiser",    "ボルチモア級重巡洋艦", "G", "US", 18, 25, 2, 38, 10, 1, 3, 6, 2, ["escort"],            "cruiser",    0.75, 3, "1943、大きな船体で防空と護衛を担った"],
  ["us_battleship", "ニューメキシコ級戦艦", "G", "US", 28, 38, 2, 44, 13, 3, 4, 5, 2, [],                    "battleship", 0.85, 3, "1918、35.6cm 砲 12 門。ターボ電気推進"],
  // 英国: 護衛と航洋性
  ["uk_patrol",     "フラワー級コルベット", "G", "UK", 5,  10, 1, 16, 5,  0, 2, 8, 1, ["nimble"],                "patrol",     0.5,  1, "1940、捕鯨船の設計を元にした船団護衛艦"],
  ["uk_destroyer",  "トライバル級駆逐艦",   "G", "UK", 12, 18, 1, 23, 7,  0, 2, 7, 1, ["torpedo"],               "destroyer",  0.6,  2, "1938、砲を重視した大型駆逐艦"],
  ["uk_cruiser",    "タウン級軽巡洋艦",     "G", "UK", 19, 26, 2, 38, 11, 2, 3, 6, 2, ["escort", "all_weather"], "cruiser",    0.75, 3, "1937、北の荒れた海で船団を守った"],
  ["uk_battleship", "リヴェンジ級戦艦",     "G", "UK", 29, 39, 2, 46, 14, 3, 4, 5, 3, [],                        "battleship", 0.85, 3, "1916、38.1cm 砲 8 門。低速だが頑丈"],
  // ドイツ: 装甲と通商破壊
  ["de_patrol",     "S ボート",                 "G", "DE", 5,  11, 1, 13, 5,  0, 2, 9, 1, ["nimble"],  "patrol",     0.5,  1, "1930 年代、ディーゼルで走る高速魚雷艇"],
  ["de_destroyer",  "1934 型駆逐艦",            "G", "DE", 14, 20, 1, 24, 8,  1, 2, 6, 1, ["torpedo"], "destroyer",  0.6,  2, "1937、高圧の機関を積んだ大型駆逐艦"],
  ["de_cruiser",    "アドミラル・ヒッパー級",   "G", "DE", 20, 28, 2, 38, 12, 2, 3, 6, 2, ["escort"],  "cruiser",    0.75, 3, "1939、装甲の厚い重巡洋艦"],
  ["de_battleship", "ドイッチュラント級装甲艦", "G", "DE", 28, 38, 2, 42, 13, 3, 5, 5, 3, [],          "battleship", 0.8,  2, "1933、「ポケット戦艦」。28cm 砲で遠くから撃つ通商破壊艦"],
  // フランス: 速さと大型駆逐艦
  ["fr_patrol",     "シャスール級駆潜艇",       "G", "FR",  5, 10, 1, 15, 4, 0, 2, 8, 1, ["nimble"],  "patrol",     0.5,  1, "1939、沿岸で潜水艦を追った小型艦"],
  ["fr_destroyer",  "ル・ファンタスク級駆逐艦", "G", "FR",    13, 20, 1, 23, 8, 0, 2, 7, 1, ["torpedo"], "destroyer",  0.65, 3, "1935、40 ノットを超えた大型駆逐艦(コントル・トルピヤール)"],
  ["fr_cruiser",    "重巡洋艦アルジェリー",     "G", "FR",  18, 25, 2, 34, 11, 1, 3, 6, 2, ["escort"],  "cruiser",    0.75, 4, "1934、フランスの条約型重巡洋艦の最終形"],
  ["fr_battleship", "ブルターニュ級戦艦",       "G", "FR",  28, 38, 2, 42, 14, 3, 4, 5, 3, [],          "battleship", 0.85, 5, "1915、34cm 砲 10 門を積んだフランス最初の超弩級戦艦"],
  // イタリア: 速さと砲
  ["it_patrol",     "MAS 艇",                   "G", "IT",  5, 11, 1, 11, 3, 0, 2, 8, 1, ["nimble", "torpedo"], "patrol", 0.45, 1, "1930 年代、魚雷を積んだ小さな高速艇"],
  ["it_destroyer",  "ソルダティ級駆逐艦",       "G", "IT",  13, 19, 1, 21, 8, 0, 2, 7, 1, ["torpedo"], "destroyer",  0.6,  2, "1938、速さを重んじた艦隊駆逐艦"],
  ["it_cruiser",    "ザラ級重巡洋艦",           "G", "IT", 19, 26, 2, 35, 12, 1, 3, 6, 2, ["escort"],  "cruiser",    0.75, 4, "1931、20.3cm 砲 8 門の重巡洋艦"],
  ["it_battleship", "コンテ・ディ・カヴール級戦艦", "G", "IT",  28, 38, 2, 42, 15, 2, 4, 5, 3, [],      "battleship", 0.85, 4, "1915、大改装で 28 ノットの速さを得た"],
  // ソ連: 数と防衛
  ["ru_patrol",     "G-5 型魚雷艇",             "G", "RU", 4,  9,  1, 12, 4,  0, 2, 8, 1, ["nimble"],  "patrol",     0.45, 1, "1933、大量に造られた小型の魚雷艇"],
  ["ru_destroyer",  "グネフヌイ級駆逐艦",       "G", "RU",   12, 18, 1, 22, 7, 0, 2, 7, 1, ["torpedo"], "destroyer",  0.6,  2, "1938、「7 型」。数十隻が造られた"],
  ["ru_cruiser",    "キーロフ級巡洋艦",         "G", "RU", 19, 26, 2, 36, 12, 1, 3, 6, 2, ["escort"],  "cruiser",    0.75, 3, "1938、18cm 砲 9 門の巡洋艦"],
  ["ru_battleship", "ガングート級戦艦",         "G", "RU",   27, 37, 2, 48, 14, 3, 4, 5, 3, [],          "battleship", 0.85, 4, "1914、30.5cm 砲 12 門。長く現役に残った"],
  // 中国: 安い小型艦と硬い旧式戦艦(時代が混ざる)
  ["cn_patrol",     "062 型砲艇",               "G", "CN",  4, 9, 1, 13, 4, 0, 2, 9, 1, ["nimble"],  "patrol",     0.45, 2, "1961、「上海級」。数百隻が造られた"],
  ["cn_destroyer",  "051 型駆逐艦",             "G", "CN",   11, 18, 1, 21, 7, 0, 2, 7, 1, ["torpedo"], "destroyer",  0.6,  2, "1971、「旅大級」。国産の最初の駆逐艦"],
  ["cn_cruiser",    "寧海級軽巡洋艦",           "G", "CN", 17, 24, 2, 32, 10, 1, 3, 6, 2, ["escort"],  "cruiser",    0.7,  3, "1932、日本で造られた小型の巡洋艦"],
  ["cn_battleship", "定遠級甲鉄艦",             "G", "CN",    28, 38, 2, 46, 14, 4, 4, 5, 3, [],          "battleship", 0.8,  2, "1885、30.5cm 砲 4 門。厚い装甲で知られた"],
  // 韓国: 高性能な小型艦
  ["kr_patrol",     "尹永夏級ミサイル艇",       "G", "KR",  6, 12, 1, 14, 6, 0, 2, 8, 1, ["nimble"],  "patrol",     0.5,  1, "2008、高速のミサイル艇"],
  ["kr_destroyer",  "広開土大王級駆逐艦",       "G", "KR", 13, 20, 1, 23, 8,  1, 2, 7, 1, ["torpedo"], "destroyer",  0.6,  2, "1998、韓国で最初の国産の駆逐艦"],
  ["kr_cruiser",    "世宗大王級駆逐艦",         "G", "KR",   22, 31, 2, 36, 12, 2, 4, 6, 2, ["escort"],  "cruiser",    0.8,  2, "2008、大型の駆逐艦。巡洋艦の役目を担う"],
  ["kr_battleship", "亀甲船",                   "G", "KR",   28, 38, 2, 42, 13, 5, 4, 5, 3, [],          "battleship", 0.6,  2, "16 世紀、屋根を覆った装甲船。厚い守りで知られる"],
  // インド: 均衡と早い建造
  ["in_patrol",     "ヴィール級コルベット",     "G", "IN", 5,  10, 1, 14, 4,  0, 3, 8, 1, ["nimble"],  "patrol",     0.5,  1, "1987、ミサイルを積んだコルベット"],
  ["in_destroyer",  "デリー級駆逐艦",           "G", "IN",   12, 18, 1, 21, 8, 0, 2, 7, 1, ["torpedo"], "destroyer",  0.65, 2, "1997、インドで造られた大型の駆逐艦"],
  ["in_cruiser",    "軽巡洋艦デリー",           "G", "IN", 19, 26, 1, 36, 11, 1, 3, 6, 2, ["escort"],  "cruiser",    0.75, 4, "1933、元英国のリアンダー級「アキリーズ」"],
  ["in_battleship", "空母ヴィクラント",         "G", "IN",  28, 38, 2, 44, 13, 2, 6, 5, 3, [],          "battleship", 0.85, 1, "1961、軽空母。艦載機で遠くまで届く"],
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

/** 国の汎用艦の枠 */
export type ShipSlot = HullType;
export const SHIP_SLOTS: readonly ShipSlot[] = ["patrol", "destroyer", "cruiser", "battleship"];

/** 国なしの汎用艦(M12 までの 4 種。国を選ばない試合・古い記録で使う) */
export const GENERIC_SHIPS: Readonly<Record<ShipSlot, string>> = { patrol: "patrol", destroyer: "destroyer", cruiser: "cruiser", battleship: "old_battleship" };

/** 試合開始時の設計図プール(名艦すべて) */
export const NAMED_SHIP_IDS: readonly string[] = Object.values(SHIP_CLASSES)
  .filter(isNamedShip)
  .map((d) => d.id);
