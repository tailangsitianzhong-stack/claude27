import { describe, expect, it } from "vitest";
import type * as THREE from "three";
import { applyMarker, bobMarker, buildShipMarker } from "./marker";

describe("艦の ▼", () => {
  it("自分の艦は敵艦より大きい。行動し終えた自分の艦は暗く、揺れない", () => {
    const m = buildShipMarker(1, 0.5);
    applyMarker(m, { own: true, spent: false });
    const own = m.scale.x;
    applyMarker(m, { own: false, spent: false });
    expect(m.scale.x).toBeLessThan(own);
    applyMarker(m, { own: true, spent: false });
    expect((m.material as THREE.SpriteMaterial).opacity).toBe(1);
    bobMarker(m, 0.3);
    const y1 = m.position.y;
    bobMarker(m, 1.4);
    expect(m.position.y).not.toBe(y1); // 動ける艦は揺れる
    applyMarker(m, { own: true, spent: true });
    expect((m.material as THREE.SpriteMaterial).opacity).toBeLessThan(1);
    bobMarker(m, 0.3);
    const a = m.position.y;
    bobMarker(m, 1.4);
    expect(m.position.y).toBe(a);
  });

  it("持ち主ごとに色が違い、画面の大きさ一定(距離で小さくならない)で、地形に隠れない", () => {
    const colors = [0, 1, 2, 3].map((o) => (buildShipMarker(o).material as THREE.SpriteMaterial).color.getHex());
    expect(new Set(colors).size).toBe(4);
    const mat = buildShipMarker(0).material as THREE.SpriteMaterial;
    expect(mat.sizeAttenuation).toBe(false);
    expect(mat.depthTest).toBe(false);
  });
});
