import { describe, expect, it } from "vitest";
import { chestOdds } from "./chestOdds";

describe("宝箱の確率表", () => {
  it("T2 は 資源40 / カード30 / 設計図30。救済 +30% で設計図 60%", () => {
    const a = chestOdds(2, 0);
    expect([a.resource, a.card, a.blueprint]).toEqual([40, 30, 30]);
    const b = chestOdds(2, 30);
    expect(b.blueprint).toBe(60);
    expect(b.resource + b.card + b.blueprint).toBeGreaterThanOrEqual(99);
    expect(b.resource + b.card + b.blueprint).toBeLessThanOrEqual(101);
  });
  it("設計図のレア度の内訳は設計図の割合に収まる", () => {
    const o = chestOdds(3, 0);
    expect(o.rarity.map((r) => r.rarity)).toEqual(["R", "SR", "LR"]);
    expect(o.rarity.reduce((a, r) => a + r.pct, 0)).toBeGreaterThanOrEqual(o.blueprint - 1);
    expect(o.rarity.reduce((a, r) => a + r.pct, 0)).toBeLessThanOrEqual(o.blueprint + 1);
  });
});
