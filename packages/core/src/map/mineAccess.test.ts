import { describe, expect, it } from "vitest";
import { createGame } from "../setup";
import { idx, inBounds, neighbors } from "../geometry";
import { isNavigable } from "../queries";
import type { GameState } from "../types";

/** 艦の位置から、航行できるマスを全部たどる */
function reachable(s: GameState): Set<number> {
  const start = Object.values(s.ships)[0]!.pos;
  const seen = new Set([idx(s.map, start)]);
  const q = [start];
  while (q.length) {
    const c = q.pop()!;
    for (const n of neighbors(s.map, c)) {
      if (!inBounds(s.map, n) || !isNavigable(s, n) || seen.has(idx(s.map, n))) continue;
      seen.add(idx(s.map, n));
      q.push(n);
    }
  }
  return seen;
}

describe("鉱山のマスは入れない盤でも、どの鉱山にも隣から行ける(docs/m7b-mine-capture.md)", () => {
  for (const n of [2, 3, 4]) {
    it(`${n} 人戦 40 盤: 鉱山は航行できず、どの鉱山にも、艦が行ける隣のマスがある`, () => {
      for (let seed = 1; seed <= 40; seed++) {
        const s = createGame({ seed, players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "ai" as const })) }).state;
        const nav = reachable(s);
        for (const m of Object.values(s.mines)) {
          expect(isNavigable(s, m.pos)).toBe(false);
          const ok = neighbors(s.map, m.pos).some((c) => inBounds(s.map, c) && nav.has(idx(s.map, c)));
          expect(ok, `seed ${seed} mine ${m.id}`).toBe(true);
        }
      }
    });
  }
});
