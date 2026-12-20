/**
 * 効果音(docs/m9-effects.md §3)。外部の音声ファイルは使わず、WebAudio で砲声・爆発・水音などを合成する。
 * 既定はオフ(スマホの周りへの配慮)。設定は端末ごとに localStorage に覚える。
 * ブラウザは「ユーザーの操作のあと」でないと音を出せないので、オンにしたボタン操作の中で AudioContext を作る。
 */
export type SfxName = "fire" | "torpedo" | "hit" | "splash" | "mine" | "sink" | "blast" | "fall" | "tick" | "win" | "rare" | "cast" | "heal" | "volley" | "puff" | "gust" | "pierce" | "thud" | "coin" | "thunder" | "mist" | "calm" | "warn" | "turret" | "medal" | "clang";

export const SOUND_KEY = "kantai.sound";

/** 覚えている設定(既定はオフ) */
export function loadSound(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(SOUND_KEY) === "on";
  } catch {
    return false;
  }
}
export function saveSound(storage: Pick<Storage, "setItem"> | null, on: boolean): void {
  try {
    storage?.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // 覚えられなくても動作に影響はない
  }
}

/** 同じ音を鳴らす最短の間隔(秒)。連続爆発・何隻も沈むときに音が重なって割れないように */
const MIN_GAP: Record<SfxName, number> = { fire: 0.08, torpedo: 0.2, hit: 0.07, splash: 0.12, mine: 0.2, sink: 0.4, blast: 0.12, fall: 1, tick: 0.035, win: 0.3, rare: 0.5, cast: 0.3, heal: 0.4, volley: 0.4, puff: 0.4, gust: 0.4, pierce: 0.4, thud: 0.4, coin: 0.4, thunder: 1.5, mist: 0.6, calm: 0.6, warn: 0.6, turret: 0.5, medal: 0.4, clang: 0.3 };

export class Sfx {
  enabled = false;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastAt = new Map<SfxName, number>();

