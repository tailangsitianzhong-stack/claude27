import { describe, expect, it } from "vitest";
import {
  MAP_SIZE,
  type Action,
  type GameConfig,
  type GameState,
  type Mine,
  HIDDEN,
  NAMED_SHIP_IDS,
  RULES,
  Recorder,
  ReplayError,
  SHIP_CLASSES,
  applyAction,
  createGame,
  idx,
  manhattan,
  distance,
  queries,
  replay,
  rotate90,
  toQuadrant,
  viewFor,
  eventsFor,
} from "./index";
import { nextU32, pickWeighted, seedRng, shuffle } from "./rng";
import { neighborsOf } from "./geometry";
import { reachableTiles } from "./movement";
import { getLegalActions } from "./legal";
const ok = (r: ReturnType<typeof applyAction>): GameState => {
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
};

const cfg = (n = 4, seed = 42, extra: Partial<GameConfig> = {}): GameConfig => ({
  players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })),
  seed,
  ...extra,
});

/** 成功を前提にアクションを適用する */
function act(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type} failed: ${r.error.code} ${r.error.message}`);
  return r.state;
}
const cur = (s: GameState) => queries.currentPlayerId(s);
const endTurn = (s: GameState) => act(s, { type: "EndTurn", player: cur(s) });
/** 現在のプレイヤーに次の手番が来るまで回す */
function fullRound(s: GameState): GameState {
  for (let i = 0; i < s.turnOrder.length; i++) s = endTurn(s);
  return s;
}

describe("rng", () => {
  it("同じ seed から同じ列", () => {
    const a = { rng: seedRng(7) }, b = { rng: seedRng(7) };
    expect([nextU32(a), nextU32(a)]).toEqual([nextU32(b), nextU32(b)]);
  });
  it("shuffle は並べ替えのみ", () => {
    const h = { rng: seedRng(1) };
    expect(shuffle(h, [1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
  });
  it("pickWeighted は重み 0 を選ばない", () => {
    const h = { rng: seedRng(3) };
    for (let i = 0; i < 200; i++) {
      expect(pickWeighted(h, [{ item: "a", weight: 0 }, { item: "b", weight: 1 }])).toBe("b");
    }
  });
});

describe("geometry", () => {
  it("90° 回転 4 回で元に戻る", () => {
    let c = { x: 3, y: 7 };
    for (let i = 0; i < 4; i++) c = rotate90(c);
    expect(c).toEqual({ x: 3, y: 7 });
  });
  it("母港は四隅に回転配置", () => {
    expect([0, 1, 2, 3].map((q) => toQuadrant({ x: 2, y: 2 }, q as 0 | 1 | 2 | 3))).toEqual([
      { x: 2, y: 2 }, { x: MAP_SIZE - 3, y: 2 }, { x: MAP_SIZE - 3, y: MAP_SIZE - 3 }, { x: 2, y: MAP_SIZE - 3 },
    ]);
  });
});

describe("data", () => {
  it("艦船データは design.md の 16 艦(名艦 12)+ 国の汎用艦 10 か国 × 4 枠", () => {
    expect(Object.keys(SHIP_CLASSES)).toHaveLength(56);
    expect(NAMED_SHIP_IDS).toHaveLength(12);
    expect(SHIP_CLASSES.yamato).toMatchObject({ hp: 80, atk: 28, arm: 7, rng: 6, mov: 4, powder: 6 });
  });
});

describe("createGame", () => {
  it("同じ config なら同じ state(決定論)", () => {
    expect(createGame(cfg()).state).toEqual(createGame(cfg()).state);
  });
  it("seed が違えば手番順などが変わりうる", () => {
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => createGame(cfg(4, s)).state.turnOrder.join()));
    expect(orders.size).toBeGreaterThan(1);
  });
  it("JSON 往復で壊れない", () => {
    const s = createGame(cfg()).state;
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
  it("人数外は例外", () => {
    expect(() => createGame(cfg(1))).toThrow();
    expect(() => createGame(cfg(5))).toThrow();
  });
  it.each([2, 3, 4])("%i 人: 初期艦 2 隻・初期鉱山・先手補正", (n) => {
    const s = createGame(cfg(n)).state;
    expect(s.players).toHaveLength(n);
    for (const p of s.players) {
      const ships = queries.shipsOf(s, p.id);
      expect(ships.map((x) => x.classId).sort()).toEqual(["destroyer", "patrol"]);
      for (const sh of ships) expect(distance(s.map, sh.pos, p.hq.pos)).toBeLessThanOrEqual(2);
      const owned = Object.values(s.mines).filter((m) => m.owner === p.id);
      expect(owned.map((m) => m.kind).sort()).toEqual(["gold", "iron"]);
      expect(s.map.terrain[idx(s.map, p.hq.pos)]).toBe("hq");
    }
    // 中立鉱山 = 全鉱山 − 各プレイヤーの初期 2(使わない象限の初期鉱山も中立になる)
    // 正方形は 4 象限 × 11、3 人戦の六角の三角盤は 3 席 × 11
    expect(s.map.grid ?? "square").toBe(n === 3 ? "hex" : "square");
    expect(Object.values(s.mines).filter((m) => m.owner === null)).toHaveLength((n === 3 ? 33 : 44) - 2 * n);
    // 手番順 k 番目には金ボーナス(1 番手は開始フェーズの収入も入っている)
    s.turnOrder.forEach((pid, k) => {
      const expectedGold = RULES.startResources.gold + RULES.turnOrderGoldBonus[k]! + (k === 0 ? 5 + 7 : 0); // 先手は開始時に収入(母港 5 + 金鉱山 7)
      expect(queries.getPlayer(s, pid).resources.gold).toBe(expectedGold);
    });
  });
});

describe("手番の進行", () => {
  it("手番以外のアクションは拒否され、元の state は不変", () => {
    const s = createGame(cfg()).state;
    const before = structuredClone(s);
    const other = s.turnOrder[1]!;
    const r = applyAction(s, { type: "EndTurn", player: other });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("NOT_YOUR_TURN");
    expect(s).toEqual(before);
  });
  it("一巡でラウンドが進み、開始フェーズで収入が入る", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const gold = queries.getPlayer(s, p).resources.gold;
    const iron = queries.getPlayer(s, p).resources.iron;
    s = fullRound(s);
    expect(s.round).toBe(2);
    expect(cur(s)).toBe(p);
    expect(queries.getPlayer(s, p).resources.gold).toBe(gold + 12); // 母港 5 + 金鉱山 Lv1 7
    expect(queries.getPlayer(s, p).resources.iron).toBe(iron + 3);
  });
  it("ラウンド上限で判定勝利して終了、以後のアクションは GAME_OVER", () => {
    let s = createGame(cfg(2, 1, { roundLimit: 2 })).state;
    s = fullRound(fullRound(s));
    expect(s.status).toBe("finished");
    expect(s.winner).not.toBeNull();
    const r = applyAction(s, { type: "EndTurn", player: cur(s) });
    expect(r.ok === false && r.error.code).toBe("GAME_OVER");
  });
  it("タイムアウトは連続回数を数え、手動終了でリセット", () => {
    let s = createGame(cfg(2)).state;
    const p = cur(s);
    s = act(s, { type: "EndTurn", player: p, reason: "timeout" });
    s = endTurn(s);
    expect(queries.getPlayer(s, p).consecutiveTimeouts).toBe(1);
    s = act(s, { type: "EndTurn", player: p, reason: "manual" });
    expect(queries.getPlayer(s, p).consecutiveTimeouts).toBe(0);
  });
});

describe("経済", () => {
  it("購入と売却", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const r0 = { ...queries.getPlayer(s, p).resources };
    s = act(s, { type: "Buy", player: p, item: "iron", qty: 5 });
    s = act(s, { type: "Buy", player: p, item: "powder", qty: 10 });
    s = act(s, { type: "Sell", player: p, qty: 2 });
    expect(queries.getPlayer(s, p).resources).toEqual({
      gold: r0.gold - 15 - 20 + 2,
      iron: r0.iron + 5 - 2,
      powder: r0.powder + 10,
    });
  });
  it("資源不足・不正な数量は拒否", () => {
    const s = createGame(cfg()).state;
    const p = cur(s);
    const r1 = applyAction(s, { type: "Buy", player: p, item: "powder", qty: 1000 });
    expect(r1.ok === false && r1.error.code).toBe("INSUFFICIENT_RESOURCES");
    const r2 = applyAction(s, { type: "Buy", player: p, item: "iron", qty: 1.5 });
    expect(r2.ok === false && r2.error.code).toBe("INVALID_ACTION");
  });
  it("鉱山強化で収入が増える", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const gold = Object.values(s.mines).find((m) => m.owner === p && m.kind === "gold")!;
    s = act(s, { type: "UpgradeMine", player: p, mineId: gold.id });
    expect(s.mines[gold.id]!.level).toBe(2);
    const g = queries.getPlayer(s, p).resources.gold;
    s = fullRound(s);
    expect(queries.getPlayer(s, p).resources.gold).toBe(g + 5 + 11); // 母港 5 + 金鉱山 Lv2 11
  });
});

describe("建造", () => {
  it("建造ターン経過後、母港の近くに出撃する", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    s = act(s, { type: "Build", player: p, classId: "cruiser" }); // 2 ターン
    expect(queries.getPlayer(s, p).dock.queue).toHaveLength(1);
    s = fullRound(s);
    expect(queries.shipsOf(s, p)).toHaveLength(2);
    s = fullRound(s);
    const ships = queries.shipsOf(s, p);
    expect(ships.map((x) => x.classId)).toContain("cruiser");
    const cruiser = ships.find((x) => x.classId === "cruiser")!;
    expect(cruiser.hp).toBe(SHIP_CLASSES.cruiser!.hp);
    expect(queries.getPlayer(s, p).dock.queue).toHaveLength(0);
  });
  it("ドック 1 枠・設計図なしの名艦・艦隊上限", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const named = applyAction(s, { type: "Build", player: p, classId: "yamato" });
    expect(named.ok === false && named.error.code).toBe("INVALID_ACTION");
    s = act(s, { type: "Build", player: p, classId: "patrol" });
    const second = applyAction(s, { type: "Build", player: p, classId: "patrol" });
    expect(second.ok === false && second.error.code).toBe("LIMIT_REACHED");
  });
  it("設計図があれば名艦を建造でき、同時に 1 隻まで", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const pl = queries.getPlayer(s, p);
    pl.blueprints.push("mikasa");
    pl.dock.slots = 2;
    pl.resources.iron = 200;
    s = act(s, { type: "Build", player: p, classId: "mikasa" });
    const dup = applyAction(s, { type: "Build", player: p, classId: "mikasa" });
    expect(dup.ok === false && dup.error.code).toBe("LIMIT_REACHED");
  });
  it("取り消しは 50% 返金", () => {
    let s = createGame(cfg()).state;
    const p = cur(s);
    const r0 = { ...queries.getPlayer(s, p).resources };
    s = act(s, { type: "Build", player: p, classId: "cruiser" });
    s = act(s, { type: "CancelBuild", player: p, index: 0 });
    expect(queries.getPlayer(s, p).resources.gold).toBe(r0.gold - 25 + 12);
    expect(queries.getPlayer(s, p).resources.iron).toBe(r0.iron - 18 + 9);
  });
});

describe("占領(隣のマスから。docs/m7b-mine-capture.md)", () => {
  /** 手番の人の艦を、鉱山の隣の空きマスに置く(移動を使わず直接) */
  const besideMine = (s: GameState, pick: (m: Mine) => boolean) => {
    const p = cur(s);
    const mine = Object.values(s.mines).find((m) => pick(m) && neighborsOf(s.map, m.pos, 0).some((c) => queries.isFreeTile(s, c)))!;
    const ship = queries.shipsOf(s, p)[0]!;
    ship.pos = neighborsOf(s.map, mine.pos, 0).find((c) => queries.isFreeTile(s, c))!;
    return { p, mine, ship };
  };

  it("隣の艦が占領を始め、次の自分の開始フェーズで確定する。艦は行動済みになる", () => {
    let s = createGame(cfg(2)).state;
    const { p, mine, ship } = besideMine(s, (m) => m.owner !== null && m.owner !== cur(s));
    const r = applyAction(s, { type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = r.state;
    expect(r.events).toContainEqual({ type: "CaptureStarted", mineId: mine.id, player: p, shipId: ship.id });
    expect(s.mines[mine.id]!.capture).toEqual({ by: p, shipId: ship.id });
    expect(s.ships[ship.id]!.acted).toBe(true);
    s = endTurn(s);
    expect(s.mines[mine.id]!.owner).not.toBe(p); // 相手の手番ではまだ
    s = endTurn(s);
    expect(s.mines[mine.id]!.owner).toBe(p);
    expect(s.mines[mine.id]!.capture).toBeNull();
  });

  it("確定前に艦が隣を離れた・沈んだら、占領は取り消し", () => {
    for (const away of ["moved", "sunk"] as const) {
      let s = createGame(cfg(2)).state;
      const { p, mine, ship } = besideMine(s, (m) => m.owner !== cur(s));
      s = ok(applyAction(s, { type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id }));
      s = endTurn(s);
      if (away === "moved") s.ships[ship.id]!.pos = { x: 10, y: 10 };
      else delete s.ships[ship.id];
      s = endTurn(s);
      expect(s.mines[mine.id]!.owner, away).not.toBe(p);
      expect(s.mines[mine.id]!.capture, away).toBeNull();
    }
  });

  it("断る: 隣接していない・自分の鉱山・占領中・行動済み・他人の艦", () => {
    const s = createGame(cfg(2)).state;
    const { p, mine, ship } = besideMine(s, (m) => m.owner !== cur(s));
    const err = (st: GameState, a: Partial<{ shipId: string; mineId: string }> = {}) => {
      const r = applyAction(st, { type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id, ...a });
      return r.ok ? null : r.error.message;
    };
    expect(err(s)).toBeNull();
    const far = structuredClone(s);
    far.ships[ship.id]!.pos = { x: 10, y: 10 };
    expect(err(far)).toMatch("隣接");
    const own = structuredClone(s);
    own.mines[mine.id]!.owner = p;
    expect(err(own)).toMatch("自分の鉱山");
    const busy = structuredClone(s);
    busy.mines[mine.id]!.capture = { by: 1 - p, shipId: "x" };
    expect(err(busy)).toMatch("占領中");
    const acted = structuredClone(s);
    acted.ships[ship.id]!.acted = true;
    expect(err(acted)).toMatch("行動");
    const enemyShip = Object.values(s.ships).find((x) => x.owner !== p)!;
    expect(err(s, { shipId: enemyShip.id })).toMatch("自分の艦");
  });

  it("鉱山のマスには入れない: 到達範囲に出ず、通る経路も断る。出撃もしない", () => {
    for (const n of [2, 3, 4]) {
      const s = createGame(cfg(n)).state;
      const mines = new Set(Object.values(s.mines).map((m) => `${m.pos.x},${m.pos.y}`));
      for (const m of Object.values(s.mines)) expect(queries.isNavigable(s, m.pos)).toBe(false);
      for (const ship of Object.values(s.ships)) {
        expect(mines.has(`${ship.pos.x},${ship.pos.y}`)).toBe(false);
        for (const r of reachableTiles(s, ship.id)) for (const c of r.path) expect(mines.has(`${c.x},${c.y}`)).toBe(false);
      }
      // 鉱山を通る経路は断る
      const p = cur(s);
      const { mine, ship } = besideMine(s, () => true);
      const r = applyAction(s, { type: "MoveShip", player: p, shipId: ship.id, path: [{ ...mine.pos }] });
      expect(r.ok, `n=${n}`).toBe(false);
    }
  });

  it("六角(3 人戦): 6 方向の隣から占領できる", () => {
    let s = createGame(cfg(3)).state;
    expect(s.map.grid).toBe("hex");
    const p = cur(s);
    const mine = Object.values(s.mines).find((m) => m.owner !== p)!;
    // 斜め(六角の隣で、四角では隣でない)のマスを選ぶ
    const diag = [{ x: 1, y: -1 }, { x: -1, y: 1 }].map((d) => ({ x: mine.pos.x + d.x, y: mine.pos.y + d.y })).find((c) => queries.isFreeTile(s, c));
    if (!diag) return; // この盤では両方ふさがっている(別の試験で 4 方向を見ている)
    const ship = queries.shipsOf(s, p)[0]!;
    ship.pos = diag;
    s = ok(applyAction(s, { type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id }));
    expect(s.mines[mine.id]!.capture?.by).toBe(p);
  });

  it("合法手に占領が出て、そのどれも受理される", () => {
    const s = createGame(cfg(2)).state;
    const { p, mine, ship } = besideMine(s, (m) => m.owner !== cur(s));
    const caps = getLegalActions(s, p).filter((a) => a.type === "CaptureMine");
    expect(caps).toContainEqual({ type: "CaptureMine", player: p, shipId: ship.id, mineId: mine.id });
    for (const a of caps) expect(applyAction(s, a).ok).toBe(true);
  });

  it("手番を終えても、鉱山のそばにいるだけでは占領にならない(行動が要る)", () => {
    let s = createGame(cfg(2)).state;
    const { mine } = besideMine(s, (m) => m.owner !== cur(s));
    s = endTurn(s);
    expect(s.mines[mine.id]!.capture).toBeNull();
  });
});

describe("リプレイと隠し情報", () => {
  it("記録を再生すると同じ state になる", () => {
    const rec = new Recorder(cfg(3, 99));
    const p = () => queries.currentPlayerId(rec.state);
    rec.apply({ type: "Buy", player: p(), item: "powder", qty: 3 });
    rec.apply({ type: "Build", player: p(), classId: "destroyer" });
    rec.apply({ type: "Build", player: p(), classId: "destroyer" }); // 失敗 → 記録されない
    for (let i = 0; i < 7; i++) rec.apply({ type: "EndTurn", player: p() });
    expect(rec.record.actions).toHaveLength(9);
    const json = JSON.parse(JSON.stringify(rec.record));
    expect(replay(json).state).toEqual(rec.state);
  });
  it("バージョン違いの記録は再生しない", () => {
    expect(() => replay({ rulesVersion: -1, config: cfg(), actions: [] })).toThrow(ReplayError);
  });
  it("viewFor は乱数状態・seed・他人の手札を伏せる", () => {
    const s = createGame(cfg()).state;
    s.cards = { k1: { id: "k1", defId: "x" }, k2: { id: "k2", defId: "y" } };
    s.players[0]!.hand = ["k1"];
    s.players[1]!.hand = ["k2"];
    s.traps = { t1: { id: "t1", owner: 1, pos: { x: 5, y: 5 }, damage: 15 } };
    const v = viewFor(s, 0);
    expect(v.rng).toBe(0);
    expect(v.config.seed).toBe(0);
    expect(v.players[0]!.hand).toEqual(["k1"]);
    expect(v.players[1]!.hand).toEqual([HIDDEN]);
    expect(Object.keys(v.cards)).toEqual(["k1"]);
    expect(v.traps).toEqual({});
    expect(s.players[1]!.hand).toEqual(["k2"]); // 元は不変
  });
  it("viewFor は他人の資源・建造中の艦の種類を伏せる(自分のは見える。終わったら見える)", () => {
    const s = createGame(cfg()).state;
    s.players[0]!.resources = { gold: 111, iron: 22, powder: 33 };
    s.players[1]!.resources = { gold: 444, iron: 55, powder: 66 };
    s.players[1]!.dock.queue = [{ classId: "cruiser", remaining: 2, paid: { iron: 18, gold: 25 } }];
    const v = viewFor(s, 0);
    expect(v.players[0]!.resources).toEqual({ gold: 111, iron: 22, powder: 33 });
    expect(v.players[1]!.resources).toEqual({ gold: 0, iron: 0, powder: 0 });
    expect(v.players[1]!.dock.queue).toEqual([{ classId: HIDDEN, remaining: 2, paid: { iron: 0, gold: 0 } }]);
    expect(s.players[1]!.resources.gold).toBe(444); // 元は不変
    expect(viewFor(s, null).players[0]!.resources.gold).toBe(0); // 観戦者は誰のも見えない
    s.status = "finished";
    expect(viewFor(s, 0).players[1]!.resources.gold).toBe(444);
  });
  it("eventsFor: 他人の資源の増減・建造の開始は届かない(自分のは届く)", () => {
    const s = createGame(cfg()).state;
    const ev: import("./index").GameEvent[] = [
      { type: "ResourcesChanged", player: 0, delta: { gold: 5 }, reason: "income" },
      { type: "ResourcesChanged", player: 1, delta: { gold: 9 }, reason: "income" },
      { type: "BuildStarted", player: 1, classId: "cruiser" },
      { type: "BuildStarted", player: 0, classId: "patrol" },
    ];
    const out = eventsFor(s, s, ev, 0);
    expect(out.map((e) => ("player" in e ? e.player : -1))).toEqual([0, 0]);
  });
});
