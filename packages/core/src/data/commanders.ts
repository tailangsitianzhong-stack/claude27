/**
 * 指揮官の定義(design.md §9.3、docs/m4-1-commanders.md)。
 * 人物は架空(史実の提督をモチーフにした役割名)。効果は効果 DSL で書く。数値の調整はここだけ触る。
 */
import type { CommanderDef } from "../effects/dsl";

export const COMMANDER_DEFS: readonly CommanderDef[] = [
  {
    id: "gunnery",
    name: "砲術の鬼",
    theme: "攻撃",
    aura: [{ on: "stats", powder: -1 }],
    text: "オーラ内の味方の火薬消費 −1(最低 1)。",
    skill: {
      name: "集中砲火",
      cooldown: 3,
      target: "none",
      needsFlagship: true,
      effect: { scope: "flagship", duration: { kind: "uses", n: 1, consumedBy: "attack" }, mods: [{ on: "attack", factor: 1.5 }] },
      text: "旗艦の次の攻撃 1 回のダメージ ×1.5。",
    },
  },
  {
    id: "supply",
    name: "補給の達人",
    theme: "経済",
    passive: [{ on: "income", rate: 1.12 }],
    text: "毎ターンの収入 +12%。",
    skill: {
      name: "突貫工事",
      cooldown: 4,
      target: "none",
      needsFlagship: false,
      needsBuildQueue: true,
      onUse: [{ hasten: 1 }],
      text: "建造中の艦をすべて 1 ターン早める(完成したらすぐ出撃)。",
    },
  },
  {
    id: "assault",
    name: "突撃提督",
    theme: "攻撃",
    aura: [{ on: "stats", rng: 1 }],
    auraRadiusDelta: -1,
    text: "オーラ(半径 1)内の味方の RNG +1。",
    skill: {
      name: "連続攻撃",
      cooldown: 5,
      target: "none",
      needsFlagship: true,
      needsFlagshipActed: true,
      onUse: [{ refreshFlagship: true }],
      text: "このターンに行動した旗艦が、もう一度行動できる。",
    },
  },
  {
    id: "defense",
    name: "守りの名将",
    theme: "防御",
    aura: [{ on: "defend", arm: 1 }],
    text: "オーラ内の味方の ARM +1。",
    skill: {
      name: "鉄壁",
      cooldown: 3,
      target: "none",
      needsFlagship: true,
      effect: { scope: "flagship", duration: { kind: "untilOwnerTurnStart" }, mods: [{ on: "defend", factor: 0.5 }] },
      text: "次の自分の手番まで、旗艦が受けるダメージ −50%。",
    },
  },
  {
    id: "intel",
    name: "智将",
    theme: "情報",
    passive: [{ on: "chest", blueprint: 10 }],
    text: "宝箱で設計図が出る確率 +10%。",
    skill: {
      name: "情報収集",
      cooldown: 4,
      target: "none",
      needsFlagship: false,
      onUse: [{ draw: 2 }],
      text: "カードを 2 枚引く。",
    },
  },
  {
    id: "pirate",
    name: "海賊上がり",
    theme: "奇襲",
    passive: [{ on: "bounty", gold: 20 }],
    text: "敵艦を沈めるたびに金 +20。",
    skill: {
      name: "強奪",
      cooldown: 4,
      target: "mine",
      needsFlagship: true,
      onUse: [{ captureMine: true }],
      text: "旗艦から距離 1 以内の、自分のもの以外の鉱山をすぐ占領する。",
    },
  },
];

const BY_ID = new Map(COMMANDER_DEFS.map((d) => [d.id, d]));
export const getCommanderDef = (id: string): CommanderDef | undefined => BY_ID.get(id);
