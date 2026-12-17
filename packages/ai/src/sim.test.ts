import { afterEach, describe, expect, it } from "vitest";
import { HEX_SEATS, SEAT_QUADRANTS, getShipClass } from "@kantai/core";
import { pickPrematchNation } from "./commander";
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

  it("国を選んだ AI どうしの試合が最後まで通り、AI は自国の艦だけを造る(M13)", () => {
    const r = simulate(3, 2, { nations: ["JP", "DE"] });
    expect(r.aiErrors).toBe(0);
    expect(r.perPlayer.map((p) => p.nation)).toEqual(["JP", "DE"]);
    const pre = (pid: number) => (pid === 0 ? "jp_" : "de_");
    for (const p of r.perPlayer) {
      for (const id of Object.keys(p.built)) {
        if (getShipClass(id)!.rarity === "G") expect(id.startsWith(pre(p.id)), id).toBe(true);
      }
    }
  });
});

describe("CPU の国選び(M13)", () => {
  it("重みなしは選べる国を均等に、重みがあれば重みどおり", () => {
    const zero = { JP: 0, US: 0, UK: 0, DE: 0, FR: 0, IT: 0, RU: 0, CN: 0, KR: 0, IN: 0 };
    expect(pickPrematchNation(() => 0)).toBe("JP");
    expect(pickPrematchNation(() => 0.15)).toBe("US");
    expect(pickPrematchNation(() => 0.99)).toBe("IN");
    expect(pickPrematchNation(() => 0.5, { ...zero, UK: 1 })).toBe("UK");
    expect(pickPrematchNation(() => 0.5, zero)).toBe("IT"); // 全部 0 なら均等
  });
});
