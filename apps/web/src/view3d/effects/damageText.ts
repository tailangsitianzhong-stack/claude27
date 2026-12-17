import * as THREE from "three";

/**
 * ダメージの数字の浮き上がり(docs/m9-effects.md §2-1)。「−12」のような短い文字を、頭の上へ浮かせて消す。
 * 数字の絵は文字列ごとに 1 度だけ作って使い回す。同時に出せる数は上限つき(スマホで重くしない)。
 */
export const DAMAGE_TEXT_CAP = 6;

/** 画面の高さに対する文字の高さ(拡大縮小しても読める大きさのまま) */
const TEXT_H = 0.055;

export type DamageKind = "main" | "splash" | "trap";

const FILL: Record<DamageKind, string> = { main: "#ff6b4a", splash: "#ffb347", trap: "#7fd0ff" };

interface Live {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  age: number;
  life: number;
  rise: number;
  y0: number;
  scale: number;
  on: boolean;
}

export class DamageTexts {
  readonly group = new THREE.Group();
  private items: Live[] = [];
  private cache = new Map<string, THREE.Texture | null>();

  constructor(cap = DAMAGE_TEXT_CAP) {
    for (let i = 0; i < cap; i++) {
      const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.raycast = () => {};
      sprite.renderOrder = 30;
      this.group.add(sprite);
      this.items.push({ sprite, mat, age: 0, life: 1, rise: 0, y0: 0, scale: 1, on: false });
    }
  }

  get active(): number {
    return this.items.filter((i) => i.on).length;
  }

  /** 数字の絵(なければ作る)。Node(試験)では絵なし */
  private texture(text: string, kind: DamageKind): THREE.Texture | null {
    const key = `${kind}|${text}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let tex: THREE.Texture | null = null;
    if (typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = 192;
      c.height = 96;
      const g = c.getContext("2d");
      if (g) {
        g.font = "bold 64px system-ui, 'Hiragino Sans', 'Noto Sans JP', sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineJoin = "round";
        g.lineWidth = 12;
        g.strokeStyle = "#1a0a05";
        g.strokeText(text, 96, 50);
        g.fillStyle = FILL[kind];
        g.fillText(text, 96, 50);
        tex = new THREE.CanvasTexture(c);
      }
    }
    this.cache.set(key, tex);
    return tex;
  }

  /** 1 つ出す(空きがなければ最も古いものを置き換える)。pos = 頭上(ワールド座標)。big = 撃沈など大きく */
  spawn(text: string, kind: DamageKind, pos: THREE.Vector3, life: number, big = false): void {
    const it = this.items.find((x) => !x.on) ?? this.items.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    it.on = true;
    it.age = 0;
    it.life = Math.max(0.2, life);
    it.rise = 0.7;
    it.y0 = pos.y;
    it.scale = big ? 1.35 : 1;
    it.sprite.position.copy(pos);
    const tex = this.texture(text, kind);
    it.mat.map = tex;
    it.mat.needsUpdate = true;
    it.mat.opacity = 1;
    it.sprite.scale.set(TEXT_H * 2 * it.scale, TEXT_H * it.scale, 1);
    it.sprite.visible = tex !== null;
  }

  update(dt: number): void {
    for (const it of this.items) {
      if (!it.on) continue;
      it.age += dt;
      const k = it.age / it.life;
      if (k >= 1) {
        it.on = false;
        it.sprite.visible = false;
        continue;
      }
      // 勢いよく上がって、ゆっくり止まる。出始めは少し大きく(ポンと出る)。最後の 4 割で薄くなる
      const rise = 1 - Math.pow(1 - k, 2.2);
      it.sprite.position.y = it.y0 + it.rise * rise;
      const pop = 1 + 0.35 * Math.max(0, 1 - k / 0.18);
      it.sprite.scale.set(TEXT_H * 2 * it.scale * pop, TEXT_H * it.scale * pop, 1);
      it.mat.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    }
  }

  clear(): void {
    for (const it of this.items) {
      it.on = false;
      it.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const it of this.items) it.mat.dispose();
    for (const t of this.cache.values()) t?.dispose();
    this.cache.clear();
  }
}
