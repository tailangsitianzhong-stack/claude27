/**
 * カード定義(design.md §9、docs/m3-1-effects-dsl.md §3)。
 * 効果は DSL(effects/dsl.ts)で書く。数値の調整はここだけ触る。
 */
import type { CardDef } from "../effects/dsl";

/** 戦術カード・フィールドカードが山札に入る枚数 */
const TACTIC_COPIES = 3;
const FIELD_COPIES = 2;
/** フィールドが続く、出した人の手番の回数(出した手番を 1 回目と数える) */
export const FIELD_OWNER_TURNS = 3;
/** 機雷を置ける、自艦からの距離 */
export const TRAP_PLACE_RANGE = 3;

const tactic = (d: Omit<CardDef, "kind" | "copies">): CardDef => ({ ...d, kind: "tactic", copies: TACTIC_COPIES });
const field = (d: Omit<CardDef, "kind" | "copies" | "target">): CardDef => ({
  ...d,
  kind: "field",
  target: "none",
  copies: FIELD_COPIES,
});

export const CARD_DEFS: readonly CardDef[] = [
  // ---- 戦術カード
  tactic({
    id: "emergency_repair",
    name: "緊急修理",
    cost: { gold: 25 },
    target: "ownShip",
    onPlay: [{ heal: 15 }],
    text: "自艦 1 隻の HP を 15 回復する。",
  }),
  tactic({
    id: "salvo",
    name: "一斉射撃",
    cost: { powder: 4 },
    target: "none",
    effect: { scope: "ownShips", duration: { kind: "thisTurn" }, mods: [{ on: "attack", atk: 4 }] },
    text: "このターン、自艦すべての攻撃 ATK+4。",
  }),
  tactic({
    id: "smoke",
    name: "煙幕",
    cost: { gold: 20 },
    target: "ownShip",
    effect: { scope: "target", duration: { kind: "untilOwnerTurnStart" }, mods: [{ on: "untargetable" }] },
    text: "次の自分の手番まで、自艦 1 隻を攻撃の対象にできなくする。",
  }),
  tactic({
    id: "boost",
    name: "増速",
    cost: { gold: 10 },
    target: "ownShip",
    effect: { scope: "target", duration: { kind: "thisTurn" }, mods: [{ on: "stats", mov: 3 }] },
    text: "このターン、自艦 1 隻の MOV+3。",
  }),
  tactic({
    id: "armor_piercing",
    name: "徹甲弾",
    cost: { powder: 3 },
    target: "ownShip",
    effect: {
      scope: "target",
      duration: { kind: "uses", n: 1, consumedBy: "attack" },
      mods: [{ on: "attack", ignoreArmor: true }],
    },
    text: "自艦 1 隻の次の攻撃 1 回は装甲を無視する。",
  }),
  tactic({
    id: "supply_convoy",
    name: "補給船団",
    cost: { gold: 20 },
    target: "none",
    onPlay: [{ gain: { powder: 20 } }],
    text: "火薬 +20。",
  }),
  tactic({
    id: "mine_laying",
    name: "機雷敷設",
    cost: { iron: 5 },
    target: "seaTile",
    onPlay: [{ placeTrap: { damage: 15 } }],
    text: `自艦から距離 ${TRAP_PLACE_RANGE} 以内の海に機雷を置く(相手には見えない)。入った敵艦に 15 ダメージ(装甲無視)、その艦はそこで止まる。`,
  }),
  tactic({
    id: "special_tax",
    name: "臨時徴税",
    cost: {},
    target: "none",
    onPlay: [{ gain: { gold: 35 } }],
    effect: { scope: "self", duration: { kind: "uses", n: 1, consumedBy: "income" }, mods: [{ on: "income", rate: 2 / 3 }] },
    text: "金 +35。次の手番の収入は 2/3 になる。",
  }),

  // ---- フィールドカード(場に 1 枚。新しく出すと上書き)
  // M12 K1: どれも「出した人だけ得 / 出した人以外だけ損」(owner / others)
  field({
    id: "fog",
    name: "霧",
    cost: { gold: 5 },
    field: { tags: ["weather"], others: [{ on: "stats", rng: -1 }] },
    text: "天候: 相手の艦の RNG−1(最低 1)・視界−1。",
  }),
  field({
    id: "storm",
    name: "嵐",
    cost: { gold: 10 },
    field: { tags: ["weather"], others: [{ on: "stats", mov: -1 }, { on: "moveCost", terrain: "shoal", set: 3 }] },
    text: "天候: 相手の艦の MOV−1、相手の浅瀬の移動コスト 3。",
  }),
  field({
    id: "calm",
    name: "凪",
    cost: { gold: 5 },
    field: { tags: ["weather"], owner: [{ on: "stats", mov: 1 }, { on: "moveCost", terrain: "shoal", set: 1 }] },
    text: "天候: 自艦の MOV+1、自艦の浅瀬の移動コスト 1。",
  }),
  field({
    id: "iron_shortage",
    name: "鉄不足",
    cost: { gold: 15 },
    field: { others: [{ on: "market", item: "iron", price: 6 }] },
    text: "相手が市場で鉄を買う値段が 6 になる。",
  }),
  field({
    id: "powder_boom",
    name: "火薬景気",
    cost: { gold: 10 },
    onPlay: [{ gain: { powder: 5 } }],
    field: { owner: [{ on: "market", item: "powder", price: 1 }] },
    text: "火薬 +5。自分が市場で火薬を買う値段が 1 になる。",
  }),
  field({
    id: "golden_tide",
    name: "黄金の潮",
    cost: { gold: 20 },
    field: { owner: [{ on: "income", mineKind: "gold", gold: 8 }] },
    text: "自分の金鉱山の収入 +8。",
  }),
  field({
    id: "tidal_current",
    name: "潮流",
    cost: { gold: 10 },
    field: { owner: [{ on: "stats", mov: 2 }] },
    text: "自艦の MOV+2。",
  }),
  field({
    id: "ceasefire",
    name: "停戦交渉",
    cost: { gold: 20 },
    field: { owner: [{ on: "rule", protectHq: true }] },
    text: "自分の母港を攻撃できない。",
  }),
  field({
    id: "big_guns",
    name: "大艦巨砲",
    cost: { gold: 20 },
    field: { owner: [{ on: "attack", when: [{ attackerAtkAtLeast: 14 }], atk: 4 }] },
    text: "ATK 14 以上の自艦(旧式戦艦・戦艦)の攻撃 ATK+4。",
  }),
  field({
    id: "torpedo_warfare",
    name: "水雷戦",
    cost: { gold: 15 },
    field: { owner: [{ on: "attack", atk: 2 }, { on: "attack", when: [{ tag: "torpedo" }], atk: 4 }] },
    text: "自艦の攻撃 ATK+2、雷撃ならさらに +4(計 +6)。",
  }),
];

const BY_ID: Record<string, CardDef> = Object.fromEntries(CARD_DEFS.map((d) => [d.id, d]));

export function getCardDef(id: string): CardDef | undefined {
  return BY_ID[id];
}

/** 戦術カード(宝箱の旧仕様との互換用) */
export const TACTICAL_CARDS: readonly CardDef[] = CARD_DEFS.filter((d) => d.kind === "tactic");
