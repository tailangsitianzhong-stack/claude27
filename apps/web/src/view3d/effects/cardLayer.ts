import * as THREE from "three";
import type { Coord } from "@kantai/core";
import type { FxLook, FxUnit, PersistItem } from "./cardFx";
import { ParticlePool, type ParticleSpec } from "./particles";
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
const EMIT_EVERY: Record<FxLook, number> = { glow: 0.5, mist: 0.45, rain: 0.12, calm: 0.6, sparkle: 0.55, smoke: 0.35, wake: 0.3, coins: 0.6, shield: 0.9 };

interface Emitter {
  item: PersistItem;
  /** 出し始めるまでの残り(秒) */
  wait: number;
  acc: number;
  /** 消えはじめてからの時間(null = 生きている) */
  dying: number | null;
  /** 膜(停戦など)の半透明の球。無ければ null */
  dome: THREE.Mesh | null;
}

const rand = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

let domeGeo: THREE.SphereGeometry | null = null;
const getDome = () => (domeGeo ??= new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2));
let ringGeo: THREE.RingGeometry | null = null;
const getRing = () => (ringGeo ??= new THREE.RingGeometry(0.72, 1, 28).rotateX(-Math.PI / 2));

export class CardFxLayer {
  readonly group = new THREE.Group();
  /** 持続の演出の粒子(戦闘の粒子とは別のプール) */
  readonly persistPool = new ParticlePool(PERSIST_PARTICLE_CAP);
  private emitters = new Map<string, Emitter>();
  private rings: { mesh: THREE.Mesh; age: number; life: number; r0: number; r1: number }[] = [];
  private rnd = rand(4242);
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
      const em: Emitter = { item, wait: delay, acc: this.rnd() * EMIT_EVERY[item.look], dying: null, dome: null };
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

