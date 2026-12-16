import { afterEach, describe, expect, it } from "vitest";
import {
  HEX_SEATS,
  HEX_SIDE,
  distance,
  fromSeat,
  hexDistance,
  idx,
  neighbors,
  neighborsOf,
  onBoard,
  rotate120,
  toSeat,
} from "../geometry";
import { type RngHolder, seedRng } from "../rng";
import { createGame } from "../setup";
import type { Coord, MapState, Quadrant } from "../types";
import { HEX_PARAMS, generateMap, inHexSector0 } from "./generate";
import type { MapGenOutput } from "./types";

const N = HEX_SIDE;
const HEX: Pick<MapState, "size" | "grid"> = { size: N, grid: "hex" };
const SEATS: Quadrant[] = [0, 1, 2];
const allTiles = (): Coord[] => {
  const out: Coord[] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (onBoard(HEX, { x, y })) out.push({ x, y });
  return out;
};
const gen = (seed: number): MapGenOutput => {
  const rng: RngHolder = { rng: seedRng(seed) };
  return generateMap(rng, { size: N, grid: "hex", activeQuadrants: SEATS });
};
const tAt = (m: MapGenOutput, c: Coord) => m.map.terrain[idx(m.map, c)];
const key = (c: Coord) => `${c.x},${c.y}`;

describe("六角マスの幾何", () => {
  it("隣の 6 マスはすべて距離 1、向かいの方向は逆", () => {
    const c = { x: 10, y: 10 };
    const ns = neighbors(HEX, c);
    expect(ns).toHaveLength(6);
    for (const n of ns) expect(hexDistance(c, n)).toBe(1);
    for (let i = 0; i < 3; i++) {
      expect(ns[i]!.x + ns[i + 3]!.x).toBe(2 * c.x);
      expect(ns[i]!.y + ns[i + 3]!.y).toBe(2 * c.y);
    }
    expect(hexDistance({ x: 0, y: 0 }, { x: 3, y: -3 })).toBe(3);
    expect(hexDistance({ x: 0, y: 0 }, { x: 3, y: 3 })).toBe(6);
  });

  it("120° 回転: 3 回で元に戻り、盤面・距離・隣接の順を保つ", () => {
    const tiles = allTiles();
    expect(tiles).toHaveLength((N * (N + 1)) / 2);
    for (const c of tiles) {
      const r = rotate120(c, N);
      expect(onBoard(HEX, r)).toBe(true);
      expect(rotate120(rotate120(r, N), N)).toEqual(c);
      for (const q of SEATS) expect(fromSeat(HEX, toSeat(HEX, c, q), q)).toEqual(c);
    }
    expect(toSeat(HEX, { x: 0, y: 0 }, 1)).toEqual({ x: N - 1, y: 0 });
    expect(toSeat(HEX, { x: 0, y: 0 }, 2)).toEqual({ x: 0, y: N - 1 });
    const a = { x: 3, y: 17 };
    const b = { x: 20, y: 5 };
    for (const q of SEATS) {
      expect(distance(HEX, toSeat(HEX, a, q), toSeat(HEX, b, q))).toBe(distance(HEX, a, b));
      // 席 q から見た隣接の順 = 席 0 の隣接の順を回転したもの
      expect(neighborsOf(HEX, toSeat(HEX, a, q), q)).toEqual(neighborsOf(HEX, a, 0).map((n) => toSeat(HEX, n, q)));
    }
  });

  it("席 0 の区画を 120° ずつ回すと、盤面をちょうど 3 等分する", () => {
    const seen = new Map<string, number>();
    const sector = allTiles().filter((c) => inHexSector0(c, N));
    expect(sector).toHaveLength((N * (N + 1)) / 6);
    for (const c of sector) for (const q of SEATS) seen.set(key(toSeat(HEX, c, q)), (seen.get(key(toSeat(HEX, c, q))) ?? 0) + 1);
    expect(seen.size).toBe(allTiles().length);
    expect([...seen.values()].every((v) => v === 1)).toBe(true);
    expect(inHexSector0(HEX_PARAMS.hq, N)).toBe(true);
  });
});

