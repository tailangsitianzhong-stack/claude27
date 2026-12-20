/**
 * ルールベース AI(M2-1)。
 *
 * decide(state, pid) は「次の 1 手」を返す純粋関数(乱数なし・状態を書き換えない)。
 * 呼び出し側が applyAction で適用しては decide を呼び直し、EndTurn が返るまで繰り返す(playAiTurn)。
 *
 * 1 手の優先順位:
 *   1. 経済: 建造(足りない鉄は市場で買う)→ 火薬の補充 → 鉱山の強化 → ドック拡張
 *   2. 戦闘・探索: 評価がもっとも高い「攻撃(艦・母港)/ 宝箱の探索」
 *   2'. 改装: 母港の隣にいて行動していない艦に、建造・補充の残りの金で(足りない鉄は買う)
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
  type Mine,
  type PlayerId,
  type Ship,
  type Unit,
  type RefitId,
  RULES,
  refitCost,
  refitProblem,
  refitsFor,
  applyAction,
  withoutHiddenShips,
  attackableTargets,
  effectiveStats,
  distance,
  fromSeat,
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
  marketPrice,
} from "@kantai/core";
import { playCard, sellCard } from "./cards";
import { assignCommander, chooseCommander, commanderBeforeBattle, commanderEarly, commanderLate } from "./commander";
import { distanceField, navigableNeighbors } from "./nav";

/** 調整用の数字。バランスや強さを変えるときはここだけ触る */
const DEFAULT_POLICY = {
  /** 建造・強化のあとに手元に残す金 */
  goldReserve: 12,
  /** 火薬の目標在庫 = 艦の火薬消費の合計 × この倍率 + base */
  powderPerShot: 2,
  powderBase: 6,
  powderMax: 60,
  /** 鉱山を強化する条件: 強化費 + この額が手元にあるとき */
  upgradeMargin: 25,
  /** 鉱山の強化は「回収ラウンド数 × この倍率」が残りラウンド以下のときだけ行う */
  upgradeRoi: 1.5,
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
  /** 敵の母港への 1 ダメージの価値(攻勢の狙いの母港はさらに ×campaignHqMul) */
  hqHpValue: 1.6,
  campaignHqMul: 2,
  /** 攻勢: 大型艦がこの隻数以上、またはこのラウンド以降は、大型艦を狙いの敵母港へ集める */
  campaignShips: 3,
  campaignRound: 12,
  /** 防衛: 敵艦が母港からこの距離(マンハッタン)以内に入ったら、近くの艦で迎え撃つ */
  defendRadius: 10,
  /** 防衛に向かう艦: 脅威までの距離が「移動力 × この倍率」以内の艦 */
  defendReachMul: 2,
  /** 母港までこの航行距離より遠い艦は、傷ついても修理に戻らない(往復で戦力が遊ぶため) */
  retreatMaxDist: 12,
  /** カードを出す条件: 価値 − コスト(金換算)がこれ以上 */
  cardMinGain: 6,
  /** 機雷は同時に置く数の上限。敵艦が母港からこの距離以内にいるときだけ置く */
  trapMax: 3,
  trapEnemyRange: 14,
  /** 出さないカード(調整の実験用。自己対戦の --weak-kind ban:xxx) */
  bannedCards: [] as readonly string[],
  /** 指揮官: "auto" = 候補から commanderRank の順に選ぶ / "none" = 選ばない / 指揮官の ID = 候補にあればそれを選ぶ(実験用) */
  commander: "auto" as string,
  /** 選ぶ順位(先ほど強い)。自己対戦の測定で決めた(docs/m4-2-commander-ui-ai.md) */
  commanderRank: ["assault", "supply", "gunnery", "defense", "pirate", "intel"] as readonly string[],
  /** 母港に隣接した艦が、今の旗艦の価値のこの倍以上なら乗せ替える */
  flagshipSwapMul: 1.6,
  /** 改装(M15): false で使わない(比較実験用) */
  refit: true as boolean,
  /** 改装したあとにも残す金(建造・火薬の分。goldReserve に足す) */
  refitMargin: 10,
  /** 船体ごとに付けたい改装の順(先頭から、払えるもの) */
  refitPrefs: {
    patrol: ["highspeed", "engine", "gun"],
    destroyer: ["torpedo_tubes", "gun", "engine"],
    cruiser: ["gun", "longgun", "seaplane"],
    battleship: ["longgun", "type3", "gun"],
  } as Readonly<Record<string, readonly RefitId[]>>,
  /** 集中砲火・連続攻撃を使う、攻撃の評価(金換算)の下限 */
  skillMinAttack: 14,
};
export type Policy = typeof DEFAULT_POLICY;
export const POLICY: Readonly<Policy> = DEFAULT_POLICY;

