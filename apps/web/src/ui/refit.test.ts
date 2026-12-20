import { describe, expect, it } from "vitest";
import { applyAction, createGame, queries } from "@kantai/core";
import type { Action, GameState } from "@kantai/core";
import { refitView, shipBadges } from "./refit";

const game = (): GameState => createGame({ seed: 3, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
const act = (s: GameState, a: Action): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
};

describe("改装の欄(造船タブ)", () => {
  it("母港の隣の初期艦 2 隻が並ぶ。選んだ艦の項目(費用・専用・足りるか)を出す", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const v = refitView(s, pid, null);
    expect(v.ships).toHaveLength(2);
    expect(v.focus).toBe(v.ships[0]!.shipId);
    expect(v.items.length).toBe(7); // 汎用 6 + 船体専用 1
    expect(v.items.filter((i) => i.special)).toHaveLength(1);
    const second = refitView(s, pid, v.ships[1]!.shipId);
    expect(second.focus).toBe(v.ships[1]!.shipId);
    s.players[pid]!.resources.iron = 0;
    expect(refitView(s, pid, null).items.every((i) => i.problem?.includes("鉄"))).toBe(true);
  });

  it("改装すると、その艦は欄から消える(1 隻 1 回)。相手の艦は出ない", () => {
    let s = game();
    const pid = queries.currentPlayerId(s);
    const v = refitView(s, pid, null);
    s.players[pid]!.resources = { gold: 200, iron: 200, powder: 10 };
    s = act(s, { type: "RefitShip", player: pid, shipId: v.focus!, refitId: "gun" });
    const after = refitView(s, pid, v.focus);
    expect(after.ships.map((x) => x.shipId)).not.toContain(v.focus);
    expect(after.ships).toHaveLength(1);
    const other = s.turnOrder.find((p) => p !== pid)!;
    expect(refitView(s, other, null).ships.every((x) => s.ships[x.shipId]!.owner === other)).toBe(true);
  });
});

describe("勲章・改装の行", () => {
  it("撃沈数・次まで・古参・改装と、常に上がる ATK / ARM", () => {
    const s = game();
    const ship = Object.values(s.ships)[0]!;
    let b = shipBadges(s, ship);
    expect(b).toMatchObject({ medal: null, kills: 0, toNext: 1, veteran: false, refit: null, atkBonus: 0, armBonus: 0 });
    ship.kills = 3;
    ship.refit = "gun";
    b = shipBadges(s, ship);
    expect(b.medal?.id).toBe("silver");
    expect(b.toNext).toBe(2); // 次は金(撃沈 5)
    expect(b.atkBonus).toBe(3); // 銅 +1、主砲換装 +2
    expect(b.armBonus).toBe(1);
    ship.kills = 9;
    ship.refit = "torpedo_tubes"; // 雷撃のときだけ(条件つき)は数えない
    expect(shipBadges(s, ship)).toMatchObject({ toNext: null, atkBonus: 1 });
    s.round = (ship.bornRound ?? 1) + 8;
    expect(shipBadges(s, ship).veteran).toBe(true);
  });
});
