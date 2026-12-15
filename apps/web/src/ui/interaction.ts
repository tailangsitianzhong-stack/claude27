import {
  type Action,
  type Coord,
  type GameState,
  type PlayerId,
  type Unit,
  attackableTargets,
  computeAttack,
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
}

const EMPTY: Plan = { moves: new Map(), attacks: new Map(), explores: new Map() };

/** 選択中のユニットが、いまできること。表示(ハイライト)とクリックの解釈の両方が使う唯一の情報源 */
export function planFor(state: GameState, pid: PlayerId, sel: Selection): Plan {
  if (!sel || state.status === "finished") return EMPTY;
  const plan: Plan = { moves: new Map(), attacks: new Map(), explores: new Map() };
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
        if (!c.opened && Math.abs(c.pos.x - ship.pos.x) + Math.abs(c.pos.y - ship.pos.y) === 1) plan.explores.set(key(c.pos), c.id);
      }
    }
  }
  return plan;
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
    const move = plan.moves.get(k);
    if (move) return { action: { type: "MoveShip", player: pid, shipId: sel.shipId, path: move.path }, selection: sel };
  }
  // 選択の切り替え
  const ship = queries.shipAt(state, tile);
  if (ship && ship.owner === pid) return { action: null, selection: sel?.kind === "ship" && sel.shipId === ship.id ? null : { kind: "ship", shipId: ship.id } };
  const me = queries.getPlayer(state, pid);
  if (me.hq.pos.x === tile.x && me.hq.pos.y === tile.y) return { action: null, selection: sel?.kind === "hq" ? null : { kind: "hq" } };
  if (sel?.kind === "tile" && sel.tile.x === tile.x && sel.tile.y === tile.y) return { action: null, selection: null };
  return { action: null, selection: { kind: "tile", tile } };
}

/** ホバー中のマスに撃った場合の予告(撃てない・目標でないなら null) */
export function previewAt(state: GameState, pid: PlayerId, sel: Selection, tile: Coord | null): AttackPreview | null {
  if (!tile) return null;
  return planFor(state, pid, sel).attacks.get(key(tile))?.preview ?? null;
}

export { computeAttack };
