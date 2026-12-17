/**
 * AI のカード使用(M3-2)。
 *
 * playCard(c) は「いま出すと得なカード 1 枚(と対象)」を返す。得 = 価値 − コスト(金換算)が
 * POLICY.cardMinGain 以上のもののうち最大。何も無ければ null。
 * 手番の途中で何度も呼ばれるので、出した後に同じカードをもう一度選ばないよう、
 * 効果が state に残っていれば出さない(煙幕が付いた艦に煙幕、場に同じフィールド、など)。
 *
 * 価値の考え方(すべて金換算):
 *   - 攻撃を強める札(一斉射撃・徹甲弾・増速): 札を出す前後で、自艦が今撃てる攻撃の評価の合計がどれだけ増えるか。
 *   - 回復・煙幕: 艦の価値 × 守れる割合。
 *   - 資源の札: 市場で買う場合との差。
 *   - フィールド(M12 から出した人だけ得 / 相手だけ損): 効く数 × 1 つあたりの価値(黄金の潮 = 自分の金鉱山数 × 24 など)。
 *     霧・嵐は自分の艦に届きうる敵艦の数、凪・潮流・大艦巨砲・水雷戦は敵に近い自艦の数で測る。
 *     相手のフィールドを上書きして消せるなら、その分も足す。
 */
import {
  type Action,
  type AttackPreview,
  type CardDef,
  type Coord,
  type GameState,
  type PlayerId,
  type PlayerState,
  type Ship,
  type Unit,
  RULES,
  applyAction,
  attackableTargets,
  cardPlayability,
  cardTargets,
  computeAttack,
  effectDefId,
  effectiveStats,
  getCardDef,
  getShipClass,
  goldEquivalent,
  distance,
  marketPrice,
  reachableTiles,
  shipUnit,
} from "@kantai/core";
import type { Policy } from "./policy";

/** policy.ts の Ctx が満たす、カード評価に必要な部分 */
export interface CardCtx {
  readonly state: GameState;
  readonly pid: PlayerId;
  readonly me: PlayerState;
  readonly ships: Ship[];
  readonly enemies: PlayerId[];
  readonly p: Readonly<Policy>;
  readonly campaign: PlayerId | null;
  canon(pos: Coord): number;
  attackValue(target: Unit, pv: AttackPreview, attacker: Ship | null): number;
  /** 別の盤面(カードを出した後など)で同じ評価をするための入れ物 */
  withState(state: GameState): CardCtx;
}

interface Option {
  action: Action;
  /** 札を出して得られる価値(金換算。コストは引く前) */
  value: number;
  /** 同点のときの順(小さいほど先) */
  key: number;
}

const idNum = (id: string) => Number(id.replace(/\D/g, "")) || 0;
const shipCost = (s: Ship): number => goldEquivalent(getShipClass(s.classId)!.cost);

/** カードのコストの金換算 */
function costValue(def: CardDef, c: CardCtx): number {
  const k = def.cost;
  return (k.gold ?? 0) + (k.iron ?? 0) * RULES.market.ironPrice + (k.powder ?? 0) * c.p.powderGold;
}

// ------------------------------------------------------------------ 公開 API

export function playCard(c: CardCtx): Action | null {
  const { state, pid, me } = c;
  if (me.hand.length === 0) return null;
  let best: (Option & { score: number }) | null = null;
  const seen = new Set<string>();
  for (const cardId of me.hand) {
    const def = getCardDef(state.cards[cardId]?.defId ?? "");
    if (!def || seen.has(def.id) || c.p.bannedCards.includes(def.id)) continue;
    seen.add(def.id);
    const pl = cardPlayability(state, pid, cardId);
    if (!pl || pl.reason !== null) continue;
    // 建造や鉱山強化のための金を残す
    if ((def.cost.gold ?? 0) > 0 && me.resources.gold - (def.cost.gold ?? 0) < c.p.goldReserve) continue;
    const cost = costValue(def, c);
    for (const o of evaluate(c, def, cardId)) {
      const score = o.value - cost;
      if (score < c.p.cardMinGain) continue;
      if (!best || score > best.score || (score === best.score && o.key < best.key)) best = { ...o, score };
    }
  }
  return best?.action ?? null;
}

