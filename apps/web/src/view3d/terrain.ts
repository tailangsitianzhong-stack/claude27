import * as THREE from "three";
import type { MapState, Terrain } from "@kantai/core";
import { TERRAIN_COLORS } from "./palette";
import { HEX_RADIUS, indexToTile, hash01, tileToWorld } from "./coords";
import { ISLAND_TOP } from "./models/island";

/** 地形ごとの上面の高さ。海面 = 0 */
export function topHeight(terrain: Terrain, x: number, y: number): number {
  switch (terrain) {
    case "sea": return 0;
    case "shoal": return 0.06;
    case "hq": return 0.18;
    case "island": return ISLAND_TOP;
    case "void": return 0;
  }
}

const BASE = -0.45; // タイルの底面

/**
 * 盤面の全マスを 1 つの InstancedMesh で描く。
 * instanceId = マスの添字(y * size + x)なので、レイキャストの結果がそのままマスを指す。
 * 六角の三角盤では六角柱で描き、盤外(void)のマスは大きさ 0 にして見えず・当たらないようにする。
 */
export function buildTiles(map: MapState): { mesh: THREE.InstancedMesh; tops: Float32Array } {
  const n = map.size * map.size;
  const hex = map.grid === "hex";
  const geo = hex ? new THREE.CylinderGeometry(HEX_RADIUS, HEX_RADIUS, 1, 6) : new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const tops = new Float32Array(n);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const { x, y } = indexToTile(i, map.size);
    const terrain = map.terrain[i]!;
    const top = topHeight(terrain, x, y);
    tops[i] = top;
    if (terrain === "void") {
      m.makeScale(0, 0, 0);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.setHex(0));
      continue;
    }
    const w = tileToWorld({ x, y }, map);
    const h = top - BASE;
    // 少し隙間を空けて格子を見せる(海は隙間を小さく)
    const gap = terrain === "sea" ? 0.97 : 0.96;
    m.compose(
      new THREE.Vector3(w.x, BASE + h / 2, w.z),
      new THREE.Quaternion(),
      new THREE.Vector3(gap, h, gap),
    );
    mesh.setMatrixAt(i, m);
    // 色: 地形色 + 位置による微妙な明るさのばらつき(海は市松 / 六角は 3 色塗り分けで読みやすく)
    color.setHex(TERRAIN_COLORS[terrain]);
    const seaShade = hex ? [0.03, 0, -0.03][(((x - y) % 3) + 3) % 3]! : (x + y) % 2 === 0 ? 0.03 : -0.03;
    const jitter = terrain === "sea" ? seaShade : (hash01(x, y, 2) - 0.5) * 0.06;
    color.offsetHSL(0, 0, jitter);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, tops };
}
