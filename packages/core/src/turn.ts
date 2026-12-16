/**
 * 手番の進行(design.md §7.1)。開始フェーズ・終了フェーズの自動処理と、手番・ラウンドの送り。
 * すべて draft(applyAction 内の複製)を直接書き換える。
 */
import { type Ctx, newId } from "./context";
import { RULES } from "./data/rules";
import { EXPLORED_FLAG } from "./handlers/explore";
import { getShipClass } from "./data/ships";
import { TS } from "./data/traits";
import { sameCoord } from "./geometry";
import { consumeUses, expireByDuration } from "./effects/lifecycle";
import { tickCommander } from "./commander";
import { clearReveals } from "./fog";
import { AMBUSH_STOP_FLAG, TRAP_STOP_FLAG } from "./movement";
import { shuffle } from "./rng";
import { playerSources } from "./traits/sources";
import {
  alivePlayers,
  currentPlayerId,
  findLaunchTile,
  getPlayer,
  isAdjacentToHq,
  mineAt,
  score,
  shipsOf,
} from "./queries";
import type { GameState, PlayerId, Resources, Ship, ShipClassId } from "./types";

// ---------------------------------------------------------------- 艦の生成

/** 艦を生成して配置する(出撃・初期配置で共通)。位置が無ければ null */
export function spawnShip(
  state: GameState,
  ctx: Ctx,
  owner: PlayerId,
  classId: ShipClassId,
): Ship | null {
  const def = getShipClass(classId);
  if (!def) throw new Error(`unknown ship class ${classId}`);
  const p = getPlayer(state, owner);
  const pos = findLaunchTile(state, p.hq.pos, p.quadrant);
  if (!pos) return null;
  const ship: Ship = {
    id: newId(state, "s"),
    owner,
    classId,
    pos,
    hp: def.hp,
    moveUsed: 0,
    acted: false,
    traitState: {},
  };
  state.ships[ship.id] = ship;
  ctx.emit({ type: "ShipLaunched", player: owner, shipId: ship.id, classId, pos });
  return ship;
}

// ---------------------------------------------------------------- 開始フェーズ

export function startTurn(state: GameState, ctx: Ctx): void {
  const pid = currentPlayerId(state);
  const player = getPlayer(state, pid);
  ctx.emit({ type: "TurnStarted", player: pid, round: state.round, turn: state.turn });
  expireByDuration(state, ctx, pid, "untilOwnerTurnStart");

  resolveCaptures(state, ctx, pid);
  receiveIncome(state, ctx, pid);
  progressBuilds(state, ctx, pid);
  repairShips(state, ctx, pid);
  drawCard(state, ctx, pid);

  // 持続効果・クールダウン
  if (state.field && state.field.owner === pid) {
    state.field.remainingOwnerTurns -= 1;
    if (state.field.remainingOwnerTurns <= 0) {
      state.field = null;
      ctx.emit({ type: "FieldChanged", defId: null, owner: null });
    }
  }
  tickCommander(state, ctx, pid);

  // 手番ごとのリセット
  for (const s of shipsOf(state, pid)) {
    s.moveUsed = 0;
    s.acted = false;
    delete s.traitState[EXPLORED_FLAG];
    delete s.traitState[TRAP_STOP_FLAG];
    delete s.traitState[AMBUSH_STOP_FLAG];
    clearReveals(s);
    delete s.traitState[TS.attacksThisTurn];
  }
  player.hq.firedThisTurn = false;
}

/** §7.4: 前の手番の終了時に始めた占領を確定する */
function resolveCaptures(state: GameState, ctx: Ctx, pid: PlayerId): void {
  for (const mine of Object.values(state.mines)) {
    if (!mine.capture || mine.capture.by !== pid) continue;
    const ship = state.ships[mine.capture.shipId];
    mine.capture = null;
    if (!ship || ship.owner !== pid || !sameCoord(ship.pos, mine.pos)) continue;
    const previousOwner = mine.owner;
    mine.owner = pid;
    ctx.emit({ type: "MineCaptured", mineId: mine.id, player: pid, previousOwner });
  }
}

/**
 * 次の開始フェーズで受け取る収入。
 * 母港 + 鉱山(フィールドの黄金の潮などの mineIncome を鉱山ごとに足す)→ 劣勢補正 → 収入倍率(臨時徴税)
 */
export function incomeOf(state: GameState, pid: PlayerId): Resources {
  const sources = playerSources(state, pid);
  const income: Resources = { gold: RULES.hq.goldIncome, iron: 0, powder: 0 };
  for (const mine of Object.values(state.mines)) {
    if (mine.owner !== pid) continue;
    const table = RULES.mineIncome[mine.kind];
    const row: Partial<Resources> = table[Math.min(mine.level, table.length) - 1] ?? {};
    const m: Resources = { gold: row.gold ?? 0, iron: row.iron ?? 0, powder: row.powder ?? 0 };
    for (const s of sources) s.mineIncome?.(mine, m);
    income.gold += m.gold;
    income.iron += m.iron;
    income.powder += m.powder;
  }
  let rate = isUnderdog(state, pid) ? 1 + RULES.underdog.incomeRate : 1;
  for (const s of sources) rate *= s.incomeRate ?? 1;
  if (rate !== 1) {
    income.gold = Math.floor(income.gold * rate + 1e-9);
    income.iron = Math.floor(income.iron * rate + 1e-9);
    income.powder = Math.floor(income.powder * rate + 1e-9);
  }
  return income;
}

