import { describe, expect, it } from "vitest";
import { type GameState, applyAction, createGame, eventsFor, queries, viewFor } from "@kantai/core";
import { STOP_INDEX, STRIP_LENGTH, chestRevealFor } from "./chestReveal";

const cfg = (seed: number) => ({ seed, players: [0, 1].map((i) => ({ name: `P${i}`, kind: "human" as const })) });

/** 手番の人の艦を宝箱の隣へ置いて開ける。出た種類ごとに最初の例を集める */
function samples(tier: 1 | 2 | 3) {
  const found: Partial<Record<string, { before: GameState; after: GameState; events: ReturnType<typeof Array<never>>; player: number }>> = {};
  for (let seed = 1; seed <= 400 && Object.keys(found).length < 3; seed++) {
    const s = createGame(cfg(seed)).state;
    const chest = Object.values(s.chests).find((c) => c.tier === tier && !c.opened);
    if (!chest) continue;
    const me = queries.currentPlayerId(s);
    const ship = queries.shipsOf(s, me)[0]!;
    const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: chest.pos.x + dx!, y: chest.pos.y + dy! })).find((c) => queries.isFreeTile(s, c));
    if (!side) continue;
    ship.pos = side;
    const r = applyAction(s, { type: "Explore", player: me, shipId: ship.id, chestId: chest.id });
    if (!r.ok) continue;
    const o = r.events.find((e) => e.type === "ChestOpened");
    const kind = o?.type === "ChestOpened" ? o.result : undefined;
    if (kind && !found[kind]) found[kind] = { before: s, after: r.state, events: r.events as never, player: me };
  }
  return found;
}

describe("宝箱の中身の取り出し(chestRevealFor)", () => {
  const t2 = samples(2);

  it("資源・カード・設計図のそれぞれで、本当の結果が止まる位置に入る", () => {
    for (const kind of ["resources", "card", "blueprint"]) {
      const s = t2[kind];
      expect(s, kind).toBeDefined();
      const v = chestRevealFor(s!.events as never, viewFor(s!.before, s!.player), viewFor(s!.after, s!.player), s!.player);
      expect(v, kind).not.toBeNull();
      expect(v!.strip).toHaveLength(STRIP_LENGTH);
      expect(v!.stopIndex).toBe(STOP_INDEX);
      expect(v!.strip[v!.stopIndex]).toEqual(v!.item);
      expect(v!.item.kind).toBe({ resources: "resource", card: "card", blueprint: "blueprint" }[kind]);
    }
  });

  it("資源は増えた量、設計図は入手した艦、カードは手札に増えた札", () => {
    const r = t2.resources!;
    const a = chestRevealFor(r.events as never, r.before, r.after, r.player)!;
    expect(a.item.kind === "resource" && a.item.amount).toBeGreaterThan(0);
    const c = t2.card!;
    const b = chestRevealFor(c.events as never, viewFor(c.before, c.player), viewFor(c.after, c.player), c.player)!;
    const hand = c.after.players[c.player]!.hand;
    const newId = hand.find((id) => !c.before.players[c.player]!.hand.includes(id))!;
    expect(b.item).toEqual({ kind: "card", defId: c.after.cards[newId]!.defId });
  });

  it("同じ入力なら同じ並び(再描画で変わらない)", () => {
    const r = t2.resources!;
    const a = chestRevealFor(r.events as never, r.before, r.after, r.player)!;
    const b = chestRevealFor(r.events as never, r.before, r.after, r.player)!;
    expect(b.strip).toEqual(a.strip);
  });

  it("開けた本人以外・観戦には出さない。ほかの人に配るイベントは種類・資源・カードを伏せる(設計図の入手は見せる)", () => {
    for (const kind of ["resources", "card", "blueprint"]) {
      const s = t2[kind]!;
      const other = 1 - s.player;
      expect(chestRevealFor(s.events as never, s.before, s.after, other)).toBeNull();
      expect(chestRevealFor(s.events as never, s.before, s.after, null)).toBeNull();
      const seen = eventsFor(s.before, s.after, s.events as never, other);
      const o = seen.find((e) => e.type === "ChestOpened");
      expect(o && "result" in o).toBe(false);
      expect(seen.some((e) => e.type === "ResourcesChanged" && e.reason === "chest")).toBe(false);
      expect(seen.some((e) => e.type === "CardDrawn")).toBe(false);
      expect(seen.some((e) => e.type === "BlueprintAcquired")).toBe(kind === "blueprint");
      // 本人には全部見える
      const mine = eventsFor(s.before, s.after, s.events as never, s.player);
      const mo = mine.find((e) => e.type === "ChestOpened");
      expect(mo && "result" in mo).toBe(true);
    }
  });
});
