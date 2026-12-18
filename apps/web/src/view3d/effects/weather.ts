import * as THREE from "three";
import type { GameState } from "@kantai/core";
import { cardFx } from "./cardFx";

/**
 * 場の天候(霧・嵐・凪)の、盤面全体の空気(docs/m14-card-effects.md §4-2・§10)。
 * 光の強さ・色と、遠景のかすみ(scene.fog)を、天候ごとの目標へゆっくり寄せる。弱め(盤面が見づらくならない程度)。
 * 艦ごとの雲・雨・霧・光は cardLayer の持続の演出。こちらは画面全体の色合いだけ。
 */

export type Weather = "fog" | "storm" | "calm";

/** 場のカードの天候(帯の色合いと同じ。天候でなければ null) */
export function weatherOf(state: Pick<GameState, "field"> | null | undefined): Weather | null {
  const id = state?.field?.defId;
  return id ? (cardFx(id).tone ?? null) : null;
}

export interface Ambient {
  /** 太陽の強さ・色 */
  sun: number;
  sunColor: number;
  /** 空と海の照り返しの強さ */
  hemi: number;
  /** 背景と遠景のかすみの色 */
  sky: number;
  /** かすみの始まり・終わり(盤面の広さに掛ける) */
  near: number;
  far: number;
}

export const CLEAR: Ambient = { sun: 1.9, sunColor: 0xfff3dc, hemi: 0.85, sky: 0x0a2038, near: 2.2, far: 4.8 };

export const AMBIENT: Readonly<Record<Weather, Ambient>> = {
  // 霧: 遠くが白くかすむ。光はやわらかく
  fog: { sun: 1.55, sunColor: 0xf2f4f6, hemi: 0.95, sky: 0x2c3e50, near: 0.9, far: 3.2 },
  // 嵐: 少し暗く、青い
  storm: { sun: 1.3, sunColor: 0xd8e2f0, hemi: 0.68, sky: 0x06101c, near: 1.6, far: 4.0 },
  // 凪: 少し明るく、暖かい
  calm: { sun: 2.05, sunColor: 0xffe6b0, hemi: 0.9, sky: 0x0e2640, near: 2.2, far: 4.8 },
};

/** 目標へ寄せる速さ(1 秒あたり。約 1.5 秒でほぼ寄る) */
const RATE = 2.2;

const ca = new THREE.Color();
const cb = new THREE.Color();
function mixHex(a: number, b: number, k: number): number {
  return ca.setHex(a).lerp(cb.setHex(b), k).getHex();
}
/** a から b へ k だけ寄せた空気 */
export function mixAmbient(a: Ambient, b: Ambient, k: number): Ambient {
  const l = (x: number, y: number) => x + (y - x) * k;
  return { sun: l(a.sun, b.sun), sunColor: mixHex(a.sunColor, b.sunColor, k), hemi: l(a.hemi, b.hemi), sky: mixHex(a.sky, b.sky, k), near: l(a.near, b.near), far: l(a.far, b.far) };
}

export class WeatherAmbient {
  current: Ambient = { ...CLEAR };
  target: Weather | null = null;
  /** 稲妻の明るさ(0〜1。すぐ消える) */
  private flashK = 0;

  /** 天候を変える。instant = すぐ切り替える(盤面の作り直し・動きなし) */
  set(w: Weather | null, instant = false): void {
    this.target = w;
    if (instant) this.current = { ...(w ? AMBIENT[w] : CLEAR) };
  }

  /** 稲妻: 一瞬、照り返しを明るくする */
  flash(power = 1): void {
    this.flashK = Math.max(this.flashK, Math.min(1, power));
  }

  /** dt 秒進める */
  update(dt: number): void {
    const goal = this.target ? AMBIENT[this.target] : CLEAR;
    this.current = mixAmbient(this.current, goal, 1 - Math.exp(-RATE * Math.max(0, dt)));
    this.flashK = Math.max(0, this.flashK - dt * 5);
  }

  /** 光と霧に当てる。span = 盤面の広さ */
  apply(scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, span: number): void {
    const a = this.current;
    sun.intensity = a.sun;
    sun.color.setHex(a.sunColor);
    hemi.intensity = a.hemi + this.flashK * 1.4;
    if (scene.background instanceof THREE.Color) scene.background.setHex(a.sky);
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.setHex(a.sky);
      fog.near = span * a.near;
      fog.far = span * a.far;
    }
  }

  /** 確認用 */
  get flashing(): number {
    return this.flashK;
  }
}
