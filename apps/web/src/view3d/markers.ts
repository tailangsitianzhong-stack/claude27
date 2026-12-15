import * as THREE from "three";
import { type GameState, getShipClass } from "@kantai/core";
import { CHEST_COLORS, MINE_COLORS, PLAYER_COLORS } from "./palette";

/**
 * 盤面の上に置く目印(仮の形)。M1-3b で、低ポリの島・鉱山・艦のモデルに置き換える。
 * ここでは「どこに何があるか」を読み取れることだけが目的。
 */
export function buildMarkers(state: GameState, tops: Float32Array): THREE.Group {
  const g = new THREE.Group();
  const size = state.map.size;
  const topAt = (x: number, y: number) => tops[y * size + x]!;
  const mat = (hex: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, ...extra });
  const add = (mesh: THREE.Mesh, x: number, y: number, lift: number) => {
    mesh.position.set(x + 0.5, topAt(x, y) + lift, y + 0.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  // 母港: プレイヤー色の塔
  for (const p of state.players) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 0.9, 8), mat(PLAYER_COLORS[p.id] ?? 0xffffff));
    add(tower, p.hq.pos.x, p.hq.pos.y, 0.45);
  }

  // 鉱山: 種類色の八角柱。所有者がいれば縁にプレイヤー色の輪
  for (const m of Object.values(state.mines)) {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.34, 0.32 + m.level * 0.08, 8),
      mat(MINE_COLORS[m.kind], { metalness: 0.4, roughness: 0.4 }),
    );
    add(body, m.pos.x, m.pos.y, 0.2);
    if (m.owner !== null) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 6, 16), mat(PLAYER_COLORS[m.owner] ?? 0xffffff));
      ring.rotation.x = Math.PI / 2;
      add(ring, m.pos.x, m.pos.y, 0.07);
    }
  }

  // 宝箱: ティア色の箱(開封済みは暗く)
  for (const c of Object.values(state.chests)) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.28), mat(CHEST_COLORS[c.tier], { emissive: CHEST_COLORS[c.tier], emissiveIntensity: c.opened ? 0 : 0.35 }));
    add(box, c.pos.x, c.pos.y, 0.13);
  }

  // 艦: 艦種の長さの細長い箱(プレイヤー色)
  for (const s of Object.values(state.ships)) {
    const def = getShipClass(s.classId);
    const len = 0.45 + (def?.model.length ?? 0.6) * 0.4;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.3), mat(PLAYER_COLORS[s.owner] ?? 0xffffff));
    add(hull, s.pos.x, s.pos.y, 0.09);
    const turret = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), mat(0x334155));
    turret.position.set(s.pos.x + 0.5, topAt(s.pos.x, s.pos.y) + 0.24, s.pos.y + 0.5);
    turret.castShadow = true;
    g.add(turret);
  }
  return g;
}

export function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}
