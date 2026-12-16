import { describe, expect, it } from "vitest";
import { MOTION_KEY, MOTION_SCALE, loadMotion, nextMotion, saveMotion } from "./motionSetting";

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("移動のアニメーションの設定", () => {
  it("覚えていなければ fast、動きを減らす端末は off", () => {
    expect(loadMotion(store(), false)).toBe("fast");
    expect(loadMotion(store(), true)).toBe("off");
    expect(loadMotion(null, false)).toBe("fast");
  });
  it("覚えた設定が優先(動きを減らす端末でも、自分で選んだものを使う)。壊れた値は無視", () => {
    expect(loadMotion(store({ [MOTION_KEY]: "normal" }), true)).toBe("normal");
    expect(loadMotion(store({ [MOTION_KEY]: "bogus" }), false)).toBe("fast");
  });
  it("保存して読める。保存先が壊れていても落ちない", () => {
    const s = store();
    saveMotion(s, "off");
    expect(loadMotion(s, false)).toBe("off");
    expect(() => saveMotion({ setItem: () => { throw new Error("x"); } }, "off")).not.toThrow();
    expect(loadMotion({ getItem: () => { throw new Error("x"); } }, true)).toBe("off");
  });
  it("押すたびに 速い → ふつう → なし → 速い。倍率は off が 0", () => {
    expect(nextMotion("fast")).toBe("normal");
    expect(nextMotion("normal")).toBe("off");
    expect(nextMotion("off")).toBe("fast");
    expect(MOTION_SCALE).toEqual({ fast: 1, normal: 0.6, off: 0 });
  });
});
