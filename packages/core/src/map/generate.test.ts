import { beforeEach, describe, expect, it } from "vitest";
import { idx, manhattan, neighbors4, rotate90 } from "../geometry";
import { type RngHolder, seedRng } from "../rng";
import type { Coord, Quadrant } from "../types";
import { generateMap } from "./generate";
import type { MapGenOutput } from "./types";

const ALL: Quadrant[] = [0, 1, 2, 3];
let SIZE = 20;
const gen = (seed: number, active: Quadrant[] = ALL): MapGenOutput => {
  const rng: RngHolder = { rng: seedRng(seed) };
  return generateMap(rng, { size: SIZE, activeQuadrants: active });
};
const terrainAt = (m: MapGenOutput, c: Coord) => m.map.terrain[idx(m.map, c)];
const isNav = (m: MapGenOutput, c: Coord) =>
  c.x >= 0 && c.y >= 0 && c.x < SIZE && c.y < SIZE && ["sea", "shoal"].includes(terrainAt(m, c)!);

let SEEDS: number[] = [];

describe.each([[20, 300], [40, 60]] as const)("generateMap(%i×%i)", (size, count) => {
  beforeEach(() => {
    SIZE = size;
    SEEDS = Array.from({ length: count }, (_, i) => i + 1);
  });
  const k = size / 20;
  const rot = (c: Coord) => rotate90(c, size);
  it("同じ seed なら同じマップ", () => {
    expect(gen(5)).toEqual(gen(5));
  });

  it("seed が違えば違うマップ", () => {
    const set = new Set(SEEDS.slice(0, 20).map((s) => gen(s).map.terrain.join("")));
    expect(set.size).toBeGreaterThan(15);
  });

  it("全 seed で生成に成功し、構成数が仕様どおり(象限ごとに鉱山・宝箱が同数)", () => {
    for (const seed of SEEDS) {
      const m = gen(seed);
      expect(m.map.terrain).toHaveLength(SIZE * SIZE);
      const perQ = k > 1 ? 11 : 7;
      expect(m.mines).toHaveLength(4 * perQ);
      expect(m.mines.filter((x) => x.homeOf !== null)).toHaveLength(8);
      expect(m.mines.filter((x) => x.kind === "gold")).toHaveLength(4 * (perQ - 3) / 2 + 4);
      expect(m.mines.filter((x) => x.kind === "iron")).toHaveLength(4 * (perQ - 3) / 2 + 4);
      expect(m.mines.filter((x) => x.kind === "rich")).toHaveLength(4);
      expect([1, 2, 3].map((t) => m.chests.filter((c) => c.tier === t).length)).toEqual([4, 4, 4]);
    }
  });

  it("90° 回転対称(地形・鉱山・宝箱)", () => {
    for (const seed of SEEDS.slice(0, 100)) {
      const m = gen(seed);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          expect(terrainAt(m, rot({ x, y }))).toBe(terrainAt(m, { x, y }));
        }
      }
      const keyOf = (kind: string, c: Coord) => `${kind}@${c.x},${c.y}`;
      const mineSet = new Set(m.mines.map((x) => keyOf(x.kind, x.pos)));
      for (const x of m.mines) expect(mineSet.has(keyOf(x.kind, rot(x.pos)))).toBe(true);
      const chestSet = new Set(m.chests.map((c) => keyOf(String(c.tier), c.pos)));
      for (const c of m.chests) expect(chestSet.has(keyOf(String(c.tier), rot(c.pos)))).toBe(true);
    }
  });

  it("航行できるマスは全部つながっている", () => {
    for (const seed of SEEDS) {
      const m = gen(seed);
      const nav: Coord[] = [];
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (isNav(m, { x, y })) nav.push({ x, y });
      const seen = new Set([idx(m.map, nav[0]!)]);
      const stack = [nav[0]!];
      while (stack.length) {
        for (const n of neighbors4(stack.pop()!)) {
          if (isNav(m, n) && !seen.has(idx(m.map, n))) {
            seen.add(idx(m.map, n));
            stack.push(n);
          }
        }
      }
      expect(seen.size).toBe(nav.length);
    }
  });

  it("鉱山は航行できる海マスの上にあり、重ならない", () => {
    for (const seed of SEEDS) {
      const m = gen(seed);
      const keys = new Set<string>();
      for (const x of m.mines) {
        expect(terrainAt(m, x.pos)).toBe("sea");
        keys.add(`${x.pos.x},${x.pos.y}`);
      }
      expect(keys.size).toBe(m.mines.length);
    }
  });

  it("宝箱は島マスにあり、隣に航行できるマスがある。距離でティアが決まる", () => {
    const sc = (v: number) => (v >= 99 ? v : Math.round(v * k));
    const ranges = { 1: [sc(5), sc(8)], 2: [sc(9), sc(12)], 3: [sc(13), 99] } as const;
    for (const seed of SEEDS) {
      const m = gen(seed);
      for (const c of m.chests) {
        expect(terrainAt(m, c.pos)).toBe("island");
        expect(neighbors4(c.pos).some((n) => isNav(m, n))).toBe(true);
        // 象限 0 に戻して距離を測る
        let p = c.pos;
        while (p.x >= size / 2 || p.y >= size / 2) p = rot(rot(rot(p)));
        const d = manhattan(p, { x: 2, y: 2 });
        expect(d).toBeGreaterThanOrEqual(ranges[c.tier][0]);
        expect(d).toBeLessThanOrEqual(ranges[c.tier][1]);
      }
    }
  });

  it("母港から距離 4 以内に島がない(浅瀬は島の隣なので距離 4 に出うる)", () => {
    for (const seed of SEEDS) {
      const m = gen(seed);
      for (const q of ALL) {
        const hq = m.hqs[q]!;
        for (let y = 0; y < SIZE; y++) {
          for (let x = 0; x < SIZE; x++) {
            if (manhattan({ x, y }, hq) <= 4 && (x !== hq.x || y !== hq.y)) {
              expect(terrainAt(m, { x, y })).not.toBe("island");
            }
          }
        }
      }
    }
  });

  it("使う象限にだけ母港がある。初期鉱山は象限ごとに金 1・鉄 1", () => {
    const m = gen(3, [0, 2]);
    expect(m.map.terrain.filter((t) => t === "hq")).toHaveLength(2);
    expect(terrainAt(m, m.hqs[0]!)).toBe("hq");
    expect(terrainAt(m, m.hqs[1]!)).toBe("sea");
    for (const q of ALL) {
      expect(m.mines.filter((x) => x.homeOf === q).map((x) => x.kind).sort()).toEqual(["gold", "iron"]);
    }
  });

  it("島の割合が妥当(極端に少なくも多くもない)", () => {
    let total = 0;
    for (const seed of SEEDS) total += gen(seed).map.terrain.filter((t) => t === "island").length;
    const avg = total / SEEDS.length;
    expect(avg).toBeGreaterThan(30 * k * k);
    expect(avg).toBeLessThan(100 * k * k);
  });
});
