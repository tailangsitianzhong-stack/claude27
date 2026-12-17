import * as THREE from "three";
import type { Coord } from "@kantai/core";
import { ParticlePool } from "./particles";
import type { Cue, EffectPlan, UnitRef } from "./plan";

/** 演出が盤面に触るための窓口(GameView が用意する) */
export interface EffectsHost {
  /** マスの上面の中心(ワールド座標) */
  tileWorld(t: Coord): THREE.Vector3;
  /** 表示中の艦の模型(なければ null) */
  shipObject(id: string): THREE.Object3D | null;
  /** 艦の HP の棒を、この値で見せる(着弾の瞬間に減らす) */
  showShipHp(id: string, hp: number): void;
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
  private runs: Run[] = [];
  private last: number | null = null;
  private seq = 1;

  constructor(private host: EffectsHost) {
    this.group.add(this.particles.group);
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
  }

  dispose(): void {
    this.finishAll();
    this.particles.dispose();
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
    }
  }

  /** 発砲(閃光と煙)→ 弾が弧を描いて飛ぶ(雷撃は水面を走る) */
  private shot(cue: Extract<Cue, { kind: "shot" }>): CuePlayer {
    const from = this.unitWorld(cue.from, cue.fromTile).add(new THREE.Vector3(0, cue.torpedo ? 0.03 : 0.25, 0));
    const to = this.unitWorld(cue.to, cue.toTile).add(new THREE.Vector3(0, cue.torpedo ? 0.03 : 0.2, 0));
    const P = this.particles;
    if (!cue.torpedo) {
      P.spawn({ pos: from.clone(), life: 0.18, size0: 0.35, size1: 0.7, color: 0xfff3c0, color1: 0xff9a3c, additive: true, opacity0: 1 });
      const r = rand(this.seq++);
      for (let i = 0; i < 3; i++) {
        P.spawn({ pos: from.clone(), vel: new THREE.Vector3((r() - 0.5) * 0.4, 0.25 + r() * 0.2, (r() - 0.5) * 0.4), life: 0.9, size0: 0.15, size1: 0.5, color: 0xe8edf2, color1: 0x9aa4b2, opacity0: 0.7, gravity: -0.2, drag: 1.5, delay: i * 0.03 });
      }
    }
    const arc = cue.torpedo ? 0 : 0.35 + from.distanceTo(to) * 0.08;
    const pos = new THREE.Vector3();
    let trailAcc = 0;
    return {
      update: (local, dt) => {
        const k = Math.min(1, local / cue.dur);
        pos.lerpVectors(from, to, k);
        pos.y += arc * 4 * k * (1 - k);
        trailAcc += dt;
        if (trailAcc >= 0.03) {
          trailAcc = 0;
          if (cue.torpedo) P.spawn({ pos: pos.clone(), life: 0.6, size0: 0.12, size1: 0.3, color: 0xffffff, opacity0: 0.8 });
          else P.spawn({ pos: pos.clone(), life: 0.22, size0: 0.14, size1: 0.05, color: 0xffe08a, color1: 0xff7a1a, additive: true, opacity0: 1 });
        }
      },
      end: () => {},
    };
  }

  /** 着弾: 閃光 → 火の玉 → 煙と水しぶき。大きいダメージほど大きく。HP の棒をここで減らす */
  private impact(cue: Extract<Cue, { kind: "impact" }>): CuePlayer {
    const at = this.unitWorld(cue.to, cue.tile).add(new THREE.Vector3(0, 0.15, 0));
    const s = Math.min(1.6, 0.6 + cue.amount / 20);
    this.burst(at, s, cue.dmg === "trap");
    if (typeof cue.to === "string") this.host.showShipHp(cue.to, Math.max(0, cue.hpAfter));
    return { update: () => {}, end: () => typeof cue.to === "string" && this.host.showShipHp(cue.to, Math.max(0, cue.hpAfter)) };
  }

  /** 爆発 1 つ(着弾・沈没・陥落で共通) */
  private burst(at: THREE.Vector3, s: number, waterColumn = false): void {
    const P = this.particles;
    const r = rand(this.seq++ * 7919);
    P.spawn({ pos: at.clone(), life: 0.25, size0: 0.3 * s, size1: 1.0 * s, color: 0xffffff, color1: 0xffa040, additive: true, opacity0: 1 });
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2;
      P.spawn({ pos: at.clone(), vel: new THREE.Vector3(Math.cos(a) * 0.8 * s, 0.4 + r() * 0.9, Math.sin(a) * 0.8 * s), life: 0.45 + r() * 0.2, size0: 0.22 * s, size1: 0.05, color: 0xffd060, color1: 0xd03010, additive: true, opacity0: 1, drag: 3 });
    }
    for (let i = 0; i < 6; i++) {
      P.spawn({ pos: at.clone().add(new THREE.Vector3((r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2)), vel: new THREE.Vector3((r() - 0.5) * 0.3, 0.3 + r() * 0.3, (r() - 0.5) * 0.3), life: 1.3 + r() * 0.5, size0: 0.2 * s, size1: 0.75 * s, color: 0x4a4f57, color1: 0x23272e, opacity0: 0.75, gravity: -0.15, drag: 1, delay: 0.08 });
    }
    const n = waterColumn ? 12 : 6;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const up = waterColumn ? 2.4 + r() : 1.2 + r() * 0.8;
      P.spawn({ pos: at.clone().setY(at.y - 0.12), vel: new THREE.Vector3(Math.cos(a) * 0.5, up, Math.sin(a) * 0.5), life: 0.8, size0: 0.12 * s, size1: 0.25 * s, color: 0xffffff, color1: 0xcfe8ff, opacity0: 0.9, gravity: 4.5 });
    }
  }

  /** 沈没: 傾き、船首から海の下へ。煙を引く。終わったら艦を表示から外す */
  private sink(cue: Extract<Cue, { kind: "sink" }>): CuePlayer {
    const o = this.host.shipObject(cue.shipId);
    this.host.hideShipMarks(cue.shipId);
    const y0 = o?.position.y ?? 0;
    const order = o?.rotation.order;
    if (o) o.rotation.order = "YXZ"; // 向き(y)を保ったまま、横倒し(x)と船首の下がり(z)を足す
    const P = this.particles;
    let acc = 0;
    if (o) this.burst(o.position.clone().add(new THREE.Vector3(0, 0.2, 0)), 1.4);
    return {
      update: (local, dt) => {
        if (!o) return;
        const k = Math.min(1, local / cue.dur);
        const e = k * k * (3 - 2 * k);
        o.rotation.x = 0.5 * e;
        o.rotation.z = -0.28 * e;
        o.position.y = y0 - 0.9 * Math.pow(k, 1.5);
        acc += dt;
        if (acc > 0.12 && k < 0.8) {
          acc = 0;
          P.spawn({ pos: new THREE.Vector3(o.position.x, y0 + 0.25, o.position.z), vel: new THREE.Vector3(0, 0.35, 0), life: 1.4, size0: 0.25, size1: 0.8, color: 0x3a3f46, color1: 0x1c1f24, opacity0: 0.7, gravity: -0.1 });
        }
      },
      end: () => {
        if (o && order) o.rotation.order = order;
        this.host.releaseShip(cue.shipId);
      },
    };
  }

  /** 母港の陥落: 連続爆発と煙(残る煙の柱・廃墟は E3) */
  private hqFall(cue: Extract<Cue, { kind: "hqFall" }>): CuePlayer {
    const base = this.host.tileWorld(cue.tile);
    const r = rand(this.seq++ * 104729);
    let next = 0;
    let acc = 0;
    return {
      update: (local, dt) => {
        if (local >= next && local < cue.dur * 0.6) {
          this.burst(base.clone().add(new THREE.Vector3((r() - 0.5) * 0.7, 0.15 + r() * 0.25, (r() - 0.5) * 0.7)), 1 + r() * 0.6);
          next = local + cue.dur * 0.08;
        }
        acc += dt;
        if (acc > 0.15) {
          acc = 0;
          this.particles.spawn({ pos: base.clone().add(new THREE.Vector3((r() - 0.5) * 0.4, 0.3, (r() - 0.5) * 0.4)), vel: new THREE.Vector3(0.05, 0.5, 0), life: 2.5, size0: 0.35, size1: 1.2, color: 0x2b2f36, color1: 0x111317, opacity0: 0.8, gravity: -0.05 });
        }
      },
      end: () => {},
    };
  }
}
