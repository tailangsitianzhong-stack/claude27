/** アイコンの名前(読み上げ・長押しの説明用)。艦・カード・指揮官・特性の名前はデータから引く */
import { CARD_DEFS, COMMANDER_DEFS, MEDALS, SHIP_CLASSES, getNationDef, getRefitDef } from "@kantai/core";
import { TRAIT_TEXT } from "../ui/text";

const FIXED: Record<string, string> = {
  "res:gold": "金", "res:iron": "鉄", "res:powder": "火薬",
  "stat:hp": "HP(耐久)", "stat:atk": "ATK(攻撃力)", "stat:arm": "ARM(装甲)", "stat:rng": "射程", "stat:mov": "移動力", "stat:powder": "火薬の消費",
  "st:round": "ラウンド", "st:time": "残り時間", "st:fleet": "艦隊の数", "st:level": "レベル", "st:kills": "撃沈数", "st:cooldown": "クールダウン", "st:acted": "行動済み", "st:injured": "負傷中", "st:offline": "接続が切れています", "st:cpu": "CPU", "st:veteran": "古参",
  "ui:menu": "メニュー", "ui:info": "情報", "ui:rotl": "左へ回転", "ui:rotr": "右へ回転", "ui:clear": "選択解除", "ui:endturn": "ターン終了", "ui:build": "造船", "ui:market": "市場", "ui:hand": "手札", "ui:commander": "指揮官", "ui:sell": "売る", "ui:unknown": "不明", "ui:fog": "戦場の霧", "ui:capture": "占領", "ui:sound-on": "効果音オン", "ui:sound-off": "効果音オフ", "ui:refit": "改装", "ui:rename": "名前をつける",
  "map:mine-gold": "金鉱山", "map:mine-iron": "鉄鉱山", "map:mine-rich": "大鉱脈", "map:chest": "宝箱", "map:trap": "機雷", "map:hq": "母港", "map:spotted": "発見",
  "theme:attack": "攻撃", "theme:economy": "経済", "theme:mobility": "機動", "theme:defense": "防御", "theme:intel": "情報", "theme:raid": "奇襲",
};

/** その ID の名前(なければ ID のまま) */
export function iconLabel(id: string): string {
  const fixed = FIXED[id];
  if (fixed) return fixed;
  const [kind, name = ""] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  switch (kind) {
    case "ship": return SHIP_CLASSES[name]?.name ?? id;
    case "card": return CARD_DEFS.find((c) => c.id === name)?.name ?? id;
    case "cmd": return COMMANDER_DEFS.find((c) => c.id === name)?.name ?? id;
    case "skill": return COMMANDER_DEFS.find((c) => c.id === name)?.skill.name ?? id;
    case "nation": return getNationDef(name)?.name ?? id;
    case "medal": return MEDALS.find((m) => m.id === name)?.name ?? id;
    case "refit": return getRefitDef(name)?.name ?? id;
    case "trait": return TRAIT_TEXT[name as keyof typeof TRAIT_TEXT]?.name ?? id;
    default: return id;
  }
}
