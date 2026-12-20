import { describe, expect, it } from "vitest";
import { type GameState, type Mine, applyAction, createGame, distance, getLegalActions, neighborsOf, queries } from "@kantai/core";
import { POLICY, decide, playAiTurn } from "./policy";

const game = (seed: number, n: number): GameState =>
  createGame({ seed, players: Array.from({ length: n }, (_, i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;

describe("rule AI", () => {
  it("手番でなければ EndTurn を返す(適用は core が拒否する)", () => {
    const s = game(1, 4);
    const other = (queries.currentPlayerId(s) + 1) % 4;
    expect(decide(s, other).type).toBe("EndTurn");
  });

  it("同じ状態からは同じ手を返す(決定的)", () => {
    const s = game(3, 3);
    const cur = queries.currentPlayerId(s);
    expect(decide(s, cur)).toEqual(decide(s, cur));
    const a = playAiTurn(s, cur);
    const b = playAiTurn(s, cur);
    expect(a.actions).toEqual(b.actions);
  });

  it("毎手、getLegalActions に含まれる合法手を選ぶ(2〜4 人・全手検査)", () => {
    for (const [seed, n] of [[1, 2], [2, 3], [3, 4]] as const) {
      let s = game(seed, n);
      for (let step = 0; step < 900 && s.status === "playing"; step++) {
        const cur = queries.currentPlayerId(s);
        const a = decide(s, cur);
        const legal = getLegalActions(s, cur).map((x) => JSON.stringify(x));
        // 市場の数量は任意(列挙は 1/5/10/最大のみ)なので、それ以外は列挙に含まれることを確かめる
        if (a.type !== "Buy" && a.type !== "Sell") expect(legal, JSON.stringify(a)).toContain(JSON.stringify(a));
        const r = applyAction(s, a);
        expect(r.ok, JSON.stringify(a)).toBe(true);
        if (r.ok) s = r.state;
      }
    }
  });

  it("AI だけの対戦が最後まで進み、手が尽きる前に終了する(ラウンド上限まで)", () => {
    for (const [seed, n] of [[11, 2], [12, 4]] as const) {
      let s = game(seed, n);
      let guard = 0;
      while (s.status === "playing" && guard++ < 4000) {
        const cur = queries.currentPlayerId(s);
        const r = playAiTurn(s, cur);
        expect(r.actions.length).toBeGreaterThan(0);
        s = r.state;
      }
      expect(s.status).toBe("finished");
    }
  }, 120_000);

  it("改装(M15): 金と鉄に余裕があれば、母港の隣の艦を改装する。refit: false なら使わない", () => {
    const s = game(5, 2);
    const cur = queries.currentPlayerId(s);
    s.players[cur]!.resources = { gold: 400, iron: 200, powder: 60 };
    const acts = playAiTurn(s, cur).actions;
    const refits = acts.filter((a) => a.type === "RefitShip");
    expect(refits.length).toBeGreaterThan(0);
    const off = playAiTurn(s, cur, { policy: { ...POLICY, refit: false } }).actions;
    expect(off.some((a) => a.type === "RefitShip")).toBe(false);
  });

  it("鉱山の隣に着いた艦は占領し、確定するまで隣から動かない(docs/m7b-mine-capture.md)", () => {
    for (const n of [2, 3, 4]) {
      let s = structuredClone(game(5, n));
      const p = queries.currentPlayerId(s);
      // 自分の母港にいちばん近い中立の鉱山の、空いた隣のマスへ艦を置く
      const hq = s.players[p]!.hq.pos;
      const near = (m: Mine) => distance(s.map, m.pos, hq);
      const mine = Object.values(s.mines)
        .filter((m) => m.owner === null && neighborsOf(s.map, m.pos, 0).some((c) => queries.isFreeTile(s, c)))
        .sort((a, b) => near(a) - near(b))[0]!;
      const ship = queries.shipsOf(s, p)[0]!;
      const spot = neighborsOf(s.map, mine.pos, 0).find((c) => queries.isFreeTile(s, c))!;
      ship.pos = spot;
      const r = playAiTurn(s, p);
      expect(r.errors, `${n}`).toBe(0);
      expect(r.actions, `${n}`).toContainEqual({ type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id });
      expect(r.state.ships[ship.id]!.pos, `${n}`).toEqual(spot);
      s = r.state;
      // 次の自分の手番の始めに自分のものになる
      while (s.status === "playing" && queries.currentPlayerId(s) !== p) s = playAiTurn(s, queries.currentPlayerId(s)).state;
      expect(s.mines[mine.id]!.owner, `${n}`).toBe(p);
    }
  }, 60_000);
});
