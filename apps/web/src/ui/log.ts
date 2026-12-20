import { type GameEvent, type GameState, getCardDef, getCommanderDef, getShipClass, MEDALS, getRefitDef } from "@kantai/core";
import { icon } from "../icons";
import { PLAYER_SHAPES } from "../view3d/palette";

/** 艦の名前の前に付ける目印(表示のときに艦の絵に置き換える。文字だけで読むと目印は見えない) */
const SHIP_MARK = "\uE000";
const SHIP_END = "\uE001";
/** カード名の前の目印(同じく絵に置き換える) */
const CARD_MARK = "\uE002";
const CARD_END = "\uE003";
/** 指揮官名の前の目印 */
const CMD_MARK = "\uE004";
const CMD_END = "\uE005";
/** 発見の印(霧の中で敵艦を見つけた) */
const SPOT_MARK = "\uE006";
const cmdName = (id: string) => `${CMD_MARK}${id}${CMD_END}${getCommanderDef(id)?.name ?? id}`;
const card = (id: string) => `${CARD_MARK}${id}${CARD_END}${getCardDef(id)?.name ?? id}`;

/**
 * イベント → ログの 1 行(日本語)。ログに出さないものは null。
 * before = 行動前の state(撃沈された艦の名前を引くため)、after = 行動後。
 */
export function describeEvent(e: GameEvent, before: GameState, after: GameState): string | null {
  const who = (id: number) => {
    const p = after.players[id] ?? before.players[id];
    return `${PLAYER_SHAPES[id]}${p?.name ?? id}`;
  };
  const ship = (id: string) => {
    const s = after.ships[id] ?? before.ships[id];
    return s ? `${who(s.owner)}の${SHIP_MARK}${s.classId}${SHIP_END}${getShipClass(s.classId)?.name ?? s.classId}` : "艦";
  };
  const target = (t: string | { hq: number }) => (typeof t === "string" ? ship(t) : `${who(t.hq)}の母港`);
  const source = (t: string | { hq: number }) => (typeof t === "string" ? ship(t) : `${who(t.hq)}の母港`);
  switch (e.type) {
    case "TurnStarted": return `── ${who(e.player)} の手番(ラウンド ${e.round})──`;
    case "ShipMoved": return `${ship(e.shipId)}が移動`;
    case "DamageDealt":
      return `${target(e.to)}に ${e.amount} ダメージ${e.kind === "splash" ? "(副次被害)" : e.kind === "trap" ? "(機雷)" : ""}(残 ${e.hpAfter})`;
    case "ShipSurvived": return `${ship(e.shipId)}は不沈艦の力で HP 1 で残った!`;
    case "ShipSunk": return `${ship(e.shipId)}が撃沈!`;
    case "ShipDecorated": return `${ship(e.shipId)}が${MEDALS[e.rank - 1]!.name}を得た(撃沈 ${e.kills})`;
    case "ShipRefitted": return `${ship(e.shipId)}を改装: ${getRefitDef(e.refitId)?.name ?? "?"}(${getRefitDef(e.refitId)?.text ?? ""})`;
    case "CaptureStarted": return `${who(e.player)}が鉱山の占領を開始`;
    case "MineCaptured": return `${who(e.player)}が鉱山を占領`;
    case "ChestOpened": {
      const r = e.result ? { resources: "資源", card: "カード", blueprint: "設計図" }[e.result] : null;
      return `${who(e.player)}が宝箱(T${e.tier})を開けた${r ? ` → ${r}` : ""}`;
    }
    case "BlueprintAcquired": return `★ ${who(e.player)}が設計図「${SHIP_MARK}${e.classId}${SHIP_END}${getShipClass(e.classId)?.name}」を入手!`;
    case "ShipLaunched": return `${who(e.player)}の${SHIP_MARK}${e.classId}${SHIP_END}${getShipClass(e.classId)?.name}が就役`;
    case "PlayerEliminated": return `☠ ${who(e.player)}が脱落${e.by !== null ? `(${who(e.by)}が撃破)` : ""}`;
    case "GameOver": return e.winner === null ? "ゲーム終了(勝者なし)" : `ゲーム終了: ${who(e.winner)}の勝ち`;
    case "CardPlayed": {
      return `◆ ${who(e.player)}がカード「${card(e.defId)}」${e.target ? `を${ship(e.target.shipId)}に` : ""}使用`;
    }
    case "CardSold": return `${who(e.player)}がカード「${card(e.defId)}」を売った(金 +${e.gold})`;
    case "FieldChanged": return e.defId === null ? "フィールドの効果が切れた" : `フィールド「${card(e.defId)}」が場に出た`;
    case "DeckReshuffled": return `山札が尽きたので、捨て札を混ぜ直した(${e.size} 枚)`;
    case "TrapTriggered": return `※ ${ship(e.shipId)}が機雷に触れた!`;
    case "EnemySpotted": return `${SPOT_MARK}${ship(e.shipId)}が霧の中に${ship(e.spotted)}を発見!(移動はここまで)`;
    case "CommanderChosen": return `${who(e.player)}が指揮官「${cmdName(e.defId)}」を選んだ`;
    case "CommanderAssigned": return `${who(e.player)}が指揮官を${ship(e.shipId)}に乗せた`;
    case "CommanderSkillUsed": {
      const d = getCommanderDef(e.defId);
      return `★ ${who(e.player)}の${cmdName(e.defId)}が「${d?.skill.name ?? "スキル"}」を使用`;
    }
    case "CommanderInjured": return `✚ ${who(e.player)}の指揮官が負傷(${e.turns} 手番)`;
    case "CommanderRecovered": return `${who(e.player)}の指揮官が母港に復帰した`;
    case "CommanderLevelUp": return `▲ ${who(e.player)}の指揮官が Lv${e.level} に上がった`;
    case "BuildHastened": return `${who(e.player)}の建造が ${e.turns} ターン早まった`;
    // TrapPlaced は持ち主以外に見せない(同じ画面を共有するホットシートでも出さない)
    case "ShotFired": return `${source(e.from)}が砲撃 → ${target(e.to)}`;
    default: return null;
  }
}

export class Log {
  private lines: string[] = [];
  constructor(private el: HTMLElement) {}
  add(line: string): void {
    this.lines.push(line);
    if (this.lines.length > 60) this.lines.shift();
    this.render();
  }
  addEvents(events: GameEvent[], before: GameState, after: GameState): void {
    for (const e of events) {
      const t = describeEvent(e, before, after);
      if (t) this.lines.push(t);
    }
    if (this.lines.length > 60) this.lines.splice(0, this.lines.length - 60);
    this.render();
  }
  clear(): void {
    this.lines = [];
    this.render();
  }
  private render(): void {
    this.el.innerHTML = this.lines.slice(-14).map((l) => `<div>${l.replace(/[<>&]/g, "").replace(/\uE000(\w+)\uE001/g, (_, id: string) => icon(`ship:${id}`, { size: 22, tip: false })).replace(/\uE002(\w+)\uE003/g, (_, id: string) => icon(`card:${id}`, { size: 20, tip: false })).replace(/\uE004(\w+)\uE005/g, (_, id: string) => icon(`cmd:${id}`, { size: 20, tip: false })).replace(/\uE006/g, () => icon("map:spotted", { size: 20, tip: false }))}</div>`).join("");
    this.el.scrollTop = this.el.scrollHeight;
  }
}
