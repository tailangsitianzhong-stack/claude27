import { describe, expect, it } from "vitest";
import { applyAction, createGame, distance, queries } from "@kantai/core";
import type { Action, GameState } from "@kantai/core";
import { auraTiles, commanderSummary, commanderView } from "./commander";

const game = (n = 2): GameState => createGame({ seed: 3, players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
const act = (s: GameState, a: Action): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
};

describe("指揮官タブの部品", () => {
  it("未選択なら候補 3 人。選ぶと候補は消え、母港に隣接した艦が乗せる候補に並ぶ", () => {
    let s = game();
    const pid = queries.currentPlayerId(s);
    const v = commanderView(s, pid);
    expect(v.chosen).toBeNull();
    expect(v.offers).toHaveLength(3);
    expect(commanderSummary(s, pid)).toContain("未選択");
    s = act(s, { type: "ChooseCommander", player: pid, defId: v.offers[0]!.defId });
    const c = commanderView(s, pid).chosen!;
    expect(commanderView(s, pid).offers).toHaveLength(0);
    expect(c.flagship).toBeNull();
    expect(c.assignable).toHaveLength(2); // 初期艦 2 隻は母港に隣接している
    expect(c.assignable.every((a) => a.reason === null)).toBe(true);
    expect(c.skill.problem).not.toBeNull(); // 艦に乗せるまで(旗艦が要るスキルは)使えない、または別の理由
    expect(auraTiles(s, pid)).toEqual([]);
  });

  it("乗せると旗艦の名前とオーラのマスが出る(旗艦を中心に距離 2 以内)", () => {
    let s = game();
    const pid = queries.currentPlayerId(s);
    s.players[pid]!.commanderOffers = ["defense"];
    s = act(s, { type: "ChooseCommander", player: pid, defId: "defense" });
    const ship = queries.shipsOf(s, pid)[0]!;
    s = act(s, { type: "AssignCommander", player: pid, shipId: ship.id });
    const c = commanderView(s, pid).chosen!;
    expect(c.flagship).not.toBeNull();
    expect(c.assignable.find((a) => a.current)?.shipId).toBe(ship.id);
    const tiles = auraTiles(s, pid);
    expect(tiles.length).toBeGreaterThan(10);
    expect(tiles.every((t) => distance(s.map, t, s.ships[ship.id]!.pos) <= 2)).toBe(true);
    expect(commanderSummary(s, pid)).toContain("守りの名将");
  });

  it("六角の三角盤でも、オーラのマスは盤の内側だけ・六角距離 2 以内(19 マスまで)", () => {
    let s = game(3);
    expect(s.map.grid).toBe("hex");
    const pid = queries.currentPlayerId(s);
    s.players[pid]!.commanderOffers = ["assault"];
    s = act(s, { type: "ChooseCommander", player: pid, defId: "assault" });
    const ship = queries.shipsOf(s, pid)[0]!;
    s = act(s, { type: "AssignCommander", player: pid, shipId: ship.id });
    const tiles = auraTiles(s, pid);
    expect(tiles.length).toBeLessThanOrEqual(19);
    expect(tiles.every((t) => t.x >= 0 && t.y >= 0 && t.x + t.y < s.map.size)).toBe(true);
  });

  it("強奪は対象の鉱山が一覧に出る", () => {
    let s = game();
    const pid = queries.currentPlayerId(s);
    s.players[pid]!.commanderOffers = ["pirate"];
    s = act(s, { type: "ChooseCommander", player: pid, defId: "pirate" });
    const ship = queries.shipsOf(s, pid)[0]!;
    s = act(s, { type: "AssignCommander", player: pid, shipId: ship.id });
    const mine = Object.values(s.mines).find((m) => m.owner !== pid)!;
    mine.pos = { ...s.ships[ship.id]!.pos };
    mine.owner = null;
    const sk = commanderView(s, pid).chosen!.skill;
    expect(sk.needsMine).toBe(true);
    expect(sk.problem).toBeNull();
    expect(sk.mines.map((m) => m.id)).toContain(mine.id);
  });
});
