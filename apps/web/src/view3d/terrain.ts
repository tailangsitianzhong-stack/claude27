import * as THREE from "three";
import type { MapState, Terrain } from "@kantai/core";
import { TERRAIN_COLORS } from "./palette";
import { indexToTile, hash01 } from "./coords";
import { ISLAND_TOP } from "./models/island";

/** 地形ごとの上面の高さ。海面 = 0 */
export function topHeight(terrain: Terrain, x: number, y: number): number {
  switch (terrain) {
    case "sea": return 0;
    case "shoal": return 0.06;
    case "hq": return 0.18;
    case "island": return ISLAND_TOP;
  }
}

const BASE = -0.45; // タイルの底面

/**
 * 盤面の全マスを 1 つの InstancedMesh で描く。
 * instanceId = マスの添字(y * size + x)なので、レイキャストの結果がそのままマスを指す。
 */
export function buildTiles(map: MapState): { mesh: THREE.InstancedMesh; tops: Float32Array } {
  const n = map.size * map.size;
  const geo = new THREE.BoxGeometry(1, 1, 1);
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
    const h = top - BASE;
    // 少し隙間を空けて格子を見せる(海は隙間を小さく)
    const gap = terrain === "sea" ? 0.97 : 0.96;
    m.compose(
      new THREE.Vector3(x + 0.5, BASE + h / 2, y + 0.5),
      new THREE.Quaternion(),
      new THREE.Vector3(gap, h, gap),
    );
    mesh.setMatrixAt(i, m);
    // 色: 地形色 + 位置による微妙な明るさのばらつき(海は市松で読みやすく)
    color.setHex(TERRAIN_COLORS[terrain]);
    const jitter = terrain === "sea" ? ((x + y) % 2 === 0 ? 0.03 : -0.03) : (hash01(x, y, 2) - 0.5) * 0.06;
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