/** 劣勢補正の対象か。生存者全員が同点なら誰も対象にしない */
export function isUnderdog(state: GameState, pid: PlayerId): boolean {
  const alive = alivePlayers(state);
  if (alive.length < RULES.underdog.minAlive) return false;
  const scores = alive.map((id) => score(state, id));
  const min = Math.min(...scores);
  if (scores.every((s) => s === min)) return false;
  return score(state, pid) === min;
}

function receiveIncome(state: GameState, ctx: Ctx, pid: PlayerId): void {
  const income = incomeOf(state, pid);
  const r = getPlayer(state, pid).resources;
  r.gold += income.gold;
  r.iron += income.iron;
  r.powder += income.powder;
  ctx.emit({ type: "IncomeReceived", player: pid, amount: income });
  consumeUses(state, ctx, "income", (e) => "player" in e.scope && e.scope.player === pid);
}

function progressBuilds(state: GameState, ctx: Ctx, pid: PlayerId): void {
  const dock = getPlayer(state, pid).dock;
  const remainingQueue = [];
  for (const order of dock.queue) {
    order.remaining = Math.max(0, order.remaining - 1);
    if (order.remaining === 0 && spawnShip(state, ctx, pid, order.classId)) continue;
    remainingQueue.push(order); // 未完成、または出撃位置なし(次の手番に再試行)
  }
  dock.queue = remainingQueue;
}

/** §6.6: 母港に隣接する自艦を自動修理 */
function repairShips(state: GameState, ctx: Ctx, pid: PlayerId): void {
  const res = getPlayer(state, pid).resources;
  const { rate, hpPerIron } = RULES.repair;
  for (const ship of shipsOf(state, pid)) {
    const def = getShipClass(ship.classId);
    if (!def || ship.hp >= def.hp || !isAdjacentToHq(state, ship)) continue;
    const want = Math.min(def.hp - ship.hp, Math.ceil(def.hp * rate));
    const heal = Math.min(want, res.iron * hpPerIron);
    if (heal <= 0) continue;
    const ironSpent = Math.ceil(heal / hpPerIron);
    res.iron -= ironSpent;
    ship.hp += heal;
    ctx.emit({ type: "ShipRepaired", shipId: ship.id, amount: heal, ironSpent });
  }
}

/** 山札から 1 枚引く。山札が尽きていたら捨て札を混ぜて山札にする。手札が上限なら引いたカードは捨て札へ */
export function drawCard(state: GameState, ctx: Ctx, pid: PlayerId): void {
  if (state.deck.length === 0 && state.discard.length > 0) {
    state.deck = shuffle(state, state.discard);
    state.discard = [];
    ctx.emit({ type: "DeckReshuffled", size: state.deck.length });
  }
  const cardId = state.deck.shift();
  if (cardId === undefined) return; // 全員が手札に抱えていて山札も捨て札も空
  const hand = getPlayer(state, pid).hand;
  if (hand.length >= RULES.handLimit) {
    state.discard.push(cardId);
    return;
  }
  hand.push(cardId);
  ctx.emit({ type: "CardDrawn", player: pid });
}

// ---------------------------------------------------------------- 終了フェーズと手番送り

export function endTurn(state: GameState, ctx: Ctx, reason: "manual" | "timeout"): void {
  const pid = currentPlayerId(state);
  const player = getPlayer(state, pid);
  player.consecutiveTimeouts = reason === "timeout" ? player.consecutiveTimeouts + 1 : 0;

  // §7.4: 鉱山上の自艦は占領中になる
  for (const ship of shipsOf(state, pid)) {
    const mine = mineAt(state, ship.pos);
    if (!mine || mine.owner === pid) continue;
    mine.capture = { by: pid, shipId: ship.id };
    ctx.emit({ type: "CaptureStarted", mineId: mine.id, player: pid, shipId: ship.id });
  }
  expireByDuration(state, ctx, pid, "thisTurn");
  ctx.emit({ type: "TurnEnded", player: pid, reason });

  advanceTurn(state, ctx);
}

/** 次の生存プレイヤーへ手番を送る。一巡したらラウンドを進め、上限なら判定勝利 */
function advanceTurn(state: GameState, ctx: Ctx): void {
  const n = state.turnOrder.length;
  let index = state.turnIndex;
  for (let step = 0; step < n; step++) {
    index += 1;
    if (index >= n) {
      index = 0;
      bumpRound(state, ctx);
      if (state.status === "finished") return;
    }
    const pid = state.turnOrder[index];
    if (pid !== undefined && getPlayer(state, pid).alive) {
      state.turnIndex = index;
      state.turn += 1;
      startTurn(state, ctx);
      return;
    }
  }
  throw new Error("advanceTurn: no alive player");
}

function bumpRound(state: GameState, ctx: Ctx): void {
  if (state.round >= state.config.roundLimit) {
    finishByScore(state, ctx);
    return;
  }
  state.round += 1;
  ctx.emit({ type: "RoundStarted", round: state.round });
}

/**
 * 判定勝利。同点は手番順が後ろのプレイヤーを勝ちとする(先手有利の補正と同じ考え方)。
 */
export function finishByScore(state: GameState, ctx: Ctx): void {
  let best: PlayerId | null = null;
  let bestScore = -Infinity;
  for (const pid of state.turnOrder) {
    if (!getPlayer(state, pid).alive) continue;
    const s = score(state, pid);
    if (s >= bestScore) {
      best = pid;
      bestScore = s;
    }
  }
  finishGame(state, ctx, best, "roundLimit");
}

export function finishGame(
  state: GameState,
  ctx: Ctx,
  winner: PlayerId | null,
  reason: "elimination" | "roundLimit",
): void {
  state.status = "finished";
  state.winner = winner;
  ctx.emit({ type: "GameOver", winner, reason });
}
