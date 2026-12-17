import { type Coord, type GameEvent, type GameState, distance, getShipClass } from "@kantai/core";

/**
 * 戦闘の演出の予定(docs/m9-effects.md §3)。イベントの列を、時刻つきの合図(cue)の列に直す。
 * 描画には触れない純粋な関数。時刻の単位は秒、speed で割った後の実時間。
 */

/** 艦の ID か、母港(持ち主) */
export type UnitRef = string | { hq: number };

export type Cue =
  /** 狙う(aim 秒)→ 発砲 → 弾が飛ぶ(at から dur 秒で着弾)。雷撃は水面を走る */
  | { kind: "shot"; at: number; dur: number; aim: number; from: UnitRef; to: UnitRef; fromTile: Coord; toTile: Coord; torpedo: boolean }
  /** 着弾(爆発・ダメージの数字・HP の棒の減少) */
  | { kind: "impact"; at: number; dur: number; to: UnitRef; tile: Coord; amount: number; hpBefore: number; hpAfter: number; dmg: "main" | "splash" | "trap"; lethal: boolean }
  /** 艦の沈没(傾いて沈む)。終わったら艦を盤面の表示から外す */
  | { kind: "sink"; at: number; dur: number; shipId: string; tile: Coord }
  /** 母港の陥落(連続爆発・煙) */
  | { kind: "hqFall"; at: number; dur: number; owner: number; tile: Coord }
  /** 宝箱が開く(ティア色の光の柱と火花。中身は見せない。docs/m10-chest-roulette.md) */
  | { kind: "chestOpen"; at: number; dur: number; tier: 1 | 2 | 3; tile: Coord };

export interface EffectPlan {
  cues: Cue[];
  /** 全部が終わる時刻 */
  total: number;
  /** 移動のあとで始める(機雷: 移動の途中で踏んだダメージは、着いてから見せる) */
  afterMoves: boolean;
  /** 盤面から消えたが、沈没が終わるまで表示に残す艦 */
  held: string[];
  /** 着弾まで HP の棒を前の値で見せる(艦の ID → 前の HP) */
  hpBefore: Map<string, number>;
  /** 母港の HP の棒も同じ(持ち主 → 前の HP) */
  hqHpBefore: Map<number, number>;
}

/** 長さの基準(秒。「ふつう」の速さ = 1)。docs/m9-effects.md §5 の 5 */
export const EFFECT_TIMES = {
  /** 撃つ前に目標へ向く時間(見た目だけ) */
  aim: 0.22,
  /** 弾の飛ぶ時間 = base + perTile × 距離(上限 max) */
  flightBase: 0.35,
  flightPerTile: 0.06,
  flightMax: 0.9,
  /** 雷撃は少しゆっくり */
  torpedoFlight: 0.7,
  /** 着弾の演出の長さ */
  impact: 0.8,
  /** 次の砲撃までの間(連続攻撃など、同じ行動で何度も撃つとき) */
  gap: 0.25,
  /** 撃沈: 着弾から沈み始めるまで / 続けて沈む艦のずらし(脱落で全艦が沈むとき) / 沈む長さ */
  sinkDelay: 0.3,
  sinkStagger: 0.4,
  sink: 3.0,
  /** 母港の陥落 */
  hqFall: 5.0,
  /** 宝箱が開く光 */
  chestOpen: 1.3,
} as const;

export const EMPTY_PLAN: EffectPlan = { cues: [], total: 0, afterMoves: false, held: [], hpBefore: new Map(), hqHpBefore: new Map() };

const sameRef = (a: UnitRef, b: UnitRef) => (typeof a === "string" ? a === b : typeof b === "object" && a.hq === b.hq);

/**
 * 演出の予定を作る。before / after = 行動の前後の盤面(見えている範囲)。speed <= 0 なら空(演出なし)。
 * 見えない艦の位置は分からないので、撃った艦が before にいなければ発砲を省き、着弾だけ見せる。
 */
