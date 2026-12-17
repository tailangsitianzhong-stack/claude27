import * as THREE from "three";
import type { Chest, Mine } from "@kantai/core";
import { hash01 } from "../coords";
import { CHEST_COLORS, PLAYER_COLORS } from "../palette";
import { PartBuilder, box, cone, cyl, dodeca, ico, octa } from "./builder";
import { buildFlag, type Flag } from "./flag";

/** 動かす部品を持つモデル。update は毎フレーム呼ぶ */
export interface Animated {
  object: THREE.Object3D;
  update(t: number): void;
}

const ROCK_DARK = 0x5d5a55;
const ROCK_MID = 0x77736b;
const WOOD = 0x8b5e3c;
const WOOD_DARK = 0x6b452a;
const METAL = 0x4a4f57;
const WHITE = 0xe8edf2;

/** 旗竿(根元が原点)。竿 + プレイヤー旗 */
function flagPole(height: number, owner: number, phase: number): { object: THREE.Group; flag: Flag } {
  const g = new THREE.Group();
  const b = new PartBuilder();
  b.add(cyl(4), 0x3a4048, { pos: [0, height / 2, 0], scale: [0.006, height, 0.006] });
  const pole = b.build(false)!;
  const flag = buildFlag(owner, 0.075, phase);
  flag.object.position.set(0, height - 0.04, 0);
  g.add(pole, flag.object);
  return { object: g, flag };
}

// ------------------------------------------------------------------ 鉱山

/**
 * 鉱山: 岩の露頭 + 鉱石(金: 金塊 / 鉄: 灰青の鉱石 / 大鉱脈: 紫の結晶)。
 * Lv2 でやぐら、Lv3 でさらにランプ。所有者がいれば旗。占領中(capture)は旗が点滅する。
 * 原点 = マスの上面の中心。
 */
