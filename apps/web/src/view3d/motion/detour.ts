import type { Coord } from "@kantai/core";

/**
 * 見た目の経路の迂回(ルールは変えない)。ルール上は味方艦のいるマスを通り抜けられるが、
 * 画面では止まっている艦の模型の上を通ってすり抜けて見える。通り道のマスに他の艦がいるときは、
 * そのマスを避ける道を探して置き換える。見つからない・遠回りすぎるときは元の経路のまま。
 */
export interface DetourInput {
  /** 始点を含む、元の経路 */
  tiles: readonly Coord[];
  /** 艦のいるマス(動く艦自身は含めない) */
  occupied: ReadonlySet<number>;
  /** 通れるマスか(海・浅瀬で、鉱山・宝箱でないこと) */
  passable: (c: Coord) => boolean;
  neighbors: (c: Coord) => Coord[];
  /** マスの通し番号 */
  key: (c: Coord) => number;
  /** 元より何マスまで長くしてよいか */
  extra?: number;
}

export function detourTiles(inp: DetourInput): Coord[] {
  const { tiles, occupied, passable, neighbors, key } = inp;
  const extra = inp.extra ?? 4;
  if (tiles.length < 3) return [...tiles];
  // 途中のマス(始点・終点を除く)に艦がいなければそのまま
  if (!tiles.slice(1, -1).some((t) => occupied.has(key(t)))) return [...tiles];
  const start = tiles[0]!;
  const goal = tiles[tiles.length - 1]!;
  const original = new Set(tiles.map(key));
  const maxLen = tiles.length + extra;
  // 幅優先。元の経路のマスを優先して選ぶ(できるだけ元の道に沿う)
  const prev = new Map<number, Coord | null>([[key(start), null]]);
  const depth = new Map<number, number>([[key(start), 0]]);
  let frontier: Coord[] = [start];
  while (frontier.length > 0 && !prev.has(key(goal))) {
    const next: Coord[] = [];
    for (const c of frontier) {
      const d = depth.get(key(c))!;
      if (d + 1 >= maxLen) continue;
      const ns = neighbors(c).sort((a, b) => Number(original.has(key(b))) - Number(original.has(key(a))));
      for (const n of ns) {
        const k = key(n);
        if (prev.has(k)) continue;
        if (k !== key(goal) && (occupied.has(k) || !passable(n))) continue;
        prev.set(k, c);
        depth.set(k, d + 1);
        next.push(n);
      }
    }
    frontier = next;
  }
  if (!prev.has(key(goal))) return [...tiles];
  const out: Coord[] = [];
  for (let c: Coord | null = goal; c; c = prev.get(key(c)) ?? null) out.push(c);
  return out.reverse();
}
