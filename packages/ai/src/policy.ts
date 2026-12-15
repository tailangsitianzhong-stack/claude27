/**
 * ルールベース AI(M2-1)。
 *
 * decide(state, pid) は「次の 1 手」を返す純粋関数(乱数なし・状態を書き換えない)。
 * 呼び出し側が applyAction で適用しては decide を呼び直し、EndTurn が返るまで繰り返す(playAiTurn)。
 *
 * 1 手の優先順位:
 *   1. 経済: 建造(足りない鉄は市場で買う)→ 火薬の補充 → 鉱山の強化 → ドック拡張
 *   2. 戦闘・探索: 評価がもっとも高い「攻撃(艦・母港)/ 宝箱の探索」
 *   3. 移動: まだ動いていない艦を、割り当てた目標(鉱山・宝箱・敵・敵の母港)へ寄せる
 *   4. 何もなければ手番終了
 * 評価の数字はすべて「金換算」で揃えてある(POLICY にまとめた)。
 */
import {
  type Action,
  type AttackPreview,
  type Coord,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Ship,
  type Unit,
  RULES,
  applyAction,
  attackableTargets,
  effectiveStats,
  getShipClass,
  goldEquivalent,
  hqUnit,
  incomeOf,
  listBuildOptions,
  marketLimits,
  queries,
  reachableTiles,
  shipPower,
  shipUnit,
} from "@kantai/core";
import { distanceField, navigableNeighbors } from "./nav";

/** 調整用の数字。バランスや強さを変えるときはここだけ触る */
export const POLICY = {
  /** 建造・強化のあとに手元に残す金 */
  goldReserve: 12,
  /** 火薬の目標在庫 = 艦の火薬消費の合計 × この倍率 + base */
  powderPerShot: 2,
  powderBase: 6,
  powderMax: 60,
  /** 鉱山を強化する条件: 強化費 + この額が手元にあるとき */
  upgradeMargin: 25,
  /** ドック拡張: 拡張費 + この額が手元にあるとき */
  expandMargin: 150,
  /** 宝箱の価値(ティア別。T3 は設計図が出やすい) */
  chestValue: { 1: 18, 2: 34, 3: 60 },
  /** 鉱山の価値(種類別の基本値。レベルが高いほど上乗せ) */
  mineValue: { gold: 30, iron: 24, rich: 55 },
  /** 敵の鉱山を奪う追加価値(相手の収入を減らす) */
  enemyMineBonus: 1.35,
  /** 敵艦を追う価値 = 艦の金換算 × この割合 */
  chaseShip: 0.18,
  /** 敵の母港を目指す価値 = base + perRound × ラウンド */
  hqBase: 25,
  hqPerRound: 4,
  /** 母港を撃沈できるときの追加評価(脱落させる) */
  eliminateBonus: 1500,
  /** HP がこの割合を切った艦は母港へ戻って修理する */
  retreatHp: 0.35,
  /** 目標までの距離で価値を割り引く: value / (1 + dist / distScale) */
  distScale: 7,
  /** 攻撃の評価で、火薬 1 を金いくつとみなすか */
  powderGold: 3,
} as const;

// ------------------------------------------------------------------ 公開 API

/** 次の 1 手。手番でない・ゲーム終了のときは EndTurn を返す(適用すると core が拒否する) */
export function decide(state: GameState, pid: PlayerId): Action {
  const end: Action = { type: "EndTurn", player: pid, reason: "manual" };
  if (state.status !== "playing" || queries.currentPlayerId(state) !== pid) return end;
  const ctx = new Ctx(state, pid);
  return economy(ctx) ?? battle(ctx) ?? movement(ctx) ?? end;
}

// ------------------------------------------------------------------ 共通の道具

class Ctx {
  readonly me;
  readonly ships: Ship[];
  readonly enemies: PlayerId[];
  private fields = new Map<string, Int16Array>();
  constructor(
    readonly state: GameState,
    readonly pid: PlayerId,
  ) {
    this.me = queries.getPlayer(state, pid);
    this.ships = queries.shipsOf(state, pid).sort((a, b) => a.id.localeCompare(b.id));
    this.enemies = state.players.filter((p) => p.id !== pid && p.alive).map((p) => p.id);
  }
  field(seeds: readonly Coord[]): Int16Array {
    const k = seeds.map((s) => `${s.x},${s.y}`).join(";");
    let f = this.fields.get(k);
    if (!f) {
      f = distanceField(this.state, seeds);
      this.fields.set(k, f);
    }
    return f;
  }
  at(f: Int16Array, c: Coord): number {
    return f[c.y * this.state.map.size + c.x]!;
  }
}

