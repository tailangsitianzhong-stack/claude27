import { type Coord, type GameEvent, type GameState, type RefitId, distance, getShipClass, isVeteran, medalRank, shipKills } from "@kantai/core";
import { type FxLook, type FxUnit, cardFx, fxUnits } from "./cardFx";

/**
 * 戦闘の演出の予定(docs/m9-effects.md §3)。イベントの列を、時刻つきの合図(cue)の列に直す。
 * 描画には触れない純粋な関数。時刻の単位は秒、speed で割った後の実時間。
 */

/** 勲章・改装を知らせる内容(演出の帯と、演出が無いときの帯) */
export type ShipNote =
  | { kind: "medal"; player: number; shipId: string; rank: 1 | 2 | 3; kills: number }
  | { kind: "refit"; player: number; shipId: string; refitId: RefitId };

/** 艦の飾り(勲章の帯・改装の印・古参の旗)の状態。models/decor.ts の DecorState と同じ形 */
export interface DecorBefore {
  rank: number;
  refit: boolean;
  veteran: boolean;
}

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
  | { kind: "pop"; at: number; dur: number; mode: "launch" | "capture"; player: number; tile: Coord }
  | { kind: "chestOpen"; at: number; dur: number; tier: 1 | 2 | 3; tile: Coord }
  /** 勲章を得た: 煙突の帯が増える。星のきらめきと帯(M15) */
  | ({ kind: "medal"; at: number; dur: number; tile: Coord } & Extract<ShipNote, { kind: "medal" }>)
  /** 改装した: 艦首の印が付く。火花と金属音と帯(M15) */
  | ({ kind: "refit"; at: number; dur: number; tile: Coord } & Extract<ShipNote, { kind: "refit" }>)
  /** カードを出した: 画面の帯(誰が・何を)と効果音(docs/m14-card-effects.md の①) */
  | { kind: "cardCast"; at: number; dur: number; player: number; defId: string }
  /** カードの発動: 効く先(艦・母港・鉱山・機雷のマス)への演出(②)。heal = 修理で HP の棒をこの値へ上げる */
  | { kind: "cardFx"; at: number; dur: number; defId: string; look: FxLook; color: number; units: FxUnit[]; heal?: { shipId: string; hp: number } };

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
  /** 勲章・改装の合図まで、艦の飾りを前の状態で見せる(艦の ID → 前の状態) */
  decorBefore: Map<string, DecorBefore>;
  /** 新しく残る効果(持続の演出)を出し始める時刻(カードの発動が終わってから) */
  persistAfter: number;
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
  /** カード: 帯の長さ / 帯が出てから発動までの間 / 発動の長さ(docs/m14-card-effects.md §7 の 7) */
  cardCast: 0.9, pop: 1.0,
  cardFxDelay: 0.55,
  cardFx: 1.5,
  /** 勲章: 着弾(撃沈)から合図までの間 / 長さ。改装の長さ(M15) */
  medalDelay: 0.5, medal: 1.4, refit: 1.1,
} as const;

export const EMPTY_PLAN: EffectPlan = { cues: [], total: 0, afterMoves: false, held: [], hpBefore: new Map(), hqHpBefore: new Map(), decorBefore: new Map(), persistAfter: 0 };

