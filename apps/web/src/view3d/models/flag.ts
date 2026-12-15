import * as THREE from "three";
import { PLAYER_COLORS } from "../palette";

/**
 * プレイヤー旗の布の形(○△□◇)。色だけに頼らず形でも区別する(色覚への配慮、design.md §12.6)。
 * 布は旗竿の先(原点)から後方(−x)へ伸びる。
 */
function clothGeometry(player: number, r: number): THREE.BufferGeometry {
  const cx = -r * 1.25; // 竿から少し離す
  switch (player % 4) {
    case 0: { // ○
      const g = new THREE.CircleGeometry(r, 14);
      g.translate(cx, 0, 0);
      return g;
    }
    case 1: { // △
      const s = new THREE.Shape();
      s.moveTo(cx, r * 1.1);
      s.lineTo(cx - r * 1.05, -r * 0.8);
      s.lineTo(cx + r * 1.05, -r * 0.8);
      return new THREE.ShapeGeometry(s);
    }
    case 2: { // □
      const g = new THREE.PlaneGeometry(r * 1.8, r * 1.8);
      g.translate(cx, 0, 0);
      return g;
    }
    default: { // ◇
      const s = new THREE.Shape();
      s.moveTo(cx, r * 1.2);
      s.lineTo(cx - r * 1.1, 0);
      s.lineTo(cx, -r * 1.2);
      s.lineTo(cx + r * 1.1, 0);
      return new THREE.ShapeGeometry(s);
    }
  }
}

const flagMats = new Map<number, THREE.MeshStandardMaterial>();
function flagMaterial(player: number): THREE.MeshStandardMaterial {
  let m = flagMats.get(player);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: PLAYER_COLORS[player % 4],
      side: THREE.DoubleSide,
      roughness: 0.8,
      emissive: PLAYER_COLORS[player % 4],
      emissiveIntensity: 0.25,
    });
    flagMats.set(player, m);
  }
  return m;
}

export interface Flag {
  /** 旗竿の先に置く(原点が竿の先) */
  object: THREE.Group;
  update(t: number): void;
}

/** プレイヤー旗。r は布の大きさ(半径) */
export function buildFlag(player: number, r = 0.06, phase = 0): Flag {
  const g = new THREE.Group();
  const cloth = new THREE.Mesh(clothGeometry(player, r), flagMaterial(player));
  cloth.castShadow = false;
  g.add(cloth);
  return {
    object: g,
    update(t: number) {
      g.rotation.y = Math.sin(t * 5 + phase) * 0.35;
    },
  };
}
