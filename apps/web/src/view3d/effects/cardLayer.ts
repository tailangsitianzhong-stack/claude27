import * as THREE from "three";
import type { Coord } from "@kantai/core";
import { type FxLook, type FxUnit, type PersistItem, cardFx } from "./cardFx";
import type { SfxName } from "./sfx";
import { ParticlePool, type ParticleSpec, softTexture } from "./particles";
import type { Cue } from "./plan";

/**
 * カードの演出(docs/m14-card-effects.md)。② 発動(出した直後に 1 回)と、③ 持続(効いている間)。
 * 持続は state から作った PersistItem の一覧を sync で受け取り、増えた分を出し、減った分を消す。
 * C0 では見た目の型(FxLook)ごとに共通の形(光の輪・粒・霧・雲と雨・膜)を出す。カードごとの作り込みは C1〜C3。
 */

/** 盤面に触る窓口(EffectsHost の一部) */
export interface CardFxHost {
  tileWorld(t: Coord): THREE.Vector3;
  shipObject(id: string): THREE.Object3D | null;
  showShipHp(id: string, hp: number): void;
  /** 効果音(なくてもよい) */
  sfx?(name: SfxName, power?: number): void;
  /** 稲妻: 一瞬、盤面全体を明るくする(なくてもよい) */
  flash?(power: number): void;
}

/** 合図 1 つ分の再生(EffectsLayer と同じ形) */
export interface CardCuePlayer {
  update(local: number, dt: number): void;
  end(): void;
}

/** 持続の演出の粒子の上限(戦闘の粒子とは別枠) */
export const PERSIST_PARTICLE_CAP = 120;
/** 1 回の発動で演出を出す先の上限 */
export const CAST_UNIT_CAP = 12;
/** 持続の演出が消えるまでの時間(秒) */
const FADE_OUT = 0.8;
/** 持続の粒子を出す間隔(秒)。1 か所あたり */
const EMIT_EVERY: Record<FxLook, number> = { glow: 0.5, mist: 0.7, rain: 0.08, calm: 0.45, sparkle: 0.55, smoke: 0.35, wake: 0.22, coins: 0.6, shield: 0.9, repair: 0.55, volley: 0.5, pierce: 0.55, gust: 0.3, supply: 0.6, minedrop: 0.6, ember: 0.28, powder: 0.6, goldglow: 0.5, pulse: 0.45, current: 0.16, torpwake: 0.3, turret: 0.5 };

/** 小さな立体(十字・樽・玉・水柱・金貨)。発動の間だけ出す。上限 */
export const PROP_CAP = 32;
interface Prop {
  obj: THREE.Object3D;
  mats: THREE.Material[];
  age: number;
  /** 出るまでの遅れ(秒) */
  delay: number;
  life: number;
  /** k = 0〜1。obj を動かす */
  tick(k: number, obj: THREE.Object3D, mat: THREE.MeshBasicMaterial): void;
}
let barrelGeo: THREE.CylinderGeometry | null = null;
let ballGeo: THREE.SphereGeometry | null = null;
let coinGeo: THREE.CylinderGeometry | null = null;
let columnGeo: THREE.CylinderGeometry | null = null;
let plusTex: THREE.Texture | null | undefined;
/** 白ぶちの太い十字(色は材質の色で付ける) */
function plusTexture(): THREE.Texture | null {
  if (plusTex !== undefined) return plusTex;
  if (typeof document === "undefined") return (plusTex = null);
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d");
  if (!g) return (plusTex = null);
  const arms = (inset: number) => {
    g.beginPath();
    g.rect(22 - inset, 6 - inset, 20 + inset * 2, 52 + inset * 2);
    g.rect(6 - inset, 22 - inset, 52 + inset * 2, 20 + inset * 2);
  };
  g.fillStyle = "rgba(20,60,40,0.9)";
  arms(2);
  g.fill();
  g.fillStyle = "#ffffff";
  arms(0);
  g.fill();
  return (plusTex = new THREE.CanvasTexture(cv));
}
let boxGeo: THREE.BoxGeometry | null = null;
const getBox = () => (boxGeo ??= new THREE.BoxGeometry(1, 1, 1));
const getBarrel = () => (barrelGeo ??= new THREE.CylinderGeometry(0.1, 0.1, 0.2, 10));
const getBall = () => (ballGeo ??= new THREE.SphereGeometry(0.12, 12, 8));
const getCoin = () => (coinGeo ??= new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12));
const getColumn = () => (columnGeo ??= new THREE.CylinderGeometry(0.1, 0.14, 1, 10, 1, true));

interface Emitter {
  item: PersistItem;
  /** 出し始めるまでの残り(秒) */
  wait: number;
  acc: number;
  /** 消えはじめてからの時間(null = 生きている) */
  dying: number | null;
  /** 出し始めてからの時間(秒) */
  life: number;
  /** 置物(停戦の膜・嵐の雲と暗い水面・凪の光る水面・霧の大きな靄)。無ければ null */
  deco: Deco | null;
}

/** 持続の置物。mats の不透明度は base × 出入りの割合 × 揺らぎ */
interface Deco {
  obj: THREE.Object3D;
  mats: { m: THREE.Material; base: number }[];
  /** 毎フレーム。t = 出してからの秒。戻り値 = 不透明度の揺らぎ(1 = そのまま) */
  anim?(t: number, obj: THREE.Object3D): number;
}

/** 置物が出てくる・消える時間(秒) */
const DECO_IN = 0.8;
/** 持続の嵐の稲妻の間隔(秒) */
export const STORM_BOLT_EVERY: readonly [number, number] = [6, 12];

const rand = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

let discGeo: THREE.CircleGeometry | null = null;
const getDisc = () => (discGeo ??= new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2));
let shaftGeo: THREE.CylinderGeometry | null = null;
const getShaft = () => (shaftGeo ??= new THREE.CylinderGeometry(0.12, 0.5, 1, 16, 1, true).translate(0, 0.5, 0));
let domeGeo: THREE.SphereGeometry | null = null;
const getDome = () => (domeGeo ??= new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2));
let ringGeo: THREE.RingGeometry | null = null;
const getRing = () => (ringGeo ??= new THREE.RingGeometry(0.72, 1, 28).rotateX(-Math.PI / 2));