  /** オン・オフを切り替える。オンにするときは、押した操作の中で呼ぶ(音を出す許可を得るため) */
  setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) return Promise.resolve();
    this.ensure();
    return this.ctx?.resume().catch(() => {}) ?? Promise.resolve();
  }

  private ensure(): void {
    if (this.ctx || typeof window === "undefined") return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    // 音量をそろえ、重なっても割れにくくする
    const comp = ctx.createDynamicsCompressor();
    const out = ctx.createGain();
    out.gain.value = 0.35;
    out.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.out = out;
    this.noise = buf;
  }

  /** 鳴らす。power = 大きさ(0.5〜1.6 くらい。大きいダメージほど大きく) */
  play(name: SfxName, power = 1): void {
    if (!this.enabled) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.out || !this.noise) return;
    const now = ctx.currentTime;
    if (now - (this.lastAt.get(name) ?? -1) < MIN_GAP[name]) return;
    this.lastAt.set(name, now);
    const p = Math.max(0.3, Math.min(1.8, power));
    switch (name) {
      case "fire": return this.fire(now, p);
      case "torpedo": return this.splash(now, 0.5, 0.35);
      case "hit": return this.boom(now, p, 0.55);
      case "blast": return this.boom(now, p * 0.8, 0.45);
      case "splash": return this.splash(now, p, 0.4);
      case "mine": return this.mine(now, p);
      case "sink": return this.sink(now);
      case "fall": return this.fall(now);
      case "tick": return this.tick(now);
      case "win": return this.chime(now, [660, 880], 0.14);
      case "rare": return this.chime(now, [523, 659, 784, 1047], 0.11);
      case "cast": return this.chime(now, [784, 1175, 1568], 0.06);
      case "heal": return this.chime(now, [523, 659, 784, 1047], 0.09);
      case "volley": return this.volley(now);
      case "puff": return this.burst(now, 0.7, 0.45, "lowpass", 1800, 300, 0.6);
      case "gust": return this.burst(now, 0.6, 0.4, "bandpass", 400, 2600, 1.4);
      case "pierce": return this.pierce(now);
      case "thud": return this.thud(now);
      case "coin": return this.coin(now);
      case "thunder": return this.thunder(now, p);
      case "warn": return this.warn(now);
      case "turret": return this.turret(now);
      case "medal": return this.medal(now, p);
      case "clang": return this.clang(now);
      case "mist": return this.burst(now, 1.3, 0.3, "lowpass", 900, 220, 0.5);
      case "calm": return this.chime(now, [392, 494, 587, 784], 0.16);
    }
  }

  // ---- 合成の部品 ----

  /** 雑音(ノイズ)の 1 音。フィルターの周波数を from → to へ動かし、音量は急に立ち上げて指数で減らす */
  private burst(t: number, dur: number, vol: number, type: BiquadFilterType, from: number, to: number, q = 0.7): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** 低い音(ドン)。周波数を f0 → f1 へ下げる */
  private thump(t: number, dur: number, vol: number, f0: number, f1: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** 一斉射撃: 少しずつずれた砲声 3 つ */
  private volley(t: number): void {
    this.fire(t, 0.85);
    this.fire(t + 0.07, 0.7);
    this.fire(t + 0.16, 0.85);
  }

  /** 徹甲弾: 鋭い高い擦れと短い金属音 */
  private pierce(t: number): void {
    this.burst(t, 0.22, 0.45, "bandpass", 5200, 1400, 3);
    this.chime(t + 0.04, [2093], 0.05);
  }

  /** 鉄不足の警告: 下がる 2 音(低め) */
  private warn(t: number): void {
    this.chime(t, [440, 330], 0.2);
  }

  /** 主砲塔が光る: 金属の「ガチャ」と、澄んだ高い音 */
  private turret(t: number): void {
    this.burst(t, 0.09, 0.4, "bandpass", 2400, 900, 2.5);
    this.thump(t, 0.1, 0.3, 320, 140);
    this.chime(t + 0.1, [1319, 1760], 0.07);
  }

  /** 勲章: 高く澄んだ上がる 4 音(「勲章を得た」)。大きい段階ほど少し大きい */
  private medal(t: number, p: number): void {
    this.chime(t, [988, 1319, 1760, 2349], 0.07 * Math.min(1.3, p));
    this.chime(t + 0.34, [2637], 0.12);
  }

  /** 改装: 金属を叩く「カン」と、組み上がる短い 2 音 */
  private clang(t: number): void {
    this.burst(t, 0.07, 0.45, "bandpass", 3200, 1400, 3);
    this.thump(t, 0.09, 0.28, 520, 200);
    this.chime(t + 0.1, [880, 1175], 0.05);
  }

  /** 雷鳴: はじける音のあと、長く転がる低い響き */
  private thunder(t: number, p: number): void {
    this.burst(t, 0.18, 0.6 * p, "highpass", 3200, 900);
    this.burst(t + 0.05, 2.2, 0.75 * p, "lowpass", 700, 50, 0.6);
    this.thump(t + 0.08, 1.4, 0.55 * p, 70, 28);
  }

  /** 補給の樽: 木の箱が桟橋に置かれる鈍い音を 3 回 */
  private thud(t: number): void {
    for (let i = 0; i < 3; i++) {
      this.thump(t + i * 0.17, 0.12, 0.6, 180 - i * 15, 70);
      this.burst(t + i * 0.17, 0.08, 0.25, "lowpass", 900, 200);
    }
  }

  /** 金貨: 高い澄んだ音を重ねて 4 回 */
  private coin(t: number): void {
    [0, 0.09, 0.2, 0.31].forEach((d, i) => this.chime(t + d, [i % 2 ? 2093 : 2637], 0.05));
  }

  /** 砲声: 低いドンと、はじける高め・低めの雑音 */
  private fire(t: number, p: number): void {
    this.thump(t, 0.28, 0.9 * p, 150, 42);
    this.burst(t, 0.32, 0.8 * p, "lowpass", 2400, 260);
    this.burst(t, 0.07, 0.35 * p, "highpass", 3000, 1200);
  }

  /** 爆発(着弾): 雑音の轟きと低い響き */
  private boom(t: number, p: number, len: number): void {
    this.thump(t, len, 0.8 * p, 95, 30);
    this.burst(t, len, 0.9 * p, "lowpass", 1400, 140);
    this.burst(t, 0.1, 0.3 * p, "bandpass", 2200, 900, 1.2);
  }

  /** 水しぶき: 高めの雑音がさっと */
  private splash(t: number, p: number, len: number): void {
    this.burst(t, len, 0.5 * p, "bandpass", 1800, 700, 0.9);
    this.burst(t + 0.05, len * 0.8, 0.25 * p, "highpass", 4000, 2000);
  }

  /** 機雷: 水中の爆発(こもった低音)と水柱 */
  private mine(t: number, p: number): void {
    this.thump(t, 0.6, 1.0 * p, 70, 28);
    this.burst(t, 0.5, 0.6 * p, "lowpass", 500, 90);
    this.splash(t + 0.12, p * 0.9, 0.55);
  }

  /** 沈没: 長い軋みと低い響き、あとから泡の音 */
  private sink(t: number): void {
    this.boom(t, 1.2, 0.8);
    this.burst(t + 0.2, 2.4, 0.4, "lowpass", 260, 60, 2.5);
    const ctx = this.ctx!;
    for (let i = 0; i < 6; i++) {
      const bt = t + 1.2 + i * 0.22 + Math.random() * 0.1;
      const o = ctx.createOscillator();
      o.type = "sine";
      const f = 300 + Math.random() * 400;
      o.frequency.setValueAtTime(f, bt);
      o.frequency.exponentialRampToValueAtTime(f * 2.2, bt + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, bt);
      g.gain.exponentialRampToValueAtTime(0.12, bt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, bt + 0.09);
      o.connect(g).connect(this.out!);
      o.start(bt);
      o.stop(bt + 0.12);
    }
  }

  /** ルーレットの「カチ」: ごく短い高い音 */
  private tick(t: number): void {
    this.burst(t, 0.03, 0.25, "bandpass", 3200, 2400, 2);
    this.thump(t, 0.025, 0.12, 1500, 900);
  }

  /** 結果の音: 音階を順に鳴らす */
  private chime(t: number, notes: number[], step: number): void {
    const ctx = this.ctx!;
    notes.forEach((f, i) => {
      const nt = t + i * step;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, nt);
      g.gain.exponentialRampToValueAtTime(0.35, nt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, nt + 0.5);
      o.connect(g).connect(this.out!);
      o.start(nt);
      o.stop(nt + 0.55);
    });
  }

  /** 母港の陥落: 大きな連続爆発と、長く続く低い崩れる音 */
  private fall(t: number): void {
    this.boom(t, 1.6, 0.9);
    this.thump(t + 0.1, 1.6, 0.9, 60, 24);
    this.burst(t + 0.2, 3.2, 0.55, "lowpass", 500, 70, 1.5);
    this.boom(t + 0.9, 1.3, 0.7);
    this.boom(t + 1.8, 1.4, 0.8);
  }
}
