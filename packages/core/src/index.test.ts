import { describe, expect, it } from "vitest";
import { MAP_SIZE, createRng } from "./index";

describe("core scaffold", () => {
  it("map size is 20", () => expect(MAP_SIZE).toBe(20));
  it("rng is deterministic", () => {
    const a = createRng(42), b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
