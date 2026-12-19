import * as THREE from "three";
import type { Coord } from "@kantai/core";
import { type BoardGeo, HEX_RADIUS, tileToWorld } from "./coords";
import { HIGHLIGHT_COLORS, type HighlightLayerName } from "./palette";

/**
 * マスのハイライト層。層ごとに色があり、任意のマスの集合を表示できる
 * (移動範囲・射程・選択・ホバーなど)。上面の高さに合わせて浮かせる。
 */
export class Highlights {
  readonly group = new THREE.Group();
  private layers = new Map<HighlightLayerName, THREE.InstancedMesh>();
  private order: HighlightLayerName[] = ["fog", "trap", "aura", "threat", "move", "attack", "explore", "capture", "card", "select", "hover"];

  private size: number;

  constructor(
    private board: BoardGeo,
    private tops: Float32Array,
  ) {
    const size = board.size;
    this.size = size;
    // 正方形は四角い板、六角は六角形の板(頂点が ±z を向く)
    const geo = board.grid === "hex" ? new THREE.CircleGeometry(HEX_RADIUS * 0.92, 6, Math.PI / 2) : new THREE.PlaneGeometry(0.92, 0.92);
    geo.rotateX(-Math.PI / 2);
    this.order.forEach((name, i) => {
      const mat = new THREE.MeshBasicMaterial({
        color: HIGHLIGHT_COLORS[name],
        transparent: true,
        opacity: name === "hover" ? 0.35 : name === "select" ? 0.65 : name === "aura" ? 0.3 : name === "threat" ? 0.42 : name === "fog" ? 0.6 : 0.55,
        depthWrite: false,
        // 地形と重なってちらつかないよう、少し手前に出す
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, size * size);
      mesh.count = 0;
      mesh.renderOrder = 10 + i;
      mesh.frustumCulled = false;
      mesh.raycast = () => {}; // 選択の判定の邪魔をしない
      this.layers.set(name, mesh);
      this.group.add(mesh);
    });
  }

  /** 層のマスを丸ごと置き換える。空配列で消す */
  /** その層で光らせているマスの数(確認用) */
  count(layer: HighlightLayerName): number {
    return this.layers.get(layer)?.count ?? 0;
  }

  set(layer: HighlightLayerName, tiles: readonly Coord[]): void {
    const mesh = this.layers.get(layer);
    if (!mesh) return;
    const m = new THREE.Matrix4();
    let n = 0;
    for (const t of tiles) {
      if (t.x < 0 || t.y < 0 || t.x >= this.size || t.y >= this.size) continue;
      if (this.board.grid === "hex" && t.x + t.y >= this.size) continue;
      const top = this.tops[t.y * this.size + t.x]!;
      const w = tileToWorld(t, this.board);
      m.makeTranslation(w.x, top + 0.02 + this.order.indexOf(layer) * 0.004, w.z);
      mesh.setMatrixAt(n++, m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** 霧以外の層を消す(霧は盤面の状態なので、選択の解除では消さない) */
  clearAll(): void {
    for (const name of this.layers.keys()) if (name !== "fog") this.set(name, []);
  }

  dispose(): void {
    for (const mesh of this.layers.values()) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
