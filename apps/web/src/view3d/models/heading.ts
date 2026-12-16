import { type Coord, type GameState, distance } from "@kantai/core";
import { boardBounds, boundsCenter, tileToWorld } from "../coords";
import type { Heading } from "./ship";

/**
 * 艦の向き: 最寄りの敵の母港の方向。敵がいなければ盤面の中心。
 * 正方形は縦横のうち遠い方の軸、六角は 6 方向のうち最も近い向き。
 */
export function headingFor(state: GameState, owner: number, pos: Coord): Heading {
  let best: Coord | null = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.id === owner || !p.alive) continue;
    const d = distance(state.map, p.hq.pos, pos);
    if (d < bestD) {
      bestD = d;
      best = p.hq.pos;
    }
  }
  if (state.map.grid === "hex") {
    const from = tileToWorld(pos, state.map);
    const to = best ? tileToWorld(best, state.map) : boundsCenter(boardBounds(state.map));
    if (to.x === from.x && to.z === from.z) return { dx: 1, dz: 0 };
    const step = Math.PI / 3;
    const a = Math.round(Math.atan2(to.z - from.z, to.x - from.x) / step) * step;
    return { dx: Math.cos(a), dz: Math.sin(a) };
  }
  const c = state.map.size / 2 - 0.5;
  const tx = (best?.x ?? c) - pos.x;
  const ty = (best?.y ?? c) - pos.y;
  if (tx === 0 && ty === 0) return { dx: 1, dz: 0 };
  return Math.abs(tx) >= Math.abs(ty) ? { dx: Math.sign(tx), dz: 0 } : { dx: 0, dz: Math.sign(ty) };
}