  private tickPersistent(dt: number): void {
    for (const [key, em] of this.emitters) {
      if (em.dying !== null) {
        em.dying += dt;
        if (em.dome) (em.dome.material as THREE.MeshBasicMaterial).opacity = 0.16 * Math.max(0, 1 - em.dying / FADE_OUT);
        if (em.dying >= FADE_OUT) {
          this.dropDome(em);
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
      if (em.item.look === "shield") this.placeDome(em, at);
      em.acc += dt;
      const every = EMIT_EVERY[em.item.look];
      while (em.acc >= every) {
        em.acc -= every;
        this.emitPersistent(em.item, at);
      }
    }
  }

  private placeDome(em: Emitter, at: THREE.Vector3): void {
    if (!em.dome) {
      const mat = new THREE.MeshBasicMaterial({ color: em.item.color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
      em.dome = new THREE.Mesh(getDome(), mat);
      em.dome.raycast = () => {};
      em.dome.renderOrder = 5;
      em.dome.scale.setScalar(0.75);
      this.group.add(em.dome);
    }
    em.dome.position.copy(at);
  }

  private dropDome(em: Emitter): void {
    if (!em.dome) return;
    this.group.remove(em.dome);
    (em.dome.material as THREE.Material).dispose();
    em.dome = null;
  }

  /** 持続の粒 1 つ(弱く・小さく。盤面が見づらくならないように) */
  private emitPersistent(item: PersistItem, at: THREE.Vector3): void {
    const r = this.rnd;
    const P = this.persistPool;
    const jitter = (s: number) => new THREE.Vector3((r() - 0.5) * s, 0, (r() - 0.5) * s);
    const c = item.color;
    switch (item.look) {
      case "mist":
        P.spawn({ pos: at.clone().add(jitter(0.8)).setY(at.y + 0.12), vel: new THREE.Vector3((r() - 0.5) * 0.1, 0.02, (r() - 0.5) * 0.1), life: 2.6, size0: 0.4, size1: 0.9, color: c, ...fadeInOut(0.35) });
        return;
      case "rain":
        // 艦の上の雲(ときどき)と、落ちる雨のすじ
        if (r() < 0.2) P.spawn({ pos: at.clone().add(jitter(0.5)).setY(at.y + 1.15), vel: new THREE.Vector3(0.05, 0, 0), life: 2.2, size0: 0.5, size1: 0.7, color: 0x4a5568, color1: 0x2d3748, ...fadeInOut(0.55) });
        P.spawn({ pos: at.clone().add(jitter(0.7)).setY(at.y + 1.05), vel: new THREE.Vector3(0.12, -2.4, 0), life: 0.4, size0: 0.05, size1: 0.04, color: 0xbcd0e8, opacity0: 0.7, opacity1: 0.2 });
        return;
      case "calm":
        P.spawn({ pos: at.clone().add(jitter(0.6)).setY(at.y + 0.06), life: 1.6, size0: 0.08, size1: 0.3, color: c, additive: true, ...fadeInOut(0.45) });
        return;
      case "smoke":
        P.spawn({ pos: at.clone().add(jitter(0.4)).setY(at.y + 0.2), vel: new THREE.Vector3((r() - 0.5) * 0.15, 0.06, (r() - 0.5) * 0.15), life: 2.0, size0: 0.35, size1: 0.75, color: c, ...fadeInOut(0.6) });
        return;
      case "wake":
        P.spawn({ pos: at.clone().add(jitter(0.5)).setY(at.y + 0.04), vel: new THREE.Vector3((r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2), life: 1.0, size0: 0.08, size1: 0.22, color: c, ...fadeInOut(0.55) });
        return;
      case "shield":
        P.spawn({ pos: at.clone().add(jitter(0.9)).setY(at.y + 0.3 + r() * 0.4), life: 1.2, size0: 0.05, size1: 0.12, color: c, additive: true, ...fadeInOut(0.6) });
        return;
      case "glow":
      case "sparkle":
      case "coins":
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
    const spots = units.map((u) => ({ u, at: this.where(u) }));
    let started = false;
    let healed = false;
    let flashed = false;
    let acc = 0;
    const start = () => {
      started = true;
      for (const { at } of spots) if (at) this.ring(at.clone().setY(at.y + 0.03), 0.15, cue.look === "mist" || cue.look === "rain" ? 1.1 : 0.75, Math.min(1.2, cue.dur * 0.8), cue.color);
    };
    const burst = (at: THREE.Vector3, k: number) => {
      const c = cue.color;
      const j = (s: number) => new THREE.Vector3((r() - 0.5) * s, 0, (r() - 0.5) * s);
      const spec = (s: ParticleSpec) => P.spawn(s);
      switch (cue.look) {
        case "mist":
          spec({ pos: at.clone().add(j(0.6)).setY(at.y + 0.15), vel: new THREE.Vector3((r() - 0.5) * 0.4, 0.05, (r() - 0.5) * 0.4), life: 1.4, size0: 0.3, size1: 1.0, color: c, opacity0: 0.55, opacity1: 0 });
          return;
        case "rain":
          if (k < 0.5) spec({ pos: at.clone().add(j(0.5)).setY(at.y + 1.25), vel: new THREE.Vector3((r() - 0.5) * 0.2, 0, 0), life: 1.3, size0: 0.4, size1: 0.8, color: 0x4a5568, color1: 0x1f2633, opacity0: 0.85, opacity1: 0 });
          spec({ pos: at.clone().add(j(0.6)).setY(at.y + 1.1), vel: new THREE.Vector3(0.15, -3, 0), life: 0.35, size0: 0.05, size1: 0.04, color: 0xcfe0f5, opacity0: 0.85, opacity1: 0.2 });
          return;
        case "smoke":
          spec({ pos: at.clone().add(j(0.3)).setY(at.y + 0.2), vel: new THREE.Vector3((r() - 0.5) * 0.6, 0.15, (r() - 0.5) * 0.6), life: 1.5, size0: 0.25, size1: 0.9, color: c, opacity0: 0.8, opacity1: 0, drag: 1.2 });
          return;
        case "coins":
          spec({ pos: at.clone().add(j(0.5)).setY(at.y + 1.0), vel: new THREE.Vector3(0, -0.3, 0), life: 0.9, size0: 0.1, size1: 0.08, color: c, additive: true, opacity0: 1, opacity1: 0.2, gravity: 1.5 });
          return;
        case "wake":
          spec({ pos: at.clone().add(j(0.5)).setY(at.y + 0.05), vel: new THREE.Vector3((r() - 0.5) * 0.6, 0.05, (r() - 0.5) * 0.6), life: 0.9, size0: 0.08, size1: 0.3, color: c, opacity0: 0.8, opacity1: 0 });
          return;
        default:
          // glow / sparkle / calm / shield: 立ちのぼる光の粒
          spec({ pos: at.clone().add(j(0.4)).setY(at.y + 0.1), vel: new THREE.Vector3((r() - 0.5) * 0.2, 0.7 + r() * 0.4, (r() - 0.5) * 0.2), life: 0.9, size0: 0.08, size1: 0.18, color: c, color1: 0xffffff, additive: true, opacity0: 1, opacity1: 0, drag: 0.8 });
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
          for (const { at } of spots) if (at) P.spawn({ pos: at.clone().setY(at.y + 0.9), life: 0.15, size0: 1.2, size1: 1.6, color: 0xf4f8ff, additive: true, opacity0: 0.9 });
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

  /** 水面に広がる輪 */
  private ring(at: THREE.Vector3, r0: number, r1: number, life: number, color: number): void {
    if (this.rings.length >= 16) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(getRing(), mat);
    mesh.position.copy(at);
    mesh.renderOrder = 5;
    mesh.raycast = () => {};
    this.group.add(mesh);
    this.rings.push({ mesh, age: 0, life, r0, r1 });
  }

  private tickRings(dt: number): void {
    for (const g of [...this.rings]) {
      g.age += dt;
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
    this.tickPersistent(dt);
  }

  /** 発動の飾り(輪)を消す。持続は残す(sync で決まる) */
  clearTransient(): void {
    for (const g of [...this.rings]) this.dropRing(g);
  }

  /** 全部消す(盤面の作り直し・演出なし) */
  clear(): void {
    this.clearTransient();
    for (const em of this.emitters.values()) this.dropDome(em);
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
