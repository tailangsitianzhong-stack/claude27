import { type Coord, type GameState, neighbors, queries } from "@kantai/core";

/**
 * 目標までの航行距離(マス数)の場。seeds から隣接マス(正方形 4 方向・六角 6 方向)へ広げる幅優先探索。
 * 艦の位置は無視する(艦は動くので、地形だけで見る)。到達できないマスは -1。
 */
export function distanceField(state: GameState, seeds: readonly Coord[]): Int16Array {
  const n = state.map.size;
  const dist = new Int16Array(n * n).fill(-1);
  const queue: Coord[] = [];
  for (const s of seeds) {
    const i = s.y * n + s.x;
    if (dist[i] === -1) {
      dist[i] = 0;
      queue.push(s);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head]!;
    const d = dist[c.y * n + c.x]!;
    for (const nb of neighbors(state.map, c)) {
      if (nb.x < 0 || nb.y < 0 || nb.x >= n || nb.y >= n) continue;
      const i = nb.y * n + nb.x;
      if (dist[i] !== -1 || !queries.isNavigable(state, nb)) continue;
      dist[i] = d + 1;
      queue.push(nb);
    }
  }
  return dist;
}

/** マスの周りの、航行できる隣のマス */
export function navigableNeighbors(state: GameState, c: Coord): Coord[] {
  return neighbors(state.map, c).filter((n) => n.x >= 0 && n.y >= 0 && n.x < state.map.size && n.y < state.map.size && queries.isNavigable(state, n));
}