// ------------------------------------------------------------------ 評価

function evaluate(c: CardCtx, def: CardDef, cardId: string): Option[] {
  switch (def.id) {
    case "emergency_repair": return repair(c, def, cardId);
    case "salvo": return salvo(c, def, cardId);
    case "smoke": return smoke(c, def, cardId);
    case "boost": return boost(c, def, cardId);
    case "armor_piercing": return armorPiercing(c, def, cardId);
    case "supply_convoy": return convoy(c, def, cardId);
    case "mine_laying": return mines(c, def, cardId);
    case "special_tax": return tax(c, cardId);
    default: return field(c, def, cardId);
  }
}

const play = (c: CardCtx, cardId: string, target?: { shipId: string } | { tile: Coord }): Action =>
  target ? { type: "PlayCard", player: c.pid, cardId, target } : { type: "PlayCard", player: c.pid, cardId };

/** この艦・この持ち主に、同じカードの効果がすでに付いているか */
const hasEffect = (c: CardCtx, defId: string, ship?: Ship): boolean =>
  c.state.effects.some((e) => {
    if (effectDefId(e) !== defId || e.owner !== c.pid) return false;
    return ship === undefined || ("ship" in e.scope && e.scope.ship === ship.id);
  });

/** 艦が今撃てる攻撃の評価の最大(撃てなければ 0) */
function bestAttack(c: CardCtx, ship: Ship): number {
  if (ship.acted) return 0;
  let best = 0;
  for (const t of attackableTargets(c.state, shipUnit(ship))) best = Math.max(best, c.attackValue(t.target, t.preview, ship));
  return best;
}
const totalAttack = (c: CardCtx): number => c.ships.reduce((s, x) => s + bestAttack(c, x), 0);

/** 札を出した後の状態(出せなければ null) */
function after(c: CardCtx, action: Action): CardCtx | null {
  const r = applyAction(c.state, action);
  return r.ok ? c.withState(r.state) : null;
}

function repair(c: CardCtx, def: CardDef, cardId: string): Option[] {
  const out: Option[] = [];
  for (const ship of c.ships) {
    const max = getShipClass(ship.classId)!.hp;
    const amount = def.onPlay?.find((i): i is { heal: number } => "heal" in i)?.heal ?? 0;
    const heal = Math.min(amount, max - ship.hp);
    if (heal < amount * 0.6) continue;
    // 1 HP あたりの価値 = 艦の金換算 ÷ 最大 HP。次の 1 撃で沈みそうなら上乗せ
    let value = (heal / max) * shipCost(ship);
    if (ship.hp <= 20) value += shipCost(ship) * 0.15;
    out.push({ action: play(c, cardId, { shipId: ship.id }), value, key: idNum(ship.id) });
  }
  return out;
}

function salvo(c: CardCtx, def: CardDef, cardId: string): Option[] {
  if (hasEffect(c, def.id)) return [];
  const ready = c.ships.filter((s) => !s.acted && attackableTargets(c.state, shipUnit(s)).length > 0);
  if (ready.length < 2) return [];
  const action = play(c, cardId);
  const next = after(c, action);
  if (!next) return [];
  return [{ action, value: totalAttack(next) - totalAttack(c), key: 0 }];
}

function armorPiercing(c: CardCtx, def: CardDef, cardId: string): Option[] {
  const out: Option[] = [];
  for (const ship of c.ships) {
    if (ship.acted || hasEffect(c, def.id, ship)) continue;
    if (attackableTargets(c.state, shipUnit(ship)).length === 0) continue;
    const action = play(c, cardId, { shipId: ship.id });
    const next = after(c, action);
    if (!next) continue;
    // 次の攻撃 1 回にだけ効く: この艦の最良の攻撃の評価がどれだけ増えるか
    const gain = bestAttack(next, next.state.ships[ship.id]!) - bestAttack(c, ship);
    out.push({ action, value: gain, key: idNum(ship.id) });
  }
  return out;
}

