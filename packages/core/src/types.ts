/**
 * ゲーム状態の型定義。
 *
 * 原則:
 * - GameState はプレーンな JSON にシリアライズ可能であること(クラス・Map・Set・関数・undefined を入れない)。
 * - 乱数状態 (rng) と ID 採番 (nextId) も state に含め、同じ seed とアクション列から完全に同じ状態が再現できること。
 */

/** config.players の添字(0..3)。手番順とは別。 */
export type PlayerId = number;
/** 象限 0..3。象限 k は象限 0 を 90° × k 回転した位置。 */
export type Quadrant = 0 | 1 | 2 | 3;
export type ShipId = string;
export type MineId = string;
export type ChestId = string;
import type { ActiveEffect } from "./effects/dsl";
import type { NationId } from "./data/ships";

export type CardInstanceId = string;
export type TrapId = string;

/** data/ships.ts のキー */
export type ShipClassId = string;
/** M3 で定義するカード定義 ID */
export type CardDefId = string;
/** M4 で定義する指揮官定義 ID */
export type CommanderDefId = string;

export interface Coord {
  x: number;
  y: number;
}

/** void = 盤外(六角の三角盤で、配列には入っているが盤面ではないマス) */
export type Terrain = "sea" | "shoal" | "island" | "hq" | "void";

/** square = 正方形マス(2・4 人戦)、hex = 六角マスの正三角形の盤(3 人戦) */
export type Grid = "square" | "hex";

export interface Resources {
  gold: number;
  iron: number;
  powder: number;
}
export type ResourceKind = keyof Resources;

export interface MapState {
  /** 正方形なら 1 辺。六角なら三角盤の 1 辺(配列は size × size で、x + y >= size は void) */
  size: number;
  /** 省略時は square。hex の座標は軸座標 (q, r) = (x, y) */
  grid?: Grid;
  /** index = y * size + x */
  terrain: Terrain[];
}

export type MineKind = "gold" | "iron" | "rich";

export interface Mine {
  id: MineId;
  kind: MineKind;
  pos: Coord;
  level: 1 | 2 | 3;
  owner: PlayerId | null;
  /** 終了フェーズに鉱山上にいた艦。次のその艦の持ち主の開始フェーズで確定判定する。 */
  capture: { by: PlayerId; shipId: ShipId } | null;
}

export interface Chest {
  id: ChestId;
  tier: 1 | 2 | 3;
  /** 島マス上の座標 */
  pos: Coord;
  opened: boolean;
}

export interface Ship {
  id: ShipId;
  owner: PlayerId;
  classId: ShipClassId;
  pos: Coord;
  hp: number;
  /** このターンに消費した移動力 */
  moveUsed: number;
  /** このターンに行動(攻撃・探索)したか */
  acted: boolean;
  /** 固有特性の内部カウンタ(金剛の戦歴、武蔵の不沈艦使用済みなど) */
  traitState: Record<string, number>;
  /** とどめを刺した敵艦の数(勲章、docs/m15-medals-refit.md §2)。無ければ 0 */
  kills?: number;
  /** 出撃したラウンド(古参の判定)。無ければ不明(古参にならない) */
  bornRound?: number;
  /** 付けた改装(1 隻 1 回、docs/m15-medals-refit.md §3)。無ければ未改装 */
  refit?: import("./data/refits").RefitId;
}

export interface BuildOrder {
  classId: ShipClassId;
  /** 残りターン。開始フェーズで 1 減り、0 で出撃(空きマスが無ければ待機)。 */
  remaining: number;
  /** 取り消し時の返金計算用に、実際に支払った額を記録 */
  paid: { iron: number; gold: number };
}

