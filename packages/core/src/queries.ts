/**
 * state を読むだけのヘルパー(副作用なし)。UI・AI からも使ってよい。
 */
import { RULES, goldEquivalent } from "./data/rules";
import { getShipClass } from "./data/ships";
import { distance, idx, inBounds, neighborsOf, sameCoord } from "./geometry";
import type { Coord, GameState, Mine, PlayerId, Quadrant, Ship, Trap } from "./types";

export function currentPlayerId(state: GameState): PlayerId {
  const id = state.turnOrder[state.turnIndex];
  if (id === undefined) throw new Error("turnIndex out of range");
  return id;
}

export function getPlayer(state: GameState, id: PlayerId) {
  const p = state.players[id];
  if (!p) throw new Error(`unknown player ${id}`);
  return p;
}

export function shipsOf(state: GameState, owner: PlayerId): Ship[] {
  return Object.values(state.ships).filter((s) => s.owner === owner);
}

export function shipAt(state: GameState, c: Coord): Ship | undefined {
  return Object.values(state.ships).find((s) => sameCoord(s.pos, c));
}

export function mineAt(state: GameState, c: Coord): Mine | undefined {
  return Object.values(state.mines).find((m) => sameCoord(m.pos, c));
}

export function terrainAt(state: GameState, c: Coord) {
  return state.map.terrain[idx(state.map, c)];
}

/** 鉱山のあるマスの添字(state.mines ごとに 1 回だけ作る。鉱山は試合中に増減・移動しない) */
const mineTileCache = new WeakMap<object, Set<number>>();
export function mineTiles(state: GameState): Set<number> {
  let set = mineTileCache.get(state.mines);
  if (!set) {
    set = new Set(Object.values(state.mines).map((m) => idx(state.map, m.pos)));
    mineTileCache.set(state.mines, set);
  }
  return set;
}

/**
 * 艦が入れるマスか(艦の有無は見ない)。海・浅瀬のうち、鉱山のマスは入れない
 * (鉱山は隣のマスから占領する。docs/m7b-mine-capture.md)。
 */
export function isNavigable(state: GameState, c: Coord): boolean {
  if (!inBounds(state.map, c)) return false;
  const t = terrainAt(state, c);
  return (t === "sea" || t === "shoal") && !mineTiles(state).has(idx(state.map, c));
}

/**
 * その艦がいま占領を始められる鉱山(docs/m7b-mine-capture.md §2)。
 * 隣接している・自分のものでない・誰も占領中でない・艦がまだ行動していない。
 */
export function capturableMines(state: GameState, ship: Ship): Mine[] {
  if (ship.acted) return [];
  return Object.values(state.mines).filter(
    (m) => m.owner !== ship.owner && m.capture === null && distance(state.map, ship.pos, m.pos) === 1,
  );
}

/** 艦が止まれるマスか(地形 + 他艦なし) */
/**
 * そのマスの機雷。forPlayer を渡すと「その人が踏む機雷」(他人のもの)だけを返す。
 * 他人の機雷は見えないので、同じマスに複数の持ち主の機雷が重なることがある。
 */
export function trapAt(state: GameState, c: Coord, forPlayer?: PlayerId): Trap | undefined {
  return Object.values(state.traps).find(
    (t) => t.pos.x === c.x && t.pos.y === c.y && (forPlayer === undefined || t.owner !== forPlayer),
  );
}

export function isFreeTile(state: GameState, c: Coord): boolean {
  return isNavigable(state, c) && !shipAt(state, c);
}

/**
 * 母港から最も近い空きマス(出撃位置)。BFS で探索し、近い順・隣接マスの順(席ごとに回転)で決定論的に選ぶ。
 * 見つからなければ null。
 */
export function findLaunchTile(state: GameState, from: Coord, quadrant: Quadrant = 0): Coord | null {
  const seen = new Set<number>([idx(state.map, from)]);
  let frontier: Coord[] = [from];
  while (frontier.length > 0) {
    const next: Coord[] = [];
    for (const c of frontier) {
      for (const n of neighborsOf(state.map, c, quadrant)) {
        if (!inBounds(state.map, n)) continue;
        const k = idx(state.map, n);
        if (seen.has(k)) continue;
        seen.add(k);
        // 機雷のあるマスには出撃しない(docs/m3-1-effects-dsl.md §3.4)
        if (isFreeTile(state, n) && !trapAt(state, n)) return n;
        if (isNavigable(state, n)) next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

/** 艦隊上限の判定用: 就役中 + 建造中 */
export function fleetCount(state: GameState, owner: PlayerId): number {
  return shipsOf(state, owner).length + getPlayer(state, owner).dock.queue.length;
}

export function alivePlayers(state: GameState): PlayerId[] {
  return state.players.filter((p) => p.alive).map((p) => p.id);
}

/** スコア(design.md §11) */
export function score(state: GameState, id: PlayerId): number {
  const p = getPlayer(state, id);
  if (!p.alive) return 0;
  const w = RULES.score;
  const mineLevels = Object.values(state.mines)
    .filter((m) => m.owner === id)
    .reduce((s, m) => s + m.level, 0);
  const fleetValue = shipsOf(state, id).reduce((s, sh) => {
    const def = getShipClass(sh.classId);
    return s + (def ? goldEquivalent(def.cost) : 0);
  }, 0);
  return (
    mineLevels * w.mineLevel +
    fleetValue * w.fleetValue +
    p.stats.sunkValue * w.sunkValue +
    p.hq.hp * w.hqHp
  );
}

export function isAdjacentToHq(state: GameState, ship: Ship): boolean {
  return distance(state.map, ship.pos, getPlayer(state, ship.owner).hq.pos) === 1;
}
