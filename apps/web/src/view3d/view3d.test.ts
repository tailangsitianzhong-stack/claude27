import { describe, expect, it } from "vitest";
import { CAMERA, cameraPosition, clampTarget, normalizeAngle, panDelta } from "./cameraMath";
import { HEX_ROW, boardBounds, hash01, indexToTile, tileIndex, tileToWorld, worldToTile } from "./coords";

describe("coords", () => {
  it("マスの中心 ↔ ワールド座標が往復できる", () => {
    for (const t of [{ x: 0, y: 0 }, { x: 19, y: 0 }, { x: 7, y: 13 }]) {
      const w = tileToWorld(t);
      expect(worldToTile(w.x, w.z, 20)).toEqual(t);
    }
  });
  it("マスの境界と盤面の外", () => {
    expect(worldToTile(0, 0, 20)).toEqual({ x: 0, y: 0 });
    expect(worldToTile(19.999, 19.999, 20)).toEqual({ x: 19, y: 19 });
    expect(worldToTile(20, 5, 20)).toBeNull();
    expect(worldToTile(-0.001, 5, 20)).toBeNull();
    expect(worldToTile(5, -1, 20)).toBeNull();
  });
  it("六角の三角盤: マスの中心 ↔ ワールド座標が往復し、隣のマスは距離 1、盤外は null", () => {
    const geo = { size: 56, grid: "hex" as const };
    for (let y = 0; y < 56; y += 5) {
      for (let x = 0; x + y < 56; x += 3) {
        const w = tileToWorld({ x, y }, geo);
        expect(worldToTile(w.x, w.z, geo)).toEqual({ x, y });
        // 中心から少しずらしても同じマス(内接円の半径 0.5 より内側)
        expect(worldToTile(w.x + 0.3, w.z - 0.3, geo)).toEqual({ x, y });
      }
    }
    const a = tileToWorld({ x: 10, y: 10 }, geo);
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]) {
      const b = tileToWorld({ x: 10 + dx!, y: 10 + dy! }, geo);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(1);
    }
    const out = tileToWorld({ x: 30, y: 30 }, geo); // x + y >= 56 は盤外
    expect(worldToTile(out.x, out.z, geo)).toBeNull();
    expect(worldToTile(-1, 0.5, geo)).toBeNull();
    expect(boardBounds(geo).maxZ).toBeCloseTo(55 * HEX_ROW + 1);
  });
  it("添字との変換", () => {
    expect(tileIndex({ x: 3, y: 2 }, 20)).toBe(43);
    expect(indexToTile(43, 20)).toEqual({ x: 3, y: 2 });
    for (let i = 0; i < 400; i++) expect(tileIndex(indexToTile(i, 20), 20)).toBe(i);
  });
  it("hash01 は決定論的で 0〜1 に収まり、ばらつく", () => {
    expect(hash01(3, 4)).toBe(hash01(3, 4));
    const vals = new Set<number>();
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
      const v = hash01(x, y);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      vals.add(v);
    }
    expect(vals.size).toBeGreaterThan(390);
  });
});

describe("cameraMath", () => {
  const el = (CAMERA.elevationDeg * Math.PI) / 180;
  it("方位角 0 では +z 側の上空から、注視点との距離が指定どおり", () => {
    const t = { x: 10, z: 10 };
    const p = cameraPosition(t, 0, el, 30);
    expect(p.x).toBeCloseTo(10);
    expect(p.z).toBeGreaterThan(10);
    expect(Math.hypot(p.x - t.x, p.y, p.z - t.z)).toBeCloseTo(30);
    expect(p.y).toBeCloseTo(30 * Math.sin(el));
  });
  it("90° 回転で +x 側から見る", () => {
    const p = cameraPosition({ x: 10, z: 10 }, Math.PI / 2, el, 30);
    expect(p.x).toBeGreaterThan(10);
    expect(p.z).toBeCloseTo(10);
  });
  it("パンは画面基準: 方位角 0 で右 = +x、奥 = −z。90° 回すと向きも回る", () => {
    expect(panDelta(1, 0, 0)).toEqual({ x: 1, z: -0 });
    const fwd = panDelta(0, 1, 0);
    expect(fwd.x).toBeCloseTo(0);
    expect(fwd.z).toBeCloseTo(-1);
    // 方位角 90°(カメラは +x 側): 画面の奥 = −x
    const r = panDelta(0, 1, Math.PI / 2);
    expect(r.x).toBeCloseTo(-1);
    expect(r.z).toBeCloseTo(0);
  });
  it("注視点は盤面の範囲に収まる", () => {
    expect(clampTarget({ x: -50, z: 99 }, 20)).toEqual({ x: -CAMERA.panMargin, z: 20 + CAMERA.panMargin });
    expect(clampTarget({ x: 10, z: 10 }, 20)).toEqual({ x: 10, z: 10 });
  });
  it("角度の正規化", () => {
    expect(normalizeAngle(Math.PI * 2.5)).toBeCloseTo(Math.PI * 0.5);
    expect(normalizeAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI * 0.5);
  });
});