describe("generateMap(六角の三角盤)", () => {
  const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

  it("同じ seed なら同じマップ、違えば違うマップ", () => {
    expect(gen(5)).toEqual(gen(5));
    expect(new Set(SEEDS.slice(0, 10).map((s) => gen(s).map.terrain.join(""))).size).toBeGreaterThan(8);
  });

  it("全 seed で生成でき、3 席が 120° 回転で完全に同じ(地形・鉱山・宝箱・母港)", () => {
    for (const seed of SEEDS) {
      const m = gen(seed);
      expect(m.map.grid).toBe("hex");
      expect(m.map.terrain).toHaveLength(N * N);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const c = { x, y };
          if (!onBoard(HEX, c)) {
            expect(tAt(m, c)).toBe("void");
            continue;
          }
          expect(tAt(m, c)).not.toBe("void");
          expect(tAt(m, rotate120(c, N))).toBe(tAt(m, c));
        }
      }
      const mineSet = new Set(m.mines.map((x) => `${x.kind}@${key(x.pos)}`));
      for (const x of m.mines) expect(mineSet.has(`${x.kind}@${key(rotate120(x.pos, N))}`)).toBe(true);
      const chestSet = new Set(m.chests.map((x) => `${x.tier}@${key(x.pos)}`));
      for (const x of m.chests) expect(chestSet.has(`${x.tier}@${key(rotate120(x.pos, N))}`)).toBe(true);
      expect(m.mines).toHaveLength(33);
      expect(m.chests).toHaveLength(9);
      for (const q of SEATS) {
        expect(m.mines.filter((x) => x.homeOf === q).map((x) => x.kind).sort()).toEqual(["gold", "iron"]);
        expect(tAt(m, m.hqs[q]!)).toBe("hq");
      }
      for (const x of m.chests) {
        expect(tAt(m, x.pos)).toBe("island");
        expect(neighbors(m.map, x.pos).some((n) => ["sea", "shoal"].includes(tAt(m, n) ?? ""))).toBe(true);
      }
      for (const x of m.mines) expect(tAt(m, x.pos)).toBe("sea");
    }
  });

  it("母港どうしの距離はどの組も同じ(34)で、母港の近く 4 マスに島がない", () => {
    const m = gen(1);
    const [a, b, c] = SEATS.map((q) => m.hqs[q]!);
    expect(hexDistance(a!, b!)).toBe(34);
    expect(hexDistance(b!, c!)).toBe(34);
    expect(hexDistance(c!, a!)).toBe(34);
    for (const seed of SEEDS) {
      const g = gen(seed);
      for (const t of allTiles()) {
        for (const q of SEATS) {
          const d = hexDistance(t, g.hqs[q]!);
          if (d > 0 && d <= 4) expect(tAt(g, t)).not.toBe("island");
        }
      }
    }
  });

  it("航行できるマスはすべてつながっている", () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const m = gen(seed);
      const nav = allTiles().filter((c) => ["sea", "shoal"].includes(tAt(m, c)!));
      const seen = new Set([key(nav[0]!)]);
      const stack = [nav[0]!];
      while (stack.length) {
        for (const n of neighbors(m.map, stack.pop()!)) {
          if (!onBoard(HEX, n) || seen.has(key(n)) || !["sea", "shoal"].includes(tAt(m, n)!)) continue;
          seen.add(key(n));
          stack.push(n);
        }
      }
      expect(seen.size).toBe(nav.length);
    }
  });
});

describe("3 人戦の開始状態", () => {
  const saved = [...HEX_SEATS];
  afterEach(() => HEX_SEATS.splice(0, 3, ...saved));
  const cfg = (seed: number) => ({
    seed,
    players: [0, 1, 2].map((i) => ({ name: `P${i}`, kind: "ai" as const })),
  });

  it("3 人なら六角の三角盤。初期艦の位置は席を回すとぴったり重なる", () => {
    const s = createGame(cfg(9)).state;
    expect(s.map.grid).toBe("hex");
    expect(s.config.grid).toBe("hex");
    const rel = (pid: number) =>
      Object.values(s.ships)
        .filter((x) => x.owner === pid)
        .map((x) => key(fromSeat(s.map, x.pos, s.players[pid]!.quadrant)))
        .sort();
    expect(rel(1)).toEqual(rel(0));
    expect(rel(2)).toEqual(rel(0));
  });

  it("正方形の 3 人戦も明示すれば作れる。六角は 3 人専用", () => {
    expect(createGame({ ...cfg(9), grid: "square" }).state.map.grid ?? "square").toBe("square");
    expect(() => createGame({ ...cfg(9), players: cfg(9).players.slice(0, 2), grid: "hex" })).toThrow();
  });
});
