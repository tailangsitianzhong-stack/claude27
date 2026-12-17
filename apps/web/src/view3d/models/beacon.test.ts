import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BEAM_HEIGHT, buildBeacon } from "./beacon";
import { PLAYER_COLORS } from "../palette";

const beams = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => c instanceof THREE.Mesh && (c.geometry as THREE.BufferGeometry).type === "CylinderGeometry" && out.push(c));
  return out;
};
const hex = (m: THREE.Mesh) => (m.material as THREE.MeshBasicMaterial).color.getHex();

describe("港・鉱山の光の柱", () => {
  it("持ち主の色の柱 + 根元の輪。中立は白の弱い柱で輪なし", () => {
    for (const owner of [0, 1, 2, 3]) {
      const a = buildBeacon({ owner, kind: "mine" });
      expect(beams(a.object).map(hex)).toEqual([PLAYER_COLORS[owner]]);
      expect(a.object.children.length).toBe(2); // 柱 + 輪
    }
    const n = buildBeacon({ owner: null, kind: "mine" });
    expect(beams(n.object).map(hex)).toEqual([0xffffff]);
    expect(n.object.children.length).toBe(1);
    expect(((beams(n.object)[0]!.material) as THREE.MeshBasicMaterial).opacity).toBeLessThan(0.2);
  });

  it("母港 > 鉱山 > 中立の順に高く、宝箱の柱(最大 1.3)より高い。細い", () => {
    expect(BEAM_HEIGHT.hq).toBeGreaterThan(BEAM_HEIGHT.mine);
    expect(BEAM_HEIGHT.mine).toBeGreaterThan(BEAM_HEIGHT.neutral);
    expect(BEAM_HEIGHT.neutral).toBeLessThan(1.3);
    expect(BEAM_HEIGHT.mine).toBeGreaterThan(1.3);
    const w = new THREE.Box3().setFromObject(buildBeacon({ owner: 0, kind: "hq" }).object).getSize(new THREE.Vector3());
    expect(w.y).toBeGreaterThan(2);
  });

  it("占領中は、占領側の色の柱が横に点滅して並ぶ", () => {
    const a = buildBeacon({ owner: 0, kind: "mine", capturer: 1 });
    const bs = beams(a.object);
    expect(bs.map(hex)).toEqual([PLAYER_COLORS[0], PLAYER_COLORS[1]]);
    const seen = new Set<boolean>();
    for (const t of [0, 0.2, 0.4, 0.6]) {
      a.update(t);
      seen.add(bs[1]!.visible);
    }
    expect(seen.size).toBe(2);
    expect(bs[0]!.visible).toBe(true);
  });

  it("母港が警告中は点滅する", () => {
    const a = buildBeacon({ owner: 0, kind: "hq", alert: true });
    const m = beams(a.object)[0]!.material as THREE.MeshBasicMaterial;
    const v = new Set<number>();
    for (const t of [0, 0.3]) {
      a.update(t);
      v.add(m.opacity);
    }
    expect(v.size).toBe(2);
  });
});
