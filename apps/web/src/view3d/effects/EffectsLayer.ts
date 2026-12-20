import * as THREE from "three";
import type { Coord } from "@kantai/core";
import { DamageTexts } from "./damageText";
import type { SfxName } from "./sfx";
import { PLAYER_COLORS } from "../palette";
import { ParticlePool, softTexture } from "./particles";
import type { Cue, EffectPlan, UnitRef } from "./plan";
import { CHEST_COLORS } from "../palette";
import { CardFxLayer } from "./cardLayer";
import { MEDAL_COLORS, REFIT_COLOR } from "../models/decor";
import type { DecorBefore, ShipNote } from "./plan";

/** 演出が盤面に触るための窓口(GameView が用意する) */
export interface EffectsHost {
  /** マスの上面の中心(ワールド座標) */
  tileWorld(t: Coord): THREE.Vector3;
  /** 表示中の艦の模型(なければ null) */
  shipObject(id: string): THREE.Object3D | null;
  /** HP が最大の ratio 以下の艦・母港(煙を出す位置)。key は艦の ID か "hq<持ち主>"。lift = 煙の出る高さ */
  damagedUnits(ratio: number): { key: string; x: number; y: number; z: number; ratio: number; lift: number }[];
  /** 陥落した母港(廃墟)。煙の柱を立てる位置 */
  fallenHqs?(): { key: string; x: number; y: number; z: number }[];
  /** 陥落の演出中の母港の模型 */
  hqObject?(owner: number): THREE.Object3D | null;
  /** 母港を廃墟の模型に差し替える */
  ruinHq?(owner: number): void;
  /** カメラを母港へ寄せる。戻す関数を返す */
  cameraTo?(tile: Coord, distance: number): () => void;
  /** 「◯◯の母港が陥落」の帯を出す */
  announceHqFall?(owner: number): void;
  /** カードを出した帯(誰が・何を。docs/m14-card-effects.md の①) */
  announceCard?(player: number, defId: string): void;
  /** 勲章・改装の合図: 艦の飾りを盤面の状態にする(それまでは前の状態で見せている) */
  showShipDecor?(id: string): void;
  /** 勲章・改装の帯(誰の・どの艦が) */
  announceShip?(note: ShipNote): void;
  /** 効果音(設定がオフなら何もしない) */
  sfx?(name: SfxName, power?: number): void;
  /** 稲妻: 一瞬、盤面全体を明るくする(なくてもよい) */
  flash?(power: number): void;
  /** 艦の模型の全長(砲口の位置の見積もり用) */
  shipLength(id: string): number;
  /** 艦の HP の棒を、この値で見せる(着弾の瞬間に減らす) */
  showShipHp(id: string, hp: number): void;
  /** 母港の HP の棒を、この値で見せる */
  showHqHp(owner: number, hp: number): void;
  /** 沈み始め: ▼・HP の棒を消す */
  hideShipMarks(id: string): void;
  /** 沈み終わった(または打ち切り): 表示から外してよい */
  releaseShip(id: string): void;
}

/** 合図 1 つ分の再生。update は合図の始まりからの秒(local)で呼ぶ */
interface CuePlayer {
  update(local: number, dt: number): void;
  /** 打ち切り・終わり。最終の状態にする */
  end(): void;
}

interface Run {
  plan: EffectPlan;
  start: number | null;
  players: (CuePlayer | null)[];
  ended: boolean[];
  resolve: () => void;
}

/** 短時間だけ出す飾り(水の輪・航跡の線)。時間が来たら自分で消える */
interface Transient {
  obj: THREE.Object3D;
  age: number;
  life: number;
  /** k = 0..1 */
  tick: (k: number) => void;
}

const TRANSIENT_CAP = 10;

const easeInOut = (k: number) => k * k * (3 - 2 * k);

let flatGeo: THREE.PlaneGeometry | null = null;
/** 水面に寝かせた 1×1 の板(x 方向に伸ばして航跡の線に使う) */
function getFlat(): THREE.PlaneGeometry {
  return (flatGeo ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
}
let discGeo: THREE.CircleGeometry | null = null;
function getDisc(): THREE.CircleGeometry {
  return (discGeo ??= new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2));
}
let ringGeo: THREE.RingGeometry | null = null;
function getRing(): THREE.RingGeometry {
  return (ringGeo ??= new THREE.RingGeometry(0.72, 1, 28).rotateX(-Math.PI / 2));
}

const rand = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

/**
 * 戦闘の演出(docs/m9-effects.md)。planEffects の予定を、描画の時計に合わせて再生する。
 * 盤面の状態は変えない(艦の表示だけ host を通して触る)。
 */
export class EffectsLayer {
  readonly group = new THREE.Group();
  readonly particles = new ParticlePool();
  readonly texts = new DamageTexts();
  /** カードの発動と持続の演出(docs/m14-card-effects.md) */
  readonly cards: CardFxLayer;
  private transients: Transient[] = [];
  private runs: Run[] = [];
  private last: number | null = null;
  private seq = 1;

  constructor(private host: EffectsHost) {
    this.group.add(this.particles.group);
    this.group.add(this.texts.group);
    this.cards = new CardFxLayer(host, this.particles);
    this.group.add(this.cards.group);
  }

