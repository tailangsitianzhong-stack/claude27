/**
 * 航跡のリボン(docs/m7-ship-motion-plan.md §3-5)。艦が通った軌跡に沿って伸びる白い帯。
 * 位置の履歴(最大 WAKE_POINTS 点)から毎フレーム作り直す。後ろ(古い点)ほど太く・薄くなり、WAKE_SECONDS で消える。
 * ワールド座標で持つ(艦の子ではない): 艦が止まっても、残った分は消えるまで見える。
 */
import * as THREE from "three";
import { WAKE_POINTS, WAKE_SECONDS } from "../motion/params";

interface Pt {
  x: number;
  z: number;
  /** 進行方向に直角な向き(単位ベクトル) */
  px: number;
  pz: number;
  t: number;
  /** 打った時点の濃さ・太さ(速さで決まる 0〜1) */
  k: number;
}

/** 点どうしの最小の間隔(マス)と時間。これより近いと打たない */
const MIN_GAP = 0.06;

export class WakeRibbon {
  readonly mesh: THREE.Mesh;
  private pts: Pt[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private geo = new THREE.BufferGeometry();
  /** 艦の幅(帯の太さの基準) */
  constructor(private halfWidth: number) {
    const n = WAKE_POINTS * 2;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    const idx: number[] = [];
    for (let i = 0; i < WAKE_POINTS - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4));
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
  }

  get length(): number {
    return this.pts.length;
  }

  /** 艦尾の位置を足す。yaw = 艦の向き、k = 速さの割合(0〜1)、y = 水面の高さ */
  add(x: number, z: number, yaw: number, k: number, t: number, y: number): void {
    const last = this.pts[this.pts.length - 1];
    // 32 点で WAKE_SECONDS 分(約 1.2 秒)を覚えられるように、時間でも間引く
    if (last && (Math.hypot(x - last.x, z - last.z) < MIN_GAP || t - last.t < WAKE_SECONDS / WAKE_POINTS)) return;
    this.pts.push({ x, z, px: Math.sin(yaw), pz: Math.cos(yaw), t, k });
    if (this.pts.length > WAKE_POINTS) this.pts.shift();
    this.y = y;
  }
  private y = 0.012;

  /** 古い点を捨てて、形を作り直す。空になったら true(持ち主が消してよい) */
  update(t: number): boolean {
    while (this.pts.length > 0 && t - this.pts[0]!.t >= WAKE_SECONDS) this.pts.shift();
    const n = this.pts.length;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return n === 0;
    }
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      const age = (t - p.t) / WAKE_SECONDS; // 0(いま)〜 1(消える)
      const w = this.halfWidth * (0.55 + 0.9 * p.k) * (0.6 + age * 1.1);
      const a = (1 - age) * (1 - age) * 0.5 * Math.min(1, 0.35 + p.k);
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? -1 : 1;
        const v = (i * 2 + s) * 3;
        this.pos[v] = p.x + p.px * w * side;
        this.pos[v + 1] = this.y;
        this.pos[v + 2] = p.z + p.pz * w * side;
        const c = (i * 2 + s) * 4;
        this.col[c] = this.col[c + 1] = this.col[c + 2] = 1;
        this.col[c + 3] = a;
      }
    }
    (this.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
    return false;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