export function buildMine(mine: Mine, phase = 0): Animated {
  const root = new THREE.Group();
  const b = new PartBuilder();
  const k = mine.pos.x * 7 + mine.pos.y * 13;

  // 岩の基部
  b.add(dodeca(), ROCK_DARK, { pos: [-0.12, 0.05, 0.08], rot: [0.3, 0.5, 0], scale: [0.2, 0.12, 0.18] });
  b.add(dodeca(), ROCK_MID, { pos: [0.14, 0.04, -0.1], rot: [0.1, 1.1, 0.2], scale: [0.18, 0.1, 0.16] });
  b.add(dodeca(), ROCK_DARK, { pos: [0.1, 0.03, 0.18], rot: [0.5, 0.2, 0], scale: [0.12, 0.07, 0.1] });

  if (mine.kind === "gold") {
    for (let i = 0; i < 5 + mine.level; i++) {
      const a = hash01(k, i, 1) * Math.PI * 2, r = 0.05 + hash01(k, i, 2) * 0.2;
      const s = 0.035 + hash01(k, i, 3) * 0.03;
      b.add(ico(), i % 2 ? 0xf5c518 : 0xffd84a, { pos: [Math.cos(a) * r, 0.1 + hash01(k, i, 4) * 0.06, Math.sin(a) * r], rot: [a, a * 2, 0], scale: [s, s * 0.85, s] });
    }
  } else if (mine.kind === "iron") {
    for (let i = 0; i < 5 + mine.level; i++) {
      const a = hash01(k, i, 1) * Math.PI * 2, r = 0.05 + hash01(k, i, 2) * 0.2;
      const s = 0.045 + hash01(k, i, 3) * 0.04;
      b.add(box(), i % 2 ? 0x8d99a8 : 0xa9b4c2, { pos: [Math.cos(a) * r, 0.1 + hash01(k, i, 4) * 0.05, Math.sin(a) * r], rot: [a, a * 2, a * 3], scale: [s, s * 0.9, s * 1.1] });
    }
    b.add(box(), 0x9a5a3c, { pos: [0.02, 0.07, 0.02], rot: [0.4, 0.8, 0.2], scale: [0.05, 0.04, 0.05] }); // 錆色の鉱石
  } else {
    // 大鉱脈: 紫の結晶が突き出る
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4, r = 0.05 + (i % 2) * 0.1;
      const h = 0.18 + hash01(k, i, 5) * 0.14;
      b.add(octa(), i % 2 ? 0xc77dff : 0xa855f7, { pos: [Math.cos(a) * r, 0.08 + h / 2, Math.sin(a) * r], rot: [0.12 * Math.cos(a), 0, 0.12 * Math.sin(a)], scale: [0.07, h * 0.7, 0.07] });
    }
    b.add(octa(), 0xe9c7ff, { pos: [0, 0.22, 0], scale: [0.055, 0.15, 0.055] });
  }

  // Lv2+: やぐら(四本脚の櫓)
  if (mine.level >= 2) {
    const ox = -0.2, oz = -0.2, h = 0.3;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      b.add(box(), WOOD_DARK, { pos: [ox + dx * 0.04, h / 2, oz + dz * 0.04], rot: [-dz * 0.08, 0, dx * 0.08], scale: [0.012, h, 0.012] });
    }
    b.add(box(), WOOD, { pos: [ox, h * 0.5, oz], scale: [0.11, 0.01, 0.11] });
    b.add(box(), WOOD, { pos: [ox, h, oz], scale: [0.075, 0.015, 0.075] });
    b.add(cone(4), METAL, { pos: [ox, h + 0.035, oz], scale: [0.045, 0.05, 0.045] });
  }
  // Lv3+: ランプ(夜の灯台のように目立つ)
  if (mine.level >= 3) {
    b.add(cyl(5), METAL, { pos: [0.22, 0.09, 0.2], scale: [0.012, 0.18, 0.012] });
    b.add(ico(), 0xfff3a0, { pos: [0.22, 0.2, 0.2], scale: [0.032, 0.032, 0.032] });
  }
  const body = b.build()!;
  root.add(body);
  root.scale.setScalar(1.25);

  const anim: ((t: number) => void)[] = [];
  let capFlag: THREE.Object3D | null = null;
  if (mine.owner !== null) {
    const f = flagPole(0.4, mine.owner, phase);
    f.object.position.set(0.28, 0, -0.28);
    root.add(f.object);
    anim.push((t) => f.flag.update(t));
  }
  if (mine.capture) {
    // 占領中: 占領しようとしている側の旗が点滅
    const f = flagPole(0.5, mine.capture.by, phase);
    f.object.position.set(-0.08, 0, 0.28);
    capFlag = f.object;
    root.add(f.object);
    anim.push((t) => {
      f.flag.update(t);
      capFlag!.visible = Math.floor(t * 3) % 2 === 0;
    });
  }
  return { object: root, update: (t) => anim.forEach((f) => f(t)) };
}

// ------------------------------------------------------------------ 宝箱

/**
 * 宝箱。未開封: ティア色の帯 + 光の柱(T2・T3)。開封済み: ふたが開き、中身は空。
 * 原点 = マスの上面の中心。
 */
