import * as THREE from "three";
import { PLAYER_COLORS } from "../palette";

/** ▼ の中に入れる形(○△□◇)。色の見分けが苦手な人でも持ち主が分かるように */
const SHAPES = ["circle", "triangle", "square", "diamond"] as const;
/** 形の色: 明るい色の地では濃紺、暗い色の地では白 */
const SHAPE_INK = ["#ffffff", "#ffffff", "#0a2038", "#0a2038"] as const;

const textures = new Map<number, THREE.Texture>();

/** 持ち主ごとの ▼ の絵(共有。作り直さない) */
function textureFor(owner: number): THREE.Texture | null {
  if (typeof document === "undefined") return null; // 試験(Node)では絵なしの色つきスプライト
  const i = owner % 4;
  let tex = textures.get(i);
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (!g) return null;
  const css = "#" + PLAYER_COLORS[i]!.toString(16).padStart(6, "0");
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(10, 14);
  g.lineTo(118, 14);
  g.lineTo(64, 122);
  g.closePath();
  g.fillStyle = css;
  g.fill();
  g.lineWidth = 9;
  g.strokeStyle = "#0a2038";
  g.stroke();
  // 形(上寄りの広いところに 1 つだけ)
  g.fillStyle = SHAPE_INK[i]!;
  const cx = 64, cy = 44, r = 17;
  g.beginPath();
  switch (SHAPES[i]) {
    case "circle": g.arc(cx, cy, r, 0, Math.PI * 2); break;
    case "triangle": g.moveTo(cx, cy - r); g.lineTo(cx + r, cy + r * 0.8); g.lineTo(cx - r, cy + r * 0.8); g.closePath(); break;
    case "square": g.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7); break;
    default: g.moveTo(cx, cy - r * 1.1); g.lineTo(cx + r * 1.1, cy); g.lineTo(cx, cy + r * 1.1); g.lineTo(cx - r * 1.1, cy); g.closePath();
  }
  g.fill();
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.set(i, tex);
  return tex;
}

export interface MarkerState {
  /** 自分の艦(大きく出す) */
  own: boolean;
  /** 自分の艦で、もう動くことも撃つこともできない(暗くして揺れを止める) */
  spent: boolean;
}

/** 艦の頭上の ▼。いつも一定の大きさ(遠くても小さくならない)で、地形に隠れない */
export function buildShipMarker(owner: number, phase = 0): THREE.Sprite {
  const map = textureFor(owner);
  const mat = new THREE.SpriteMaterial({ ...(map ? { map } : { color: PLAYER_COLORS[owner % 4]! }), sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true });
  const s = new THREE.Sprite(mat);
  s.center.set(0.5, 0); // 下の先端が基準
  s.renderOrder = 22;
  s.raycast = () => {};
  s.userData.phase = phase;
  applyMarker(s, { own: true, spent: false });
  return s;
}

const BASE_Y = 0.7;
/** 画面の高さに対する大きさ(自分の艦 / 敵艦) */
const SIZE_OWN = 0.034;
const SIZE_ENEMY = 0.021;

export function applyMarker(s: THREE.Sprite, st: MarkerState): void {
  s.userData.marker = st;
  const size = st.own ? SIZE_OWN : SIZE_ENEMY;
  s.scale.set(size, size, 1);
  (s.material as THREE.SpriteMaterial).opacity = st.spent ? 0.4 : 1;
  s.position.y = BASE_Y;
}

/** 毎フレーム: 動ける艦はゆっくり上下に揺れる */
export function bobMarker(s: THREE.Sprite, t: number): void {
  const st = s.userData.marker as MarkerState;
  s.position.y = BASE_Y + (st.spent ? 0 : Math.sin(t * 2.6 + (s.userData.phase as number)) * 0.05);
}
