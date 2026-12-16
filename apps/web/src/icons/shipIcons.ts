/**
 * 艦の絵(docs/m5-2-icons-plan.md §3.3): 盤面と同じ 3D モデルを、真横やや上から画面の外に 1 度だけ描いて小さな画像にする。
 * 暗い輪郭(他の絵と同じ様式)を 2D で付ける。アプリの起動時に 1 回(16 艦種)。
 * WebGL が使えない環境では何も作らない(絵は「不明」の絵になり、ゲームは動く)。
 */
import * as THREE from "three";
import { SHIP_CLASSES } from "@kantai/core";
import { buildShip } from "../view3d/models/ship";
import { L } from "./drawn";

const SIZE = 192; // 画像の一辺(px)。96px 表示の 2 倍
const WATER = 0.03; // 水線の高さ(これより下は描かない)
const OUTLINE = 4; // 輪郭の太さ(px)
const TINT = 0xe9eef4; // 持ち主を示さない色(帯・艦首甲板)
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** 艦 ID → PNG の data URL */
export function renderShipIcons(ids: readonly string[] = Object.keys(SHIP_CLASSES)): Record<string, string> {
  const out: Record<string, string> = {};
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.setClearColor(0x000000, 0);
    renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER)]; // 水線から下(暗い船底)は絵にしない

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe3f1ff, 0x3a5368, 1.15));
    const sun = new THREE.DirectionalLight(0xfff3dc, 1.7);
    sun.position.set(-3, 6, 5); // 手前の左上から
    scene.add(sun);

    // 艦の長さの最大(大きい艦ほど画面を広く使い、小さい艦との大小がわかるようにする)
    const lengths = ids.map((id) => buildShip(id, 0, undefined, 0, { icon: { tint: TINT } }).length);
    const lmax = Math.max(...lengths);

    const camDir = new THREE.Vector3(0, 0.3, 1).normalize(); // 真横よりすこし上から(甲板の砲塔も見える)
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    cam.position.copy(camDir.clone().multiplyScalar(10));
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    const inv = cam.matrixWorldInverse;

    ids.forEach((id, i) => {
      const m = buildShip(id, 0, undefined, 0, { icon: { tint: TINT } });
      scene.add(m.object);
      m.object.updateMatrixWorld(true);
      // カメラ座標での艦の範囲 → 中心に置き、横幅を決めた割合に合わせる
      const box = new THREE.Box3().setFromObject(m.object);
      box.min.y = WATER;
      const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
      const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
        lo.min(v);
        hi.max(v);
      }
      const w = hi.x - lo.x;
      const h = hi.y - lo.y;
      const fill = 0.7 + 0.22 * (lengths[i]! / lmax); // 小さい艦でも 70% は使う
      const half = Math.max(w / fill, h / (fill * 0.9)) / 2;
      const cx = (lo.x + hi.x) / 2;
      const cy = (lo.y + hi.y) / 2;
      cam.left = cx - half; cam.right = cx + half; cam.top = cy + half; cam.bottom = cy - half;
      cam.updateProjectionMatrix();
      renderer!.clear();
      renderer!.render(scene, cam);
      // 水線の位置(画像の中の縦位置 0〜1)に、波を 1 本描く
      const wl = new THREE.Vector3(0, WATER, 0).applyMatrix4(inv);
      const wy = (cy + half - wl.y) / (2 * half);
      out[`ship:${id}`] = withOutline(renderer!.domElement, wy);
      scene.remove(m.object);
    });
  } catch {
    return {};
  } finally {
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
  return out;
}

/** 画像の形の外側に、暗い輪郭を付ける(8 方向にずらした影絵を下に敷く) */
function withOutline(src: HTMLCanvasElement, waterY: number): string {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d")!;
  const sil = document.createElement("canvas");
  sil.width = sil.height = SIZE;
  const sg = sil.getContext("2d")!;
  sg.drawImage(src, 0, 0);
  sg.globalCompositeOperation = "source-in";
  sg.fillStyle = hex(parseInt(L.slice(1), 16));
  sg.fillRect(0, 0, SIZE, SIZE);
  for (let a = 0; a < 16; a++) {
    const t = (a / 16) * Math.PI * 2;
    g.drawImage(sil, Math.cos(t) * OUTLINE, Math.sin(t) * OUTLINE);
  }
  g.drawImage(src, 0, 0);
  // 水面: 艦の下に、明るい波の線(輪郭つき)
  const y = waterY * SIZE + 3;
  const wave = new Path2D();
  const x0 = SIZE * 0.06, x1 = SIZE * 0.94, n = 7;
  wave.moveTo(x0, y);
  for (let k = 0; k < n; k++) wave.quadraticCurveTo(x0 + ((k + 0.5) / n) * (x1 - x0), y + (k % 2 ? -5 : 5), x0 + ((k + 1) / n) * (x1 - x0), y);
  g.lineCap = "round";
  g.strokeStyle = L;
  g.lineWidth = 9;
  g.stroke(wave);
  g.strokeStyle = "#5fc4f0";
  g.lineWidth = 4;
  g.stroke(wave);
  return c.toDataURL("image/png");
}
