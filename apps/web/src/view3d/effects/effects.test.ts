import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { type GameEvent, type GameState, applyAction, createGame, queries } from "@kantai/core";
import { EffectsLayer, type EffectsHost } from "./EffectsLayer";
import { PARTICLE_CAP, ParticlePool } from "./particles";
import { EFFECT_TIMES, planEffects } from "./plan";

const game = (n = 2): GameState => structuredClone(createGame({ seed: 3, players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })) }).state);

/** 手番の人の艦を、敵艦の隣へ置いて撃つ。hp を渡すと敵艦の HP をそれにする */
function shoot(targetHp?: number): { before: GameState; after: GameState; events: GameEvent[]; shipId: string; targetId: string } {
  const s = game();
  const me = queries.currentPlayerId(s);
  const ship = queries.shipsOf(s, me)[0]!;
  const enemy = queries.shipsOf(s, 1 - me)[0]!;
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: enemy.pos.x + dx!, y: enemy.pos.y + dy! })).find((c) => queries.isFreeTile(s, c))!;
  ship.pos = side;
  if (targetHp !== undefined) enemy.hp = targetHp;
  const r = applyAction(s, { type: "Attack", player: me, shipId: ship.id, targetId: enemy.id });
  if (!r.ok) throw new Error(r.error.message);
  return { before: s, after: r.state, events: r.events, shipId: ship.id, targetId: enemy.id };
}

describe("演出の予定(planEffects)", () => {
  it("発砲 → 着弾の順。着弾は弾が着いた時刻。HP の棒は着弾まで前の値", () => {
    const { before, after, events, shipId, targetId } = shoot();
    const p = planEffects(events, before, after, 1);
    const shot = p.cues.find((c) => c.kind === "shot")!;
    const hit = p.cues.find((c) => c.kind === "impact")!;
    expect(shot).toMatchObject({ from: shipId, to: targetId, at: 0 });
    expect(hit.at).toBeCloseTo(shot.at + shot.dur);
    expect(p.hpBefore.get(targetId)).toBe(before.ships[targetId]!.hp);
    expect(p.held).toEqual([]);
    expect(p.total).toBeGreaterThan(0.8);
    expect(p.total).toBeLessThan(2);
  });

  it("撃沈: 着弾のあとで沈む。沈み終わるまで艦を表示に残す", () => {
    const { before, after, events, targetId } = shoot(1);
    expect(after.ships[targetId]).toBeUndefined();
    const p = planEffects(events, before, after, 1);
    const hit = p.cues.find((c) => c.kind === "impact")!;
    const sink = p.cues.find((c) => c.kind === "sink")!;
    expect(sink).toMatchObject({ shipId: targetId });
    expect(sink.at).toBeGreaterThan(hit.at);
    expect(sink.dur).toBeCloseTo(EFFECT_TIMES.sink);
    expect(p.held).toEqual([targetId]);
    expect(p.total).toBeGreaterThan(3);
  });

  it("速さ: 倍率で長さが縮む。0 なら演出なし", () => {
    const { before, after, events } = shoot(1);
    const a = planEffects(events, before, after, 1);
    const b = planEffects(events, before, after, 2);
    expect(b.total).toBeCloseTo(a.total / 2);
    expect(planEffects(events, before, after, 0).cues).toHaveLength(0);
  });

  it("霧: 撃った艦が見えていなければ、弾は出さず着弾だけ", () => {
    const { before, after, events, shipId } = shoot();
    const hidden = structuredClone(before);
    delete hidden.ships[shipId];
    const p = planEffects(events, hidden, after, 1);
    expect(p.cues.map((c) => c.kind)).toEqual(["impact"]);
  });

  it("見えていなかった艦の沈没は見せない", () => {
    const { before, after, events, targetId } = shoot(1);
    const hidden = structuredClone(before);
    delete hidden.ships[targetId];
    expect(planEffects(events, hidden, after, 1).cues.some((c) => c.kind === "sink")).toBe(false);
  });

  it("機雷: 移動のあとで見せる", () => {
    const s = game();
    const ship = Object.values(s.ships)[0]!;
    const events: GameEvent[] = [
      { type: "ShipMoved", shipId: ship.id, from: ship.pos, path: [ship.pos] },
      { type: "DamageDealt", to: ship.id, amount: 5, hpAfter: ship.hp - 5, kind: "trap" },
    ];
    const p = planEffects(events, s, s, 1);
    expect(p.afterMoves).toBe(true);
    expect(p.cues).toMatchObject([{ kind: "impact", dmg: "trap", at: 0 }]);
  });

  it("母港の陥落", () => {
    const s = game();
    const p = planEffects([{ type: "PlayerEliminated", player: 1, by: 0 }], s, s, 1);
    expect(p.cues).toMatchObject([{ kind: "hqFall", owner: 1, tile: s.players[1]!.hq.pos }]);
  });
});

describe("粒子のプール", () => {
  it("上限を超えて出さない。寿命が来たら空く", () => {
    const pool = new ParticlePool();
    let n = 0;
    for (let i = 0; i < PARTICLE_CAP + 20; i++) if (pool.spawn({ pos: new THREE.Vector3(), life: 0.5, size0: 1, size1: 1, color: 0xffffff })) n++;
    expect(n).toBe(PARTICLE_CAP);
    expect(pool.active).toBe(PARTICLE_CAP);
    pool.update(0.6);
    expect(pool.active).toBe(0);
  });
});

describe("演出の再生(EffectsLayer)", () => {
  const host = () => {
    const log: string[] = [];
    const obj = new THREE.Object3D();
    const h: EffectsHost = {
      tileWorld: (t) => new THREE.Vector3(t.x, 0, t.y),
      shipObject: () => obj,
      showShipHp: (id, hp) => log.push(`hp ${id} ${hp}`),
      hideShipMarks: (id) => log.push(`hide ${id}`),
      releaseShip: (id) => log.push(`release ${id}`),
    };
    return { h, log, obj };
  };

  it("時計に合わせて再生し、着弾で HP を減らし、沈み終わりで艦を外して解決する", async () => {
    const { before, after, events, targetId } = shoot(1);
    const plan = planEffects(events, before, after, 1);
    const { h, log, obj } = host();
    const fx = new EffectsLayer(h);
    let done = false;
    void fx.play(plan).then(() => (done = true));
    let t = 0;
    fx.update(t);
    let sank = false;
    while (t < plan.total + 0.2) {
      t += 1 / 30;
      fx.update(t);
      if (obj.position.y < -0.2) sank = true;
    }
    await Promise.resolve();
    expect(log).toContain(`hp ${targetId} 0`);
    expect(log.indexOf(`hide ${targetId}`)).toBeGreaterThan(log.indexOf(`hp ${targetId} 0`));
    expect(log.at(-1)).toBe(`release ${targetId}`);
    expect(sank).toBe(true);
    expect(done).toBe(true);
    expect(fx.busy).toBe(false);
  });

  it("打ち切り: 最終の状態へ飛ばして解決する", async () => {
    const { before, after, events, targetId } = shoot(1);
    const { h, log } = host();
    const fx = new EffectsLayer(h);
    let done = false;
    void fx.play(planEffects(events, before, after, 1)).then(() => (done = true));
    fx.update(0);
    fx.update(0.1);
    fx.finishAll();
    await Promise.resolve();
    expect(log).toContain(`hp ${targetId} 0`);
    expect(log).toContain(`release ${targetId}`);
    expect(done).toBe(true);
  });
});