// ------------------------------------------------------------------ 公開 API

/** 次の 1 手。手番でない・ゲーム終了のときは EndTurn を返す(適用すると core が拒否する) */
export function decide(state: GameState, pid: PlayerId, policy: Readonly<Policy> = POLICY): Action {
  const end: Action = { type: "EndTurn", player: pid, reason: "manual" };
  if (state.status !== "playing" || queries.currentPlayerId(state) !== pid) return end;
  // 戦場の霧: 見えない敵艦は知らないものとして考える(docs/m6-fog.md §6)
  const ctx = new Ctx(withoutHiddenShips(state, pid), pid, policy);
  // 指揮官を選ぶ・乗せる → 建造 → 指揮官の早いスキル → カード(火薬の補充より先に。補給船団などは買う代わりになる)
  // → 補充・強化 → 戦闘(直前に集中砲火・連続攻撃)→ 移動 → 指揮官の遅いスキル(鉄壁・強奪)
  // 最後に、使わない札を売る(次の手番に引く札が手札の上限で捨てられないように)
  const early = chooseCommander(ctx) ?? assignCommander(ctx) ?? economy(ctx, true) ?? commanderEarly(ctx) ?? playCard(ctx) ?? economy(ctx);
  if (early) return early;
  const top = bestBattleOption(ctx);
  const pre = commanderBeforeBattle(ctx, top?.shipId ?? null, top?.score ?? 0);
  if (pre) return pre;
  return top?.action ?? refitShip(ctx) ?? movement(ctx) ?? commanderLate(ctx) ?? sellCard(ctx) ?? end;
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
    readonly p: Readonly<Policy>,
  ) {
    this.me = queries.getPlayer(state, pid);
    this.ships = queries.shipsOf(state, pid).sort((a, b) => idNum(a.id) - idNum(b.id));
    this.enemies = state.players.filter((p) => p.id !== pid && p.alive).map((p) => p.id);
  }
  /** 別の盤面(カードを出した後など)での同じ評価用 */
  withState(state: GameState): Ctx {
    return new Ctx(state, this.pid, this.p);
  }
  attackValue(target: Unit, pv: AttackPreview, attacker: Ship | null): number {
    return Math.max(0, attackScore(this, target, pv, attacker));
  }
  private _campaign: PlayerId | null | undefined;
  /** 攻勢の狙いの敵(未発動なら null) */
  get campaign(): PlayerId | null {
    if (this._campaign === undefined) this._campaign = campaignTarget(this);
    return this._campaign;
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
  /**
   * 同点のマスを選ぶための順位。自分の象限から見た座標(象限 0 へ戻した座標)で比べる。
   * 絶対座標の順で選ぶと、回転対称な盤面でも象限によって選び方が変わり、有利不利が生まれる。
   */
  canon(p: Coord): number {
    const q = fromSeat(this.state.map, p, this.me.quadrant);
    return q.y * this.state.map.size + q.x;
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

function economy(c: Ctx, onlyBuild = false): Action | null {
  const { state, pid, me } = c;
  const res = me.resources;
  const build = pickBuild(c);
  if (build) {
    if (build.buyIron > 0) return { type: "Buy", player: pid, item: "iron", qty: build.buyIron };
    return { type: "Build", player: pid, classId: build.classId };
  }
  if (onlyBuild) return null;

  // 火薬の補充(建造のあとに残った金で)
  const want = Math.min(
    c.p.powderMax,
    c.ships.reduce((s, x) => s + effectiveStats(state, x).powder, 0) * c.p.powderPerShot + c.p.powderBase,
  );
  if (res.powder < want) {
    const afford = marketLimits(state, pid).powderBuy;
    const qty = Math.min(want - res.powder, afford);
    if (qty > 0) return { type: "Buy", player: pid, item: "powder", qty };
  }

  // 鉱山の強化: 元が取れる(残りラウンドで回収できる)ものを、回収の早い順に
  const left = state.config.roundLimit - state.round;
  const upgrades = Object.values(state.mines)
    .filter((m) => m.owner === pid && m.kind !== "rich" && m.level < 3)
    .map((m) => {
      const cost = RULES.mineUpgradeCost[m.level + 1] ?? Infinity;
      const gain = incomeGoldEq(m.kind, m.level + 1) - incomeGoldEq(m.kind, m.level);
      return { m, cost, payback: gain > 0 ? cost / gain : Infinity };
    })
    .filter((u) => u.payback * c.p.upgradeRoi <= left)
    .sort((a, b) => a.payback - b.payback || c.canon(a.m.pos) - c.canon(b.m.pos));
  for (const u of upgrades) {
    if (res.gold >= u.cost + c.p.upgradeMargin) return { type: "UpgradeMine", player: pid, mineId: u.m.id };
  }

  // ドック拡張(金が余っているときだけ)
  if (me.dock.slots < RULES.dock.maxSlots && res.gold >= RULES.dock.expandCost + c.p.expandMargin && queries.fleetCount(state, pid) < RULES.fleetCap - 1) {
    return { type: "ExpandDock", player: pid };
  }
  return null;
}

/**
 * 改装(M15、docs/m15-medals-refit.md §3)。建造・火薬の補充を先に済ませ、残った金で付ける。
 * 艦は母港の隣で行動していないこと。船体ごとの好みの順に、払えるもの。足りない鉄は市場で買う。
 */
function refitShip(c: Ctx): Action | null {
  if (!c.p.refit) return null;
  const { state, pid, me } = c;
  const ironPrice = marketPrice(state, "iron", pid);
  const budget = me.resources.gold - c.p.goldReserve - c.p.refitMargin;
  // 高い艦から(同じ改装でも大きい艦ほど効く)
  const ships = c.ships.filter((s) => refitProblem(state, pid, s) === null).sort((a, b) => shipValue(b) - shipValue(a) || idNum(a.id) - idNum(b.id));
  for (const ship of ships) {
    const hull = getShipClass(ship.classId)!.model.hull;
    const offered = new Set(refitsFor(ship.classId).map((d) => d.id));
    for (const id of c.p.refitPrefs[hull] ?? []) {
      if (!offered.has(id)) continue; // 船体専用・雷撃の無い艦
      const cost = refitCost(ship.classId, id);
      const buyIron = Math.max(0, cost.iron - me.resources.iron);
      if (cost.gold + buyIron * ironPrice > budget) continue;
      if (buyIron > 0) {
        if (marketLimits(state, pid).ironBuy < buyIron) continue;
        return { type: "Buy", player: pid, item: "iron", qty: buyIron };
      }
      if (refitProblem(state, pid, ship, id) === null) return { type: "RefitShip", player: pid, shipId: ship.id, refitId: id };
    }
  }
  return null;
}

/** "s12" → 12(ID の生成順。文字列で比べると s10 < s9 になる) */
const idNum = (id: string) => Number(id.replace(/\D/g, "")) || 0;

/** 鉱山 1 つの収入(金換算)。level は 1 始まり */
function incomeGoldEq(kind: keyof typeof RULES.mineIncome, level: number): number {
  const r = RULES.mineIncome[kind][level - 1] as { gold?: number; iron?: number } | undefined;
  return r ? goldEquivalent({ gold: r.gold ?? 0, iron: r.iron ?? 0 }) : 0;
}

/** 今作るべき艦。足りない鉄は市場で買う前提で、買える中で戦力が最大のもの */
function pickBuild(c: Ctx): { classId: string; buyIron: number } | null {
  const { state, pid, me } = c;
  if (me.dock.queue.length >= me.dock.slots || queries.fleetCount(state, pid) >= RULES.fleetCap) return null;
  const ironPrice = marketPrice(state, "iron", pid); // フィールド(鉄不足)で変わる
  let best: { classId: string; buyIron: number; score: number } | null = null;
  for (const o of listBuildOptions(state, pid)) {
    if (o.blockedBy === "other") continue;
    const buyIron = Math.max(0, o.cost.iron - me.resources.iron);
    const gold = o.cost.gold + buyIron * ironPrice;
    if (gold > me.resources.gold - c.p.goldReserve) continue;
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
  /** 同点のときの順(目標の位置。Ctx.canon) */
  key: number;
  /** 撃つ・探索する艦(母港砲なら無し) */
  shipId?: string;
}

/** いま最良の攻撃・探索(無ければ null)。母港砲も含む */
function bestBattleOption(c: Ctx): Option | null {
  const { state, pid } = c;
  const options: Option[] = [];

  for (const ship of c.ships) {
    if (ship.acted) continue;
    for (const t of attackableTargets(state, shipUnit(ship))) {
      const score = attackScore(c, t.target, t.preview, ship);
      if (score > 0) {
        options.push({
          score,
          shipId: ship.id,
          key: c.canon(t.target.kind === "ship" ? t.target.ship.pos : c.state.players[t.target.owner]!.hq.pos),
          action: { type: "Attack", player: pid, shipId: ship.id, targetId: t.target.kind === "ship" ? t.target.ship.id : { hq: t.target.owner } },
        });
      }
    }
    // 隣の鉱山を占領する(次の自分の手番の始めに、この艦が隣に残っていれば自分のものになる)
    for (const m of queries.capturableMines(state, ship)) {
      options.push({ score: mineGoalValue(c, m), shipId: ship.id, key: c.canon(m.pos), action: { type: "CaptureMine", player: pid, shipId: ship.id, mineId: m.id } });
    }
    if (!ship.traitState.explored) {
      for (const ch of Object.values(state.chests)) {
        if (!ch.opened && distance(state.map, ch.pos, ship.pos) === 1) {
          // 哨戒艇の「身軽」は探索しても撃てるので、探索を先にする
          const nimble = getShipClass(ship.classId)!.traits.includes("nimble");
          options.push({ score: c.p.chestValue[ch.tier] + (nimble ? 1000 : 0), key: c.canon(ch.pos), action: { type: "Explore", player: pid, shipId: ship.id, chestId: ch.id } });
        }
      }
    }
  }
  if (!c.me.hq.firedThisTurn) {
    for (const t of attackableTargets(state, hqUnit(pid))) {
      if (t.target.kind !== "ship") continue;
      const score = attackScore(c, t.target, t.preview, null);
      if (score > 0) options.push({ score: score + 500, key: c.canon(t.target.ship.pos), action: { type: "HQFire", player: pid, targetId: t.target.ship.id } }); // 母港砲は元手ゼロ(撃てるなら撃つ)
    }
  }
  if (options.length === 0) return null;
  options.sort((a, b) => b.score - a.score || a.key - b.key);
  return options[0]!;
}

/** 攻撃の評価(金換算)。撃沈・母港の撃破を大きく評価し、火薬の費用を引く */
function attackScore(c: Ctx, target: Unit, pv: AttackPreview, attacker: Ship | null): number {
  const cost = pv.powderCost * c.p.powderGold;
  if (target.kind === "hq") {
    const hp = c.state.players[target.owner]!.hq.hp;
    if (pv.lethal) return c.p.eliminateBonus;
    const mul = target.owner === c.campaign ? c.p.campaignHqMul : 1;
    return Math.min(pv.damage, hp) * c.p.hqHpValue * mul - cost + 8;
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

/** 敵を狙う目標へ「射程内に入った」とみなす距離。母港は隣のマスを起点に測るので 1 短い */
const standoff = (g: Goal, rng: number) => (g.kind === "hq" ? rng - 1 : rng);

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
      if (goal.hostile) d = Math.max(0, d - standoff(goal, rng)); // 射程内に入れば十分
      if (!best || d < best.d || (d === best.d && (r.cost < best.r.cost || (r.cost === best.r.cost && c.canon(r.pos) < c.canon(best.r.pos))))) best = { r, d };
    }
    if (!best) continue;
    const hereD = goal.hostile ? Math.max(0, here - standoff(goal, rng)) : here;
    if (here < 0 || best.d >= hereD) continue; // 近づけないなら動かない
    return { type: "MoveShip", player: pid, shipId: ship.id, path: best.r.path };
  }
  return null;
}

/** 鉱山を占領中の艦は、次の手番の始めに確定するまで隣から動かない */
function isHolding(c: Ctx, ship: Ship): boolean {
  return Object.values(c.state.mines).some((m) => m.capture?.shipId === ship.id && m.capture.by === c.pid);
}

/** 鉱山の価値(金換算)。種類の基本値にレベルを上乗せし、敵の鉱山は奪う分を上乗せ */
function mineGoalValue(c: Ctx, m: Mine): number {
  return c.p.mineValue[m.kind] * (1 + 0.2 * (m.level - 1)) * (m.owner !== null ? c.p.enemyMineBonus : 1);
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
  const home = c.me.hq.pos;
  const threats = Object.values(state.ships).filter(
    (s) => s.owner !== c.pid && c.enemies.includes(s.owner) && distance(state.map, s.pos, home) <= c.p.defendRadius,
  );
  for (const ship of c.ships) {
    const def = getShipClass(ship.classId)!;
    // 傷ついた艦は母港へ戻って修理する(遠すぎるときは戻らずに戦い続ける)
    if (ship.hp < def.hp * c.p.retreatHp) {
      const home = navigableNeighbors(state, c.me.hq.pos);
      const d = c.at(c.field(home), ship.pos);
      if (d >= 0 && d <= c.p.retreatMaxDist) {
        out.set(ship.id, { id: "home", seeds: home, value: 1e6, hostile: false, kind: "home" });
        continue;
      }
    }
    const role = roleOf(def.model.hull);
    // 防衛: 母港に迫った敵艦がいて、間に合う距離にいるなら迎え撃つ(もっとも近い脅威)
    const threat = threats
      .map((t) => ({ t, d: distance(state.map, t.pos, ship.pos) }))
      .filter((x) => x.d <= def.mov * c.p.defendReachMul)
      .sort((a, b) => a.d - b.d || c.canon(a.t.pos) - c.canon(b.t.pos))[0];
    if (threat) {
      const g = goals.find((x) => x.id === `s:${threat.t.id}`);
      if (g) {
        out.set(ship.id, g);
        continue;
      }
    }
    // 攻勢中の大型艦は、狙いの敵母港へまっすぐ向かう(途中の敵艦は戦闘の段で撃つ)
    const target = c.campaign;
    if (target !== null && role.hq >= 1.4) {
      const g = goals.find((x) => x.id === `h:${target}`);
      if (g && c.at(c.field(g.seeds), ship.pos) >= 0) {
        out.set(ship.id, g);
        continue;
      }
    }
    let best: { g: Goal; s: number } | null = null;
    // まず直線距離で候補を絞り(上位 8)、実際の航行距離で選び直す
    const cand = goals
      .filter((g) => !taken.has(g.id) || g.kind === "ship" || g.kind === "hq")
      .map((g) => {
        const m = Math.min(...g.seeds.map((s) => distance(state.map, s, ship.pos)));
        return { g, rough: (g.value * role[g.kind]) / (1 + m / c.p.distScale) };
      })
      .sort((a, b) => b.rough - a.rough || tieKey(c, a.g).localeCompare(tieKey(c, b.g)))
      .slice(0, 8);
    for (const { g } of cand) {
      const d = c.at(c.field(g.seeds), ship.pos);
      if (d < 0) continue; // 島に囲まれるなどで到達できない
      const eff = g.hostile ? Math.max(0, d - standoff(g, def.rng)) : d;
      const s = (g.value * role[g.kind]) / (1 + eff / c.p.distScale);
      if (!best || s > best.s || (s === best.s && tieKey(c, g) < tieKey(c, best.g))) best = { g, s };
    }
    if (best) {
      out.set(ship.id, best.g);
      if (best.g.kind === "mine" || best.g.kind === "chest") taken.add(best.g.id);
    }
  }
  return out;
}

/**
 * 同点の目標を選ぶ順。敵(艦・母港)は「自分から見て何番目の席か」で比べる。
 * 番号そのもので比べると、全員が番号の小さい人を狙って、盤面が対称でも有利不利が出る。
 */
function tieKey(c: Ctx, g: Goal): string {
  const n = c.state.players.length;
  if (g.kind === "hq") return `h:${(Number(g.id.slice(2)) - c.pid + n) % n}`;
  if (g.kind === "ship") {
    const owner = c.state.ships[g.id.slice(2)]?.owner ?? 0;
    return `s:${(owner - c.pid + n) % n}:${String(c.canon(g.seeds[0]!)).padStart(5, "0")}`;
  }
  return `${g.kind}:${String(c.canon(g.seeds[0]!)).padStart(5, "0")}`;
}

/** 大型艦(戦艦)か */
const isCapital = (s: Ship) => roleOf(getShipClass(s.classId)!.model.hull).hq >= 1.4;

/**
 * 攻勢の狙い。大型艦がそろう(またはラウンドが進む)と発動し、
 * 母港から近く、母港の HP が少ない敵を選ぶ。決定的。
 */
function campaignTarget(c: Ctx): PlayerId | null {
  const capitals = c.ships.filter(isCapital).length;
  if (capitals === 0 || (capitals < c.p.campaignShips && c.state.round < c.p.campaignRound)) return null;
  const fromHome = c.field(navigableNeighbors(c.state, c.me.hq.pos));
  let best: { id: PlayerId; s: number; rel: number } | null = null;
  for (const e of c.enemies) {
    const hq = c.state.players[e]!.hq;
    const ds = navigableNeighbors(c.state, hq.pos).map((n) => c.at(fromHome, n)).filter((d) => d >= 0);
    if (ds.length === 0) continue;
    const s = Math.min(...ds) * (0.5 + hq.hp / RULES.hq.hp);
    // 同点は「自分の次の番号」を優先する(番号の小さい人に攻撃が集中しないよう、席に対して対称にする)
    const rel = (e - c.pid + c.state.players.length) % c.state.players.length;
    if (!best || s < best.s - 1e-9 || (Math.abs(s - best.s) <= 1e-9 && rel < best.rel)) best = { id: e, s, rel };
  }
  return best?.id ?? null;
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
    // 自分の鉱山と、誰かが占領中の鉱山は目指さない(占領中の敵艦は、艦の目標として狙う)
    if (m.owner === pid || m.capture !== null) continue;
    // 鉱山のマスには入れないので、隣のマスへ着けば到着(そこから占領する)
    const seeds = navigableNeighbors(state, m.pos);
    if (seeds.length > 0) goals.push({ id: `m:${m.id}`, seeds, value: mineGoalValue(c, m), hostile: false, kind: "mine" });
  }
  for (const ch of Object.values(state.chests)) {
    if (ch.opened) continue;
    const seeds = navigableNeighbors(state, ch.pos);
    if (seeds.length > 0) goals.push({ id: `c:${ch.id}`, seeds, value: c.p.chestValue[ch.tier], hostile: false, kind: "chest" });
  }
  for (const s of Object.values(state.ships)) {
    if (s.owner === pid || !c.enemies.includes(s.owner)) continue;
    // 自分の鉱山を占領しようとしている艦は、沈めるか追い払えば占領を止められる
    const raiding = Object.values(state.mines).find((m) => m.owner === pid && m.capture?.shipId === s.id);
    const value = shipValue(s) * c.p.chaseShip + (raiding ? mineGoalValue(c, raiding) : 0);
    goals.push({ id: `s:${s.id}`, seeds: [s.pos], value, hostile: true, kind: "ship" });
  }
  for (const e of c.enemies) {
    const hq = state.players[e]!.hq.pos;
    goals.push({
      id: `h:${e}`,
      seeds: navigableNeighbors(state, hq),
      value: c.p.hqBase + c.p.hqPerRound * state.round + (state.players[e]!.hq.hp < 60 ? 60 : 0),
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
  opts: { maxActions?: number; policy?: Readonly<Policy> } = {},
): { state: GameState; actions: Action[]; events: GameEvent[]; errors: number } {
  const maxActions = opts.maxActions ?? 60;
  const actions: Action[] = [];
  const events: GameEvent[] = [];
  let cur = state;
  let errors = 0;
  for (let i = 0; i < maxActions && cur.status === "playing" && queries.currentPlayerId(cur) === pid; i++) {
    let action = decide(cur, pid, opts.policy);
    let res = applyAction(cur, action);
    if (!res.ok) {
      errors++;
      action = { type: "EndTurn", player: pid, reason: "manual" };
      res = applyAction(cur, action);
      if (!res.ok) break;
    }
    actions.push(action);
    events.push(...res.events);
    cur = res.state;
    if (action.type === "EndTurn") break;
  }
  return { state: cur, actions, events, errors };
}

/** 調整用: 各艦に割り当てた目標と、その目標までの航行距離(テスト・分析スクリプトから使う) */
export function explainGoals(state: GameState, pid: PlayerId, policy: Readonly<Policy> = POLICY): { shipId: string; goal: string | null; dist: number; holding: boolean; campaign: PlayerId | null }[] {
  const c = new Ctx(state, pid, policy);
  const a = assignGoals(c);
  return c.ships.map((s) => {
    const g = a.get(s.id);
    return { shipId: s.id, goal: g?.id ?? null, dist: g ? c.at(c.field(g.seeds), s.pos) : -1, holding: isHolding(c, s), campaign: c.campaign };
  });
}