export class CardFxLayer {
  readonly group = new THREE.Group();
  /** 持続の演出の粒子(戦闘の粒子とは別のプール) */
  readonly persistPool = new ParticlePool(PERSIST_PARTICLE_CAP);
  private emitters = new Map<string, Emitter>();
  private props: Prop[] = [];
  private rings: { mesh: THREE.Mesh; age: number; life: number; r0: number; r1: number }[] = [];
  private rnd = rand(4242);
  /** 次の持続の稲妻までの秒 */
  private boltIn = 4;
  private seq = 1;

  /** pool = 発動に使う粒子(戦闘と共用のプール) */
  constructor(
    private host: CardFxHost,
    private pool: ParticlePool,
  ) {
    this.group.add(this.persistPool.group);
  }

  // ------------------------------------------------------------ ③ 持続

  /**
   * 出すべき持続の演出を渡す。増えた分は delay 秒後に出し始め(発動の演出が終わってから)、減った分はゆっくり消す。
   * 「動きなし」では空の一覧を渡す(全部消える)。
   */
  sync(items: readonly PersistItem[], delay = 0): void {
    const want = new Map(items.map((i) => [i.key, i]));
    for (const [key, em] of this.emitters) {
      const next = want.get(key);
      if (next) {
        em.item = next; // 位置(艦の移動)などは新しい方に
        em.dying = null;
      } else if (em.dying === null) em.dying = 0;
    }
    for (const [key, item] of want) {
      if (this.emitters.has(key)) continue;
      const em: Emitter = { item, wait: delay, acc: this.rnd() * EMIT_EVERY[item.look], dying: null, life: 0, deco: null };
      this.emitters.set(key, em);
    }
  }

  /** いま出している持続の演出の key(確認用) */
  activeKeys(): string[] {
    return [...this.emitters.entries()].filter(([, e]) => e.dying === null).map(([k]) => k);
  }

  private where(u: FxUnit): THREE.Vector3 | null {
    if ("ship" in u.ref) {
      const o = this.host.shipObject(u.ref.ship);
      return o ? o.position.clone() : null;
    }
    return this.host.tileWorld(u.tile);
  }

  /** 艦の前の向き(水平)。艦でなければ +x */
  private forward(u: FxUnit): THREE.Vector3 {
    if ("ship" in u.ref) {
      const o = this.host.shipObject(u.ref.ship);
      if (o) return new THREE.Vector3(Math.cos(o.rotation.y), 0, -Math.sin(o.rotation.y));
    }
    return new THREE.Vector3(1, 0, 0);
  }

  private tickProps(dt: number): void {
    for (const pr of [...this.props]) {
      pr.age += dt;
      if (pr.age < pr.delay) {
        pr.obj.visible = false;
        continue;
      }
      const k = (pr.age - pr.delay) / pr.life;
      if (k >= 1) {
        this.dropProp(pr);
        continue;
      }
      pr.obj.visible = true;
      pr.tick(k, pr.obj, pr.mats[0] as THREE.MeshBasicMaterial);
    }
  }

  private dropProp(pr: Prop): void {
    this.props = this.props.filter((x) => x !== pr);
    this.group.remove(pr.obj);
    for (const m of pr.mats) m.dispose();
  }

  /** 立体を 1 つ足す(上限まで)。geo = 形、tick で動かす。obj は最初は見えない */
  private addProp(geo: THREE.BufferGeometry, color: number, scale: THREE.Vector3, delay: number, life: number, tick: Prop["tick"]): Prop | null {
    if (this.props.length >= PROP_CAP) return null;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.copy(scale);
    mesh.raycast = () => {};
    mesh.renderOrder = 5;
    mesh.visible = false;
    this.group.add(mesh);
    const pr: Prop = { obj: mesh, mats: [mat], age: 0, delay, life, tick };
    this.props.push(pr);
    return pr;
  }