export function planEffects(events: readonly GameEvent[], before: GameState, after: GameState, speed: number): EffectPlan {
  if (speed <= 0) return EMPTY_PLAN;
  const T = (s: number) => s / speed;
  const cues: Cue[] = [];
  const held: string[] = [];
  const hpBefore = new Map<string, number>();
  const hqHpBefore = new Map<number, number>();
  /** いま見せている HP(続けて当たったときの「前の値」) */
  const running = new Map<string, number>();
  const tileOf = (u: UnitRef): Coord | null => {
    if (typeof u === "object") return before.players[u.hq]?.hq.pos ?? after.players[u.hq]?.hq.pos ?? null;
    return after.ships[u]?.pos ?? before.ships[u]?.pos ?? null;
  };
  let cursor = 0;
  /** 直前の発砲(この後の通常ダメージ・副次被害は、その着弾の時刻に合わせる) */
  let lastShot: { to: UnitRef; land: number } | null = null;
  let lastImpact: number | null = null;
  let afterMoves = false;
  let moved = false;
  let sinks = 0;
  for (const e of events) {
    switch (e.type) {
      case "ShipMoved":
        moved = true;
        break;
      case "ShotFired": {
        const fromTile = tileOf(e.from);
        const toTile = tileOf(e.to);
        if (!toTile) break;
        const attacker = typeof e.from === "string" ? before.ships[e.from] : undefined;
        const dist = fromTile ? distance(before.map, fromTile, toTile) : 0;
        const torpedo = !!attacker && dist === 1 && !!getShipClass(attacker.classId)?.traits.includes("torpedo");
        const aim = T(EFFECT_TIMES.aim);
        const flight = T(torpedo ? EFFECT_TIMES.torpedoFlight : Math.min(EFFECT_TIMES.flightMax, EFFECT_TIMES.flightBase + EFFECT_TIMES.flightPerTile * dist));
        // 撃った艦が見えないとき(霧)は、弾は見せず、着弾だけ
        if (fromTile && (typeof e.from === "object" || before.ships[e.from])) {
          cues.push({ kind: "shot", at: cursor, dur: aim + flight, aim, from: e.from, to: e.to, fromTile, toTile, torpedo });
        }
        lastShot = { to: e.to, land: cursor + aim + flight };
        cursor += aim + flight + T(EFFECT_TIMES.gap);
        break;
      }
      case "DamageDealt": {
        const tile = tileOf(e.to);
        if (!tile) break;
        let at: number;
        if (e.kind === "trap") {
          if (moved) afterMoves = true;
          at = cursor;
          cursor += T(EFFECT_TIMES.gap);
        } else if (lastShot && (e.kind === "splash" || sameRef(lastShot.to, e.to))) {
          at = lastShot.land + (e.kind === "splash" ? T(0.08) : 0);
        } else {
          at = cursor;
        }
        const key = typeof e.to === "string" ? e.to : `hq${e.to.hq}`;
        if (!running.has(key)) {
          const was = typeof e.to === "string" ? before.ships[e.to]?.hp : before.players[e.to.hq]?.hq.hp;
          running.set(key, was ?? e.hpAfter + e.amount);
          if (was !== undefined) {
            if (typeof e.to === "string") hpBefore.set(e.to, was);
            else hqHpBefore.set(e.to.hq, was);
          }
        }
        const prev = running.get(key)!;
        running.set(key, e.hpAfter);
        cues.push({ kind: "impact", at, dur: T(EFFECT_TIMES.impact), to: e.to, tile, amount: e.amount, hpBefore: prev, hpAfter: e.hpAfter, dmg: e.kind, lethal: e.hpAfter <= 0 });
        lastImpact = at;
        cursor = Math.max(cursor, at + T(EFFECT_TIMES.gap));
        break;
      }
      case "ShipSunk": {
        const s = before.ships[e.shipId] ?? after.ships[e.shipId];
        // 見えていなかった艦(霧)は沈む姿も見せない
        if (!before.ships[e.shipId] || !s) break;
        const at = (lastImpact ?? cursor) + T(EFFECT_TIMES.sinkDelay) + T(EFFECT_TIMES.sinkStagger) * sinks++;
        cues.push({ kind: "sink", at, dur: T(EFFECT_TIMES.sink), shipId: e.shipId, tile: tileOf(e.shipId) ?? s.pos });
        held.push(e.shipId);
        break;
      }
      case "ChestOpened": {
        const c = after.chests[e.chestId] ?? before.chests[e.chestId];
        if (!c) break;
        cues.push({ kind: "chestOpen", at: cursor, dur: T(EFFECT_TIMES.chestOpen), tier: e.tier, tile: c.pos });
        cursor += T(EFFECT_TIMES.gap);
        break;
      }
      case "PlayerEliminated": {
        const p = before.players[e.player] ?? after.players[e.player];
        if (!p) break;
        const at = (lastImpact ?? cursor) + T(EFFECT_TIMES.sinkDelay);
        cues.push({ kind: "hqFall", at, dur: T(EFFECT_TIMES.hqFall), owner: e.player, tile: p.hq.pos });
        break;
      }
      default:
        break;
    }
  }
  const total = cues.reduce((m, c) => Math.max(m, c.at + c.dur), 0);
  return cues.length === 0 ? EMPTY_PLAN : { cues, total, afterMoves, held, hpBefore, hqHpBefore };
}
