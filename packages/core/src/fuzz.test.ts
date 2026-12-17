import { describe, expect, it } from "vitest";
import {
  type Action,
  type GameEvent,
  type GameState,
  NAMED_SHIP_IDS,
  Recorder,
  RULES,
  attackableTargets,
  createGame,
  manhattan,
  queries,
  reachableTiles,
  replay,
  shipUnit,
  hqUnit,
} from "./index";

/**
 * 簡単な方針で自動プレイさせる総当たりテスト(M2-1 の AI の前身ではなく、ルールの検証用)。
 * 本物のマップ・本物の合法手 API だけを使うので、移動・探索・攻撃・占領・撃沈・脱落が実際に起きる。
 */
function chooseActions(s: GameState): Action[] {
  const me = queries.currentPlayerId(s);
  const p = queries.getPlayer(s, me);
  const out: Action[] = [];
  if (p.resources.powder < 8 && p.resources.gold >= 60) out.push({ type: "Buy", player: me, item: "powder", qty: 6 });
  if (p.resources.gold >= 100) out.push({ type: "Build", player: me, classId: p.resources.gold >= 200 ? "cruiser" : "destroyer" });
  if (p.resources.gold >= 150) out.push({ type: "UpgradeMine", player: me, mineId: Object.values(s.mines).find((m) => m.owner === me)?.id ?? "" });
  return out;
}

function playTurn(rec: Recorder, events: GameEvent[]): void {
  const apply = (a: Action) => {
    const r = rec.apply(a);
    if (r.ok) events.push(...r.events);
    return r.ok;
  };
  const me = queries.currentPlayerId(rec.state);
  for (const a of chooseActions(rec.state)) apply(a);

  const enemies = rec.state.players.filter((pl) => pl.alive && pl.id !== me);
  for (const shipId of queries.shipsOf(rec.state, me).map((x) => x.id)) {
    for (let step = 0; step < 3; step++) {
      const ship = rec.state.ships[shipId];
      if (!ship || rec.state.status === "finished") break;
      // 1. 隣の宝箱を開ける
      const chest = Object.values(rec.state.chests).find((c) => !c.opened && manhattan(c.pos, ship.pos) === 1);
      if (chest && apply({ type: "Explore", player: me, shipId, chestId: chest.id })) continue;
      // 1b. 隣の鉱山を占領する(鉱山のマスには入れない。docs/m7b-mine-capture.md)
      const mine = queries.capturableMines(rec.state, ship)[0];
      if (mine && apply({ type: "CaptureMine", player: me, shipId, mineId: mine.id })) continue;
      // 2. 撃てる相手がいれば撃つ(撃沈できる相手を優先)
      const targets = attackableTargets(rec.state, shipUnit(ship));
      if (targets.length > 0) {
        const best = targets.sort((a, b) => Number(b.preview.lethal) - Number(a.preview.lethal))[0]!;
        const id = best.target.kind === "ship" ? best.target.ship.id : { hq: best.target.owner };
        if (apply({ type: "Attack", player: me, shipId, targetId: id })) continue;
      }
      // 3. 最寄りの敵母港へ近づく
      const goal = enemies.map((e) => e.hq.pos).sort((a, b) => manhattan(a, ship.pos) - manhattan(b, ship.pos))[0];
      const options = reachableTiles(rec.state, shipId);
      if (goal && options.length > 0) {
        const best = options.sort((a, b) => manhattan(a.pos, goal) - manhattan(b.pos, goal) || a.cost - b.cost)[0]!;
        if (manhattan(best.pos, goal) < manhattan(ship.pos, goal) && apply({ type: "MoveShip", player: me, shipId, path: best.path })) continue;
      }
      break;
    }
  }
  if (rec.state.status !== "finished") {
    const hqTargets = attackableTargets(rec.state, hqUnit(me));
    if (hqTargets[0]?.target.kind === "ship") apply({ type: "HQFire", player: me, targetId: hqTargets[0].target.ship.id });
  }
  if (rec.state.status !== "finished") apply({ type: "EndTurn", player: me });
}

