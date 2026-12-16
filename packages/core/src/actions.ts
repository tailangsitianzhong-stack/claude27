import type { CardTarget } from "./effects/dsl";
import type { CardInstanceId, ChestId, Coord, MineId, PlayerId, ShipClassId, ShipId } from "./types";

/**
 * プレイヤーが発行するアクション。
 * `player` は発行者。手番プレイヤー以外のアクションは拒否される。
 * アクションは JSON でそのまま保存・送信でき、リプレイの単位になる。
 */
export type Action =
  | { type: "MoveShip"; player: PlayerId; shipId: ShipId; path: Coord[] }
  | { type: "Attack"; player: PlayerId; shipId: ShipId; targetId: ShipId | { hq: PlayerId } }
  | { type: "Explore"; player: PlayerId; shipId: ShipId; chestId: ChestId }
  | { type: "HQFire"; player: PlayerId; targetId: ShipId }
  | { type: "Buy"; player: PlayerId; item: "iron" | "powder"; qty: number }
  | { type: "Sell"; player: PlayerId; qty: number }
  | { type: "Build"; player: PlayerId; classId: ShipClassId }
  | { type: "CancelBuild"; player: PlayerId; index: number }
  | { type: "UpgradeMine"; player: PlayerId; mineId: MineId }
  | { type: "ExpandDock"; player: PlayerId }
  /** target: 対象が自艦なら { shipId }、海マスなら { tile }。対象の無いカードは省く */
  | { type: "PlayCard"; player: PlayerId; cardId: CardInstanceId; target?: CardTarget }
  /** 手札を 1 枚捨てて金を得る(使わない札の入れ替え用。RULES.cardSellGold) */
  | { type: "SellCard"; player: PlayerId; cardId: CardInstanceId }
  | { type: "AssignCommander"; player: PlayerId; shipId: ShipId }
  | { type: "CommanderSkill"; player: PlayerId; targets: unknown[] }
  | { type: "EndTurn"; player: PlayerId; reason?: "manual" | "timeout" };

export type ActionType = Action["type"];
export type ActionOf<T extends ActionType> = Extract<Action, { type: T }>;
