import { describe, expect, it } from "vitest";
import { CARD_DEFS } from "@kantai/core";
import { PITCH, easeOutCubic, itemView, landingOffset } from "./chestRoulette";

describe("宝箱ルーレットの純粋な部分", () => {
  it("駒の見た目: 資源・カード・設計図", () => {
    expect(itemView({ kind: "resource", res: "gold", amount: 60 })).toMatchObject({ icon: "res:gold", short: "+60", title: "金 +60", rarity: null });
    const def = CARD_DEFS[0]!;
    expect(itemView({ kind: "card", defId: def.id })).toMatchObject({ icon: `card:${def.id}`, rarity: null });
    expect(itemView({ kind: "card", defId: def.id }).title).toContain(def.name);
    const bp = itemView({ kind: "blueprint", classId: "yamato", rarity: "LR" });
    expect(bp).toMatchObject({ icon: "ship:yamato", rarity: "LR" });
    expect(bp.title).toContain("設計図");
  });
  it("止まる位置: 結果の駒の中心が窓の中央に来る(ずれは駒の幅の 25% 以内)", () => {
    const W = 500;
    const centre = (idx: number, j: number) => idx * PITCH + 84 / 2 - landingOffset(idx, W, j);
    expect(centre(36, 0)).toBeCloseTo(W / 2);
    for (const j of [-1, 0, 1]) expect(Math.abs(centre(36, j) - W / 2)).toBeLessThanOrEqual(84 * 0.25 + 1e-9);
  });
  it("だんだん遅くなる(出だしが最も速く、終わりで 0)", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.1) - easeOutCubic(0)).toBeGreaterThan(easeOutCubic(1) - easeOutCubic(0.9));
    expect(easeOutCubic(2)).toBe(1);
  });
});
