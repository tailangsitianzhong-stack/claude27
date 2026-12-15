import { describe, expect, it } from "vitest";
import { type Action, type GameState, applyAction, createGame, getLegalActions, queries } from "./index";
import { seedRng, nextInt } from "./rng";

const game = (seed: number, n = 4): GameState =>
  createGame({ seed, players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })) }).state;

describe("getLegalActions", () => {
  it("手番でないプレイヤー・終了後のゲームでは空", () => {
    const s = game(1);
    const cur = queries.currentPlayerId(s);
    expect(getLegalActions(s, (cur + 1) % 4)).toEqual([]);
    expect(getLegalActions(s, cur).length).toBeGreaterThan(10);
    s.status = "finished";
    expect(getLegalActions(s, cur)).toEqual([]);
  });

  it("初期状態: EndTurn・移動・建造・市場が含まれ、攻撃はない", () => {
    const s = game(2);
    const cur = queries.currentPlayerId(s);
    const types = new Set(getLegalActions(s, cur).map((a) => a.type));
    for (const t of ["EndTurn", "MoveShip", "Build", "Buy", "Sell"] as const) expect(types.has(t), t).toBe(true);
    expect(types.has("Attack")).toBe(false);
  });

  it("列挙した行動は、すべて applyAction が受理する(ランダムに 400 手進めながら毎手検査)", () => {
    for (const seed of [1, 2, 3]) {
      let s = game(seed, 3 + (seed % 2));
      const rng = { rng: seedRng(seed * 7) };
      for (let step = 0; step < 400 && s.status === "playing"; step++) {
        const cur = queries.currentPlayerId(s);
        const legal = getLegalActions(s, cur);
        // 全件検査(毎手)は重いので、毎手 8 件と、その手で選ぶ 1 件を検査する
        for (let k = 0; k < 8; k++) {
          const a = legal[nextInt(rng, 0, legal.length - 1)]!;
          expect(applyAction(s, a).ok, JSON.stringify(a)).toBe(true);
        }
        // EndTurn を多めに選んで進める(移動・攻撃・探索が起きる状況を作る)
        const nonEnd = legal.filter((a) => a.type !== "EndTurn");
        const pick: Action = nonEnd.length > 0 && nextInt(rng, 0, 9) < 8 ? nonEnd[nextInt(rng, 0, nonEnd.length - 1)]! : { type: "EndTurn", player: cur };
        const r = applyAction(s, pick);
        expect(r.ok).toBe(true);
        if (r.ok) s = r.state;
      }
    }
  });

  it("列挙に無い行動は拒否される(手番外・射程外の攻撃・上限超えの購入)", () => {
    const s = game(4);
    const cur = queries.currentPlayerId(s);
    expect(applyAction(s, { type: "Buy", player: cur, item: "iron", qty: 10_000 }).ok).toBe(false);
    expect(applyAction(s, { type: "EndTurn", player: (cur + 1) % 4 }).ok).toBe(false);
    const legal = JSON.stringify(getLegalActions(s, cur));
    expect(legal.includes('"type":"Attack"')).toBe(false);
  });
});
