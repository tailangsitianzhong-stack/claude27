/**
 * 船体の足跡で島に当たらないか見る(docs/m7-ship-motion-plan.md §13)。
 * 艦の中心だけでなく、船首・船尾・両舷の点が、通れる場所の中にあるかを調べる。
 * 動き出す前・着いた後の艦は、置かれたマスの中でもともと隣のマスに少しはみ出していることがある(向きが島を向いている、など)。
 * 始点の向きで最初からはみ出している島のマスは、離れるまで断らない。始点・終点のそばの姿勢も断らない。
 */
import type { Pt } from "./trajectory";

/** 余裕(マス): 船体の外側にこれだけ足して調べる */
export const HULL_MARGIN_LONG = 0.06;
export const HULL_MARGIN_SIDE = 0.05;
/** 始点・終点からこの距離以内の姿勢は、足跡の判定を免除する */
export const ENDPOINT_EXEMPT = 0.35;

export interface HullClearOptions {
  /** 艦の中心の点が通れる場所か(島・盤外は false) */
  pointClear: (x: number, z: number) => boolean;
  /** 船体の長さと幅(ワールド単位) */
  length: number;
  width: number;
  start: Pt;
  end: Pt;
  /** 動き出す前の向き。tileKey と一緒に渡すと、その向きで最初から重なっているマスを許す */
  startYaw?: number;
  /** 点の属するマスの名前 */
  tileKey?: (x: number, z: number) => string;
}

/** 足跡の点(艦の前方 f・右 s の係数) */
export function footprint(length: number, width: number): [number, number][] {
  const hl = length / 2 + HULL_MARGIN_LONG;
  const hw = width / 2 + HULL_MARGIN_SIDE;
  return [[hl, 0], [-hl, 0], [hl * 0.5, hw], [hl * 0.5, -hw], [-hl * 0.5, hw], [-hl * 0.5, -hw], [0, hw], [0, -hw]];
}

/** planTrajectory に渡す isClear(x, z, yaw) を作る */
export function hullClear(o: HullClearOptions): (x: number, z: number, yaw: number) => boolean {
  const pts = footprint(o.length, o.width);
  const at = (x: number, z: number, yaw: number, a: number, b: number): Pt => ({ x: x + Math.cos(yaw) * a + Math.sin(yaw) * b, z: z - Math.sin(yaw) * a + Math.cos(yaw) * b });
  // 動き出す前から重なっているマス
  const inherited = new Set<string>();
  if (o.tileKey && o.startYaw !== undefined) {
    for (const [a, b] of pts) {
      const q = at(o.start.x, o.start.z, o.startYaw, a, b);
      if (!o.pointClear(q.x, q.z)) inherited.add(o.tileKey(q.x, q.z));
    }
  }
  return (x, z, yaw) => {
    if (!o.pointClear(x, z)) return false;
    if (Math.hypot(x - o.start.x, z - o.start.z) < ENDPOINT_EXEMPT || Math.hypot(x - o.end.x, z - o.end.z) < ENDPOINT_EXEMPT) return true;
    for (const [a, b] of pts) {
      const q = at(x, z, yaw, a, b);
      if (!o.pointClear(q.x, q.z) && !(inherited.size > 0 && inherited.has(o.tileKey!(q.x, q.z)))) return false;
    }
    return true;
  };
}
