import * as THREE from "three";

/**
 * 粒子のプール(docs/m9-effects.md §3)。決まった数のスプライトを作っておき、使い回す。
 * 上限を超えた分は出さない(スマホで重くならないように)。地形に隠れるよう深さは見るが、書き込まない。
 */
export const PARTICLE_CAP = 150;

export interface ParticleSpec {
  pos: THREE.Vector3;
  vel?: THREE.Vector3;
  /** 寿命(秒) */
  life: number;
  /** 大きさ(ワールド単位)の始めと終わり */
  size0: number;
  size1: number;
  color: number;
  /** 終わりの色(省略で同じ) */
  color1?: number;
  opacity0?: number;
  opacity1?: number;
  /** 光(加算合成)か、煙(通常の合成)か */
  additive?: boolean;
  /** 下向きの加速度(水しぶき・破片)。負なら浮き上がる(煙) */
  gravity?: number;
  /** 速さの減衰(1 秒あたりの割合) */
  drag?: number;
  /** 始まるまでの遅れ(秒) */
  delay?: number;
  /** 縦長の割合(高さ / 幅)。雨のすじなど。省略で 1 */
  aspect?: number;
}

interface Live {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  spec: ParticleSpec | null;
  age: number;
  vel: THREE.Vector3;
  c0: THREE.Color;
  c1: THREE.Color;
}

let softTex: THREE.Texture | null | undefined;
/** ふちのぼけた丸(全部の粒子で共有) */
export function softTexture(): THREE.Texture | null {
  if (softTex !== undefined) return softTex;
  if (typeof document === "undefined") return (softTex = null);
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (!g) return (softTex = null);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.45, "rgba(255,255,255,0.75)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}

export class ParticlePool {
  readonly group = new THREE.Group();
  private items: Live[] = [];

  constructor(cap = PARTICLE_CAP) {
    const map = softTexture();
    for (let i = 0; i < cap; i++) {
      const mat = new THREE.SpriteMaterial({ ...(map ? { map } : {}), transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.raycast = () => {};
      sprite.renderOrder = 6;
      this.group.add(sprite);
      this.items.push({ sprite, mat, spec: null, age: 0, vel: new THREE.Vector3(), c0: new THREE.Color(), c1: new THREE.Color() });
    }
  }

  /** 使っている数 */
  get active(): number {
    let n = 0;
    for (const it of this.items) if (it.spec) n++;
    return n;
  }

  /** 1 粒出す。空きがなければ false */
  spawn(spec: ParticleSpec): boolean {
    const it = this.items.find((x) => !x.spec);
    if (!it) return false;
    it.spec = spec;
    it.age = -(spec.delay ?? 0);
    it.vel.copy(spec.vel ?? new THREE.Vector3());
    it.sprite.position.copy(spec.pos);
    it.c0.setHex(spec.color);
    it.c1.setHex(spec.color1 ?? spec.color);
    it.mat.blending = spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    it.mat.needsUpdate = true;
    it.sprite.visible = false;
    return true;
  }

  update(dt: number): void {
    for (const it of this.items) {
      const s = it.spec;
      if (!s) continue;
      it.age += dt;
      if (it.age < 0) continue;
      const k = it.age / s.life;
      if (k >= 1) {
        it.spec = null;
        it.sprite.visible = false;
        continue;
      }
      if (s.gravity) it.vel.y -= s.gravity * dt;
      if (s.drag) it.vel.multiplyScalar(Math.max(0, 1 - s.drag * dt));
      it.sprite.position.addScaledVector(it.vel, dt);
      const size = s.size0 + (s.size1 - s.size0) * k;
      it.sprite.scale.set(size, size * (s.aspect ?? 1), 1);
      it.mat.color.copy(it.c0).lerp(it.c1, k);
      const o0 = s.opacity0 ?? 1, o1 = s.opacity1 ?? 0;
      it.mat.opacity = o0 + (o1 - o0) * k;
      it.sprite.visible = true;
    }
  }

  clear(): void {
    for (const it of this.items) {
      it.spec = null;
      it.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const it of this.items) it.mat.dispose();
  }
}