  /** 緑の十字(常にこちらを向く板)。ゆっくり立ちのぼって消える。回復の印 */
  private addCross(at: THREE.Vector3, color: number, delay: number): void {
    if (this.props.length >= PROP_CAP) return;
    const mat = new THREE.SpriteMaterial({ color, map: plusTexture(), transparent: true, depthWrite: false, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.raycast = () => {};
    sp.renderOrder = 7;
    sp.visible = false;
    this.group.add(sp);
    this.props.push({
      obj: sp,
      mats: [mat],
      age: 0,
      delay,
      life: 1.1,
      tick: (k, o) => {
        o.position.set(at.x, at.y + 0.9 + k * 0.7, at.z);
        o.scale.setScalar(0.45 + 0.35 * Math.min(1, k * 3));
        mat.opacity = k < 0.55 ? 1 : (1 - k) / 0.45;
      },
    });
  }

  private tickPersistent(dt: number): void {
    const storms: THREE.Vector3[] = [];
    for (const [key, em] of this.emitters) {
      if (em.dying !== null) {
        em.dying += dt;
        this.fadeDeco(em, Math.max(0, 1 - em.dying / FADE_OUT));
        if (em.dying >= FADE_OUT) {
          this.dropDeco(em);
          this.emitters.delete(key);
        }
        continue;
      }
      if (em.wait > 0) {
        em.wait -= dt;
        continue;
      }
      const at = this.where(em.item.unit);
      if (!at) continue;
      em.life += dt;
      this.placeDeco(em, at);
      if (em.item.look === "rain") storms.push(at);
      em.acc += dt;
      const every = EMIT_EVERY[em.item.look];
      while (em.acc >= every) {
        em.acc -= every;
        this.emitPersistent(em.item, at);
      }
    }
    // 嵐: ときどき、どれか 1 隻の雲から稲妻(弱め)
    if (storms.length === 0) this.boltIn = STORM_BOLT_EVERY[0] * 0.6;
    else if ((this.boltIn -= dt) <= 0) {
      this.boltIn = STORM_BOLT_EVERY[0] + this.rnd() * (STORM_BOLT_EVERY[1] - STORM_BOLT_EVERY[0]);
      const at = storms[Math.floor(this.rnd() * storms.length)]!;
      this.bolt(at, 0.8);
      this.host.flash?.(0.35);
      this.host.sfx?.("thunder", 0.4);
    }
  }

  /** 持続の置物を作る(なければ)・動かす */
  private placeDeco(em: Emitter, at: THREE.Vector3): void {
    em.deco ??= this.makeDeco(em.item);
    const d = em.deco;
    if (!d) return;
    d.obj.position.copy(at);
    const wob = d.anim?.(em.life, d.obj) ?? 1;
    this.fadeDeco(em, Math.min(1, em.life / DECO_IN) * wob);
  }

  private fadeDeco(em: Emitter, k: number): void {
    for (const { m, base } of em.deco?.mats ?? []) (m as THREE.MeshBasicMaterial).opacity = base * k;
  }

  private makeDeco(item: PersistItem): Deco | null {
    const flat = (color: number, opacity: number, radius: number, additive = false) => {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, ...(additive ? { blending: THREE.AdditiveBlending } : {}) });
      const mesh = new THREE.Mesh(getDisc(), m);
      mesh.scale.setScalar(radius);
      mesh.position.y = 0.025;
      mesh.raycast = () => {};
      mesh.renderOrder = 4;
      return { mesh, mat: { m: m as THREE.Material, base: opacity } };
    };
    const puff = (color: number, opacity: number, size: number, x: number, y: number, z: number) => {
      const map = softTexture();
      const m = new THREE.SpriteMaterial({ color, transparent: true, opacity: 0, depthWrite: false, ...(map ? { map } : {}) });
      const sp = new THREE.Sprite(m);
      sp.scale.set(size, size * 0.62, 1);
      sp.position.set(x, y, z);
      sp.raycast = () => {};
      sp.renderOrder = 6;
      return { sp, mat: { m: m as THREE.Material, base: opacity } };
    };
    const g = new THREE.Group();
    const mats: Deco["mats"] = [];
    const seed = this.rnd() * 10;
    switch (item.look) {
      case "shield": {
        const m = new THREE.MeshBasicMaterial({ color: item.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
        const dome = new THREE.Mesh(getDome(), m);
        dome.raycast = () => {};
        dome.renderOrder = 5;
        dome.scale.setScalar(0.75);
        g.add(dome);
        mats.push({ m, base: 0.16 });
        break;
      }
      case "rain": {
        // 艦の上の黒い雲(3 つの塊)と、暗く荒れた水面
        const water = flat(0x020810, 0.28, 0.7);
        g.add(water.mesh);
        mats.push(water.mat);
        for (const [x, y, z, sz, col] of [[-0.25, 1.2, 0.05, 0.95, 0x5d6878], [0.22, 1.26, -0.08, 0.85, 0x6b7686], [0.0, 1.36, 0.12, 0.75, 0x7f8a99], [0.05, 1.18, -0.2, 0.7, 0x4e5868]] as const) {
          const p = puff(col, 0.85, sz, x, y, z);
          g.add(p.sp);
          mats.push(p.mat);
        }
        break;
      }
      case "calm": {
        // 艦の周りの水面が金色に穏やかに光る
        const water = flat(0xffc860, 0.11, 0.7, true);
        g.add(water.mesh);
        mats.push(water.mat);
        break;
      }
      case "mist": {
        // 艦を包む大きな靄(2 つがゆっくり回る)
        for (const i of [0, 1]) {
          const p = puff(item.color, 0.2, 1.7, 0, 0.3 + i * 0.12, 0);
          g.add(p.sp);
          mats.push(p.mat);
        }
        break;
      }
      case "pulse": {
        // 金鉱山がゆっくり金色に脈打つ(加算の光の玉)
        const map = softTexture();
        const m = new THREE.SpriteMaterial({ color: item.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, ...(map ? { map } : {}) });
        const sp = new THREE.Sprite(m);
        sp.scale.set(1.5, 1.0, 1);
        sp.position.y = 0.3;
        sp.raycast = () => {};
        sp.renderOrder = 6;
        g.add(sp);
        mats.push({ m, base: 0.5 });
        break;
      }
      default:
        return null;
    }
    this.group.add(g);
    const look = item.look;
    return {
      obj: g,
      mats,
      anim: (t, o) => {
        if (look === "rain") {
          o.children.forEach((c, i) => i > 0 && (c.position.x += Math.sin(t * 0.6 + i + seed) * 0.0015));
          return 1;
        }
        if (look === "mist") {
          o.children.forEach((c, i) => c.position.set(Math.cos(t * 0.25 + i * Math.PI + seed) * 0.3, c.position.y, Math.sin(t * 0.25 + i * Math.PI + seed) * 0.3));
          return 0.85 + 0.15 * Math.sin(t * 0.7 + seed);
        }
        if (look === "calm") return 0.7 + 0.3 * Math.sin(t * 1.3 + seed);
        if (look === "pulse") return 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + seed));
        return 1;
      },
    };
  }

  private dropDeco(em: Emitter): void {
    if (!em.deco) return;
    this.group.remove(em.deco.obj);
    for (const { m } of em.deco.mats) m.dispose();
    em.deco = null;
  }