const shipValue = (s: Ship): number => {
  const def = getShipClass(s.classId)!;
  return goldEquivalent(def.cost);
};

// ------------------------------------------------------------------ 1. 経済

function economy(c: Ctx): Action | null {
  const { state, pid, me } = c;
  const res = me.resources;
  const build = pickBuild(c);
  if (build) {
    if (build.buyIron > 0) return { type: "Buy", player: pid, item: "iron", qty: build.buyIron };
    return { type: "Build", player: pid, classId: build.classId };
  }

  // 火薬の補充(建造のあとに残った金で)
  const want = Math.min(
    POLICY.powderMax,
    c.ships.reduce((s, x) => s + effectiveStats(state, x).powder, 0) * POLICY.powderPerShot + POLICY.powderBase,
  );
  if (res.powder < want) {
    const afford = marketLimits(state, pid).powderBuy;
    const qty = Math.min(want - res.powder, afford);
    if (qty > 0) return { type: "Buy", player: pid, item: "powder", qty };
  }

  // 鉱山の強化(費用の安い順 = 金鉱山の低レベルから)
  const upgradable = Object.values(state.mines)
    .filter((m) => m.owner === pid && m.kind !== "rich" && m.level < 3)
    .sort((a, b) => a.level - b.level || (a.kind === "gold" ? -1 : 1) - (b.kind === "gold" ? -1 : 1) || a.id.localeCompare(b.id));
  for (const m of upgradable) {
    const cost = RULES.mineUpgradeCost[m.level + 1] ?? Infinity;
    if (res.gold >= cost + POLICY.upgradeMargin) return { type: "UpgradeMine", player: pid, mineId: m.id };
  }

  // ドック拡張(金が余っているときだけ)
  if (me.dock.slots < RULES.dock.maxSlots && res.gold >= RULES.dock.expandCost + POLICY.expandMargin && queries.fleetCount(state, pid) < RULES.fleetCap - 1) {
    return { type: "ExpandDock", player: pid };
  }
  return null;
}

/** 今作るべき艦。足りない鉄は市場で買う前提で、買える中で戦力が最大のもの */
function pickBuild(c: Ctx): { classId: string; buyIron: number } | null {
  const { state, pid, me } = c;
  if (me.dock.queue.length >= me.dock.slots || queries.fleetCount(state, pid) >= RULES.fleetCap) return null;
  const ironPrice = 3;
  let best: { classId: string; buyIron: number; score: number } | null = null;
  for (const o of listBuildOptions(state, pid)) {
    if (o.blockedBy === "other") continue;
    const buyIron = Math.max(0, o.cost.iron - me.resources.iron);
    const gold = o.cost.gold + buyIron * ironPrice;
    if (gold > me.resources.gold - POLICY.goldReserve) continue;
    // 序盤は安い艦で数を揃えたいので、戦力 ÷ 費用の効率も見る。大きい艦ほどわずかに有利にして、金が貯まれば大型艦を選ぶ
    const p = shipPower(o.def);
    const score = p.power * (1 + p.efficiency / 200);
    if (!best || score > best.score) best = { classId: o.classId, buyIron, score };
  }
  return best;
}

// ------------------------------------------------------------------ 2. 戦闘・探索

interface Option {
  action: Action;
  score: number;
}

function battle(c: Ctx): Action | null {
  const { state, pid } = c;
  const options: Option[] = [];

  for (const ship of c.ships) {
    if (ship.acted) continue;
    for (const t of attackableTargets(state, shipUnit(ship))) {
      const score = attackScore(c, t.target, t.preview, ship);
      if (score > 0) {
        options.push({
          score,
          action: { type: "Attack", player: pid, shipId: ship.id, targetId: t.target.kind === "ship" ? t.target.ship.id : { hq: t.target.owner } },
        });
      }
    }
    if (!ship.traitState.explored) {
      for (const ch of Object.values(state.chests)) {
        if (!ch.opened && Math.abs(ch.pos.x - ship.pos.x) + Math.abs(ch.pos.y - ship.pos.y) === 1) {
          // 哨戒艇の「身軽」は探索しても撃てるので、探索を先にする
          const nimble = getShipClass(ship.classId)!.traits.includes("nimble");
          options.push({ score: POLICY.chestValue[ch.tier] + (nimble ? 1000 : 0), action: { type: "Explore", player: pid, shipId: ship.id, chestId: ch.id } });
        }
      }
    }
  }
  if (!c.me.hq.firedThisTurn) {
    for (const t of attackableTargets(state, hqUnit(pid))) {
      if (t.target.kind !== "ship") continue;
      const score = attackScore(c, t.target, t.preview, null);
      if (score > 0) options.push({ score: score + 500, action: { type: "HQFire", player: pid, targetId: t.target.ship.id } }); // 母港砲は元手ゼロ(撃てるなら撃つ)
    }
  }
  if (options.length === 0) return null;
  options.sort((a, b) => b.score - a.score);
  return options[0]!.action;
}