function checkInvariants(s: GameState): void {
  const seen = new Set<string>();
  for (const ship of Object.values(s.ships)) {
    expect(ship.hp).toBeGreaterThan(0);
    expect(queries.isNavigable(s, ship.pos)).toBe(true);
    const k = `${ship.pos.x},${ship.pos.y}`;
    expect(seen.has(k)).toBe(false);
    seen.add(k);
    expect(s.players[ship.owner]!.alive).toBe(true);
  }
  for (const p of s.players) {
    expect(p.resources.gold).toBeGreaterThanOrEqual(0);
    expect(p.resources.iron).toBeGreaterThanOrEqual(0);
    expect(p.resources.powder).toBeGreaterThanOrEqual(0);
    expect(queries.fleetCount(s, p.id)).toBeLessThanOrEqual(RULES.fleetCap);
    if (!p.alive) {
      expect(queries.shipsOf(s, p.id)).toHaveLength(0);
      expect(p.hq.hp).toBe(0);
    }
  }
  for (const m of Object.values(s.mines)) {
    if (m.owner !== null) expect(s.players[m.owner]!.alive).toBe(true);
    if (m.capture) expect(s.players[m.capture.by]!.alive).toBe(true);
  }
  // 名艦の設計図は試合内で唯一(誰かの手元かプールのどちらか 1 か所だけ)
  const held = s.players.flatMap((p) => p.blueprints);
  expect(new Set(held).size).toBe(held.length);
  expect([...held, ...s.blueprintPool].sort()).toEqual([...NAMED_SHIP_IDS].sort());
}

describe("自動プレイの総当たり", () => {
  it("12 試合(2〜4 人)を最後まで遊べて、不変条件が保たれ、記録から完全に再現できる", () => {
    const seen = new Map<string, number>();
    for (let seed = 1; seed <= 12; seed++) {
      const n = 2 + (seed % 3);
      const rec = new Recorder({
        players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "ai" as const })),
        seed,
      });
      const events: GameEvent[] = [];
      for (let turn = 0; turn < 400 && rec.state.status === "playing"; turn++) {
        playTurn(rec, events);
        checkInvariants(rec.state);
      }
      expect(rec.state.status).toBe("finished"); // 25 ラウンド以内に必ず終わる
      for (const e of events) seen.set(e.type, (seen.get(e.type) ?? 0) + 1);

      // 記録(JSON 往復)から再生して、同じ最終 state になる
      const record = JSON.parse(JSON.stringify(rec.record));
      expect(replay(record).state).toEqual(rec.state);
      // 途中までの再生も、同じ記録の先頭と一致する
      const half = Math.floor(record.actions.length / 2);
      expect(replay(record, half).state.turn).toBeLessThanOrEqual(rec.state.turn);
    }
    // 検証したい出来事が実際に起きている(テストが空振りしていない)
    for (const type of ["ShipMoved", "ShotFired", "DamageDealt", "ShipSunk", "ChestOpened", "CaptureStarted", "MineCaptured", "ShipLaunched", "BlueprintAcquired"] as const) {
      expect(seen.get(type) ?? 0, type).toBeGreaterThan(0);
    }
  });

  it("母港への攻撃が実際に起きる(脱落の判定そのものは combat.test.ts の単体テストで検証)", () => {
    // 単純な方針は艦をばらばらに送り込むだけなので、25 ラウンドで母港を落とせないことが多い。
    // 母港を落とす戦術は M2-1(AI)で扱う。ここでは艦が母港まで届き、砲撃が通ることだけを確かめる。
    let hqHits = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rec = new Recorder({ players: [0, 1].map((i) => ({ name: `P${i}`, kind: "ai" as const })), seed });
      const events: GameEvent[] = [];
      for (let t = 0; t < 400 && rec.state.status === "playing"; t++) playTurn(rec, events);
      hqHits += events.filter((e) => e.type === "DamageDealt" && typeof e.to === "object").length;
    }
    expect(hqHits).toBeGreaterThan(20);
  });
});
