import { describe, expect, it } from "vitest";
import { applyAction, createGame, queries } from "@kantai/core";
import type { GameState } from "@kantai/core";
import { activeSummary, cardTargetTiles, handOf, playAction } from "./cards";

const game = (): GameState => {
  const s = createGame({ seed: 3, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;
  return s;
};
function give(s: GameState, pid: number, defId: string): string {
  const id = `t_${defId}`;
  s.cards[id] = { id, defId };
  s.players[pid]!.hand = [id];
  s.players[pid]!.resources = { gold: 300, iron: 50, powder: 50 };
  return id;
}

describe("カード UI の部品", () => {
  it("対象を取らない札は target 無しで出せる。フィールドを出すと要約に出る", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const id = give(s, pid, "fog");
    const a = playAction(s, pid, id, null)!;
    expect(a).toEqual({ type: "PlayCard", player: pid, cardId: id });
    const r = applyAction(s, a);
    expect(r.ok).toBe(true);
    if (r.ok) expect(activeSummary(r.state).field).toContain("霧");
  });

  it("自艦を対象にする札: 艦のいるマスだけが対象。傷のない艦には出せない", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const id = give(s, pid, "emergency_repair");
    expect(handOf(s, pid)[0]!.reason).toBeTruthy(); // 全艦が満タン
    const ship = queries.shipsOf(s, pid)[0]!;
    ship.hp -= 10;
    expect(handOf(s, pid)[0]!.reason).toBeNull();
    const tiles = cardTargetTiles(s, pid, id);
    expect([...tiles.keys()]).toEqual([`${ship.pos.x},${ship.pos.y}`]);
    expect(playAction(s, pid, id, ship.pos)).toMatchObject({ target: { shipId: ship.id } });
    expect(playAction(s, pid, id, { x: 0, y: 0 })).toBeNull();
    expect(playAction(s, pid, id, null)).toBeNull();
  });

  it("機雷: 自艦から距離 3 以内の海だけが対象", () => {
    const s = game();
    const pid = queries.currentPlayerId(s);
    const id = give(s, pid, "mine_laying");
    const tiles = cardTargetTiles(s, pid, id);
    expect(tiles.size).toBeGreaterThan(5);
    for (const t of tiles.values()) {
      expect("tile" in t).toBe(true);
      expect(applyAction(s, { type: "PlayCard", player: pid, cardId: id, target: t }).ok).toBe(true);
    }
  });
});