/** 艦が(動いてから)撃てる最良の攻撃の評価。射程に入りうるマスだけ試す */
function bestAttackAfterMove(c: CardCtx, ship: Ship): number {
  let best = bestAttack(c, ship);
  const enemies = Object.values(c.state.ships).filter((s) => s.owner !== c.pid);
  const rng = effectiveStats(c.state, ship).rng;
  for (const r of reachableTiles(c.state, ship.id)) {
    if (!enemies.some((e) => distance(c.state.map, e.pos, r.pos) <= rng)) continue;
    const moved: GameState = { ...c.state, ships: { ...c.state.ships, [ship.id]: { ...ship, pos: r.pos, moveUsed: ship.moveUsed + r.cost } } };
    const cc = c.withState(moved);
    best = Math.max(best, bestAttack(cc, moved.ships[ship.id]!));
  }
  return best;
}

function boost(c: CardCtx, def: CardDef, cardId: string): Option[] {
  const out: Option[] = [];
  for (const ship of c.ships) {
    if (ship.acted || ship.moveUsed > 0 || hasEffect(c, def.id, ship)) continue;
    // 今の移動力で撃てるなら要らない
    if (bestAttackAfterMove(c, ship) > 0) continue;
    // 敵が遠すぎるなら試さない(移動力 + 3 + 射程で届く敵がいるときだけ)
    const st = effectiveStats(c.state, ship);
    if (!Object.values(c.state.ships).some((e) => e.owner !== c.pid && distance(c.state.map, e.pos, ship.pos) <= st.mov + 3 + st.rng + 1)) continue;
    const action = play(c, cardId, { shipId: ship.id });
    const next = after(c, action);
    if (!next) continue;
    const moved = next.state.ships[ship.id]!;
    const gain = bestAttackAfterMove(next, moved);
    // 動いた先の位置が AI の移動の選び方どおりとは限らないので、少し割り引く
    out.push({ action, value: gain * 0.7, key: idNum(ship.id) });
  }
  return out;
}

function smoke(c: CardCtx, def: CardDef, cardId: string): Option[] {
  const out: Option[] = [];
  const enemyShips = Object.values(c.state.ships).filter((s) => s.owner !== c.pid);
  for (const ship of c.ships) {
    if (hasEffect(c, def.id, ship)) continue;
    // 次の敵の手番に、この艦を狙える敵艦が出しうるダメージの合計
    let incoming = 0;
    for (const e of enemyShips) {
      const st = effectiveStats(c.state, e);
      if (distance(c.state.map, e.pos, ship.pos) > st.mov + st.rng) continue;
      incoming += computeAttack(c.state, shipUnit(e), shipUnit(ship)).damage;
    }
    const frac = Math.min(1, incoming / ship.hp);
    if (frac < 0.5) continue; // 半分も削られないなら守らない
    out.push({ action: play(c, cardId, { shipId: ship.id }), value: frac * shipCost(ship) * 0.6, key: idNum(ship.id) });
  }
  return out;
}

function convoy(c: CardCtx, _def: CardDef, cardId: string): Option[] {
  const want = Math.min(c.p.powderMax, c.ships.reduce((s, x) => s + effectiveStats(c.state, x).powder, 0) * c.p.powderPerShot + c.p.powderBase);
  const room = Math.max(0, want + 10 - c.me.resources.powder);
  const amount = getCardDef("supply_convoy")?.onPlay?.find((i): i is { gain: { powder?: number } } => "gain" in i)?.gain.powder ?? 0;
  const gain = Math.min(amount, room);
  return gain > 0 ? [{ action: play(c, cardId), value: gain * marketPrice(c.state, "powder", c.pid), key: 0 }] : [];
}

function tax(c: CardCtx, cardId: string): Option[] {
  if (hasEffect(c, "special_tax")) return [];
  const income = incomeGoldEq(c);
  // +35 金 と、次の収入が 2/3 になる損失。金が足りず建造できないときは、早く手に入る金の価値が高い
  const needy = c.me.resources.gold < 60 ? 15 : 0;
  return [{ action: play(c, cardId), value: 35 - income / 3 + needy, key: 0 }];
}