/** 攻撃の評価(金換算)。撃沈・母港の撃破を大きく評価し、火薬の費用を引く */
function attackScore(c: Ctx, target: Unit, pv: AttackPreview, attacker: Ship | null): number {
  const cost = pv.powderCost * POLICY.powderGold;
  if (target.kind === "hq") {
    const hp = c.state.players[target.owner]!.hq.hp;
    if (pv.lethal) return POLICY.eliminateBonus;
    return Math.min(pv.damage, hp) * 1.4 - cost + 8;
  }
  const hp = target.ship.hp;
  const dealt = Math.min(pv.damage, hp);
  let score = (dealt / hp) * shipValue(target.ship) - cost;
  if (pv.lethal) score += shipValue(target.ship) * 0.5 + 10;
  // 反撃はないので、撃てるなら撃つ価値がある。ただし 1 ダメージ程度で火薬を使うのは割に合わない
  void attacker;
  return score;
}

// ------------------------------------------------------------------ 3. 移動

interface Goal {
  id: string;
  /** 艦がこの距離以内に入れば到着(攻撃目標は射程、鉱山・宝箱の探索は 0) */
  seeds: Coord[];
  value: number;
  /** 敵を狙う目標か(射程で到着とみなす) */
  hostile: boolean;
  /** 艦の種別ごとの向き不向き */
  kind: "mine" | "chest" | "ship" | "hq" | "home";
}

function movement(c: Ctx): Action | null {
  const { state, pid } = c;
  const assignment = assignGoals(c);
  for (const ship of c.ships) {
    if (ship.moveUsed > 0) continue;
    if (isHolding(c, ship)) continue;
    const goal = assignment.get(ship.id);
    if (!goal) continue;
    const field = c.field(goal.seeds);
    const here = c.at(field, ship.pos);
    const reach = reachableTiles(state, ship.id);
    if (reach.length === 0) continue;
    const rng = effectiveStats(state, ship).rng;
    let best: { r: (typeof reach)[number]; d: number } | null = null;
    for (const r of reach) {
      let d = c.at(field, r.pos);
      if (d < 0) continue;
      if (goal.hostile) d = Math.max(0, d - rng); // 射程内に入れば十分
      if (!best || d < best.d || (d === best.d && r.cost < best.r.cost)) best = { r, d };
    }
    if (!best) continue;
    const hereD = goal.hostile ? Math.max(0, here - rng) : here;
    if (here < 0 || best.d >= hereD) continue; // 近づけないなら動かない
    return { type: "MoveShip", player: pid, shipId: ship.id, path: best.r.path };
  }
  return null;
}

/** 敵の鉱山(自分のものでない鉱山)の上で占領中の艦は、動かずに耐える */
function isHolding(c: Ctx, ship: Ship): boolean {
  const mine = queries.mineAt(c.state, ship.pos);
  return !!mine && mine.owner !== c.pid;
}

/**
 * 艦ごとに目標を割り当てる(同じ目標に全員が殺到しない)。
 * 艦を ID 順に見て、価値 ÷ 距離がもっとも高い、まだ取られていない目標を選ぶ。決定的。
 */
