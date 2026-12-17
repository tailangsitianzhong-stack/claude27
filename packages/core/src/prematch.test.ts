import { describe, expect, it } from "vitest";
import { COMMANDER_DEFS, ConfigError, RULES, Recorder, createGame, prematchOffers, randomOffer, replay } from "./index";
import type { GameConfig } from "./types";

const cfg = (commanders: (string | undefined)[] = [], seed = 42): GameConfig => ({
  seed,
  players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const, ...(commanders[i] ? { commander: commanders[i] } : {}) })),
});

describe("試合前の指揮官(M11)", () => {
  it("候補は seed と人数で決まり、席ごとに重複なしの 3 人", () => {
    const a = prematchOffers(42, 4);
    expect(a).toEqual(prematchOffers(42, 4));
    expect(a).toHaveLength(4);
    for (const o of a) {
      expect(o).toHaveLength(RULES.commander.offers);
      expect(new Set(o).size).toBe(o.length);
      for (const id of o) expect(COMMANDER_DEFS.some((d) => d.id === id)).toBe(true);
    }
    expect(prematchOffers(43, 4)).not.toEqual(a);
  });
  it("選んだ指揮官を持って始まる。候補は空、盤面・山札・手番順は選ばない場合と同じ", () => {
    const offers = prematchOffers(42, 4);
    const picks = offers.map((o) => o[1]!);
    const a = createGame(cfg(picks));
    const b = createGame(cfg());
    for (const p of a.state.players) {
      expect(p.commander?.defId).toBe(picks[p.id]);
      expect(p.commanderOffers).toEqual([]);
    }
    expect(a.events.filter((e) => e.type === "CommanderChosen")).toHaveLength(4);
    expect(a.state.map).toEqual(b.state.map);
    expect(a.state.deck).toEqual(b.state.deck);
    expect(a.state.turnOrder).toEqual(b.state.turnOrder);
    expect(a.state.chests).toEqual(b.state.chests);
  });
  it("一部の席だけ選んだ場合、ほかの席は試合中に選ぶ(従来どおり)", () => {
    const offers = prematchOffers(42, 4);
    const s = createGame(cfg([offers[0]![0]])).state;
    expect(s.players[0]!.commander).not.toBeNull();
    expect(s.players[1]!.commander).toBeNull();
    expect(s.players[1]!.commanderOffers).toHaveLength(RULES.commander.offers);
  });
  it("候補にない指揮官は ConfigError", () => {
    const offers = prematchOffers(42, 4);
    const bad = COMMANDER_DEFS.map((d) => d.id).find((id) => !offers[0]!.includes(id))!;
    expect(() => createGame(cfg([bad]))).toThrow(ConfigError);
  });
  it("記録から再生できる(選んだ指揮官は config に残る)", () => {
    const offers = prematchOffers(7, 4);
    const config = cfg(offers.map((o) => o[2]!), 7);
    const rec = new Recorder(config);
    expect(replay(JSON.parse(JSON.stringify(rec.record))).state).toEqual(createGame(config).state);
  });
  it("時間切れの自動選択は候補から", () => {
    const o = ["a", "b", "c"];
    expect(randomOffer(o, () => 0)).toBe("a");
    expect(randomOffer(o, () => 0.999)).toBe("c");
  });
});
