import * as THREE from "three";
import { type MapState, neighbors } from "@kantai/core";
import { hash01, tileToWorld } from "../coords";
import { PartBuilder, cone, cyl, dodeca } from "./builder";

const GRASS = [0x5f9c4a, 0x6aa84f, 0x558f43];
const ROCK = 0x7b7468;
const SAND = 0xd9c48a;
const TRUNK = 0x8a6a45;
const LEAF = [0x3f8f3a, 0x4aa044];

/** 島マスの上面の高さ(砂浜の台)。盛り上がりはこの上に別の部品として載せる */
export const ISLAND_TOP = 0.2;

/** 頂点の位置から決まる揺らぎ(同じ位置の頂点は同じだけ動くので、面が割れない) */
function jitter(geo: THREE.BufferGeometry, amount: number, salt: number): THREE.BufferGeometry {
  const g = geo.clone();
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = Math.round(x * 997 + y * 1999) ^ Math.round(z * 1499);
    p.setXYZ(
      i,
      x + (hash01(k, 1, salt) - 0.5) * amount,
      y + (hash01(k, 2, salt) - 0.5) * amount,
      z + (hash01(k, 3, salt) - 0.5) * amount,
    );
  }
  g.computeVertexNormals();
  return g;
}

const moundGeo = jitter(new THREE.IcosahedronGeometry(1, 1), 0.35, 11);

/** 盛り上がりの色: 上向きの面は草、急な斜面は岩 */
function moundColor(seed: number) {
  return (n: THREE.Vector3, c: THREE.Vector3): number => {
    if (c.y < ISLAND_TOP + 0.02) return SAND; // 台に近い部分は砂浜の色
    if (n.y > 0.55) return GRASS[Math.floor(hash01(Math.round(c.x * 17), Math.round(c.z * 17), seed) * GRASS.length)]!;
    return ROCK;
  };
}

/** 島マスの上の装飾(盛り上がり・ヤシ・岩)を 1 つのメッシュにまとめる。occupied のマス(宝箱・鉱山など)は盛り上げない */
export function buildIslands(map: MapState, occupied: ReadonlySet<number>): THREE.Mesh | null {
  const b = new PartBuilder();
  const n = map.size;
  const isIsland = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && map.terrain[y * n + x] === "island";

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!isIsland(x, y)) continue;
      const w = tileToWorld({ x, y }, map);
      const cx = w.x, cz = w.z;
      // 島の砂浜の縁取り: 台より少し小さい薄い砂の岩(縁のぎざぎざ)
      if (hash01(x, y, 5) < 0.5) {
        b.add(dodeca(), SAND, { pos: [cx + (hash01(x, y, 6) - 0.5) * 0.7, ISLAND_TOP - 0.02, cz + (hash01(x, y, 7) - 0.5) * 0.7], scale: [0.13, 0.05, 0.12] });
      }
      if (occupied.has(y * n + x)) continue;

      // 隣の島マスが多いほど高く(六角は隣が 6 つなので 4 方向相当に縮める)
      const ns = neighbors(map, { x, y });
      const nb = (ns.filter((c) => isIsland(c.x, c.y)).length * 4) / ns.length;
      const h = 0.22 + nb * 0.08 + hash01(x, y, 3) * 0.12;
      const r = 0.42;
      b.add(moundGeo, moundColor(x * 31 + y), { pos: [cx, ISLAND_TOP - 0.04, cz], scale: [r, h, r] });
      const surface = (dx: number, dz: number) => ISLAND_TOP - 0.04 + h * Math.sqrt(Math.max(0, 1 - (dx * dx + dz * dz) / (r * r))) * 0.85;

      // ヤシの木
      if (hash01(x, y, 8) < 0.45) {
        const dx = (hash01(x, y, 9) - 0.5) * 0.3, dz = (hash01(x, y, 10) - 0.5) * 0.3;
        const base = surface(dx, dz);
        const th = 0.2 + hash01(x, y, 12) * 0.1;
        const lean = (hash01(x, y, 13) - 0.5) * 0.4;
        b.add(cyl(5, 0.7, 1), TRUNK, { pos: [cx + dx + lean * th * 0.5, base + th / 2, cz + dz], rot: [0, 0, -lean], scale: [0.018, th, 0.018] });
        const topX = cx + dx + lean * th, topY = base + th;
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + hash01(x, y, 14) * 2;
          b.add(cone(3), LEAF[k % 2]!, {
            pos: [topX + Math.cos(a) * 0.05, topY - 0.005, cz + dz + Math.sin(a) * 0.05],
            rot: [Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25],
            scale: [0.025, 0.14, 0.012],
          });
        }
      }
      // 岩
      if (hash01(x, y, 15) < 0.35) {
        const dx = (hash01(x, y, 16) - 0.5) * 0.6, dz = (hash01(x, y, 17) - 0.5) * 0.6;
        b.add(dodeca(), ROCK, { pos: [cx + dx, surface(dx, dz) - 0.01, cz + dz], rot: [hash01(x, y, 18) * 3, hash01(x, y, 19) * 3, 0], scale: [0.07, 0.05, 0.065] });
      }
    }
  }
  return b.build();
}