function incomeGoldEq(c: CardCtx): number {
  let g = RULES.hq.goldIncome, i = 0;
  for (const m of Object.values(c.state.mines)) {
    if (m.owner !== c.pid) continue;
    const table = RULES.mineIncome[m.kind];
    const row = (table[Math.min(m.level, table.length) - 1] ?? {}) as { gold?: number; iron?: number };
    g += row.gold ?? 0;
    i += row.iron ?? 0;
  }
  return goldEquivalent({ gold: g, iron: i });
}

/** 機雷: 敵の大型艦が自分の母港へ向かう道すじに置く。置いた数には上限がある */
function mines(c: CardCtx, _def: CardDef, cardId: string): Option[] {
  const own = Object.values(c.state.traps).filter((t) => t.owner === c.pid);
  if (own.length >= c.p.trapMax) return [];
  const hq = c.me.hq.pos;
  const enemies = Object.values(c.state.ships).filter((s) => s.owner !== c.pid && distance(c.state.map, s.pos, hq) <= c.p.trapEnemyRange);
  if (enemies.length === 0) return [];
  const def = getCardDef("mine_laying")!;
  const out: Option[] = [];
  for (const t of cardTargets(c.state, c.pid, def)) {
    if (!t || !("tile" in t)) continue;
    const tile = t.tile;
    // 母港までの最短に近い道(遠回りが 1 以内)にあり、敵に近いマスを選ぶ
    let value = 0, dist = 99;
    for (const e of enemies) {
      const direct = distance(c.state.map, e.pos, hq);
      const via = distance(c.state.map, e.pos, tile) + distance(c.state.map, tile, hq);
      if (via > direct + 1) continue;
      const v = shipCost(e) * 0.2;
      if (v > value || (v === value && distance(c.state.map, e.pos, tile) < dist)) {
        value = v;
        dist = distance(c.state.map, e.pos, tile);
      }
    }
    if (value <= 0) continue;
    // 近い順に少しだけ優先(敵が通るのが早い)
    out.push({ action: play(c, cardId, { tile }), value: value - dist * 0.1, key: c.canon(tile) });
  }
  return out;
}

// ------------------------------------------------------------------ フィールド

function field(c: CardCtx, def: CardDef, cardId: string): Option[] {
  if (def.kind !== "field") return [];
  const f = c.state.field;
  // 同じ札は重ねない。自分の札が 2 手番以上残っているうちは上書きしない
  if (f && (f.defId === def.id || (f.owner === c.pid && f.remainingOwnerTurns > 1))) return [];
  const value = fieldValue(c, def);
  return value > 0 ? [{ action: play(c, cardId), value, key: 0 }] : [];
}

/** 敵の艦のうち、次の手番に自分の艦か母港に届きうるもの */
function threats(c: CardCtx): Ship[] {
  const hq = c.me.hq.pos;
  return Object.values(c.state.ships).filter((e) => {
    if (e.owner === c.pid) return false;
    const st = effectiveStats(c.state, e);
    const reach = st.mov + st.rng + 1;
    return distance(c.state.map, e.pos, hq) <= reach || c.ships.some((s) => distance(c.state.map, e.pos, s.pos) <= reach);
  });
}

/** 自艦のうち、敵の艦か母港に近い(数手番のうちに撃ち合う)もの */
function engaged(c: CardCtx): Ship[] {
  const enemyShips = Object.values(c.state.ships).filter((e) => e.owner !== c.pid);
  const enemyHqs = c.enemies.map((p) => c.state.players[p]!.hq.pos);
  return c.ships.filter((s) => {
    const st = effectiveStats(c.state, s);
    const reach = 2 * st.mov + st.rng;
    return enemyShips.some((e) => distance(c.state.map, e.pos, s.pos) <= reach) || enemyHqs.some((h) => distance(c.state.map, h, s.pos) <= reach);
  });
}

function fieldValue(c: CardCtx, def: CardDef): number {
  const { state } = c;
  const f = state.field;
  // 相手のフィールドを上書きして消す分
  const clear = f && f.owner !== c.pid ? 8 : 0;
  const v = fieldOwnValue(c, def);
  return v > 0 ? v + clear : 0;
}

