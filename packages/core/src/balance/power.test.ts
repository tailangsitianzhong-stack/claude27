import { describe, expect, it } from "vitest";
import { SHIP_CLASSES } from "../data/ships";
import { expectedDamage, powerTable, shipPower } from "./power";

describe("艦のコスト効率(M1-7 の調整結果を守る)", () => {
  const table = powerTable();

  it("全艦(国の汎用艦を含む)のコスト効率が 36〜44 の帯に収まる(中央値 ±10% 程度)", () => {
    for (const r of table) {
      expect(r.efficiency, r.id).toBeGreaterThanOrEqual(36);
      expect(r.efficiency, r.id).toBeLessThanOrEqual(44);
    }
  });

  it("名艦は 1 隻あたりの戦力が汎用艦より大きい(艦隊上限 6 隻の 1 枠の価値)", () => {
    const gen = Math.max(...table.filter((r) => SHIP_CLASSES[r.id]!.rarity === "G").map((r) => r.power));
    for (const r of table.filter((r) => SHIP_CLASSES[r.id]!.rarity !== "G")) expect(r.power, r.id).toBeGreaterThan(gen);
  });

  it("レア度が上がるほど 1 隻の戦力が大きい(U < R < SR・LR の平均)", () => {
    const avg = (rar: string) => {
      const xs = table.filter((r) => SHIP_CLASSES[r.id]!.rarity === rar).map((r) => r.power);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(avg("U")).toBeLessThan(avg("R"));
    expect(avg("R")).toBeLessThan(avg("SR"));
    expect(avg("R")).toBeLessThan(avg("LR"));
  });

  it("期待ダメージは最低 1、装甲で減り、雷撃・精密射撃は装甲の厚い相手ほど得", () => {
    const c = SHIP_CLASSES;
    expect(expectedDamage(c.patrol!, c.yamato!)).toBeGreaterThanOrEqual(1);
    expect(expectedDamage(c.old_battleship!, c.yamato!)).toBeLessThan(expectedDamage(c.old_battleship!, c.destroyer!));
    expect(shipPower(c.bismarck!).dmgPerShot).toBeGreaterThan(shipPower({ ...c.bismarck!, traits: [] }).dmgPerShot);
  });
});