  /** 予定を再生する。全部終わったら(または打ち切られたら)解決する */
  play(plan: EffectPlan): Promise<void> {
    if (plan.cues.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.runs.push({ plan, start: null, players: plan.cues.map(() => null), ended: plan.cues.map(() => false), resolve });
    });
  }

  /** 再生中か */
  get busy(): boolean {
    return this.runs.length > 0;
  }

  update(t: number): void {
    const dt = this.last === null ? 0 : Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    for (const run of [...this.runs]) {
      if (run.start === null) run.start = t;
      const now = t - run.start;
      run.plan.cues.forEach((cue, i) => {
        if (run.ended[i] || now < cue.at) return;
        let p = run.players[i];
        if (!p) p = run.players[i] = this.startCue(cue);
        const local = now - cue.at;
        if (local >= cue.dur) {
          p.end();
          run.ended[i] = true;
        } else p.update(local, dt);
      });
      if (run.ended.every(Boolean)) this.finishRun(run);
    }
    this.particles.update(dt);
    this.texts.update(dt);
    this.cards.update(dt);
    this.tickTransients(dt);
    if (dt > 0) {
      this.damageSmoke(dt);
      this.ruinSmoke(dt);
    }
  }

  /** 全部を最終の状態へ飛ばして終える(霧の視点の切り替え・演出なしへの切り替えなど) */
  finishAll(): void {
    for (const run of [...this.runs]) {
      run.plan.cues.forEach((cue, i) => {
        if (run.ended[i]) return;
        (run.players[i] ?? this.startCue(cue)).end();
        run.ended[i] = true;
      });
      this.finishRun(run);
    }
    this.particles.clear();
    this.texts.clear();
    this.cards.clearTransient();
    for (const t of [...this.transients]) this.dropTransient(t);
  }

  dispose(): void {
    this.finishAll();
    this.particles.dispose();
    this.texts.dispose();
    this.cards.dispose();
  }

  // ------------------------------------------------------------ 飾り(輪・線・光の玉)

  /** 光る丸のスプライト(弾の芯)。粒子のプールを使わず、1 発ごとに作って消す */
  private sprite(color: number, size: number, additive: boolean): THREE.Sprite {
    const map = softTexture();
    const mat = new THREE.SpriteMaterial({ ...(map ? { map } : {}), color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(size, size, 1);
    sp.raycast = () => {};
    sp.renderOrder = 7;
    return sp;
  }

  /** 水面に広がる輪(水しぶき・波紋) */
  private ring(at: THREE.Vector3, r0: number, r1: number, life: number, color: number): void {
    if (this.transients.length >= TRANSIENT_CAP) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(getRing(), mat);
    m.position.copy(at);
    m.renderOrder = 5;
    m.raycast = () => {};
    this.group.add(m);
    this.transients.push({
      obj: m,
      age: 0,
      life,
      tick: (k) => {
        const r = r0 + (r1 - r0) * (1 - Math.pow(1 - k, 2));
        m.scale.set(r, 1, r);
        mat.opacity = 0.7 * (1 - k);
      },
    });
  }

  /** 物を時間をかけて薄くして消す */
  private fade(obj: THREE.Mesh, life: number): void {
    const mat = obj.material as THREE.MeshBasicMaterial;
    const o0 = mat.opacity;
    this.transients.push({ obj, age: 0, life, tick: (k) => (mat.opacity = o0 * (1 - k)) });
  }

  private tickTransients(dt: number): void {
    for (const t of [...this.transients]) {
      t.age += dt;
      if (t.age >= t.life) this.dropTransient(t);
      else t.tick(t.age / t.life);
    }
  }

  private dropTransient(t: Transient): void {
    this.transients = this.transients.filter((x) => x !== t);
    this.group.remove(t.obj);
    const m = t.obj as THREE.Mesh;
    (m.material as THREE.Material | undefined)?.dispose();
  }

  private finishRun(run: Run): void {
    this.runs = this.runs.filter((r) => r !== run);
    run.resolve();
  }

  // ------------------------------------------------------------ 合図ごとの演出

  private unitWorld(u: UnitRef, tile: Coord): THREE.Vector3 {
    if (typeof u === "string") {
      const o = this.host.shipObject(u);
      if (o) return o.position.clone();
    }
    return this.host.tileWorld(tile);
  }

  private startCue(cue: Cue): CuePlayer {
    switch (cue.kind) {
      case "shot": return this.shot(cue);
      case "impact": return this.impact(cue);
      case "sink": return this.sink(cue);
      case "hqFall": return this.hqFall(cue);
      case "pop": {
        const at = this.host.tileWorld(cue.tile);
        let started = false;
        return { update: () => { if (!started) { started = true; this.cards.pop(at, cue.mode, PLAYER_COLORS[cue.player % 4]!); } }, end: () => {} };
      }
      case "chestOpen": return this.chestOpen(cue);
      case "medal": return this.medal(cue);
      case "refit": return this.refit(cue);
      case "cardCast": return this.cardCast(cue);
      case "cardFx": return this.cards.cast(cue);
    }
  }

  /**
   * 狙う(艦の向きは変えない。砲口だけ目標へ向く)→ 発砲(閃光・反動・煙)→ 弾が弧を描いて飛ぶ(曳光の尾)。
   * 雷撃は水面の白い航跡の線が目標へ走る。艦の向き・位置は見た目だけ動かし、終わりに元へ戻す。
   */
  private shot(cue: Extract<Cue, { kind: "shot" }>): CuePlayer {
    const P = this.particles;
    const o = typeof cue.from === "string" ? this.host.shipObject(cue.from) : null;
    const base = o ? o.position.clone() : this.host.tileWorld(cue.fromTile);
    const target = this.unitWorld(cue.to, cue.toTile);
    const dx = target.x - base.x;
    const dz = target.z - base.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dir = new THREE.Vector3(dx / dist, 0, dz / dist);
    const length = (typeof cue.from === "string" ? this.host.shipLength(cue.from) : 0.8) || 0.8;
    const muzzle = (o ? base.clone().addScaledVector(dir, length * 0.3) : base.clone()).add(new THREE.Vector3(0, o ? 0.26 : 0.5, 0));
    const end = target.clone().add(new THREE.Vector3(0, cue.torpedo ? 0.03 : 0.22, 0));
    const flight = Math.max(0.05, cue.dur - cue.aim);
    const arc = cue.torpedo ? 0 : 0.3 + dist * 0.12;
    const head = muzzle.clone();
    const rnd = rand(this.seq++ * 31);

    // 弾の本体(光る芯)。雷撃は水面の線も
    const core = this.sprite(cue.torpedo ? 0xffffff : 0xfff1c4, cue.torpedo ? 0.16 : 0.2, !cue.torpedo);
    core.visible = false;
    this.group.add(core);
    let line: THREE.Mesh | null = null;
    if (cue.torpedo) {
      line = new THREE.Mesh(getFlat(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
      line.renderOrder = 5;
      line.visible = false;
      this.group.add(line);
    }

    let fired = false;
    let trailAcc = 0;
    const fire = () => {
      fired = true;
      core.visible = true;
      this.host.sfx?.(cue.torpedo ? "torpedo" : "fire");
      if (cue.torpedo) {
        this.ring(muzzle.clone().setY(base.y + 0.03), 0.1, 0.45, 0.5, 0xffffff);
        for (let i = 0; i < 4; i++) P.spawn({ pos: muzzle.clone().setY(base.y + 0.05), vel: new THREE.Vector3((rnd() - 0.5) * 0.5, 0.5 + rnd() * 0.4, (rnd() - 0.5) * 0.5), life: 0.6, size0: 0.1, size1: 0.22, color: 0xffffff, opacity0: 0.8, gravity: 2 });
        return;
      }
      P.spawn({ pos: muzzle.clone(), life: 0.2, size0: 0.4, size1: 0.9, color: 0xfff6d0, color1: 0xff9a3c, additive: true, opacity0: 1 });
      P.spawn({ pos: muzzle.clone().addScaledVector(dir, 0.18), life: 0.12, size0: 0.25, size1: 0.5, color: 0xffffff, color1: 0xffd070, additive: true, opacity0: 1 });
      for (let i = 0; i < 4; i++) {
        P.spawn({ pos: muzzle.clone().addScaledVector(dir, 0.1 + i * 0.07), vel: dir.clone().multiplyScalar(0.5 + rnd() * 0.3).add(new THREE.Vector3((rnd() - 0.5) * 0.25, 0.2 + rnd() * 0.2, (rnd() - 0.5) * 0.25)), life: 1.0, size0: 0.15, size1: 0.55, color: 0xeef2f6, color1: 0x9aa4b2, opacity0: 0.7, gravity: -0.2, drag: 1.6, delay: i * 0.03 });
      }
    };

    let glint = false;
    const place = (local: number) => {
      // 狙う間の溜め: 砲口に小さな光(艦は動かさない)
      if (!glint && !cue.torpedo && local >= cue.aim * 0.4) {
        glint = true;
        P.spawn({ pos: muzzle.clone(), life: cue.aim * 0.9, size0: 0.05, size1: 0.22, color: 0xfff3c0, additive: true, opacity0: 0.2, opacity1: 0.9 });
      }
      if (!o) return;
      // 艦の向きは変えない(砲塔のあたりで狙う間の溜めの光だけ。反動は発砲の瞬間に)
      // 反動: 発砲の瞬間に後ろへ押され、すぐ戻る
      const after = local - cue.aim;
      const kick = cue.torpedo || after < 0 ? 0 : Math.exp(-after * 10);
      o.position.set(base.x - dir.x * 0.08 * kick, base.y, base.z - dir.z * 0.08 * kick);
    };

    return {
      update: (local, dt) => {
        place(local);
        if (local < cue.aim) return;
        if (!fired) fire();
        const k = Math.min(1, (local - cue.aim) / flight);
        head.lerpVectors(muzzle, end, k);
        head.y += arc * 4 * k * (1 - k);
        core.position.copy(head);
        trailAcc += dt;
        if (cue.torpedo && line) {
          // 水面を走る線: 発射点から先頭まで
          const len = Math.max(0.01, Math.hypot(head.x - muzzle.x, head.z - muzzle.z));
          line.visible = true;
          line.position.set((head.x + muzzle.x) / 2, base.y + 0.025, (head.z + muzzle.z) / 2);
          line.scale.set(len, 1, 0.07);
          line.rotation.y = Math.atan2(-(head.z - muzzle.z), head.x - muzzle.x);
          if (trailAcc >= 0.045) {
            trailAcc = 0;
            P.spawn({ pos: head.clone().setY(base.y + 0.04), vel: new THREE.Vector3((rnd() - 0.5) * 0.15, 0.1, (rnd() - 0.5) * 0.15), life: 0.7, size0: 0.1, size1: 0.28, color: 0xffffff, opacity0: 0.6, drag: 1.5 });
          }
        } else if (trailAcc >= 0.025) {
          trailAcc = 0;
          P.spawn({ pos: head.clone(), life: 0.28, size0: 0.15, size1: 0.04, color: 0xffe9a8, color1: 0xff7a1a, additive: true, opacity0: 1 });
        }
      },
      end: () => {
        if (o) {
          o.position.copy(base);
        }
        this.group.remove(core);
        (core.material as THREE.Material).dispose();
        if (line) this.fade(line, 0.6);
      },
    };
  }

  /** 着弾: 閃光 → 火の玉 → 煙と水しぶき(ダメージが大きいほど大きく)。艦が揺れ、数字が浮き、HP の棒が縮む */
  private impact(cue: Extract<Cue, { kind: "impact" }>): CuePlayer {
    const ship = typeof cue.to === "string" ? cue.to : null;
    const o = ship ? this.host.shipObject(ship) : null;
    const lift = ship ? 0.15 : 0.4;
    const at = this.unitWorld(cue.to, cue.tile).add(new THREE.Vector3(0, lift, 0));
    const s = Math.min(1.6, 0.6 + cue.amount / 20);
    this.burst(at, s, cue.dmg);
    this.host.sfx?.(cue.dmg === "trap" ? "mine" : cue.dmg === "splash" ? "blast" : "hit", s);
    if (cue.amount > 0) this.texts.spawn(`\u2212${cue.amount}`, cue.dmg, at.clone().add(new THREE.Vector3(0, ship ? 0.7 : 0.9, 0)), cue.dur * 1.3, cue.lethal);
    const hpAfter = Math.max(0, cue.hpAfter);
    const hpBefore = Math.max(0, cue.hpBefore);
    const show = (hp: number) => (typeof cue.to === "string" ? this.host.showShipHp(cue.to, hp) : this.host.showHqHp(cue.to.hq, hp));
    // 揺れと HP の減りは最初の 3 割で終える(沈没はそのあとに始まるので、位置をいじらない)
    const span = cue.dur * 0.3;
    const base = o ? o.position.clone() : null;
    let shown = hpBefore;
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      if (o && base) o.position.copy(base);
      show(hpAfter);
    };
    return {
      update: (local) => {
        if (settled) return;
        if (local >= span) return settle();
        const k = local / span;
        const hp = Math.round(hpBefore + (hpAfter - hpBefore) * easeInOut(k));
        if (hp !== shown) {
          shown = hp;
          show(hp);
        }
        if (o && base) {
          const amp = 0.05 * (1 - k) * Math.min(1, 0.4 + cue.amount / 15);
          o.position.set(base.x + Math.sin(local * 90) * amp * 0.6, base.y + Math.abs(Math.sin(local * 70)) * amp, base.z + Math.cos(local * 80) * amp * 0.6);
        }
      },
      end: settle,
    };
  }

  /** 爆発 1 つ(着弾・沈没・陥落で共通)。style: 砲弾 / 副次 / 機雷(水柱) */
  private burst(at: THREE.Vector3, s: number, style: "main" | "splash" | "trap" = "main"): void {
    const P = this.particles;
    const r = rand(this.seq++ * 7919);
    const sea = at.clone().setY(at.y - 0.12);
    if (style === "trap") {
      // 水中の爆発: 太い水柱が立ち上がり、落ちながら白い泡が広がる
      P.spawn({ pos: sea.clone(), life: 0.2, size0: 0.3 * s, size1: 0.8 * s, color: 0xfff0b0, color1: 0xff8a30, additive: true, opacity0: 0.9 });
      for (let i = 0; i < 12; i++) {
        const a = r() * Math.PI * 2;
        P.spawn({ pos: sea.clone(), vel: new THREE.Vector3(Math.cos(a) * 0.35, 2.6 + r() * 1.2, Math.sin(a) * 0.35), life: 0.95, size0: 0.28 * s, size1: 0.44 * s, color: 0xffffff, color1: 0xbfe0ff, opacity0: 0.9, gravity: 5.5, delay: i * 0.012 });
      }
      for (let i = 0; i < 4; i++) {
        P.spawn({ pos: sea.clone().add(new THREE.Vector3((r() - 0.5) * 0.3, 0.05, (r() - 0.5) * 0.3)), vel: new THREE.Vector3((r() - 0.5) * 0.4, 0.15, (r() - 0.5) * 0.4), life: 1.3, size0: 0.3 * s, size1: 0.9 * s, color: 0xf2f8ff, opacity0: 0.5, drag: 1.2, delay: 0.25 });
      }
      this.ring(sea, 0.2, 1.1 * s, 0.7, 0xffffff);
      this.ring(sea, 0.1, 0.7 * s, 0.5, 0xbfe0ff);
      return;
    }
    const f = style === "splash" ? 0.7 : 1;
    P.spawn({ pos: at.clone(), life: 0.25, size0: 0.3 * s * f, size1: 1.0 * s * f, color: 0xffffff, color1: 0xffa040, additive: true, opacity0: 1 });
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2;
      P.spawn({ pos: at.clone(), vel: new THREE.Vector3(Math.cos(a) * 0.8 * s * f, 0.4 + r() * 0.9, Math.sin(a) * 0.8 * s * f), life: 0.45 + r() * 0.2, size0: 0.22 * s * f, size1: 0.05, color: 0xffd060, color1: 0xd03010, additive: true, opacity0: 1, drag: 3 });
    }
    for (let i = 0; i < 6; i++) {
      P.spawn({ pos: at.clone().add(new THREE.Vector3((r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2)), vel: new THREE.Vector3((r() - 0.5) * 0.3, 0.3 + r() * 0.3, (r() - 0.5) * 0.3), life: 1.3 + r() * 0.5, size0: 0.2 * s * f, size1: 0.75 * s * f, color: 0x4a4f57, color1: 0x23272e, opacity0: 0.75, gravity: -0.15, drag: 1, delay: 0.08 });
    }
    // 破片: 暗い小さな粒が弧を描いて落ちる
    for (let i = 0; i < 5; i++) {
      const a = r() * Math.PI * 2;
      P.spawn({ pos: at.clone(), vel: new THREE.Vector3(Math.cos(a) * 1.1, 1.6 + r() * 1.2, Math.sin(a) * 1.1), life: 0.7, size0: 0.07, size1: 0.05, color: 0x2a2623, opacity0: 1, opacity1: 0.9, gravity: 7 });
    }
    const n = style === "splash" ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      P.spawn({ pos: sea.clone(), vel: new THREE.Vector3(Math.cos(a) * 0.5, 1.2 + r() * 0.8, Math.sin(a) * 0.5), life: 0.8, size0: 0.12 * s, size1: 0.25 * s, color: 0xffffff, color1: 0xcfe8ff, opacity0: 0.9, gravity: 4.5 });
    }
    this.ring(sea, 0.12, 0.75 * s * f, 0.55, 0xffffff);
  }

  /**
   * 沈没: 大きな爆発と誘爆 → 横へ傾き船首から沈む(海面より下は盤面のマスに隠れる)→
   * 水面に泡と白い輪、油膜が残る。煙を引く。終わったら艦を表示から外す。
   */
  private sink(cue: Extract<Cue, { kind: "sink" }>): CuePlayer {
    const o = this.host.shipObject(cue.shipId);
    this.host.hideShipMarks(cue.shipId);
    const surface = this.host.tileWorld(cue.tile).y;
    this.host.sfx?.("sink");
    const y0 = o?.position.y ?? surface;
    const order = o?.rotation.order;
    if (o) o.rotation.order = "YXZ"; // 向き(y)を保ったまま、横倒し(x)と船首の下がり(z)を足す
    const P = this.particles;
    const r = rand(this.seq++ * 6007);
    const side = r() < 0.5 ? 1 : -1;
    const length = this.host.shipLength(cue.shipId) || 0.8;
    const cx = o?.position.x ?? this.host.tileWorld(cue.tile).x;
    const cz = o?.position.z ?? this.host.tileWorld(cue.tile).z;
    const onHull = () => new THREE.Vector3(cx + (r() - 0.5) * length * 0.6, y0 + 0.15 + r() * 0.15, cz + (r() - 0.5) * length * 0.6);
    let smokeAcc = 0;
    let bubbleAcc = 0;
    // 誘爆(0 の大爆発のあと、前半に数回)
    const secondary = [0.1, 0.22, 0.36].map((k) => ({ at: k * cue.dur, done: false }));
    const flags = { foam1: false, foam2: false, burp: false, slick: false };
    if (o) this.burst(o.position.clone().add(new THREE.Vector3(0, 0.2, 0)), 1.4);
    return {
      update: (local, dt) => {
        if (!o) return;
        const k = Math.min(1, local / cue.dur);
        const e = k * k * (3 - 2 * k);
        o.rotation.x = 0.55 * side * e;
        o.rotation.z = -0.32 * e;
        o.position.y = y0 - 1.0 * Math.pow(k, 1.4);
        for (const sx of secondary) {
          if (!sx.done && local >= sx.at) {
            sx.done = true;
            this.burst(onHull(), 0.8 + r() * 0.3);
          }
        }
        smokeAcc += dt;
        if (smokeAcc > 0.12 && k < 0.75) {
          smokeAcc = 0;
          P.spawn({ pos: new THREE.Vector3(o.position.x, y0 + 0.25, o.position.z), vel: new THREE.Vector3(0, 0.35, 0), life: 1.4, size0: 0.25, size1: 0.8, color: 0x3a3f46, color1: 0x1c1f24, opacity0: 0.7, gravity: -0.1 });
        }
        const seaY = surface + 0.03;
        // 水面の変化: 白い輪(沈み始めと、船体が水面の下に入るころ)・泡・油膜
        if (!flags.foam1 && k >= 0.15) {
          flags.foam1 = true;
          this.ring(new THREE.Vector3(cx, seaY, cz), 0.25, length * 0.9, 1.1, 0xffffff);
        }
        if (!flags.foam2 && k >= 0.5) {
          flags.foam2 = true;
          this.ring(new THREE.Vector3(cx, seaY, cz), 0.2, length * 1.1, 1.3, 0xd8ecff);
        }
        if (!flags.burp && k >= 0.62) {
          // 船体が水面の下に入るとき、空気がまとめて抜ける
          flags.burp = true;
          for (let i = 0; i < 10; i++) {
            const a = r() * Math.PI * 2;
            const rad = r() * length * 0.35;
            P.spawn({ pos: new THREE.Vector3(cx + Math.cos(a) * rad, seaY, cz + Math.sin(a) * rad), vel: new THREE.Vector3(Math.cos(a) * 0.1, 0.25 + r() * 0.2, Math.sin(a) * 0.1), life: 0.9, size0: 0.07, size1: 0.15, color: 0xffffff, color1: 0xcfe8ff, opacity0: 0.8, delay: r() * 0.2 });
          }
        }
        if (!flags.slick && k >= 0.3) {
          flags.slick = true;
          this.slick(new THREE.Vector3(cx, surface + 0.012, cz), length * 0.55, cue.dur * 1.4);
        }
        bubbleAcc += dt;
        if (k >= 0.3 && bubbleAcc > 0.1 && P.active < 120) {
          bubbleAcc = 0;
          const a = r() * Math.PI * 2;
          const rad = r() * length * 0.4;
          P.spawn({ pos: new THREE.Vector3(cx + Math.cos(a) * rad, seaY, cz + Math.sin(a) * rad), vel: new THREE.Vector3(0, 0.05, 0), life: 1.1, size0: 0.06, size1: 0.14, color: 0xffffff, color1: 0xbfe0ff, opacity0: 0.75 });
        }
      },
      end: () => {
        if (o && order) o.rotation.order = order;
        this.host.releaseShip(cue.shipId);
      },
    };
  }

  /** 水面の油膜: 暗い円がじわっと広がり、しばらく残って薄れる */
  private slick(at: THREE.Vector3, radius: number, life: number): void {
    if (this.transients.length >= TRANSIENT_CAP + 4) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0x120e0b, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(getDisc(), mat);
    m.position.copy(at);
    m.renderOrder = 4;
    m.raycast = () => {};
    this.group.add(m);
    this.transients.push({
      obj: m,
      age: 0,
      life,
      tick: (k) => {
        const grow = 1 - Math.pow(1 - Math.min(1, k / 0.5), 2);
        const rr = radius * (0.35 + 0.65 * grow);
        m.scale.set(rr, 1, rr);
        mat.opacity = 0.55 * Math.min(1, k / 0.15) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      },
    });
  }

  // ------------------------------------------------------------ 損傷の煙(盤面の状態。合図ではなく常時)

  private smokeAcc = new Map<string, number>();
  private smokeRand = rand(99991);

  /** HP が少ない艦・母港から、細い黒い煙を出し続ける。大きな演出を優先し、粒子が混んでいたら出さない */
  private damageSmoke(dt: number): void {
    const P = this.particles;
    const list = this.host.damagedUnits(0.3);
    const alive = new Set<string>();
    for (const u of list) {
      alive.add(u.key);
      // 少ないほど濃く・多く
      const every = 0.3 - 0.18 * (1 - u.ratio / 0.3);
      const acc = (this.smokeAcc.get(u.key) ?? this.smokeRand() * every) + dt;
      if (acc < every) {
        this.smokeAcc.set(u.key, acc);
        continue;
      }
      this.smokeAcc.set(u.key, 0);
      if (P.active > 90) continue;
      const r = this.smokeRand;
      const sev = 1 - u.ratio / 0.3;
      P.spawn({ pos: new THREE.Vector3(u.x + (r() - 0.5) * 0.2, u.y + u.lift, u.z + (r() - 0.5) * 0.2), vel: new THREE.Vector3(0.1, 0.3, 0.04), life: 1.8, size0: 0.2 + sev * 0.08, size1: 0.6 + sev * 0.3, color: 0x8a9098, color1: 0x3a3e44, opacity0: 0.75 + sev * 0.15, gravity: -0.08, drag: 0.5 });
      if (u.ratio < 0.15 && r() < 0.5) {
        P.spawn({ pos: new THREE.Vector3(u.x + (r() - 0.5) * 0.2, u.y + u.lift - 0.05, u.z + (r() - 0.5) * 0.2), vel: new THREE.Vector3(0, 0.5, 0), life: 0.4, size0: 0.12, size1: 0.02, color: 0xffd060, color1: 0xe03a10, additive: true, opacity0: 0.9 });
      }
    }
    for (const k of this.smokeAcc.keys()) if (!alive.has(k)) this.smokeAcc.delete(k);
  }

  /**
   * 母港の陥落(5 秒): カメラが母港へ寄る → 連続爆発 + 建物が傾いて潰れる → 6 割で大きな崩落(粉塵)と同時に廃墟へ差し替え →
   * 煙が立ちのぼる(以後は ruinSmoke が、ゲームの終わりまで煙の柱を出し続ける)。帯・効果音もここで。
   */
  /** 勲章: 艦の上に金・銀・銅のきらめきが昇り、水面に輪が広がる。煙突の帯がこの瞬間に増える */
  private medal(cue: Extract<Cue, { kind: "medal" }>): CuePlayer {
    const color = MEDAL_COLORS[cue.rank - 1]!;
    const r = rand(this.seq++ * 6007);
    let started = false;
    const start = () => {
      started = true;
      this.host.showShipDecor?.(cue.shipId);
      this.host.announceShip?.(cue);
      this.host.sfx?.("medal", 0.6 + cue.rank * 0.2);
      const o = this.host.shipObject(cue.shipId);
      const base = o ? o.position.clone() : this.host.tileWorld(cue.tile);
      this.ring(base.clone().setY(base.y + 0.04), 0.15, 0.8 + cue.rank * 0.15, 0.9, color);
      this.particles.spawn({ pos: base.clone().add(new THREE.Vector3(0, 0.4, 0)), vel: new THREE.Vector3(0, 0.1, 0), life: 0.5, size0: 0.25, size1: 0.9, color: 0xffffff, color1: color, additive: true, opacity0: 0.85, opacity1: 0 });
      const n = 6 + cue.rank * 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.4;
        const sp = 0.25 + r() * 0.35;
        this.particles.spawn({ pos: base.clone().add(new THREE.Vector3(Math.cos(a) * 0.12, 0.25, Math.sin(a) * 0.12)), vel: new THREE.Vector3(Math.cos(a) * sp, 0.55 + r() * 0.6, Math.sin(a) * sp), life: 0.9 + r() * 0.5, size0: 0.14, size1: 0.02, color: 0xffffff, color1: color, additive: true, opacity0: 1, opacity1: 0, gravity: 0.5, drag: 0.9, delay: r() * 0.25 });
      }
    };
    return { update: () => { if (!started) start(); }, end: () => { if (!started) start(); } };
  }

  /** 改装: 艦の甲板から火花が散り、青緑の輪が広がる。艦首の印がこの瞬間に付く */
  private refit(cue: Extract<Cue, { kind: "refit" }>): CuePlayer {
    const r = rand(this.seq++ * 8647);
    let started = false;
    const start = () => {
      started = true;
      this.host.showShipDecor?.(cue.shipId);
      this.host.announceShip?.(cue);
      this.host.sfx?.("clang");
      const o = this.host.shipObject(cue.shipId);
      const base = o ? o.position.clone() : this.host.tileWorld(cue.tile);
      this.ring(base.clone().setY(base.y + 0.04), 0.15, 0.85, 0.8, REFIT_COLOR);
      this.particles.spawn({ pos: base.clone().add(new THREE.Vector3(0, 0.22, 0)), vel: new THREE.Vector3(0, 0.05, 0), life: 0.35, size0: 0.2, size1: 0.6, color: 0xffffff, color1: REFIT_COLOR, additive: true, opacity0: 0.8, opacity1: 0 });
      for (let i = 0; i < 16; i++) {
        const a = r() * Math.PI * 2;
        const sp = 0.5 + r() * 0.9;
        this.particles.spawn({ pos: base.clone().add(new THREE.Vector3((r() - 0.5) * 0.3, 0.2, (r() - 0.5) * 0.3)), vel: new THREE.Vector3(Math.cos(a) * sp, 0.8 + r() * 1.0, Math.sin(a) * sp), life: 0.5 + r() * 0.4, size0: 0.07, size1: 0.015, color: 0xfff3c0, color1: r() < 0.5 ? 0xff9a3c : REFIT_COLOR, additive: true, opacity0: 1, opacity1: 0, gravity: 4, drag: 0.5, delay: r() * 0.35 });
      }
    };
    return { update: () => { if (!started) start(); }, end: () => { if (!started) start(); } };
  }

  /** カードを出した: 画面の帯と効果音だけ(盤面の演出は cardFx) */
  private cardCast(cue: Extract<Cue, { kind: "cardCast" }>): CuePlayer {
    this.host.announceCard?.(cue.player, cue.defId);
    this.host.sfx?.("cast");
    return { update: () => {}, end: () => {} };
  }

  /** 宝箱が開く: ティア色の光の柱が立って薄れ、火花が散る。高い等級ほど高く・火花が多い。中身は出さない */
  private chestOpen(cue: Extract<Cue, { kind: "chestOpen" }>): CuePlayer {
    const base = this.host.tileWorld(cue.tile);
    const color = CHEST_COLORS[cue.tier];
    const r = rand(this.seq++ * 7919);
    const h = cue.tier === 3 ? 2.2 : cue.tier === 2 ? 1.6 : 1.0;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1, 14, 1, true), mat);
    beam.position.copy(base);
    beam.raycast = () => {};
    beam.renderOrder = 6;
    this.group.add(beam);
    let sparked = false;
    const done = () => {
      this.group.remove(beam);
      beam.geometry.dispose();
      mat.dispose();
    };
    return {
      update: (local) => {
        const k = Math.min(1, local / cue.dur);
        const rise = Math.min(1, k / 0.25);
        beam.scale.set(1 + 0.6 * k, h * rise, 1 + 0.6 * k);
        beam.position.y = base.y + (h * rise) / 2 + 0.08;
        mat.opacity = 0.85 * (k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75);
        if (!sparked) {
          sparked = true;
          this.ring(base.clone().setY(base.y + 0.04), 0.15, 0.9, cue.dur * 0.7, color);
          const n = cue.tier * 4;
          for (let i = 0; i < n; i++) {
            const a = r() * Math.PI * 2;
            this.particles.spawn({ pos: base.clone().add(new THREE.Vector3(0, 0.2, 0)), vel: new THREE.Vector3(Math.cos(a) * (0.3 + r() * 0.4), 0.8 + r() * 0.8, Math.sin(a) * (0.3 + r() * 0.4)), life: 0.9 + r() * 0.5, size0: 0.12, size1: 0.02, color: 0xfff3c0, color1: color, additive: true, gravity: 1.2, drag: 0.8 });
          }
        }
      },
      end: done,
    };
  }

  private hqFall(cue: Extract<Cue, { kind: "hqFall" }>): CuePlayer {
    const base = this.host.tileWorld(cue.tile);
    const r = rand(this.seq++ * 104729);
    const hq = this.host.hqObject?.(cue.owner) ?? null;
    const pos0 = hq?.position.clone();
    const scale0 = hq?.scale.clone();
    const rot0 = hq?.rotation.clone();
    const side = r() < 0.5 ? 1 : -1;
    const restoreCam = this.host.cameraTo?.(cue.tile, 6.5) ?? (() => {});
    this.host.announceHqFall?.(cue.owner);
    this.host.sfx?.("fall");
    const P = this.particles;
    const COLLAPSE = 0.6;
    let next = 0;
    let acc = 0;
    let swapped = false;
    const swap = () => {
      if (swapped) return;
      swapped = true;
      this.host.ruinHq?.(cue.owner);
    };
    return {
      update: (local, dt) => {
        const k = local / cue.dur;
        if (k < COLLAPSE) {
          if (local >= next) {
            this.burst(base.clone().add(new THREE.Vector3((r() - 0.5) * 0.7, 0.15 + r() * 0.3, (r() - 0.5) * 0.7)), 1 + r() * 0.6);
            next = local + cue.dur * 0.07;
          }
          // 建物が揺れながら傾き、縮んで潰れていく
          if (hq && pos0 && scale0 && rot0) {
            const e = Math.pow(k / COLLAPSE, 1.6);
            const shake = 0.012 * (0.4 + e);
            hq.position.set(pos0.x + Math.sin(local * 55) * shake, pos0.y - 0.04 * e, pos0.z + Math.cos(local * 47) * shake);
            hq.rotation.z = rot0.z + 0.16 * side * e;
            hq.rotation.x = rot0.x + 0.08 * e;
            hq.scale.set(scale0.x, scale0.y * (1 - 0.45 * e), scale0.z);
          }
        } else if (!swapped) {
          // 崩落: 粉塵が広がり、大きな爆発とともに廃墟へ
          swap();
          this.burst(base.clone().add(new THREE.Vector3(0, 0.25, 0)), 2.1);
          this.ring(base.clone().setY(base.y + 0.03), 0.3, 1.6, 1.0, 0xd8d2c8);
          for (let i = 0; i < 12; i++) {
            const a = r() * Math.PI * 2;
            P.spawn({ pos: base.clone().add(new THREE.Vector3(Math.cos(a) * 0.15, 0.12, Math.sin(a) * 0.15)), vel: new THREE.Vector3(Math.cos(a) * (0.5 + r() * 0.5), 0.25 + r() * 0.35, Math.sin(a) * (0.5 + r() * 0.5)), life: 1.8, size0: 0.35, size1: 1.1, color: 0x8c8378, color1: 0x4a4540, opacity0: 0.75, drag: 1.6, gravity: -0.05 });
          }
        }
        acc += dt;
        if (acc > 0.15 && k < 0.95) {
          acc = 0;
          P.spawn({ pos: base.clone().add(new THREE.Vector3((r() - 0.5) * 0.4, 0.3, (r() - 0.5) * 0.4)), vel: new THREE.Vector3(0.1, 0.6, 0.03), life: 2.8, size0: 0.35, size1: 1.3, color: 0x5a5e65, color1: 0x1c1e22, opacity0: 0.8, gravity: -0.05, drag: 0.3 });
        }
      },
      end: () => {
        swap();
        restoreCam();
        void pos0;
      },
    };
  }

  // ------------------------------------------------------------ 陥落した母港の煙の柱(盤面の状態。ゲームの終わりまで)

  private columnAcc = new Map<string, number>();
  private columnRand = rand(7771);

  /** 廃墟になった母港から、黒い煙の柱を出し続ける。粒子が混んでいたら間引く */
  private ruinSmoke(dt: number): void {
    const list = this.host.fallenHqs?.() ?? [];
    const P = this.particles;
    const alive = new Set<string>();
    const r = this.columnRand;
    for (const u of list) {
      alive.add(u.key);
      const acc = (this.columnAcc.get(u.key) ?? r() * 0.12) + dt;
      if (acc < 0.12) {
        this.columnAcc.set(u.key, acc);
        continue;
      }
      this.columnAcc.set(u.key, 0);
      if (P.active > 110) continue;
      P.spawn({ pos: new THREE.Vector3(u.x + (r() - 0.5) * 0.18, u.y + 0.2, u.z + (r() - 0.5) * 0.18), vel: new THREE.Vector3(0.16, 0.85, 0.05), life: 4.2, size0: 0.32, size1: 1.5, color: 0x666a71, color1: 0x1c1e22, opacity0: 0.85, gravity: -0.04, drag: 0.25 });
      if (r() < 0.3) {
        P.spawn({ pos: new THREE.Vector3(u.x + (r() - 0.5) * 0.3, u.y + 0.1, u.z + (r() - 0.5) * 0.3), vel: new THREE.Vector3(0, 0.45, 0), life: 0.5, size0: 0.2, size1: 0.03, color: 0xffd060, color1: 0xe03a10, additive: true, opacity0: 0.9 });
      }
    }
    for (const k of this.columnAcc.keys()) if (!alive.has(k)) this.columnAcc.delete(k);
  }
}
