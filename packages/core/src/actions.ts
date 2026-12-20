import type { CardTarget } from "./effects/dsl";
import type { RefitId } from "./data/refits";
import type { CardInstanceId, ChestId, CommanderDefId, Coord, MineId, PlayerId, ShipClassId, ShipId } from "./types";

/**
 * プレイヤーが発行するアクション。
 * `player` は発行者。手番プレイヤー以外のアクションは拒否される。
 * アクションは JSON でそのまま保存・送信でき、リプレイの単位になる。
 */
export type Action =
  | { type: "MoveShip"; player: PlayerId; shipId: ShipId; path: Coord[] }
  | { type: "Attack"; player: PlayerId; shipId: ShipId; targetId: ShipId | { hq: PlayerId } }
  | { type: "Explore"; player: PlayerId; shipId: ShipId; chestId: ChestId }
  /** 鉱山の占領を始める(隣接する自艦の行動。次の自分の開始フェーズに、艦がまだ隣にいれば確定) */
  | { type: "CaptureMine"; player: PlayerId; shipId: ShipId; mineId: MineId }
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
  /** 配られた候補から指揮官を選ぶ(1 試合に 1 回。選んだ指揮官は母港にいる) */
  | { type: "ChooseCommander"; player: PlayerId; defId: CommanderDefId }
  /** 指揮官を母港に隣接した自艦に乗せる(乗せ替えも同じ) */
  | { type: "AssignCommander"; player: PlayerId; shipId: ShipId }
  /** 指揮官のスキル。対象が鉱山のスキル(強奪)は mineId を付ける */
  | { type: "CommanderSkill"; player: PlayerId; mineId?: MineId }
  /** 母港に隣接した自艦を改装する(艦の行動を使う。1 隻 1 回。鉄 + 金) */
  | { type: "RefitShip"; player: PlayerId; shipId: ShipId; refitId: RefitId }
  | { type: "EndTurn"; player: PlayerId; reason?: "manual" | "timeout" };

export type ActionType = Action["type"];
export type ActionOf<T extends ActionType> = Extract<Action, { type: T }>;