function assignGoals(c: Ctx): Map<string, Goal> {
  const { state } = c;
  const goals = collectGoals(c);
  const taken = new Set<string>();
  const out = new Map<string, Goal>();
  for (const ship of c.ships) {
    const def = getShipClass(ship.classId)!;
    // 傷ついた艦は母港へ戻って修理する
    if (ship.hp < def.hp * POLICY.retreatHp) {
      const hq = c.me.hq.pos;
      out.set(ship.id, { id: "home", seeds: navigableNeighbors(state, hq), value: 1e6, hostile: false, kind: "home" });
      continue;
    }
    const role = roleOf(def.model.hull);
    let best: { g: Goal; s: number } | null = null;
    // まず直線距離で候補を絞り(上位 8)、実際の航行距離で選び直す
    const cand = goals
      .filter((g) => !taken.has(g.id) || g.kind === "ship" || g.kind === "hq")
      .map((g) => {
        const m = Math.min(...g.seeds.map((s) => Math.abs(s.x - ship.pos.x) + Math.abs(s.y - ship.pos.y)));
        return { g, rough: (g.value * role[g.kind]) / (1 + m / POLICY.distScale) };
      })
      .sort((a, b) => b.rough - a.rough || a.g.id.localeCompare(b.g.id))
      .slice(0, 8);
    for (const { g } of cand) {
      const d = c.at(c.field(g.seeds), ship.pos);
      if (d < 0) continue; // 島に囲まれるなどで到達できない
      const eff = g.hostile ? Math.max(0, d - def.rng) : d;
      const s = (g.value * role[g.kind]) / (1 + eff / POLICY.distScale);
      if (!best || s > best.s || (s === best.s && g.id < best.g.id)) best = { g, s };
    }
    if (best) {
      out.set(ship.id, best.g);
      if (best.g.kind === "mine" || best.g.kind === "chest") taken.add(best.g.id);
    }
  }
  return out;
}

/** 艦種ごとの向き不向き(1 = 標準)。小型艦は鉱山・宝箱、大型艦は敵と母港 */
function roleOf(hull: string): Record<Goal["kind"], number> {
  switch (hull) {
    case "patrol":
      return { mine: 1.5, chest: 1.6, ship: 0.4, hq: 0.2, home: 1 };
    case "destroyer":
      return { mine: 1.3, chest: 1.3, ship: 0.8, hq: 0.5, home: 1 };
    case "cruiser":
      return { mine: 1, chest: 1, ship: 1, hq: 0.9, home: 1 };
    default:
      return { mine: 0.7, chest: 0.8, ship: 1.2, hq: 1.4, home: 1 };
  }
}

function collectGoals(c: Ctx): Goal[] {
  const { state, pid } = c;
  const goals: Goal[] = [];
  for (const m of Object.values(state.mines)) {
    if (m.owner === pid) continue;
    const enemy = m.owner !== null;
    goals.push({
      id: `m:${m.id}`,
      seeds: [m.pos],
      value: POLICY.mineValue[m.kind] * (1 + 0.2 * (m.level - 1)) * (enemy ? POLICY.enemyMineBonus : 1),
      hostile: false,
      kind: "mine",
    });
  }
  for (const ch of Object.values(state.chests)) {
    if (ch.opened) continue;
    const seeds = navigableNeighbors(state, ch.pos);
    if (seeds.length > 0) goals.push({ id: `c:${ch.id}`, seeds, value: POLICY.chestValue[ch.tier], hostile: false, kind: "chest" });
  }
  for (const s of Object.values(state.ships)) {
    if (s.owner === pid || !c.enemies.includes(s.owner)) continue;
    goals.push({ id: `s:${s.id}`, seeds: [s.pos], value: shipValue(s) * POLICY.chaseShip, hostile: true, kind: "ship" });
  }
  for (const e of c.enemies) {
    const hq = state.players[e]!.hq.pos;
    goals.push({
      id: `h:${e}`,
      seeds: navigableNeighbors(state, hq),
      value: POLICY.hqBase + POLICY.hqPerRound * state.round + (state.players[e]!.hq.hp < 60 ? 60 : 0),
      hostile: true,
      kind: "hq",
    });
  }
  return goals;
}

/** 自分の収入の見込み(デバッグ・テスト用) */
export const incomeEstimate = (state: GameState, pid: PlayerId) => incomeOf(state, pid);

/**
 * 1 手番ぶんを最後まで打つ。applyAction で適用した状態・イベント・打った手を返す。
 * 失敗した手(AI の不具合)があれば手番終了にして続行する。maxActions で無限ループを防ぐ。
 */
export function playAiTurn(
  state: GameState,
  pid: PlayerId,
  maxActions = 60,
): { state: GameState; actions: Action[]; events: GameEvent[] } {
  const actions: Action[] = [];
  const events: GameEvent[] = [];
  let cur = state;
  for (let i = 0; i < maxActions && cur.status === "playing" && queries.currentPlayerId(cur) === pid; i++) {
    let action = decide(cur, pid);
    let res = applyAction(cur, action);
    if (!res.ok) {
      action = { type: "EndTurn", player: pid, reason: "manual" };
      res = applyAction(cur, action);
      if (!res.ok) break;
    }
    actions.push(action);
    events.push(...res.events);
    cur = res.state;
    if (action.type === "EndTurn") break;
  }
  return { state: cur, actions, events };
}
