import {
  type Action,
  type CardDef,
  type CardTarget,
  type Coord,
  type GameState,
  type PlayerId,
  cardPlayability,
  cardTargets,
  getCardDef,
  getShipClass,
  queries,
} from "@kantai/core";
import { key } from "./interaction";

/** 手札 1 枚の表示用の情報 */
export interface HandCard {
  cardId: string;
  def: CardDef;
  /** 出せない理由(出せるなら null) */
  reason: string | null;
}

/** 手番プレイヤーの手札(山札に無いカード ID は飛ばす) */
export function handOf(state: GameState, pid: PlayerId): HandCard[] {
  const out: HandCard[] = [];
  for (const cardId of queries.getPlayer(state, pid).hand) {
    const p = cardPlayability(state, pid, cardId);
    if (p) out.push({ cardId, def: p.def, reason: p.reason });
  }
  return out;
}

/** 盤面で対象を選ぶカードか(対象を取らないカードは選ばずにすぐ出す) */
export const needsBoardTarget = (def: CardDef): boolean => def.target !== "none";

/**
 * 対象にできるマスの一覧(マス → 対象)。自艦が対象のカードは艦のいるマス、機雷は置けるマス。
 * 表示(紫のハイライト)とクリックの解釈の両方が使う唯一の情報源。
 */
export function cardTargetTiles(state: GameState, pid: PlayerId, cardId: string): Map<string, CardTarget> {
  const out = new Map<string, CardTarget>();
  const p = cardPlayability(state, pid, cardId);
  if (!p || p.reason !== null) return out;
  for (const t of cardTargets(state, pid, p.def)) {
    if (!t) continue;
    const pos: Coord | undefined = "tile" in t ? t.tile : state.ships[t.shipId]?.pos;
    if (pos) out.set(key(pos), t);
  }
  return out;
}

/** カード使用の Action(対象を取らないカードは target 無し)。出せない対象なら null */
export function playAction(state: GameState, pid: PlayerId, cardId: string, tile: Coord | null): Action | null {
  const p = cardPlayability(state, pid, cardId);
  if (!p || p.reason !== null) return null;
  if (!needsBoardTarget(p.def)) return { type: "PlayCard", player: pid, cardId };
  if (!tile) return null;
  const target = cardTargetTiles(state, pid, cardId).get(key(tile));
  return target ? { type: "PlayCard", player: pid, cardId, target } : null;
}

/** 場のフィールドと効いている効果の 1 行ずつの説明(情報パネル用) */
export function activeSummary(state: GameState): { field: string | null; effects: string[] } {
  let field: string | null = null;
  if (state.field) {
    const name = getCardDef(state.field.defId)?.name ?? state.field.defId;
    field = `${name}(${state.players[state.field.owner]?.name ?? "?"}・残り ${state.field.remainingOwnerTurns} 手番)`;
  }
  const effects = state.effects.map((e) => {
    const sc = e.scope;
    const who = "ship" in sc ? (state.ships[sc.ship] ? (getShipClass(state.ships[sc.ship]!.classId)?.name ?? "艦") : "艦") : "ownShips" in sc ? "全艦" : "収入";
    return `${e.label}(${state.players[e.owner]?.name ?? "?"}の${who})`;
  });
  return { field, effects };
}
