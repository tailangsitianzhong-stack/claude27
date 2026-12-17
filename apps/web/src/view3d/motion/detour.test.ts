import { describe, expect, it } from "vitest";
import type { Coord } from "@kantai/core";
import { detourTiles } from "./detour";

const N = 9;
const key = (c: Coord) => c.y * N + c.x;
const neighbors = (c: Coord) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: c.x + dx!, y: c.y + dy! })).filter((p) => p.x >= 0 && p.y >= 0 && p.x < N && p.y < N);
const line = (n: number, y = 4): Coord[] => Array.from({ length: n }, (_, x) => ({ x, y }));
const base = { neighbors, key, passable: () => true };

describe("見た目の経路の迂回", () => {
  it("途中に艦がいなければ元のまま", () => {
    expect(detourTiles({ ...base, tiles: line(5), occupied: new Set() })).toEqual(line(5));
  });
  it("途中の艦のマスを避けて、同じ終点へ着く", () => {
    const tiles = line(5);
    const occ = new Set([key({ x: 2, y: 4 })]);
    const out = detourTiles({ ...base, tiles, occupied: occ });
    expect(out[0]).toEqual(tiles[0]);
    expect(out.at(-1)).toEqual(tiles.at(-1));
    expect(out.some((c) => occ.has(key(c)))).toBe(false);
    for (let i = 1; i < out.length; i++) expect(Math.abs(out[i]!.x - out[i - 1]!.x) + Math.abs(out[i]!.y - out[i - 1]!.y)).toBe(1);
    expect(out.length).toBe(tiles.length + 2);
  });
  it("通れる道がなければ元のまま", () => {
    const tiles = line(5, 0);
    const occ = new Set([key({ x: 2, y: 0 })]);
    const out = detourTiles({ ...base, tiles, occupied: occ, passable: (c) => c.y === 0 });
    expect(out).toEqual(tiles);
  });
  it("遠回りしすぎるなら元のまま", () => {
    const tiles = line(4);
    // 縦の壁(艦)で通せんぼ: 迂回は 8 マス以上
    const occ = new Set(Array.from({ length: 8 }, (_, y) => key({ x: 2, y })));
    expect(detourTiles({ ...base, tiles, occupied: occ })).toEqual(tiles);
  });
});