export function buildChest(chest: Chest, phase = 0): Animated {
  const root = new THREE.Group();
  const tier = CHEST_COLORS[chest.tier];
  const b = new PartBuilder();
  const w = 0.3, d = 0.2, h = 0.11;
  b.add(box(), WOOD, { pos: [0, h / 2 + 0.02, 0], scale: [w, h, d] });
  b.add(box(), tier, { pos: [-w * 0.3, h / 2 + 0.02, 0], scale: [0.03, h + 0.006, d + 0.006] });
  b.add(box(), tier, { pos: [w * 0.3, h / 2 + 0.02, 0], scale: [0.03, h + 0.006, d + 0.006] });
  // ふた(ちょうつがいは奥側 z = -d/2)
  const lid = new PartBuilder();
  lid.add(box(), WOOD_DARK, { pos: [0, 0.035, d / 2], scale: [w, 0.07, d] });
  lid.add(box(), tier, { pos: [-w * 0.3, 0.035, d / 2], scale: [0.03, 0.076, d + 0.006] });
  lid.add(box(), tier, { pos: [w * 0.3, 0.035, d / 2], scale: [0.03, 0.076, d + 0.006] });
  const lidMesh = lid.build()!;
  const hinge = new THREE.Group();
  hinge.position.set(0, h + 0.02, -d / 2);
  hinge.add(lidMesh);
  if (chest.opened) {
    hinge.rotation.x = -1.9; // ふたを後ろへ開く
    b.add(box(), 0x2b1d12, { pos: [0, h + 0.021, 0], scale: [w - 0.03, 0.004, d - 0.03] }); // 空の内部
  } else {
    b.add(box(), 0xf1e3a0, { pos: [0, h * 0.75 + 0.02, d / 2 + 0.004], scale: [0.035, 0.04, 0.012] }); // 錠前
  }
  root.add(b.build()!, hinge);
  root.scale.setScalar(1.5);

  const anim: ((t: number) => void)[] = [];
  if (!chest.opened) {
    const beamH = chest.tier === 3 ? 1.3 : chest.tier === 2 ? 0.9 : 0.45;
    const beamR = chest.tier === 1 ? 0.045 : 0.07;
    const geo = new THREE.CylinderGeometry(beamR * 0.7, beamR, beamH, 10, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: tier, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(geo, mat);
    beam.position.y = 0.12 + beamH / 2;
    beam.raycast = () => {};
    beam.renderOrder = 3;
    root.add(beam);
    anim.push((t) => {
      mat.opacity = (chest.tier === 1 ? 0.2 : 0.3) + Math.sin(t * 2.4 + phase) * 0.1;
      hinge.rotation.x = -0.06 + Math.sin(t * 3 + phase) * 0.03; // かすかにふたが震える
    });
  }
  return { object: root, update: (t) => anim.forEach((f) => f(t)) };
}

// ------------------------------------------------------------------ 母港

/**
 * 母港の廃墟(陥落したあと): 欠けた桟橋、折れて傾いた灯台、潰れた倉庫、倒れたクレーン、傾いた旗竿に垂れた灰色の布。
 * 焦げた暗い色。原点 = マスの上面の中心。動かない(煙は演出の側が出す)。
 */
export function buildHQRuin(owner: number): Animated {
  const root = new THREE.Group();
  const b = new PartBuilder();
  const SOOT = 0x2e2c2b;
  const ASH = 0x45423f;
  b.add(box(), 0x3c4048, { pos: [0, 0.012, 0], scale: [0.8, 0.024, 0.8] });
  b.add(box(), SOOT, { pos: [0.18, 0.026, 0.3], rot: [0, 0.3, 0], scale: [0.34, 0.02, 0.14] }); // 欠けた桟橋の板
  // 折れた灯台(下の部分だけ残り、上は倒れて転がる)
  b.add(cyl(8, 0.75, 1), ASH, { pos: [-0.2, 0.08, -0.18], scale: [0.1, 0.14, 0.1] });
  b.add(cyl(8), SOOT, { pos: [-0.06, 0.04, -0.06], rot: [0.2, 0.6, Math.PI / 2 - 0.15], scale: [0.07, 0.2, 0.07] });
  // 潰れた倉庫(崩れた壁と屋根)
  b.add(box(), ASH, { pos: [0.22, 0.04, -0.22], rot: [0.05, 0.2, 0.08], scale: [0.3, 0.07, 0.2] });
  b.add(box(), SOOT, { pos: [0.3, 0.09, -0.26], rot: [0.5, 0.3, 0.4], scale: [0.14, 0.012, 0.1] });
  b.add(box(), ASH, { pos: [0.1, 0.05, -0.12], rot: [0.3, 0.9, 0.2], scale: [0.1, 0.05, 0.07] });
  b.add(box(), SOOT, { pos: [0.3, 0.035, 0.1], rot: [0, 0.4, 0.1], scale: [0.18, 0.06, 0.14] });
  // 倒れたクレーン
  b.add(box(), 0x5a4a22, { pos: [-0.28, 0.02, 0.22], rot: [0, 0.4, 0], scale: [0.2, 0.014, 0.014] });
  b.add(box(), 0x5a4a22, { pos: [-0.36, 0.05, 0.18], rot: [0, 0, 0.9], scale: [0.02, 0.1, 0.02] });
  // 傾いた旗竿
  b.add(cyl(5), 0x6a6e76, { pos: [0.3, 0.14, 0.22], rot: [0, 0, 0.35], scale: [0.012, 0.3, 0.012] });
  b.add(box(), 0x80858c, { pos: [0.37, 0.18, 0.22], rot: [0, 0, 0.35], scale: [0.1, 0.07, 0.006] });
  root.add(b.build()!);
  root.scale.setScalar(1.2);
  void owner;
  return { object: root, update: () => {} };
}

/**
 * 母港: 桟橋・灯台・倉庫。灯台の帯と旗がプレイヤー色。
 * 原点 = マスの上面の中心。
 */
export function buildHQ(owner: number, phase = 0): Animated {
  const root = new THREE.Group();
  const pc = PLAYER_COLORS[owner % 4]!;
  const b = new PartBuilder();
  // 桟橋(岸壁)
  b.add(box(), 0x6a7280, { pos: [0, 0.015, 0], scale: [0.8, 0.03, 0.8] });
  b.add(box(), 0x555d6b, { pos: [0, 0.035, 0.34], scale: [0.8, 0.012, 0.1] });
  for (const dx of [-0.32, -0.1, 0.1, 0.32]) b.add(cyl(5), 0x2f343c, { pos: [dx, 0.05, 0.36], scale: [0.018, 0.04, 0.018] });
  // 灯台
  b.add(cyl(8, 0.75, 1), WHITE, { pos: [-0.2, 0.19, -0.18], scale: [0.1, 0.32, 0.1] });
  b.add(cyl(8, 0.85, 0.94), pc, { pos: [-0.2, 0.26, -0.18], scale: [0.095, 0.07, 0.095] });
  b.add(cyl(8), METAL, { pos: [-0.2, 0.37, -0.18], scale: [0.085, 0.02, 0.085] });
  b.add(ico(), 0xfff3a0, { pos: [-0.2, 0.41, -0.18], scale: [0.04, 0.04, 0.04] });
  b.add(cone(8), pc, { pos: [-0.2, 0.47, -0.18], scale: [0.065, 0.07, 0.065] });
  // 倉庫(屋根がプレイヤー色)
  b.add(box(), 0xc9ced6, { pos: [0.22, 0.1, -0.22], scale: [0.3, 0.14, 0.2] });
  b.add(cone(4), pc, { pos: [0.22, 0.2, -0.22], rot: [0, Math.PI / 4, 0], scale: [0.2, 0.07, 0.15] });
  b.add(box(), 0xb2b8c2, { pos: [0.28, 0.07, 0.1], scale: [0.18, 0.1, 0.16] });
  // クレーン
  b.add(box(), 0xe0a030, { pos: [-0.3, 0.12, 0.2], scale: [0.02, 0.18, 0.02] });
  b.add(box(), 0xe0a030, { pos: [-0.2, 0.2, 0.2], scale: [0.2, 0.014, 0.014] });
  root.add(b.build()!);
  root.scale.setScalar(1.2);
  const f = flagPole(0.55, owner, phase);
  f.object.position.set(0.3, 0, 0.22);
  root.add(f.object);
  return { object: root, update: (t) => f.flag.update(t) };
}
