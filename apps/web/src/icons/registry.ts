/**
 * アイコンの ID の一覧(docs/m5-2-icons-plan.md)。
 * 「画面に出しうる物」から機械的に作る(艦・カード・指揮官・特性はデータから)ので、データが増えると、絵の付け忘れがテストで見つかる。
 * ID は「種類:名前」。絵がまだない ID は PENDING に載せる(段階ごとに減らしていく)。
 */
import { CARD_DEFS, COMMANDER_DEFS, MEDALS, NATION_DEFS, REFIT_IDS, SHIP_CLASSES } from "@kantai/core";
import { TRAIT_TEXT } from "../ui/text";

/** 手で決めている ID(名前はあとで labels.ts に) */
export const FIXED_IDS = [
  // 資源
  "res:gold", "res:iron", "res:powder",
  // 能力値
  "stat:hp", "stat:atk", "stat:arm", "stat:rng", "stat:mov", "stat:powder",
  // 状態・指標
  "st:round", "st:time", "st:fleet", "st:level", "st:kills", "st:cooldown", "st:acted", "st:injured", "st:offline", "st:cpu", "st:veteran",
  // 操作
  "ui:menu", "ui:info", "ui:rotl", "ui:rotr", "ui:clear", "ui:endturn", "ui:build", "ui:market", "ui:hand", "ui:commander", "ui:sell", "ui:unknown", "ui:fog", "ui:capture", "ui:sound-on", "ui:sound-off", "ui:refit", "ui:rename",
  // 盤面の物
  "map:mine-gold", "map:mine-iron", "map:mine-rich", "map:chest", "map:trap", "map:hq", "map:spotted",
  // 指揮官の系統
  "theme:attack", "theme:economy", "theme:mobility", "theme:defense", "theme:intel", "theme:raid",
] as const;

/** 指揮官の系統(データは日本語)→ ID */
export const THEME_KEY: Record<string, string> = { 攻撃: "attack", 経済: "economy", 機動: "mobility", 防御: "defense", 情報: "intel", 奇襲: "raid" };

/** 必要な ID の全部 */
export function requiredIds(): string[] {
  return [
    ...FIXED_IDS,
    ...Object.keys(SHIP_CLASSES).map((id) => `ship:${id}`),
    ...CARD_DEFS.map((c) => `card:${c.id}`),
    ...COMMANDER_DEFS.flatMap((c) => [`cmd:${c.id}`, `skill:${c.id}`]),
    ...Object.keys(TRAIT_TEXT).map((id) => `trait:${id}`),
    ...NATION_DEFS.map((n) => `nation:${n.id}`),
    ...MEDALS.map((m) => `medal:${m.id}`),
    ...REFIT_IDS.map((id) => `refit:${id}`),
  ];
}

/** 絵の種類(ID の前半) */
export const kindOf = (id: string): string => id.slice(0, id.indexOf(":"));
