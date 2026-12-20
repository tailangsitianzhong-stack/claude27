/**
 * 移動(docs/m1-4-traits-design.md §7, §8)。
 * 地形コスト + 特性の moveCost フック、敵艦による遮断、味方艦の通過を扱う。
 */
import { type ErrorCode, fail } from "./context";
import { EXPLORED_FLAG } from "./handlers/explore";
import { REFITTED_FLAG } from "./data/refits";
import { distance, fromSeat, idx, inBounds, neighborsOf } from "./geometry";
import { fogOn, visibleShipLookup } from "./fog";
import { getPlayer, isNavigable, shipAt, terrainAt } from "./queries";
import { effectiveStats, sourcesFor } from "./traits/sources";
import type { Coord, GameState, Ship } from "./types";

const BASE_COST = { sea: 1, shoal: 2 } as const;

/** 機雷で止められた艦に付く印(そのターンはもう動けない)。手番の始めに消す */
export const TRAP_STOP_FLAG = "trapStopped";
/** 霧の中で敵艦に進路をふさがれて止まった艦に付く印(そのターンはもう動けない)。手番の始めに消す */
export const AMBUSH_STOP_FLAG = "ambushStopped";

/** 艦の持ち主から見た「そのマスの艦」を引く関数。霧の中の見えない敵艦はいないものとして扱う(docs/m6-fog.md §3) */
function occupants(state: GameState, ship: Ship): (c: Coord) => Ship | undefined {
  return fogOn(state) ? visibleShipLookup(state, ship.owner) : (c) => shipAt(state, c);
}

/** そのマスに入るコスト。航行できないマスは null */
export function tileCost(state: GameState, ship: Ship, c: Coord): number | null {
  if (!isNavigable(state, c)) return null;
  const terrain = terrainAt(state, c)!;
  let cost: number = BASE_COST[terrain as "sea" | "shoal"];
  for (const s of sourcesFor(state, ship)) if (s.moveCost) cost = s.moveCost(ship, terrain, cost);
  return cost;
}

/** あと何コスト分動けるか */
export function remainingMove(state: GameState, ship: Ship): number {
  return Math.max(0, effectiveStats(state, ship).mov - ship.moveUsed);
}

/** 行動後も動ける艦か(アイオワ) */
export function canMoveAfterAction(state: GameState, ship: Ship): boolean {
  return sourcesFor(state, ship).some((s) => s.canMoveAfterAction);
}

/** いま移動してよい艦か。だめなら理由 */
export function movePermission(state: GameState, ship: Ship): { code: ErrorCode; message: string } | null {
  if (ship.traitState[TRAP_STOP_FLAG]) return { code: "INVALID_ACTION", message: "機雷で損傷した艦は、そのターンはもう移動できません" };
  if (ship.traitState[AMBUSH_STOP_FLAG]) return { code: "INVALID_ACTION", message: "敵艦に進路をふさがれた艦は、そのターンはもう移動できません" };
  if (ship.traitState[EXPLORED_FLAG]) return { code: "INVALID_ACTION", message: "探索した艦は、そのターンはもう移動できません" };
  if (ship.acted && !ship.traitState[REFITTED_FLAG] && !canMoveAfterAction(state, ship)) {
    return { code: "INVALID_ACTION", message: "行動した艦は、そのターンはもう移動できません" };
  }
  return null;
}

export interface Reachable {
  pos: Coord;
  cost: number;
  /** 現在地を含まない経路。そのまま MoveShip の path に渡せる */
  path: Coord[];
}

/**
 * 艦が今ターン、止まれるマスと経路(最小コスト)の一覧。
 * 敵艦のいるマスは通れず、味方艦のいるマスは通過だけできる(止まれない)。
 * 同点の選び方と並びは「持ち主の席から見た座標」の順で決定論的(どの席でも同じ選び方になり、回転対称を崩さない)。
 */
