import { type Coord, type GameState, type PlayerId, type Ship, effectiveStats, queries } from "@kantai/core";

/** まだ動ける・撃てる自分の艦(動き終えて行動済みの艦は含めない。▼ の暗転と同じ基準) */
export function idleShips(state: GameState, pid: PlayerId): Ship[] {
  if (state.status === "finished") return [];
  return queries.shipsOf(state, pid).filter((s) => !(s.acted && effectiveStats(state, s).mov - s.moveUsed <= 0));
}

/** 画面の端に出す目印の対象 */
export interface EdgeTarget {
  id: string;
  pos: Coord;
  /** "hq" か艦の種別 ID(絵に使う) */
  icon: string;
  isHq: boolean;
}

/** 自分の母港と、動ける艦(画面の外にあるものだけ使う) */
export function edgeTargets(state: GameState, pid: PlayerId): EdgeTarget[] {
  const me = queries.getPlayer(state, pid);
  const out: EdgeTarget[] = [];
  if (me.alive) out.push({ id: "hq", pos: me.hq.pos, icon: "map:hq", isHq: true });
  for (const s of idleShips(state, pid)) out.push({ id: s.id, pos: s.pos, icon: `ship:${s.classId}`, isHq: false });
  return out;
}

export interface EdgeView {
  w: number;
  h: number;
  /** 上・下に空けておく余白(資源バー・タッチバー) */
  top: number;
  bottom: number;
}

/**
 * 画面の座標 p が見える範囲(余白 m だけ内側)の外なら、その中心から p の方向へ引いた線が範囲の縁と交わる点と、
 * 向き(ラジアン)を返す。中なら null。
 */
export function placeOnEdge(p: { x: number; y: number }, v: EdgeView, m: number): { x: number; y: number; angle: number } | null {
  const l = m, r = v.w - m, t = v.top + m, b = v.h - v.bottom - m;
  if (p.x >= l && p.x <= r && p.y >= t && p.y <= b) return null;
  const cx = (l + r) / 2, cy = (t + b) / 2;
  const dx = p.x - cx, dy = p.y - cy;
  const k = Math.min(dx === 0 ? Infinity : (dx > 0 ? r - cx : l - cx) / dx, dy === 0 ? Infinity : (dy > 0 ? b - cy : t - cy) / dy);
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}
