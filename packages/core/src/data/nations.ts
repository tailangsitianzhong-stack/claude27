/**
 * 国(M13、docs/m13-nations.md)。各国に 4 枠の汎用艦と、小さなパッシブが 1 つ。
 * 数値の調整は ships.ts(艦)とここ(パッシブ)だけ触る。
 */
import type { Mod } from "../effects/dsl";
import { GENERIC_SHIPS, type NationId, type ShipSlot } from "./ships";

export interface NationDef {
  id: NationId;
  name: string;
  /** 1 行の個性 */
  theme: string;
  /** 4 枠の艦の classId */
  ships: Readonly<Record<ShipSlot, string>>;
  /** パッシブ。ship = 自艦すべてに効く / player = 本人の経済に効く */
  passive: { name: string; ship?: Mod[]; player?: Mod[]; text: string };
  /** 紋の 2 色(図形は web 側で描く) */
  colors: readonly [string, string];
}

const ships = (p: string): Record<ShipSlot, string> => ({
  patrol: `${p}_patrol`,
  destroyer: `${p}_destroyer`,
  cruiser: `${p}_cruiser`,
  battleship: `${p}_battleship`,
});

export const NATION_DEFS: readonly NationDef[] = [
  {
    id: "JP",
    name: "日本",
    theme: "雷撃と夜戦(攻撃力が高く、耐久は低め)",
    ships: ships("jp"),
    passive: { name: "夜戦", ship: [{ on: "attack", when: [{ distance: { eq: 1 } }], atk: 1 }], text: "自艦の距離 1 の攻撃 ATK+1。" },
    colors: ["#c8323c", "#f4f1ea"],
  },
  {
    id: "US",
    name: "米国",
    theme: "量産と補給(安く造れ、火薬が少なくて済む。1 隻の攻撃力は低め)",
    ships: ships("us"),
    passive: { name: "量産", player: [{ on: "buildCost", rate: 0.9, generalOnly: true }], text: "自国の 4 艦の建造費 −10%。" },
    colors: ["#1f3a68", "#f4f1ea"],
  },
  {
    id: "UK",
    name: "英国",
    theme: "護衛と航洋性(HP が高く天候に強い。足は遅め)",
    ships: ships("uk"),
    passive: { name: "造船の国", player: [{ on: "income", mineKind: "iron", iron: 1 }], text: "自分の鉄鉱山の収入 +1(1 つにつき)。" },
    colors: ["#17305a", "#d6a93a"],
  },
  {
    id: "DE",
    name: "ドイツ",
    theme: "装甲と通商破壊(装甲が厚く射程が長い。費用は高め)",
    ships: ships("de"),
    passive: { name: "通商破壊", player: [{ on: "bounty", gold: 5 }], text: "敵艦を沈めるたびに金 +5。" },
    colors: ["#5d6670", "#22262b"],
  },
  {
    id: "FR",
    name: "フランス",
    theme: "速さと大型駆逐艦(足が速く駆逐艦が強い。耐久は低め)",
    ships: ships("fr"),
    passive: { name: "沿岸機動", ship: [{ on: "moveCost", terrain: "shoal", max: 1, hulls: ["patrol", "destroyer"] }], text: "自国の哨戒艇・駆逐艦の浅瀬の移動コストが 1。" },
    colors: ["#2a4f9c", "#f4f1ea"],
  },
  {
    id: "IT",
    name: "イタリア",
    theme: "速さと砲(足が速く攻撃力が高い。耐久は低め)",
    ships: ships("it"),
    passive: { name: "遠距離砲戦", ship: [{ on: "attack", when: [{ distance: { eq: "range" } }], atk: 1 }], text: "ちょうど最大射程の敵への攻撃 ATK+1。" },
    colors: ["#2e7a4f", "#f4f1ea"],
  },
  {
    id: "RU",
    name: "ソ連",
    theme: "数と防衛(安く造れ、戦艦が硬い。足は遅め)",
    ships: ships("ru"),
    passive: { name: "大量建造", player: [{ on: "buildCost", rate: 0.95, generalOnly: true }], text: "自国の 4 艦の建造費 −5%。" },
    colors: ["#7a1f2b", "#f4f1ea"],
  },
  {
    id: "CN",
    name: "中国",
    theme: "安い小型艦と硬い旧式戦艦(巡洋艦と射程は弱め)",
    ships: ships("cn"),
    passive: { name: "人海", player: [{ on: "buildCost", rate: 0.85, generalOnly: true, hulls: ["patrol", "destroyer"] }], text: "自国の哨戒艇・駆逐艦の建造費 −15%。" },
    colors: ["#c8442a", "#e0b443"],
  },
  {
    id: "KR",
    name: "韓国",
    theme: "高性能な艦(質が高いぶん高価。戦艦は装甲が厚い)",
    ships: ships("kr"),
    passive: { name: "探索の国", player: [{ on: "chest", blueprint: 5 }], text: "宝箱で設計図が出る確率 +5%。" },
    colors: ["#1f7a7a", "#f4f1ea"],
  },
  {
    id: "IN",
    name: "インド",
    theme: "均衡と早い建造(巡洋艦が 1 ターンで完成。装甲は薄め)",
    ships: ships("in"),
    passive: { name: "交易の国", player: [{ on: "income", mineKind: "gold", gold: 1 }], text: "自分の金鉱山の収入 +1(1 つにつき)。" },
    colors: ["#e09a1f", "#f4f1ea"],
  },
];

/** いま選べる国 */
export const NATION_IDS: readonly NationId[] = NATION_DEFS.map((d) => d.id);

const BY_ID = Object.fromEntries(NATION_DEFS.map((d) => [d.id, d])) as Partial<Record<NationId, NationDef>>;

export function getNationDef(id: string | null | undefined): NationDef | undefined {
  return id ? BY_ID[id as NationId] : undefined;
}

/** その国(null = 国なし)の 4 枠の艦 */
export function nationShips(nation: NationId | null | undefined): Readonly<Record<ShipSlot, string>> {
  return getNationDef(nation)?.ships ?? GENERIC_SHIPS;
}
