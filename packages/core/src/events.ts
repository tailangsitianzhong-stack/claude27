import type {
  ChestId,
  Coord,
  MineId,
  PlayerId,
  Resources,
  ShipClassId,
  ShipId,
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
      kind: "main" | "splash";
      /** UI の内訳表示用。どの補正がいくつ効いたか */
      breakdown?: DamageBreakdown;
    }
  | { type: "ShipSurvived"; shipId: ShipId }
  | { type: "ShipSunk"; shipId: ShipId; by: PlayerId | null }
  | { type: "CaptureStarted"; mineId: MineId; player: PlayerId; shipId: ShipId }
  | { type: "MineCaptured"; mineId: MineId; player: PlayerId; previousOwner: PlayerId | null }
  | { type: "ChestOpened"; chestId: ChestId; player: PlayerId; tier: 1 | 2 | 3; result: "resources" | "card" | "blueprint" }
  | { type: "BlueprintAcquired"; player: PlayerId; classId: ShipClassId }
  | { type: "CardDrawn"; player: PlayerId }
  | { type: "PlayerEliminated"; player: PlayerId; by: PlayerId | null }
  | { type: "GameOver"; winner: PlayerId | null; reason: "elimination" | "roundLimit" };

export type GameEventType = GameEvent["type"];
