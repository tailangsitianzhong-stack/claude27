import * as THREE from "three";

/** HP の色: 多い = 緑、半分ほど = 黄、少ない = 赤(色に頼らず、棒の長さでも分かる) */
export function hpColor(ratio: number): number {
  return ratio > 0.6 ? 0x4caf50 : ratio > 0.3 ? 0xfbc02d : 0xe53935;
}

const W = 0.7; // 棒の幅(ワールド単位)
const H = 0.075;
const PAD = 0.025;

/**
 * 頭上の HP の細い棒(数字なし。docs/m5-2-icons-plan.md §4)。いつもカメラの方を向く(スプライト)。
 * 地形に隠れないよう、深さの判定をしない。減っているときだけ出す(満タンの艦が多い盤面を散らかさない)。
 */
export function buildHpBar(hp: number, max: number, y: number): THREE.Group | null {
  if (max <= 0 || hp >= max) return null;
  const r = Math.max(0, Math.min(1, hp / max));
  const g = new THREE.Group();
  g.position.y = y;
  const mat = (color: number) => new THREE.SpriteMaterial({ color, depthTest: false, depthWrite: false });
  const back = new THREE.Sprite(mat(0x0a2038));
  back.scale.set(W + PAD * 2, H + PAD * 2, 1);
  back.renderOrder = 20;
  g.add(back);
  if (r > 0) {
    // 左端をそろえる: 中心の位置を幅に対する割合で指定(左端 = −W/2)
    const fill = new THREE.Sprite(mat(hpColor(r)));
    const w = W * r;
    fill.scale.set(w, H, 1);
    fill.center.set(W / 2 / w, 0.5);
    fill.renderOrder = 21;
    g.add(fill);
  }
  return g;
}
