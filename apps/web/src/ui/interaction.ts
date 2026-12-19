import {
  type Action,
  type Coord,
  type GameState,
  type Mine,
  type PlayerId,
  type Ship,
  type Unit,
  attackableTargets,
  computeAttack,
  distance,
  effectiveStats,
  hqUnit,
  queries,
  reachableTiles,
  shipUnit,
} from "@kantai/core";
import type { AttackPreview, Reachable } from "@kantai/core";

/** 盤面での選択。艦・母港・(鉱山の強化用に)ただのマス */
export type Selection =
  | { kind: "ship"; shipId: string }
  | { kind: "hq" }
  | { kind: "tile"; tile: Coord }
  | null;

export const key = (c: Coord): string => `${c.x},${c.y}`;

export interface Plan {
  /** 移動先(止まれるマス)→ 経路 */
  moves: Map<string, Reachable>;
  /** 撃てる目標のマス → 目標 */
  attacks: Map<string, { target: Unit; preview: AttackPreview }>;
  /** 開けられる宝箱のマス → 宝箱 ID */
  explores: Map<string, string>;
  /** 占領を始められる鉱山のマス → 鉱山 ID(ポップアップを出す。タップですぐには実行しない) */
  captures: Map<string, string>;
}

const EMPTY: Plan = { moves: new Map(), attacks: new Map(), explores: new Map(), captures: new Map() };

/** 選択中のユニットが、いまできること。表示(ハイライト)とクリックの解釈の両方が使う唯一の情報源 */
export function planFor(state: GameState, pid: PlayerId, sel: Selection): Plan {
  if (!sel || state.status === "finished") return EMPTY;
  const plan: Plan = { moves: new Map(), attacks: new Map(), explores: new Map(), captures: new Map() };
  const addAttacks = (attacker: Unit) => {
    for (const t of attackableTargets(state, attacker)) {
      const pos = t.target.kind === "ship" ? t.target.ship.pos : state.players[t.target.owner]!.hq.pos;
      plan.attacks.set(key(pos), t);
    }
  };
  if (sel.kind === "hq") {
    if (queries.getPlayer(state, pid).alive) addAttacks(hqUnit(pid));
    return plan;
  }
  if (sel.kind === "ship") {
    const ship = state.ships[sel.shipId];
    if (!ship || ship.owner !== pid) return EMPTY;
    for (const r of reachableTiles(state, ship.id)) plan.moves.set(key(r.pos), r);
    addAttacks(shipUnit(ship));
    if (!ship.acted && !ship.traitState.explored) {
      for (const c of Object.values(state.chests)) {
        if (!c.opened && distance(state.map, c.pos, ship.pos) === 1) plan.explores.set(key(c.pos), c.id);
      }
    }
    for (const m of queries.capturableMines(state, ship)) plan.captures.set(key(m.pos), m.id);
  }
  return plan;
}

/** 鉱山のポップアップの中身: その鉱山を、いま占領を始められる自分の艦(HP の高い順) */
export interface CaptureOffer {
  mine: Mine;
  ships: Ship[];
}

/** そのマスの鉱山を占領できる自艦がいれば、ポップアップの中身を返す(なければ null) */
export function captureOffer(state: GameState, pid: PlayerId, tile: Coord | null): CaptureOffer | null {
  if (!tile || state.status === "finished") return null;
  const mine = queries.mineAt(state, tile);
  if (!mine) return null;
  const ships = queries
    .shipsOf(state, pid)
    .filter((s) => queries.capturableMines(state, s).some((m) => m.id === mine.id))
    .sort((a, b) => b.hp - a.hp || a.id.localeCompare(b.id));
  return ships.length > 0 ? { mine, ships } : null;
}

/**
 * マスのクリックを解釈する。優先順位: 攻撃 > 探索 > 移動 > 選択の切り替え。
 * 返す action があれば呼び出し側が core に渡す。selection は次の選択。
 */
export function resolveClick(
  state: GameState,
  pid: PlayerId,
  sel: Selection,
  tile: Coord | null,
): { action: Action | null; selection: Selection } {
  if (!tile) return { action: null, selection: null };
  const k = key(tile);
  const plan = planFor(state, pid, sel);
  if (sel?.kind === "hq") {
    const hit = plan.attacks.get(k);
    if (hit && hit.target.kind === "ship") return { action: { type: "HQFire", player: pid, targetId: hit.target.ship.id }, selection: sel };
  }
  if (sel?.kind === "ship") {
    const hit = plan.attacks.get(k);
    if (hit) {
      const targetId = hit.target.kind === "ship" ? hit.target.ship.id : { hq: hit.target.owner };
      return { action: { type: "Attack", player: pid, shipId: sel.shipId, targetId }, selection: sel };
    }
    const chestId = plan.explores.get(k);
    if (chestId) return { action: { type: "Explore", player: pid, shipId: sel.shipId, chestId }, selection: sel };
    // 鉱山は、ポップアップの「占領する」で実行する(選択はそのまま)
    if (plan.captures.has(k)) return { action: null, selection: sel };
    const move = plan.moves.get(k);
    if (move) return { action: { type: "MoveShip", player: pid, shipId: sel.shipId, path: move.path }, selection: sel };
  }
  // 選択の切り替え
  const ship = queries.shipAt(state, tile);
  // 相手の艦をタップ: 調べる(選択扱い。射程と情報を出す。もう一度タップで解除)
  if (ship && ship.owner !== pid) return { action: null, selection: sel?.kind === "ship" && sel.shipId === ship.id ? null : { kind: "ship", shipId: ship.id } };
  if (ship && ship.owner === pid) return { action: null, selection: sel?.kind === "ship" && sel.shipId === ship.id ? null : { kind: "ship", shipId: ship.id } };
  const me = queries.getPlayer(state, pid);
  if (me.hq.pos.x === tile.x && me.hq.pos.y === tile.y) return { action: null, selection: sel?.kind === "hq" ? null : { kind: "hq" } };
  if (sel?.kind === "tile" && sel.tile.x === tile.x && sel.tile.y === tile.y) return { action: null, selection: null };
  return { action: null, selection: { kind: "tile", tile } };
}

/** 調べている相手の艦の射程が届くマス(その艦の今の位置から。距離 1 以上 射程以内の、海・浅瀬・母港以外の盤上のマス) */
export function threatTiles(state: GameState, ship: Ship): Coord[] {
  const rng = effectiveStats(state, ship).rng;
  const out: Coord[] = [];
  const n = state.map.size;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const c = { x, y };
      const d = distance(state.map, ship.pos, c);
      if (d >= 1 && d <= rng && state.map.terrain[y * n + x] !== "void") out.push(c);
    }
  }
  return out;
}

/** ホバー中のマスに撃った場合の予告(撃てない・目標でないなら null) */
export function previewAt(state: GameState, pid: PlayerId, sel: Selection, tile: Coord | null): AttackPreview | null {
  if (!tile) return null;
  return planFor(state, pid, sel).attacks.get(key(tile))?.preview ?? null;
}

export { computeAttack };