function fieldOwnValue(c: CardCtx, def: CardDef): number {
  const { state } = c;
  const atk = (s: Ship) => getShipClass(s.classId)!.atk;
  switch (def.id) {
    case "golden_tide":
      // 3 手番ぶん、自分の金鉱山 1 つにつき +8
      return Object.values(state.mines).filter((m) => m.owner === c.pid && m.kind === "gold").length * 24;
    case "big_guns":
      return engaged(c).filter((s) => atk(s) >= 14).length * 14;
    case "torpedo_warfare":
      return engaged(c).reduce((v, s) => v + (s.classId === "destroyer" || getShipClass(s.classId)!.traits.includes("torpedo") ? 14 : 5), 0);
    case "tidal_current": {
      // 攻勢に出るとき(接触を早める側)が得をする
      const n = state.round >= c.p.campaignRound ? c.ships.length : engaged(c).length;
      return n >= 2 ? n * 7 : 0;
    }
    case "calm": {
      const n = state.round >= c.p.campaignRound ? c.ships.length : engaged(c).length;
      return n >= 2 ? n * 4 : 0;
    }
    case "fog":
      // 敵の射程を縮める(届きうる敵艦 1 隻あたり)
      return threats(c).length * 6;
    case "storm":
      return threats(c).length * 7;
    case "iron_shortage":
      // 相手の建造を遅らせる。相手の鉄の買い方は測れないので、序盤を過ぎた頃に相手の数で見積もる
      return state.round >= 3 ? c.enemies.length * 18 : 0;
    case "powder_boom": {
      const want = Math.min(c.p.powderMax, c.ships.reduce((s, x) => s + effectiveStats(state, x).powder, 0) * c.p.powderPerShot + c.p.powderBase);
      const gainNow = 5 * marketPrice(state, "powder", c.pid);
      return gainNow + Math.max(0, want - c.me.resources.powder - 5) * (marketPrice(state, "powder", c.pid) - 1);
    }
    case "ceasefire": {
      // 母港が攻められそうなとき(自分は相手の母港を撃てる)
      const hq = c.me.hq;
      const threat = Object.values(state.ships).filter((s) => s.owner !== c.pid && distance(c.state.map, s.pos, hq.pos) <= 8).length;
      if (threat === 0 || hq.hp > 70) return 0;
      return 40 + 2 * (100 - hq.hp);
    }
    default:
      return 0;
  }
}

// ------------------------------------------------------------------ 売却

/**
 * 手札に残しておく価値(大まかな目安。0 = AI が出す場面の無い札で、すぐ売る)。
 * 次の手番の始めに引く札が上限で捨てられないよう、手番の終わりに手札を上限 − 1 枚まで減らす。
 */
function keepValue(c: CardCtx, def: CardDef): number {
  switch (def.id) {
    case "emergency_repair": case "smoke": return 30;
    case "salvo": case "armor_piercing": return 20;
    case "boost": case "mine_laying": return 15;
    case "supply_convoy": return 12;
    case "ceasefire": return 10;
    case "golden_tide": return 8;
    case "special_tax": return c.state.round <= 8 ? 8 : 2;
    case "big_guns": return c.ships.some((s) => getShipClass(s.classId)!.atk >= 14) ? 8 : 2;
    case "torpedo_warfare": case "tidal_current": case "storm": return 6;
    case "fog": case "calm": case "powder_boom": return 5;
    case "iron_shortage": return 4;
    default: return 0;
  }
}

/** 手番の終わりに売る札(無ければ null)。カードを使わない設定(cardMinGain が非常に大きい)なら売らない */
export function sellCard(c: CardCtx): Action | null {
  if (c.p.cardMinGain >= 1e8 || c.me.hand.length === 0) return null;
  let worst: { cardId: string; keep: number } | null = null;
  for (const cardId of c.me.hand) {
    const def = getCardDef(c.state.cards[cardId]?.defId ?? "");
    if (!def) continue;
    const keep = keepValue(c, def);
    if (!worst || keep < worst.keep) worst = { cardId, keep };
  }
  if (!worst) return null;
  if (worst.keep <= 0 || c.me.hand.length > RULES.handLimit - 1) return { type: "SellCard", player: c.pid, cardId: worst.cardId };
  return null;
}