/** 勲章・改装のイベント → 知らせる内容(それ以外は null) */
export function shipNoteOf(e: GameEvent): ShipNote | null {
  if (e.type === "ShipDecorated") return { kind: "medal", player: e.player, shipId: e.shipId, rank: e.rank, kills: e.kills };
  if (e.type === "ShipRefitted") return { kind: "refit", player: e.player, shipId: e.shipId, refitId: e.refitId };
  return null;
}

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
  const decorBefore = new Map<string, DecorBefore>();
  /** 勲章・改装の合図の前に見せる飾り(艦が見えていたときだけ) */
  const rememberDecor = (id: string) => {
    const s = before.ships[id];
    if (s && !decorBefore.has(id)) decorBefore.set(id, { rank: medalRank(shipKills(s)), refit: s.refit !== undefined, veteran: isVeteran(s, before.round) });
  };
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
  /** 直前に出したカード(機雷の場所・修理の量をあとのイベントから足す) */
  let card: { defId: string; player: number; at: number; cue: Extract<Cue, { kind: "cardFx" }> | null } | null = null;
  let persistAfter = 0;
  const pushCardFx = (defId: string, units: FxUnit[], at: number) => {
    const fx = cardFx(defId);
    if (units.length === 0) return null;
    const cue: Extract<Cue, { kind: "cardFx" }> = { kind: "cardFx", at, dur: T(EFFECT_TIMES.cardFx), defId, look: fx.cast, color: fx.color, units };
    cues.push(cue);
    persistAfter = Math.max(persistAfter, at + cue.dur * 0.6);
    return cue;
  };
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
      case "ShipDecorated": {
        // 勲章: とどめを刺した着弾のあと、沈む演出と並べて(見えていた艦だけ)
        const s = after.ships[e.shipId];
        const note = shipNoteOf(e);
        if (!s || !before.ships[e.shipId] || note?.kind !== "medal") break;
        rememberDecor(e.shipId);
        cues.push({ ...note, at: (lastImpact ?? cursor) + T(EFFECT_TIMES.medalDelay), dur: T(EFFECT_TIMES.medal), tile: s.pos });
        break;
      }
      case "ShipRefitted": {
        const s = after.ships[e.shipId];
        const note = shipNoteOf(e);
        if (!s || !before.ships[e.shipId] || note?.kind !== "refit") break;
        rememberDecor(e.shipId);
        cues.push({ ...note, at: cursor, dur: T(EFFECT_TIMES.refit), tile: s.pos });
        cursor += T(EFFECT_TIMES.refit) * 0.6;
        break;
      }
      case "ShipLaunched": {
        // 就役: 母港のそばの水面から、水しぶきとともに艦が現れる(見えている艦だけ)
        if (!after.ships[e.shipId]) break;
        cues.push({ kind: "pop", at: cursor, dur: T(EFFECT_TIMES.pop), mode: "launch", player: e.player, tile: e.pos });
        break;
      }
      case "MineCaptured": {
        const m = after.mines[e.mineId];
        if (!m) break;
        cues.push({ kind: "pop", at: cursor, dur: T(EFFECT_TIMES.pop), mode: "capture", player: e.player, tile: m.pos });
        cursor += T(EFFECT_TIMES.gap);
        break;
      }
      case "ChestOpened": {
        const c = after.chests[e.chestId] ?? before.chests[e.chestId];
        if (!c) break;
        cues.push({ kind: "chestOpen", at: cursor, dur: T(EFFECT_TIMES.chestOpen), tier: e.tier, tile: c.pos });
        cursor += T(EFFECT_TIMES.gap);
        break;
      }
      case "CardPlayed": {
        const fx = cardFx(e.defId);
        const at = cursor;
        cues.push({ kind: "cardCast", at, dur: T(EFFECT_TIMES.cardCast), player: e.player, defId: e.defId });
        const fxAt = at + T(EFFECT_TIMES.cardFxDelay);
        // 機雷のマスは後の TrapPlaced(置いた本人にだけ届く)で決まる
        const units = fx.target === "trap" ? [] : fxUnits(after, fx.target, e.player, e.target ? { shipId: e.target.shipId } : {});
        card = { defId: e.defId, player: e.player, at: fxAt, cue: pushCardFx(e.defId, units, fxAt) };
        cursor = Math.max(at + T(EFFECT_TIMES.cardCast), fxAt + (fx.target === "none" ? 0 : T(EFFECT_TIMES.cardFx))) + T(EFFECT_TIMES.gap);
        break;
      }
      case "TrapPlaced": {
        if (card && cardFx(card.defId).target === "trap" && !card.cue) card.cue = pushCardFx(card.defId, fxUnits(after, "trap", e.player, { trapTile: e.pos }), card.at);
        break;
      }
      case "ShipRepaired": {
        // カードの修理: HP の棒は発動の瞬間に上げる(それまで前の値)
        const was = before.ships[e.shipId]?.hp;
        const now = after.ships[e.shipId]?.hp;
        if (card?.cue && was !== undefined && now !== undefined && card.cue.units.some((u) => "ship" in u.ref && u.ref.ship === e.shipId)) {
          if (!hpBefore.has(e.shipId)) hpBefore.set(e.shipId, was);
          card.cue.heal = { shipId: e.shipId, hp: now };
        }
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
  return cues.length === 0 ? EMPTY_PLAN : { cues, total, afterMoves, held, hpBefore, hqHpBefore, decorBefore, persistAfter };
}
