import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, Ship } from "@kantai/core";
import { FogMemory, GHOST_TURNS } from "./fogMemory";

/** 記憶が読むところだけの、小さな盤面 */
function view(ships: Partial<Ship>[]): GameState {
  return { ships: Object.fromEntries(ships.map((s) => [s.id!, { classId: "destroyer", owner: 1, traitState: {}, ...s } as Ship])) } as unknown as GameState;
}
const turn = (player: number): GameEvent => ({ type: "TurnStarted", player, round: 1, turn: 1 });

describe("見失った敵艦の記憶(影)", () => {
  it("見えている間は影にならず、見えなくなったら最後に見た位置に残る", () => {
    const m = new FogMemory(0);
    m.observe(view([{ id: "e", pos: { x: 3, y: 4 } }, { id: "own", owner: 0, pos: { x: 1, y: 1 } }]), []);
    expect(m.ghosts(view([]))).toEqual([]);
    m.observe(view([{ id: "own", owner: 0, pos: { x: 1, y: 1 } }]), []);
    expect(m.ghosts(view([]))).toMatchObject([{ id: "e", pos: { x: 3, y: 4 }, owner: 1, age: 0 }]);
  });

  it("霧に消える移動は、見えていた最後のマスに残す", () => {
    const m = new FogMemory(0);
    m.observe(view([{ id: "e", pos: { x: 3, y: 4 } }]), []);
    m.observe(view([]), [{ type: "ShipMoved", shipId: "e", from: { x: 3, y: 4 }, path: [{ x: 3, y: 5 }, { x: 3, y: 6 }] }]);
    expect(m.ghosts(view([]))[0]!.pos).toEqual({ x: 3, y: 6 });
  });

  it(`見る人の手番が ${GHOST_TURNS} 回過ぎたら消える。また見えたら消える`, () => {
    const m = new FogMemory(0);
    m.observe(view([{ id: "e", pos: { x: 3, y: 4 } }]), []);
    m.observe(view([]), [turn(1)]); // 相手の手番で見失う
    for (let k = 1; k <= GHOST_TURNS; k++) {
      m.observe(view([]), [turn(0)]);
      expect(m.ghosts(view([]))).toHaveLength(1);
      expect(m.ghosts(view([]))[0]!.age).toBe(k);
      m.observe(view([]), [turn(1)]);
    }
    m.observe(view([]), [turn(0)]);
    expect(m.ghosts(view([]))).toEqual([]);

    const m2 = new FogMemory(0);
    m2.observe(view([{ id: "e", pos: { x: 3, y: 4 } }]), []);
    m2.observe(view([]), []);
    m2.observe(view([{ id: "e", pos: { x: 9, y: 9 } }]), []);
    expect(m2.ghosts(view([{ id: "e", pos: { x: 9, y: 9 } }]))).toEqual([]);
  });

  it("沈んだ艦・脱落した人の艦は影にしない。見えている艦と同じマスの影は出さない", () => {
    const m = new FogMemory(0);
    m.observe(view([{ id: "a", pos: { x: 1, y: 1 } }, { id: "b", owner: 2, pos: { x: 2, y: 2 } }, { id: "c", pos: { x: 5, y: 5 } }]), []);
    m.observe(view([]), [{ type: "ShipSunk", shipId: "a", by: 0 }, { type: "PlayerEliminated", player: 2, by: 0 }]);
    expect(m.ghosts(view([])).map((g) => g.id)).toEqual(["c"]);
    expect(m.ghosts(view([{ id: "x", pos: { x: 5, y: 5 } }]))).toEqual([]);
  });
});
