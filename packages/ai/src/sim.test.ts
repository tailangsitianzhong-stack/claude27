import { afterEach, describe, expect, it } from "vitest";
import { HEX_SEATS, SEAT_QUADRANTS } from "@kantai/core";
import { simulate } from "./sim";

describe("自己対戦シミュレータ", () => {
  const saved = [...SEAT_QUADRANTS[4]!];
  const savedHex = [...HEX_SEATS];
  afterEach(() => {
    SEAT_QUADRANTS[4] = [...saved];
    HEX_SEATS.splice(0, 3, ...savedHex);
  });

  it("決定的: 同じ seed なら同じ結果", () => {
    const a = simulate(7, 2);
    const b = simulate(7, 2);
    expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
  });

  it("試合が最後まで進み、集計が整合する", () => {
    const r = simulate(3, 3);
    expect(r.reason).not.toBeNull();
    expect(r.aiErrors).toBe(0);
    expect(r.rounds).toBeGreaterThan(5);
    expect(r.winner).not.toBeNull();
    expect(r.perPlayer.map((p) => p.seat).sort()).toEqual([0, 1, 2]);
    // 撃沈した額の合計 = 失った額の合計のうち、撃沈者のいるもの(脱落時の一斉沈没を除く)以下
    const sunk = r.perPlayer.reduce((s, p) => s + p.sunkValue, 0);
    const lost = r.perPlayer.reduce((s, p) => s + p.lostValue, 0);
    expect(sunk).toBeLessThanOrEqual(lost);
    expect(Object.values(r.classes).reduce((s, c) => s + c!.launched, 0)).toBeGreaterThanOrEqual(6);
    expect(r.incomeByRound.length).toBe(r.rounds + 1);
  });

  it("盤面の回転対称を AI もルールも崩さない: 象限の割り当てを 1 つずらしても、番号ごとの結果がまったく同じ", () => {
    const a = simulate(11, 4);
    SEAT_QUADRANTS[4] = [1, 2, 3, 0];
    const b = simulate(11, 4);
    const pick = (r: typeof a) => ({ rounds: r.rounds, winner: r.winner, players: r.perPlayer.map((p) => [p.score, p.hqHp, p.mines, p.sunkValue]) });
    expect(pick(b)).toEqual(pick(a));
  });

  it("3 人戦(六角の三角盤)でも同じ: 席の割り当てを 1 つずらしても、番号ごとの結果がまったく同じ", () => {
    const a = simulate(5, 3);
    HEX_SEATS.splice(0, 3, 1, 2, 0);
    const b = simulate(5, 3);
    const pick = (r: typeof a) => ({ rounds: r.rounds, winner: r.winner, players: r.perPlayer.map((p) => [p.score, p.hqHp, p.mines, p.sunkValue]) });
    expect(pick(b)).toEqual(pick(a));
  });
});
