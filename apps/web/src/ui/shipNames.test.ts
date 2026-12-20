import { describe, expect, it } from "vitest";
import { NAME_MAX, cleanName, gameKey, setShipName, shipNameOf } from "./shipNames";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("艦の名前", () => {
  it("試合・持ち主ごとに覚える。消せる", () => {
    const st = mem();
    setShipName(st, gameKey(1, 0), "s1", "あかつき");
    expect(shipNameOf(st, gameKey(1, 0), "s1")).toBe("あかつき");
    expect(shipNameOf(st, gameKey(1, 1), "s1")).toBeNull();
    expect(shipNameOf(st, gameKey(2, 0), "s1")).toBeNull();
    setShipName(st, gameKey(1, 0), "s1", null);
    expect(shipNameOf(st, gameKey(1, 0), "s1")).toBeNull();
  });
  it("名前を整える: 空白・制御文字・長さ", () => {
    expect(cleanName("  ")).toBeNull();
    expect(cleanName(" 白波\\n ")).toBe("白波\\n");
    expect(cleanName("a\u0007b")).toBe("ab");
    expect([...cleanName("あ".repeat(30))!]).toHaveLength(NAME_MAX);
  });
  it("古い試合の名前は捨てる(新しい 8 試合分)", () => {
    const st = mem();
    for (let i = 0; i < 10; i++) setShipName(st, gameKey(i, 0), "s1", `n${i}`);
    expect(shipNameOf(st, gameKey(0, 0), "s1")).toBeNull();
    expect(shipNameOf(st, gameKey(9, 0), "s1")).toBe("n9");
    expect(shipNameOf(st, gameKey(2, 0), "s1")).toBe("n2");
  });
  it("保存先が壊れていても落ちない", () => {
    const bad = { getItem: () => "{oops", setItem: () => { throw new Error("full"); } };
    expect(shipNameOf(bad, "g", "s")).toBeNull();
    expect(() => setShipName(bad, "g", "s", "x")).not.toThrow();
  });
});
