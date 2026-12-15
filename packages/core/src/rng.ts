/**
 * 決定論的 PRNG (mulberry32)。内部状態は uint32 1 つで、GameState.rng に保持する。
 * core 内で Math.random / Date / crypto を使うことは禁止。乱数は必ずここを通す。
 */

export interface RngHolder {
  rng: number;
}

/** seed から初期状態を作る(seed 0 でも偏らないよう 1 回攪拌) */
export function seedRng(seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 次の uint32 を返し、holder.rng を進める */
export function nextU32(holder: RngHolder): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** [0, 1) */
export function nextFloat(holder: RngHolder): number {
  return nextU32(holder) / 4294967296;
}

/** [min, max] の整数 */
export function nextInt(holder: RngHolder, min: number, max: number): number {
  if (max < min) throw new Error(`nextInt: max(${max}) < min(${min})`);
  return min + Math.floor(nextFloat(holder) * (max - min + 1));
}

/** 確率 p (0..1) で true */
export function chance(holder: RngHolder, p: number): boolean {
  return nextFloat(holder) < p;
}

/** 配列から 1 つ選ぶ(空配列は例外) */
export function pick<T>(holder: RngHolder, items: readonly T[]): T {
  if (items.length === 0) throw new Error("pick: empty array");
  return items[nextInt(holder, 0, items.length - 1)] as T;
}

/** 重み付き抽選。重みの合計が 0 以下なら例外 */
export function pickWeighted<T>(holder: RngHolder, entries: readonly { item: T; weight: number }[]): T {
  const total = entries.reduce((s, e) => s + Math.max(0, e.weight), 0);
  if (total <= 0) throw new Error("pickWeighted: total weight is 0");
  let r = nextFloat(holder) * total;
  for (const e of entries) {
    r -= Math.max(0, e.weight);
    if (r < 0) return e.item;
  }
  return entries[entries.length - 1]!.item;
}

/** Fisher–Yates。新しい配列を返す */
export function shuffle<T>(holder: RngHolder, items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = nextInt(holder, 0, i);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}