export interface CommanderState {
  defId: CommanderDefId;
  /** 乗っている艦(旗艦)。null = 母港にいる */
  shipId: ShipId | null;
  /** 0 より大きい間は負傷中(効果もスキルも無し)。自分の手番の始めに 1 減る */
  injuredTurns: number;
  /** 0 になるとスキルを使える。自分の手番の始めに 1 減る */
  cooldown: number;
  /** 旗艦とオーラ内の艦が沈めた敵艦の数(レベル用) */
  kills: number;
}

export interface PlayerStats {
  /** 撃沈した敵艦の金換算合計(スコア用) */
  sunkValue: number;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  kind: "human" | "ai";
  quadrant: Quadrant;
  alive: boolean;
  resources: Resources;
  hq: { pos: Coord; hp: number; firedThisTurn: boolean };
  dock: { slots: number; queue: BuildOrder[] };
  hand: CardInstanceId[];
  /** 入手済みの名艦設計図 */
  blueprints: ShipClassId[];
  commander: CommanderState | null;
  /** 国(M13)。null = 国なし(汎用 4 種) */
  nation: NationId | null;
  /** 開始時に配られた指揮官の候補(選ぶと空になる)。他人には伏せる */
  commanderOffers: CommanderDefId[];
  /** 宝箱の救済ボーナス(%) */
  pityBonus: number;
  /** 連続タイムアウト回数 */
  consecutiveTimeouts: number;
  stats: PlayerStats;
}

export interface CardInstance {
  id: CardInstanceId;
  defId: CardDefId;
}

export interface ActiveField {
  defId: CardDefId;
  owner: PlayerId;
  /** 出したプレイヤーの手番があと何回来たら消えるか */
  remainingOwnerTurns: number;
}

/** 機雷(鉱山 mine と区別するため trap と呼ぶ) */
export interface Trap {
  id: TrapId;
  owner: PlayerId;
  pos: Coord;
  /** 入った艦に与えるダメージ(装甲無視) */
  damage: number;
}

export interface PlayerConfig {
  name: string;
  kind: "human" | "ai";
  /**
   * 試合前に選んだ指揮官(M11)。prematchOffers(seed, 人数)[席] のどれか。
   * 省略すると従来どおり、試合中に配られた候補から ChooseCommander で選ぶ。
   */
  commander?: CommanderDefId;
  /**
   * 国(M13)。NATION_IDS のどれか。省略すると国なし(M12 までの汎用 4 種)。
   */
  nation?: NationId;
}

export interface GameConfig {
  /** 2〜4 人 */
  players: PlayerConfig[];
  seed: number;
  roundLimit?: number;
  turnTimeSec?: number;
  /** 盤面の種類。省略時は 3 人なら hex、それ以外は square */
  grid?: Grid;
  /** 戦場の霧(任意ルール、docs/m6-fog.md)。省略時は false */
  fog?: boolean;
}

export type GameStatus = "playing" | "finished";

export interface GameState {
  rulesVersion: number;
  config: Required<GameConfig>;
  /** PRNG の内部状態(uint32)。viewFor では伏せる。 */
  rng: number;
  /** ID 採番カウンタ */
  nextId: number;
  /** 1 始まり */
  round: number;
  /** 通算ターン数(1 始まり)。持続効果の基準に使う */
  turn: number;
  turnOrder: PlayerId[];
  /** turnOrder 内の現在位置 */
  turnIndex: number;
  status: GameStatus;
  winner: PlayerId | null;
  map: MapState;
  players: PlayerState[];
  ships: Record<ShipId, Ship>;
  mines: Record<MineId, Mine>;
  chests: Record<ChestId, Chest>;
  cards: Record<CardInstanceId, CardInstance>;
  deck: CardInstanceId[];
  discard: CardInstanceId[];
  field: ActiveField | null;
  traps: Record<TrapId, Trap>;
  /** カードなどで付いた、いま効いている効果(docs/m3-1-effects-dsl.md §3.1・§5) */
  effects: ActiveEffect[];
  /** まだ誰も入手していない名艦設計図(試合内で唯一) */
  blueprintPool: ShipClassId[];
}
