import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** 面の法線(ワールド)と面の中心から色を決める関数。草は上面・岩は急斜面、のような塗り分けに使う */
export type ColorFn = (normal: THREE.Vector3, centroid: THREE.Vector3) => number;

export interface Xform {
  pos?: readonly [number, number, number];
  /** オイラー角(ラジアン、XYZ 順) */
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number] | number;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpColor = new THREE.Color();

/**
 * 小さな部品(箱・円柱・円錐など)を 1 つのメッシュにまとめるビルダー。
 * 部品ごとに面単位で頂点色を持たせ、フラットシェーディングで低ポリらしく見せる。
 * 1 つの艦・島・鉱山が 1 描画呼び出しで済むので、400 マスでも軽い。
 */
export class PartBuilder {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: number | ColorFn, t: Xform = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(t.rot ?? [0, 0, 0])));
    const s = typeof t.scale === "number" ? ([t.scale, t.scale, t.scale] as const) : (t.scale ?? [1, 1, 1]);
    m.compose(new THREE.Vector3(...(t.pos ?? [0, 0, 0])), q, new THREE.Vector3(...s));
    g.applyMatrix4(m);
    g.computeVertexNormals(); // 非インデックスなので面ごとの法線になる

    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const nor = g.getAttribute("normal") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 3) {
      let hex: number;
      if (typeof color === "number") hex = color;
      else {
        tmpA.fromBufferAttribute(pos, i);
        tmpB.fromBufferAttribute(pos, i + 1);
        tmpC.fromBufferAttribute(pos, i + 2);
        tmpA.add(tmpB).add(tmpC).multiplyScalar(1 / 3);
        tmpN.fromBufferAttribute(nor, i);
        hex = color(tmpN, tmpA);
      }
      tmpColor.setHex(hex);
      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = tmpColor.r;
        colors[(i + k) * 3 + 1] = tmpColor.g;
        colors[(i + k) * 3 + 2] = tmpColor.b;
      }
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }

  /** 部品が 1 つも無ければ null */
  build(castShadow = true): THREE.Mesh | null {
    if (this.parts.length === 0) return null;
    const geo = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    const mesh = new THREE.Mesh(geo, sharedMaterial());
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

let shared: THREE.MeshStandardMaterial | null = null;
/** 全モデル共通の材質(頂点色・フラットシェーディング) */
export function sharedMaterial(): THREE.MeshStandardMaterial {
  shared ??= new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.05 });
  return shared;
}

// ---- よく使う部品(ジオメトリのキャッシュ) ----
const cache = new Map<string, THREE.BufferGeometry>();
function memo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = make();
    cache.set(key, g);
  }
  return g;
}
/** 1×1×1 の箱(scale で大きさを決める) */
export const box = (): THREE.BufferGeometry => memo("box", () => new THREE.BoxGeometry(1, 1, 1));
/** 半径 1・高さ 1 の円柱。sides は面の数。top/bottom は上下の半径比 */
export const cyl = (sides = 8, top = 1, bottom = 1): THREE.BufferGeometry =>
  memo(`cyl${sides}_${top}_${bottom}`, () => new THREE.CylinderGeometry(top, bottom, 1, sides));
/** 半径 1・高さ 1 の円錐(先が上) */
export const cone = (sides = 6): THREE.BufferGeometry => memo(`cone${sides}`, () => new THREE.ConeGeometry(1, 1, sides));
/** 半径 1 の正二十面体 */
export const ico = (detail = 0): THREE.BufferGeometry => memo(`ico${detail}`, () => new THREE.IcosahedronGeometry(1, detail));
export const octa = (): THREE.BufferGeometry => memo("octa", () => new THREE.OctahedronGeometry(1, 0));
export const dodeca = (): THREE.BufferGeometry => memo("dodeca", () => new THREE.DodecahedronGeometry(1, 0));