  /** 稲妻: 雲(at の上)から水面へ、ぎざぎざの光の線。一瞬で消える */
  private bolt(at: THREE.Vector3, power: number): void {
    if (this.props.length >= PROP_CAP) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0xeaf2ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const g = new THREE.Group();
    const pts: THREE.Vector3[] = [];
    const top = at.y + 1.25;
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const sway = i === 0 || i === steps ? 0 : 0.22;
      pts.push(new THREE.Vector3(at.x + (this.rnd() - 0.5) * sway, top - (top - at.y - 0.05) * k, at.z + (this.rnd() - 0.5) * sway));
    }
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < steps; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(getBox(), mat);
      m.scale.set(0.035, len, 0.035);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
      m.raycast = () => {};
      m.renderOrder = 7;
      g.add(m);
    }
    g.visible = false;
    this.group.add(g);
    this.pool.spawn({ pos: new THREE.Vector3(at.x, at.y + 1.2, at.z), life: 0.25, size0: 1.6 * power, size1: 2.0 * power, color: 0xf4f8ff, additive: true, opacity0: 0.8 * power, opacity1: 0 });
    this.props.push({
      obj: g,
      mats: [mat],
      age: 0,
      delay: 0,
      life: 0.4,
      tick: (k) => {
        // ぱっ・ちら・ぱっ と 2 度光る
        mat.opacity = power * (k < 0.25 ? 1 : k < 0.4 ? 0.15 : k < 0.55 ? 0.9 : Math.max(0, (1 - k) / 0.45) * 0.6);
      },
    });
  }

  /** 持続の粒 1 つ(弱く・小さく。盤面が見づらくならないように) */
  private emitPersistent(item: PersistItem, at: THREE.Vector3): void {
    const r = this.rnd;
    const P = this.persistPool;
    const jitter = (s: number) => new THREE.Vector3((r() - 0.5) * s, 0, (r() - 0.5) * s);
    const c = item.color;
    switch (item.look) {
      case "mist":
        // 低く漂う薄い靄
        P.spawn({ pos: at.clone().add(jitter(1.0)).setY(at.y + 0.1 + r() * 0.15), vel: new THREE.Vector3((r() - 0.5) * 0.12, 0.01, (r() - 0.5) * 0.12), life: 3.2, size0: 0.6, size1: 1.3, color: c, aspect: 0.55, ...fadeInOut(0.22) });
        return;
      case "rain":
        // 雲の下から落ちる雨のすじ(縦長)と、ときどき水面の白波
        P.spawn({ pos: at.clone().add(jitter(0.9)).setY(at.y + 1.1), vel: new THREE.Vector3(0.25, -3.2, 0), life: 0.32, size0: 0.034, size1: 0.03, aspect: 6, color: 0xe2ecf8, opacity0: 0.9, opacity1: 0.45 });
        if (r() < 0.12) P.spawn({ pos: at.clone().add(jitter(1.1)).setY(at.y + 0.04), life: 0.7, size0: 0.05, size1: 0.2, aspect: 0.4, color: 0xe8f0f8, opacity0: 0.55, opacity1: 0 });
        return;
      case "calm":
        // 水面にきらめく金の点
        P.spawn({ pos: at.clone().add(jitter(1.1)).setY(at.y + 0.05), life: 1.2, size0: 0.04, size1: 0.12, color: c, additive: true, ...fadeInOut(0.7) });
        return;
      case "smoke":
        P.spawn({ pos: at.clone().add(jitter(0.4)).setY(at.y + 0.2), vel: new THREE.Vector3((r() - 0.5) * 0.15, 0.06, (r() - 0.5) * 0.15), life: 2.0, size0: 0.35, size1: 0.75, color: c, ...fadeInOut(0.6) });
        return;
      case "wake": {
        // 艦尾から後ろへ長く伸びる航跡
        const fwd = this.forward(item.unit);
        const back = 0.35 + r() * 0.9;
        P.spawn({ pos: at.clone().addScaledVector(fwd, -back).add(jitter(0.18)).setY(at.y + 0.04), vel: fwd.clone().multiplyScalar(-0.25), life: 1.2, size0: 0.08, size1: 0.22, color: c, ...fadeInOut(0.55) });
        return;
      }
      case "pulse": {
        // 金鉱山の上にときどき浮かぶ金の粒(光の脈は置物)
        P.spawn({ pos: at.clone().add(jitter(0.5)).setY(at.y + 0.3), vel: new THREE.Vector3(0, 0.3, 0), life: 1.2, size0: 0.07, size1: 0.04, color: c, additive: true, ...fadeInOut(0.8) });
        return;
      }
      case "current": {
        // 艦の下を前へゆるやかに流れる青い線
        const fwd = this.forward(item.unit);
        const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
        P.spawn({ pos: at.clone().addScaledVector(fwd, -0.9).addScaledVector(side, (r() - 0.5) * 0.9).setY(at.y + 0.04), vel: fwd.clone().multiplyScalar(1.5), life: 1.2, size0: 0.07, size1: 0.1, aspect: 0.6, color: c, additive: true, ...fadeInOut(0.55) });
        return;
      }
      case "ember": {
        // 砲口の小さな火(揺れる)
        const fwd = this.forward(item.unit);
        P.spawn({ pos: at.clone().addScaledVector(fwd, 0.4 + r() * 0.1).add(jitter(0.08)).setY(at.y + 0.36), vel: new THREE.Vector3(0, 0.12, 0), life: 0.6, size0: 0.24, size1: 0.06, color: c, color1: 0xffffff, additive: true, opacity0: 0.9, opacity1: 0 });
        return;
      }
      case "shield":
        P.spawn({ pos: at.clone().add(jitter(0.9)).setY(at.y + 0.3 + r() * 0.4), life: 1.2, size0: 0.05, size1: 0.12, color: c, additive: true, ...fadeInOut(0.6) });
        return;
      default:
        P.spawn({ pos: at.clone().add(jitter(0.35)).setY(at.y + 0.25), vel: new THREE.Vector3(0, 0.25, 0), life: 1.1, size0: 0.06, size1: 0.14, color: c, additive: true, ...fadeInOut(0.75) });
        return;
    }
  }

  // ------------------------------------------------------------ ② 発動

  /** 発動の合図を再生する。出す先は上限まで */
  cast(cue: Extract<Cue, { kind: "cardFx" }>): CardCuePlayer {
    const units = cue.units.slice(0, CAST_UNIT_CAP);
    const r = rand(this.seq++ * 977);
    const P = this.pool;
    const spots = units.map((u) => ({ u, at: this.where(u), fwd: this.forward(u) }));
    let started = false;
    let healed = false;
    let flashed = false;
    let acc = 0;
    let n = 0;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const j = (sz: number) => V((r() - 0.5) * sz, 0, (r() - 0.5) * sz);
    const c = cue.color;
    /** 輪の大きさ(始め・終わり)。null = 輪なし */
    const RING: Partial<Record<FxLook, [number, number] | null>> = { mist: [0.15, 1.1], rain: [0.15, 1.1], volley: [0.2, 1.0], pierce: [0.15, 0.5], gust: null, minedrop: null, repair: [0.15, 0.7], supply: [0.2, 0.8], coins: [0.2, 0.8], powder: [0.2, 0.8], goldglow: null, current: null, torpwake: null, turret: [0.1, 0.5], shield: [0.3, 1.5] };

    const start = () => {
      started = true;
      const snd = cardFx(cue.defId).sound;
      if (snd && snd !== "cast") this.host.sfx?.(snd);
      const ring = RING[cue.look] === undefined ? [0.15, 0.75] : RING[cue.look];
      if (ring) for (const { at } of spots) if (at) this.ring(at.clone().setY(at.y + 0.03), ring[0]!, ring[1]!, Math.min(1.2, cue.dur * 0.8), c);
      spots.forEach(({ at, fwd }, i) => {
        if (!at) return;
        switch (cue.look) {
          case "repair":
            this.addCross(at, c, 0.05 + i * 0.05);
            return;
          case "powder": {
            // 火薬の樽が母港の上にふわりと浮かび、火花が散る
            for (let m = 0; m < 3; m++) this.floatBarrel(at, V((m - 1) * 0.35, 0, ((m * 7) % 3 - 1) * 0.15), 0.05 + m * 0.18, c);
            for (let m = 0; m < 8; m++) P.spawn({ pos: at.clone().add(j(0.8)).setY(at.y + 0.5 + r() * 0.3), vel: V((r() - 0.5) * 0.4, 0.5 + r() * 0.4, (r() - 0.5) * 0.4), life: 0.8, size0: 0.08, size1: 0.02, color: 0xffd080, color1: c, additive: true, opacity0: 1, opacity1: 0, delay: 0.1 + r() * 0.5 });
            return;
          }
          case "goldglow": {
            // 鉱山が順番に金色に光り、金貨が浮かぶ
            const d = i * 0.25;
            this.ring(at.clone().setY(at.y + 0.03), 0.15, 1.1, 0.9, c, d);
            P.spawn({ pos: at.clone().setY(at.y + 0.4), life: 0.7, size0: 0.8, size1: 1.8, color: 0xfff1b0, color1: c, additive: true, opacity0: 0.9, opacity1: 0, delay: d });
            for (let m = 0; m < 4; m++) P.spawn({ pos: at.clone().add(j(0.5)).setY(at.y + 0.3), vel: V((r() - 0.5) * 0.2, 0.7 + r() * 0.3, (r() - 0.5) * 0.2), life: 1.0, size0: 0.14, size1: 0.1, color: 0xffd24a, color1: 0xfff1b0, additive: true, opacity0: 1, opacity1: 0, delay: d + m * 0.1 });
            return;
          }
          case "current": {
            // 艦の下を青い流れの帯が 艦首へ向かって走る
            const side = V(-fwd.z, 0, fwd.x);
            for (let m = 0; m < 12; m++) P.spawn({ pos: at.clone().addScaledVector(fwd, -1.0).addScaledVector(side, (r() - 0.5) * 0.9).setY(at.y + 0.04), vel: fwd.clone().multiplyScalar(2.6), life: 0.8, size0: 0.1, size1: 0.14, aspect: 0.5, color: 0xcfeaff, color1: c, additive: true, opacity0: 0.8, opacity1: 0, delay: r() * 0.5 });
            return;
          }
          case "torpwake": {
            // 白い航跡の輪が 3 つ続けて広がり、艦尾に白い泡の筋
            for (let m = 0; m < 3; m++) this.ring(at.clone().setY(at.y + 0.03), 0.1, 0.9 + m * 0.2, 0.9, c, i * 0.05 + m * 0.18);
            for (let m = 0; m < 8; m++) P.spawn({ pos: at.clone().addScaledVector(fwd, -0.3 - m * 0.12).add(j(0.1)).setY(at.y + 0.04), vel: fwd.clone().multiplyScalar(-0.5), life: 0.9, size0: 0.1, size1: 0.26, color: c, opacity0: 0.85, opacity1: 0, delay: m * 0.04 });
            return;
          }
          case "turret": {
            // 主砲塔が 2 度ぴかっと金色に光る
            const turret = at.clone().addScaledVector(fwd, 0.15).setY(at.y + 0.38);
            for (let m = 0; m < 2; m++) P.spawn({ pos: turret, life: 0.35, size0: 0.4, size1: 1.1, color: 0xfff1b0, color1: c, additive: true, opacity0: 1, opacity1: 0, delay: m * 0.3 });
            for (let m = 0; m < 6; m++) P.spawn({ pos: turret.clone().add(j(0.2)), vel: V((r() - 0.5) * 0.8, 0.5 + r() * 0.5, (r() - 0.5) * 0.8), life: 0.7, size0: 0.08, size1: 0.02, color: c, additive: true, opacity0: 1, opacity1: 0, delay: r() * 0.5 });
            return;
          }
          case "shield":
            // 平和の膜がふわっと広がる: 白い光が母港から湧く
            for (let m = 0; m < 10; m++) P.spawn({ pos: at.clone().add(j(1.4)).setY(at.y + 0.2 + r() * 0.5), vel: V(0, 0.3 + r() * 0.3, 0), life: 1.2, size0: 0.06, size1: 0.18, color: c, additive: true, opacity0: 0.9, opacity1: 0, delay: r() * 0.6 });
            return;
          case "mist":
            // 艦の周りに白い霧がふくらむ
            for (let m = 0; m < 5; m++) P.spawn({ pos: at.clone().add(j(0.6)).setY(at.y + 0.2 + r() * 0.2), vel: j(0.5).setY(0.04), life: 1.7, size0: 0.4, size1: 2.0, aspect: 0.6, color: c, opacity0: 0.5, opacity1: 0, delay: i * 0.05 + m * 0.08 });
            return;
          case "rain":
            // 艦の上に黒い雲が湧く
            for (let m = 0; m < 4; m++) P.spawn({ pos: at.clone().add(j(0.9)).setY(at.y + 1.3 + r() * 0.15), vel: V(0, 0, 0).sub(j(0.9)).multiplyScalar(0.5).setY(0), life: 1.5, size0: 0.4, size1: 1.0, aspect: 0.65, color: 0x3a4556, color1: 0x1c2430, opacity0: 0.85, opacity1: 0, delay: i * 0.04 + m * 0.06 });
            return;
          case "calm":
            // 金色の光がさす(上からの光の柱)
            this.addShaft(at, c, i * 0.06);
            return;
          case "volley": {
            // 砲口が少しずつずれて一斉に光る(閃光 + 前へ飛ぶ火花)
            const d = i * 0.07;
            const muzzle = at.clone().addScaledVector(fwd, 0.45).setY(at.y + 0.35);
            P.spawn({ pos: muzzle, life: 0.22, size0: 1.2, size1: 2.2, color: 0xfff1cc, color1: c, additive: true, opacity0: 1, opacity1: 0, delay: d });
            for (let m = 0; m < 5; m++) P.spawn({ pos: muzzle.clone().add(j(0.1)), vel: fwd.clone().multiplyScalar(1.5 + r() * 1.5).add(V((r() - 0.5) * 0.8, 0.2 + r() * 0.3, (r() - 0.5) * 0.8)), life: 0.5, size0: 0.18, size1: 0.05, color: 0xffb060, color1: c, additive: true, opacity0: 1, opacity1: 0, delay: d });
            P.spawn({ pos: muzzle.clone().addScaledVector(fwd, 0.15), vel: fwd.clone().multiplyScalar(0.3), life: 0.9, size0: 0.5, size1: 1.1, color: 0x80868f, opacity0: 0.5, opacity1: 0, delay: d + 0.08 });
            return;
          }
          case "pierce": {
            // 砲身が光り、金の矢が前へ走る
            const muzzle = at.clone().addScaledVector(fwd, 0.4).setY(at.y + 0.35);
            P.spawn({ pos: muzzle, life: 0.35, size0: 0.7, size1: 1.3, color: 0xfff6c8, color1: c, additive: true, opacity0: 1, opacity1: 0 });
            for (let m = 0; m < 9; m++) P.spawn({ pos: muzzle.clone().addScaledVector(fwd, 0.05 * m), vel: fwd.clone().multiplyScalar(5.5), life: 0.32, size0: 0.22 - m * 0.012, size1: 0.05, color: 0xffffff, color1: c, additive: true, opacity0: 1, opacity1: 0, delay: m * 0.025 });
            return;
          }
          case "gust": {
            // 艦尾へ流れる青い風の線
            for (let m = 0; m < 10; m++) {
              const side = V(-fwd.z, 0, fwd.x).multiplyScalar((r() - 0.5) * 0.7);
              P.spawn({ pos: at.clone().addScaledVector(fwd, -0.1 - r() * 0.5).add(side).setY(at.y + 0.1 + r() * 0.35), vel: fwd.clone().multiplyScalar(-(2.2 + r())), life: 0.55, size0: 0.15, size1: 0.04, color: 0xffffff, color1: c, additive: true, opacity0: 0.9, opacity1: 0, delay: r() * 0.4 });
            }
            return;
          }
          case "supply":
            // 樽が桟橋に落ちて積まれる
            for (let m = 0; m < 4; m++) this.dropBarrel(at, V(((m % 2) - 0.5) * 0.4 + (r() - 0.5) * 0.1, 0, (Math.floor(m / 2) - 0.5) * 0.4 + (r() - 0.5) * 0.1), 0.1 + m * 0.2, c);
            return;
          case "minedrop":
            this.dropMine(at, 0.1);
            return;
          case "coins": {
            const per = Math.max(2, Math.min(8, Math.floor(24 / spots.length)));
            for (let m = 0; m < per; m++) this.dropCoin(at, j(0.7), 0.05 + (m / per) * 0.7 + r() * 0.1);
            return;
          }
        }
      });
    };

    /** 連続して出す粒(発動の間じゅう) */
    const burst = (at: THREE.Vector3, k: number) => {
      const spec = (sp: ParticleSpec) => P.spawn(sp);
      switch (cue.look) {
        case "mist":
          spec({ pos: at.clone().add(j(0.6)).setY(at.y + 0.15), vel: V((r() - 0.5) * 0.4, 0.05, (r() - 0.5) * 0.4), life: 1.4, size0: 0.3, size1: 1.0, color: c, opacity0: 0.55, opacity1: 0 });
          return;
        case "rain":
          // 強い雨(雲が湧いてから)
          if (k < 0.2) return;
          for (let m = 0; m < 2; m++) spec({ pos: at.clone().add(j(0.9)).setY(at.y + 1.15), vel: V(0.3, -3.6, 0), life: 0.3, size0: 0.03, size1: 0.026, aspect: 7, color: 0xd2e0f2, opacity0: 0.85, opacity1: 0.4 });
          return;
        case "calm":
          spec({ pos: at.clone().add(j(1.2)).setY(at.y + 0.05), life: 1.0, size0: 0.05, size1: 0.16, color: c, additive: true, opacity0: 0.9, opacity1: 0 });
          return;
        case "smoke":
          spec({ pos: at.clone().add(j(0.3)).setY(at.y + 0.2), vel: V((r() - 0.5) * 0.6, 0.15, (r() - 0.5) * 0.6), life: 1.5, size0: 0.25, size1: 0.9, color: c, opacity0: 0.8, opacity1: 0, drag: 1.2 });
          return;
        case "wake":
          spec({ pos: at.clone().add(j(0.5)).setY(at.y + 0.05), vel: V((r() - 0.5) * 0.6, 0.05, (r() - 0.5) * 0.6), life: 0.9, size0: 0.08, size1: 0.3, color: c, opacity0: 0.8, opacity1: 0 });
          return;
        case "repair":
          // 緑の光が立ちのぼり、鉄の粒が降りる
          spec({ pos: at.clone().add(j(0.45)).setY(at.y + 0.1), vel: V((r() - 0.5) * 0.2, 0.7 + r() * 0.4, (r() - 0.5) * 0.2), life: 0.9, size0: 0.08, size1: 0.18, color: c, color1: 0xffffff, additive: true, opacity0: 1, opacity1: 0, drag: 0.8 });
          if (n++ % 2 === 0) spec({ pos: at.clone().add(j(0.5)).setY(at.y + 1.1), vel: V(0, -0.3, 0), life: 0.8, size0: 0.07, size1: 0.05, color: 0xb8bec6, opacity0: 1, opacity1: 0.3, gravity: 1.2 });
          return;
        case "volley":
        case "pierce":
        case "gust":
        case "supply":
        case "minedrop":
        case "coins":
        case "powder":
        case "goldglow":
        case "current":
        case "torpwake":
        case "turret":
          return; // 始めに出す立体と粒だけ
        default:
          // glow / sparkle / calm / shield: 立ちのぼる光の粒
          spec({ pos: at.clone().add(j(0.4)).setY(at.y + 0.1), vel: V((r() - 0.5) * 0.2, 0.7 + r() * 0.4, (r() - 0.5) * 0.2), life: 0.9, size0: 0.08, size1: 0.18, color: c, color1: 0xffffff, additive: true, opacity0: 1, opacity1: 0, drag: 0.8 });
      }
    };
    const every = Math.max(0.05, cue.dur / 10);
    return {
      update: (local, dt) => {
        if (!started) start();
        const k = local / cue.dur;
        // 嵐の稲妻: 半ばで 1 回、白い閃光
        if (cue.look === "rain" && !flashed && k > 0.35) {
          flashed = true;
          spots.filter((x) => x.at).slice(0, 4).forEach(({ at }) => this.bolt(at!, 1));
          this.host.flash?.(0.9);
          this.host.sfx?.("thunder", 1);
        }
        // 修理: 半ばで HP の棒を上げる
        if (cue.heal && !healed && k > 0.4) {
          healed = true;
          this.host.showShipHp(cue.heal.shipId, cue.heal.hp);
        }
        if (k > 0.8) return;
        acc += dt;
        while (acc >= every) {
          acc -= every;
          for (const s of spots) {
            const at = "ship" in s.u.ref ? this.where(s.u) : s.at; // 艦は動いていれば追う
            if (at) burst(at, k);
          }
        }
      },
      end: () => {
        if (cue.heal && !healed) this.host.showShipHp(cue.heal.shipId, cue.heal.hp);
      },
    };
  }

  /** 上から差す光の柱(凪)。ふわっと出て、消える */
  private addShaft(at: THREE.Vector3, color: number, delay: number): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(getShaft(), mat);
    m.raycast = () => {};
    m.renderOrder = 6;
    m.visible = false;
    this.group.add(m);
    if (this.props.length >= PROP_CAP) return void this.group.remove(m), mat.dispose();
    this.props.push({
      obj: m,
      mats: [mat],
      age: 0,
      delay,
      life: 1.4,
      tick: (k, o) => {
        o.position.set(at.x, at.y, at.z);
        o.scale.set(0.75 + k * 0.3, 2.0, 0.75 + k * 0.3);
        mat.opacity = 0.17 * Math.sin(Math.min(1, k) * Math.PI);
      },
    });
  }

  // ---- 戦術カードの小道具(落ちてくる樽・玉・金貨など)

  /** 樽が母港のそばへ落ち、土ぼこりを上げ、しばらく積まれてから消える */
  private dropBarrel(at: THREE.Vector3, off: THREE.Vector3, delay: number, color: number): void {
    const x = at.x + off.x, z = at.z + off.z, y0 = at.y + 0.18;
    let landed = false;
    this.addProp(getBarrel(), color, new THREE.Vector3(1, 1, 1), delay, 1.0, (k, o, mat) => {
      const fall = Math.min(1, k / 0.3);
      o.position.set(x, y0 + (1 - fall * fall) * 1.5, z);
      if (fall >= 1 && !landed) {
        landed = true;
        for (let m = 0; m < 4; m++) this.pool.spawn({ pos: new THREE.Vector3(x, y0, z), vel: new THREE.Vector3((this.rnd() - 0.5) * 0.8, 0.1, (this.rnd() - 0.5) * 0.8), life: 0.6, size0: 0.15, size1: 0.4, color: 0xc9b48a, opacity0: 0.6, opacity1: 0, drag: 1.5 });
      }
      mat.opacity = k < 0.8 ? 1 : (1 - k) / 0.2;
    });
  }

  /** 火薬の樽: 母港の上にふわりと浮かび上がり、ゆらゆら揺れてから薄れる */
  private floatBarrel(at: THREE.Vector3, off: THREE.Vector3, delay: number, color: number): void {
    const x = at.x + off.x, z = at.z + off.z, y0 = at.y + 0.45;
    const ph = this.rnd() * 6;
    this.addProp(getBarrel(), color, new THREE.Vector3(1.1, 1.1, 1.1), delay, 1.3, (k, o, mat) => {
      o.position.set(x, y0 + Math.min(1, k * 2.5) * 0.35 + Math.sin(k * 7 + ph) * 0.03, z);
      o.rotation.set(Math.sin(k * 5 + ph) * 0.25, k * 2, Math.cos(k * 4 + ph) * 0.2);
      mat.opacity = k < 0.2 ? k / 0.2 : k < 0.75 ? 1 : (1 - k) / 0.25;
    });
  }

  /** 黒い玉が落ちて水に沈み、水柱が小さく上がる */
  private dropMine(at: THREE.Vector3, delay: number): void {
    const x = at.x, z = at.z, y0 = at.y + 0.05;
    let splashed = false;
    this.addProp(getBall(), 0x1a1f26, new THREE.Vector3(1, 1, 1), delay, 0.7, (k, o) => {
      const fall = Math.min(1, k / 0.5);
      o.position.set(x, y0 + (1 - fall * fall) * 1.6 - (k > 0.5 ? (k - 0.5) * 0.6 : 0), z);
      o.visible = k < 0.62;
      if (fall >= 1 && !splashed) {
        splashed = true;
        this.host.sfx?.("splash");
        this.ring(new THREE.Vector3(x, y0 + 0.03, z), 0.1, 0.6, 0.8, 0xdff1ff);
        for (let m = 0; m < 8; m++) this.pool.spawn({ pos: new THREE.Vector3(x, y0 + 0.1, z), vel: new THREE.Vector3((this.rnd() - 0.5) * 1.2, 1.4 + this.rnd(), (this.rnd() - 0.5) * 1.2), life: 0.7, size0: 0.08, size1: 0.05, color: 0xeaf6ff, opacity0: 0.9, opacity1: 0.2, gravity: 4 });
        this.addProp(getColumn(), 0xeaf6ff, new THREE.Vector3(1, 1, 1), 0, 0.6, (kk, oo, mm) => {
          const h = 0.9 * Math.sin(Math.min(1, kk) * Math.PI);
          oo.scale.set(1 + kk * 0.6, Math.max(0.01, h), 1 + kk * 0.6);
          oo.position.set(x, y0 + h / 2, z);
          mm.opacity = 0.7 * (1 - kk);
        });
      }
    });
  }

  /** 金貨が上から降り、回りながら落ちて光る */
  private dropCoin(at: THREE.Vector3, off: THREE.Vector3, delay: number): void {
    const x = at.x + off.x, z = at.z + off.z, y0 = at.y + 0.2;
    const spin = 4 + this.rnd() * 4;
    let landed = false;
    this.addProp(getCoin(), 0xffd24a, new THREE.Vector3(1, 1, 1), delay, 0.65, (k, o, mat) => {
      const fall = Math.min(1, k / 0.8);
      o.position.set(x, y0 + (1 - fall * fall) * 1.7, z);
      o.rotation.set(k * spin, 0, k * spin * 0.6);
      if (fall >= 1 && !landed) {
        landed = true;
        this.pool.spawn({ pos: new THREE.Vector3(x, y0 + 0.05, z), life: 0.35, size0: 0.1, size1: 0.35, color: 0xfff1b0, additive: true, opacity0: 0.9, opacity1: 0 });
      }
      mat.opacity = k < 0.8 ? 1 : (1 - k) / 0.2;
    });
  }

  /** 就役(水しぶき + 輪)・占領(持ち主の色の輪が 2 つ広がり、光の粒が立ちのぼる) */
  pop(at: THREE.Vector3, mode: "launch" | "capture", color: number): void {
    const P = this.pool;
    const r = this.rnd;
    if (mode === "launch") {
      this.ring(at.clone().setY(at.y + 0.03), 0.15, 0.9, 0.9, 0xdff1ff);
      for (let m = 0; m < 10; m++) P.spawn({ pos: at.clone().add(new THREE.Vector3((r() - 0.5) * 0.6, 0.1, (r() - 0.5) * 0.6)), vel: new THREE.Vector3((r() - 0.5) * 1.0, 1.3 + r() * 0.9, (r() - 0.5) * 1.0), life: 0.8, size0: 0.09, size1: 0.05, color: 0xeaf6ff, opacity0: 0.9, opacity1: 0.2, gravity: 4 });
      this.host.sfx?.("splash", 0.7);
      return;
    }
    for (let m = 0; m < 2; m++) this.ring(at.clone().setY(at.y + 0.03), 0.2, 1.3 + m * 0.3, 1.0, color, m * 0.2);
    for (let m = 0; m < 10; m++) P.spawn({ pos: at.clone().add(new THREE.Vector3((r() - 0.5) * 0.7, 0.2, (r() - 0.5) * 0.7)), vel: new THREE.Vector3(0, 0.6 + r() * 0.5, 0), life: 1.0, size0: 0.1, size1: 0.2, color, color1: 0xffffff, additive: true, opacity0: 1, opacity1: 0, delay: r() * 0.4 });
    this.host.sfx?.("rare", 0.6);
  }

  /** 水面に広がる輪 */
  private ring(at: THREE.Vector3, r0: number, r1: number, life: number, color: number, delay = 0): void {
    if (this.rings.length >= 24) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(getRing(), mat);
    mesh.position.copy(at);
    mesh.renderOrder = 5;
    mesh.raycast = () => {};
    mesh.visible = delay <= 0;
    this.group.add(mesh);
    this.rings.push({ mesh, age: -delay, life, r0, r1 });
  }

  private tickRings(dt: number): void {
    for (const g of [...this.rings]) {
      g.age += dt;
      if (g.age < 0) continue;
      g.mesh.visible = true;
      const k = g.age / g.life;
      if (k >= 1) {
        this.dropRing(g);
        continue;
      }
      const rr = g.r0 + (g.r1 - g.r0) * (1 - Math.pow(1 - k, 2));
      g.mesh.scale.set(rr, 1, rr);
      (g.mesh.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
    }
  }

  private dropRing(g: (typeof this.rings)[number]): void {
    this.rings = this.rings.filter((x) => x !== g);
    this.group.remove(g.mesh);
    (g.mesh.material as THREE.Material).dispose();
  }

  // ------------------------------------------------------------ 共通

  update(dt: number): void {
    this.persistPool.update(dt);
    if (dt <= 0) return;
    this.tickRings(dt);
    this.tickProps(dt);
    this.tickPersistent(dt);
  }

  /** 発動の飾り(輪)を消す。持続は残す(sync で決まる) */
  clearTransient(): void {
    for (const g of [...this.rings]) this.dropRing(g);
    for (const pr of [...this.props]) this.dropProp(pr);
  }

  /** 全部消す(盤面の作り直し・演出なし) */
  clear(): void {
    this.clearTransient();
    for (const em of this.emitters.values()) this.dropDeco(em);
    this.emitters.clear();
    this.persistPool.clear();
  }

  dispose(): void {
    this.clear();
    this.persistPool.dispose();
  }
}

/** 持続の粒の不透明度: peak から 0 へ薄れる(粒子のプールは直線の変化だけなので、出始めは控えめな peak にする) */
function fadeInOut(peak: number): Pick<ParticleSpec, "opacity0" | "opacity1"> {
  return { opacity0: peak, opacity1: 0 };
}
