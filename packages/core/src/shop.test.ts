import { describe, expect, it } from "vitest";
import { NAMED_SHIP_IDS, SHIP_CLASSES, applyAction, createGame, listBuildOptions, marketLimits, queries } from "./index";
import type { GameState } from "./index";

const game = (seed = 1): GameState =>
  createGame({ seed, players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })) }).state;

describe("listBuildOptions", () => {
  it("設計図が無ければ汎用艦 4 種だけ。入手した名艦が加わる", () => {
    const s = game();
    const p = queries.currentPlayerId(s);
    expect(listBuildOptions(s, p).map((o) => o.classId)).toEqual(["patrol", "destroyer", "cruiser", "old_battleship"]);
    queries.getPlayer(s, p).blueprints.push("yamato", "mikasa");
    const ids = listBuildOptions(s, p).map((o) => o.classId);
    expect(ids).toHaveLength(6);
    expect(ids).toContain("yamato");
  });

  it("canBuild は実際の Build の成否と常に一致する(全艦種・いろいろな状態)", () => {
    for (const seed of [1, 2, 3]) {
      for (const setup of ["初期", "金鉄が豊富", "ドック満杯", "艦隊上限", "名艦が就役中"]) {
        const s = game(seed);
        const p = queries.currentPlayerId(s);
        const pl = queries.getPlayer(s, p);
        pl.blueprints.push(...NAMED_SHIP_IDS);
        if (setup === "金鉄が豊富") pl.resources = { gold: 999, iron: 999, powder: 0 };
        if (setup === "ドック満杯") {
          pl.resources = { gold: 999, iron: 999, powder: 0 };
          pl.dock.queue.push({ classId: "patrol", remaining: 1, paid: { iron: 0, gold: 0 } });
        }
        if (setup === "艦隊上限") {
          pl.resources = { gold: 999, iron: 999, powder: 0 };
          while (queries.fleetCount(s, p) < 6) {
            const id = `x${Object.keys(s.ships).length}`;
            s.ships[id] = { ...Object.values(queries.shipsOf(s, p))[0]!, id };
          }
        }
        if (setup === "名艦が就役中") {
          pl.resources = { gold: 999, iron: 999, powder: 0 };
          const base = queries.shipsOf(s, p)[0]!;
          s.ships.yy = { ...base, id: "yy", classId: "yamato" };
          // 艦隊上限に触れないよう元の艦を 1 隻減らす
          delete s.ships[base.id];
        }
        for (const o of listBuildOptions(s, p)) {
          const r = applyAction(s, { type: "Build", player: p, classId: o.classId });
          expect(r.ok, `${setup} ${o.classId} ${o.reason}`).toBe(o.canBuild);
          expect(o.canBuild).toBe(o.reason === null);
        }
      }
    }
  });

  it("費用は割引後の値(ドレッドノート就役中は汎用艦 −20%)", () => {
    const s = game();
    const p = queries.currentPlayerId(s);
    const base = listBuildOptions(s, p).find((o) => o.classId === "cruiser")!.cost;
    expect(base).toEqual(SHIP_CLASSES.cruiser!.cost);
    const ship = queries.shipsOf(s, p)[0]!;
    s.ships[ship.id] = { ...ship, classId: "dreadnought" };
    const disc = listBuildOptions(s, p).find((o) => o.classId === "cruiser")!.cost;
    expect(disc.gold).toBeLessThan(base.gold);
  });
});

describe("marketLimits", () => {
  it("所持金から買える最大数・売れる最大数", () => {
    const s = game();
    const p = queries.currentPlayerId(s);
    const r = queries.getPlayer(s, p).resources;
    const l = marketLimits(s, p);
    expect(l.ironBuy).toBe(Math.floor(r.gold / 3));
    expect(l.powderBuy).toBe(Math.floor(r.gold / 2));
    expect(l.ironSell).toBe(r.iron);
  });
});

describe("史実データ", () => {
  const named = Object.values(SHIP_CLASSES).filter((d) => d.rarity !== "G");
  it("名艦 12 隻すべてに諸元があり、汎用艦には無い", () => {
    expect(named).toHaveLength(12);
    for (const d of named) {
      expect(d.history, d.id).toBeDefined();
      expect(d.flavor, d.id).toBeTruthy();
    }
    expect(Object.values(SHIP_CLASSES).filter((d) => d.rarity === "G").every((d) => !d.history)).toBe(true);
  });
  it("値が史実として妥当(年代・口径・速力の範囲、フレーバーの年と一致)", () => {
    for (const d of named) {
      const h = d.history!;
      expect(h.year).toBeGreaterThanOrEqual(1902);
      expect(h.year).toBeLessThanOrEqual(1946);
      expect(h.guns.calibreCm).toBeGreaterThanOrEqual(30.5);
      expect(h.guns.calibreCm).toBeLessThanOrEqual(46);
      expect(h.speedKn).toBeGreaterThanOrEqual(18);
      expect(h.speedKn).toBeLessThanOrEqual(34);
      expect(d.flavor!.startsWith(String(h.year)), `${d.id} のフレーバーの年`).toBe(true);
      expect(d.flavor!.includes(`${h.guns.calibreCm}cm`), `${d.id} のフレーバーの口径`).toBe(true);
    }
  });
  it("大和型が最大の砲・排水量、アイオワ級が最速", () => {
    const by = (id: string) => SHIP_CLASSES[id]!.history!;
    for (const d of named) {
      expect(by("yamato").guns.calibreCm).toBeGreaterThanOrEqual(d.history!.guns.calibreCm);
      expect(by("yamato").displacement).toBeGreaterThanOrEqual(d.history!.displacement);
      expect(by("iowa").speedKn).toBeGreaterThanOrEqual(d.history!.speedKn);
    }
  });
});
