/**
 * オンライン対戦(M5)の通信の形。ブラウザと部屋(Durable Object)が WebSocket で JSON をやりとりする。
 * 盤面は常にサーバが持ち、ブラウザには `viewFor` で伏せた見え方だけを送る(docs/m5-online.md)。
 */
import type { Action, Coord, GameEvent, GameState, PlayerId } from "@kantai/core";

/** 部屋コードに使う文字(読み違えやすい 0/O・1/I/L を除く) */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 5;
export const MAX_SEATS = 4;
export const MIN_SEATS = 2;
export const NAME_MAX = 10;
/** 試合前の準備(指揮官を選ぶ)の制限時間。過ぎたら、まだ選んでいない人の分を候補からランダムに決める */
export const PREP_TIME_MS = 60_000;

export function isRoomCode(s: string): boolean {
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c));
}

export function randomCode(rand: () => number = Math.random): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)]).join("");
}

// ------------------------------------------------------------ ブラウザ → 部屋

export type ClientMsg =
  /** 入室。create = 部屋を作る。token = 前に受け取った合言葉(再接続で同じ席に戻る) */
  | { t: "hello"; name: string; token?: string; create?: boolean }
  /** (部屋主・待合室)CPU の席を足す / 最後の CPU の席を外す */
  | { t: "cpu"; add: boolean }
  /** (部屋主・待合室)準備(指揮官を選ぶ)に進む。全員が選ぶと試合が始まる。fog = 戦場の霧(任意ルール) */
  | { t: "start"; seed?: number; fog?: boolean }
  /** (準備中)指揮官を選ぶ。配られた候補のどれか。選んだら変えられない */
  | { t: "pick"; commander: string }
  /** (準備中・国の段階、M13)国を選ぶ。選べる国のどれか(おまかせはブラウザ側で決めて送る)。選んだら変えられない */
  | { t: "pick"; nation: string }
  /** 行動。id は返事(エラー・反映)と対応させる番号 */
  | { t: "act"; id: number; action: Action }
  /** (部屋主・試合後)同じ顔ぶれで待合室に戻る */
  | { t: "rematch" }
  /** 時間切れが続いて CPU に代わってもらっていた人が、自分で打つのに戻る */
  | { t: "back" };

// ------------------------------------------------------------ 部屋 → ブラウザ

export interface SeatInfo {
  name: string;
  kind: "human" | "cpu";
  /** 接続しているか(CPU は常に true) */
  online: boolean;
  /** 時間切れが続いたので CPU が代わりに打っている */
  afk: boolean;
}

/** 試合中の 1 手の結果。state は map を除いた見え方(map は試合中に変わらないので sync で 1 回だけ送る) */
export interface Step {
  events: GameEvent[];
  state: Omit<GameState, "map">;
  /** カメラを寄せる先(移動の行き先)。行動そのものは送らない(機雷の場所など、伏せる情報を含みうるため) */
  focus?: Coord;
}

export type ServerMsg =
  | { t: "welcome"; code: string; token: string; seat: number }
  | { t: "lobby"; seats: SeatInfo[]; host: number; you: number }
  /**
   * 試合前の準備(M11)。自分の候補と、自分が選んだもの、各席が選び終えたか(何を選んだかは全員が選ぶまで伏せる)。
   * stage は選んでいる物: nation = 国(M13。offers は選べる国すべて)→ commander = 指揮官。leftMs = 制限時間の残り。
   * nations = 全員が選んだ国(指揮官の段階で公開。国の段階・国なしでは無い)
   */
  | {
      t: "prep";
      stage: "nation" | "commander";
      seats: SeatInfo[];
      host: number;
      you: number;
      offers: string[];
      mine: string | null;
      done: boolean[];
      leftMs: number;
      nations?: string[];
    }
  /** 試合の全体(開始・再接続のとき) */
  | { t: "sync"; state: GameState; you: PlayerId; seats: SeatInfo[]; host: number; turnLeftMs: number | null }
  /**
   * 試合の進行。ai = CPU(または切断した人の代わり)の手で、ブラウザは間を置いて 1 手ずつ見せる。
   * turnLeftMs は、この返事を受け取った時点から数えた、次の(または今の)人の手番の残り時間。
   */
  | { t: "steps"; steps: Step[]; ai: boolean; reply?: number; turnLeftMs: number | null }
  | { t: "presence"; seats: SeatInfo[] }
  | { t: "error"; message: string; reply?: number; fatal?: boolean };

/** CPU の 1 手をブラウザで見せる間隔(ms)。サーバは、この分だけ次の人の持ち時間を後ろへずらす */
export const AI_STEP_MS = 450;
/** この回数だけ続けて時間切れになると、CPU が代わりに打つ(design.md §6) */
export const AFK_TIMEOUTS = 3;
