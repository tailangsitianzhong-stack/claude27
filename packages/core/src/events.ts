import type { CardTarget, EffectScope } from "./effects/dsl";
import type {
  CardDefId,
  CardInstanceId,
  ChestId,
  CommanderDefId,
  Coord,
  MineId,
  PlayerId,
  Resources,
  ShipClassId,
  ShipId,
  TrapId,
} from "./types";

/** 補正 1 件。source は UI に出す名前(「T字戦法」など) */
export interface ModifierInfo {
  source: string;
  value: number;
}
export interface DamageBreakdown {
  atk: ModifierInfo[];
  arm: ModifierInfo[];
  ignoreArmor: ModifierInfo[];
  factor: ModifierInfo[];
}

/**
 * アクション適用の結果として発生した出来事。
 * UI(3D 演出・ログ)はこの列を順番に再生してから state と同期する。
 * ルール判定には使わない(真実は常に state)。
 */
export type GameEvent =
  | { type: "TurnStarted"; player: PlayerId; round: number; turn: number }
  | { type: "TurnEnded"; player: PlayerId; reason: "manual" | "timeout" }
  | { type: "RoundStarted"; round: number }
  | { type: "IncomeReceived"; player: PlayerId; amount: Resources }
  | { type: "ResourcesChanged"; player: PlayerId; delta: Partial<Resources>; reason: string }
  | { type: "BuildStarted"; player: PlayerId; classId: ShipClassId }
  | { type: "BuildCancelled"; player: PlayerId; classId: ShipClassId; refund: { iron: number; gold: number } }
  | { type: "ShipLaunched"; player: PlayerId; shipId: ShipId; classId: ShipClassId; pos: Coord }
  | { type: "ShipRepaired"; shipId: ShipId; amount: number; ironSpent: number }
  | { type: "MineUpgraded"; mineId: MineId; level: number }
  | { type: "DockExpanded"; player: PlayerId; slots: number }
  | { type: "ShipMoved"; shipId: ShipId; from: Coord; path: Coord[] }
  | { type: "ShotFired"; from: ShipId | { hq: PlayerId }; to: ShipId | { hq: PlayerId } }
  | {
      type: "DamageDealt";
      to: ShipId | { hq: PlayerId };
      amount: number;
      hpAfter: number;
      /** main = 通常の攻撃、splash = 副次被害、trap = 機雷 */
      kind: "main" | "splash" | "trap";
      /** UI の内訳表示用。どの補正がいくつ効いたか */
      breakdown?: DamageBreakdown;
    }
  | { type: "ShipSurvived"; shipId: ShipId }
  | { type: "ShipSunk"; shipId: ShipId; by: PlayerId | null }
  /** 艦が勲章を得た(撃沈数で段階が上がった。docs/m15-medals-refit.md) */
  | { type: "ShipDecorated"; shipId: ShipId; player: PlayerId; rank: 1 | 2 | 3; kills: number }
  /** 改装した(全員に見える。費用は ResourcesChanged の reason "refit") */
  | { type: "ShipRefitted"; shipId: ShipId; player: PlayerId; refitId: import("./data/refits").RefitId }
  | { type: "CaptureStarted"; mineId: MineId; player: PlayerId; shipId: ShipId }
  | { type: "MineCaptured"; mineId: MineId; player: PlayerId; previousOwner: PlayerId | null }
  /** result は開けた本人にだけ入る(ほかの人へ配るイベントでは伏せて無い。eventsFor) */
  | { type: "ChestOpened"; chestId: ChestId; player: PlayerId; tier: 1 | 2 | 3; result?: "resources" | "card" | "blueprint" }
  | { type: "BlueprintAcquired"; player: PlayerId; classId: ShipClassId }
  | { type: "CardDrawn"; player: PlayerId }
  /** 山札が尽きて、捨て札を混ぜ直した */
  | { type: "DeckReshuffled"; size: number }
  /** target は機雷の場所を伏せるため、艦を対象にしたときだけ入る */
  | { type: "CardPlayed"; player: PlayerId; cardId: CardInstanceId; defId: CardDefId; target?: Extract<CardTarget, { shipId: ShipId }> }
  | { type: "CardSold"; player: PlayerId; cardId: CardInstanceId; defId: CardDefId; gold: number }
  | { type: "FieldChanged"; defId: CardDefId | null; owner: PlayerId | null }
  /** defId はカードの定義 ID、または指揮官の定義 ID */
  | { type: "EffectAdded"; effectId: string; defId: CardDefId | CommanderDefId; owner: PlayerId; scope: EffectScope }
  | { type: "EffectExpired"; effectId: string }
  /** 機雷を置いた。持ち主以外には見せない(eventVisibleTo) */
  | { type: "TrapPlaced"; trapId: TrapId; player: PlayerId; pos: Coord }
  /** 霧(M6): 進路の先に見えていなかった敵艦がいて、手前で止まった。spotted は持ち主の次の手番の始めまで player に見える */
  | { type: "EnemySpotted"; player: PlayerId; shipId: ShipId; spotted: ShipId; pos: Coord }
  | { type: "TrapTriggered"; trapId: TrapId; owner: PlayerId; shipId: ShipId; pos: Coord; damage: number }
  | { type: "PlayerEliminated"; player: PlayerId; by: PlayerId | null }
  // 指揮官(M4-1)
  | { type: "CommanderChosen"; player: PlayerId; defId: CommanderDefId }
  /** from = 前に乗っていた艦(母港からなら null) */
  | { type: "CommanderAssigned"; player: PlayerId; defId: CommanderDefId; shipId: ShipId; from: ShipId | null }
  | { type: "CommanderSkillUsed"; player: PlayerId; defId: CommanderDefId; mineId?: MineId }
  | { type: "CommanderInjured"; player: PlayerId; defId: CommanderDefId; turns: number }
  | { type: "CommanderRecovered"; player: PlayerId; defId: CommanderDefId }
  | { type: "CommanderLevelUp"; player: PlayerId; defId: CommanderDefId; level: 2 | 3 }
  /** 突貫工事: 建造中の艦の残りターンを減らした */
  | { type: "BuildHastened"; player: PlayerId; turns: number }
  | { type: "GameOver"; winner: PlayerId | null; reason: "elimination" | "roundLimit" };

export type GameEventType = GameEvent["type"];