export function reachableTiles(state: GameState, shipId: string): Reachable[] {
  const ship = state.ships[shipId];
  if (!ship || movePermission(state, ship)) return [];
  const budget = remainingMove(state, ship);
  const key = (c: Coord) => idx(state.map, c);
  const seat = getPlayer(state, ship.owner).quadrant;
  const canonOf = new Map<number, number>();
  const canon = (k: number): number => {
    let v = canonOf.get(k);
    if (v === undefined) {
      v = idx(state.map, fromSeat(state.map, coordOf.get(k)!, seat));
      canonOf.set(k, v);
    }
    return v;
  };

  const occupant = occupants(state, ship);
  const dist = new Map<number, number>([[key(ship.pos), 0]]);
  const prev = new Map<number, Coord>();
  const done = new Set<number>();
  const coordOf = new Map<number, Coord>([[key(ship.pos), ship.pos]]);

  for (;;) {
    // 未確定のうち最小コスト(同点は添字の小さい方)を選ぶ。到達範囲は狭いので線形探索で十分
    let best: number | null = null;
    for (const [k, d] of dist) {
      if (done.has(k)) continue;
      if (best === null || d < dist.get(best)! || (d === dist.get(best)! && canon(k) < canon(best))) best = k;
    }
    if (best === null) break;
    done.add(best);
    const here = coordOf.get(best)!;
    for (const n of neighborsOf(state.map, here, seat)) {
      if (!inBounds(state.map, n)) continue;
      const step = tileCost(state, ship, n);
      if (step === null) continue;
      const other = occupant(n);
      if (other && other.owner !== ship.owner) continue; // 敵艦は通れない
      const nd = dist.get(best)! + step;
      if (nd > budget) continue;
      const nk = key(n);
      if (!dist.has(nk) || nd < dist.get(nk)!) {
        dist.set(nk, nd);
        prev.set(nk, here);
        coordOf.set(nk, n);
      }
    }
  }

  const out: Reachable[] = [];
  for (const [k, cost] of [...dist].sort((a, b) => canon(a[0]) - canon(b[0]))) {
    const pos = coordOf.get(k)!;
    if (k === key(ship.pos)) continue;
    const other = occupant(pos);
    if (other && other.id !== ship.id) continue; // 味方のいるマスには止まれない
    const path: Coord[] = [];
    for (let c: Coord | undefined = pos; c && key(c) !== key(ship.pos); c = prev.get(key(c))) path.unshift(c);
    out.push({ pos, cost, path });
  }
  return out;
}

/** 経路を検証して総コストを返す。違反があれば RuleError */
export function validateMovePath(state: GameState, ship: Ship, path: unknown): number {
  const perm = movePermission(state, ship);
  if (perm) fail(perm.code, perm.message);
  if (!Array.isArray(path) || path.length === 0 || path.length > state.map.size * state.map.size) {
    fail("INVALID_ACTION", "経路が不正です");
  }
  const occupant = occupants(state, ship);
  let at = ship.pos;
  let total = 0;
  for (const step of path as Coord[]) {
    if (!step || !Number.isInteger(step.x) || !Number.isInteger(step.y)) fail("INVALID_ACTION", "経路の座標が不正です");
    if (distance(state.map, at, step) !== 1) fail("INVALID_ACTION", "経路は隣のマスへ 1 マスずつ進めてください");
    const cost = tileCost(state, ship, step);
    if (cost === null) fail("INVALID_ACTION", `(${step.x},${step.y}) には入れません`);
    const other = occupant(step);
    if (other && other.owner !== ship.owner) fail("INVALID_ACTION", `(${step.x},${step.y}) に敵艦がいて通れません`);
    total += cost;
    at = step;
  }
  const last = (path as Coord[])[path.length - 1]!;
  if (last.x === ship.pos.x && last.y === ship.pos.y) fail("INVALID_ACTION", "同じマスには止まれません");
  const other = occupant(last);
  if (other && other.id !== ship.id) fail("INVALID_ACTION", "味方艦のいるマスには止まれません");
  const budget = remainingMove(state, ship);
  if (total > budget) fail("INVALID_ACTION", `移動力が足りません(必要 ${total}、残り ${budget})`);
  return total;
}
