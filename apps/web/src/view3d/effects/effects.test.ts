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

describe("宝箱の演出の予定", () => {
  it("宝箱を開けると、ティア色の光の合図が 1 つ(中身は含まない)", () => {
    const s = game();
    const chest = Object.values(s.chests)[0]!;
    const ev: GameEvent[] = [{ type: "ChestOpened", chestId: chest.id, player: 0, tier: chest.tier }];
    const p = planEffects(ev, s, s, 1);
    expect(p.cues).toHaveLength(1);
    expect(p.cues[0]).toMatchObject({ kind: "chestOpen", tier: chest.tier, tile: chest.pos });
    expect(planEffects(ev, s, s, 0).cues).toHaveLength(0);
  });
});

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

  it("発砲は狙う時間(aim)を含み、着弾の「前の HP」を持つ。続けて当たると前の着弾の後の値", () => {
    const { before, after, events, targetId } = shoot();
    const p = planEffects(events, before, after, 1);
    const shot = p.cues.find((c) => c.kind === "shot");
    expect(shot?.kind === "shot" && shot.aim).toBeCloseTo(EFFECT_TIMES.aim);
    expect(shot!.dur).toBeGreaterThan(EFFECT_TIMES.aim);
    const hit = p.cues.find((c) => c.kind === "impact");
    expect(hit?.kind === "impact" && hit.hpBefore).toBe(before.ships[targetId]!.hp);
    // 同じ艦へ 2 回: 2 回目の前の値 = 1 回目の後の値
    const from = (events.find((e) => e.type === "ShotFired") as Extract<GameEvent, { type: "ShotFired" }>).from;
    const hp0 = before.ships[targetId]!.hp;
    const two: GameEvent[] = [
      { type: "ShotFired", from, to: targetId },
      { type: "DamageDealt", to: targetId, amount: 3, hpAfter: hp0 - 3, kind: "main" },
      { type: "ShotFired", from, to: targetId },
      { type: "DamageDealt", to: targetId, amount: 4, hpAfter: hp0 - 7, kind: "main" },
    ];
    const q = planEffects(two, before, after, 1);
    const hits = q.cues.filter((c) => c.kind === "impact");
    expect(hits.map((h) => (h.kind === "impact" ? [h.hpBefore, h.hpAfter] : []))).toEqual([
      [before.ships[targetId]!.hp, before.ships[targetId]!.hp - 3],
      [before.ships[targetId]!.hp - 3, before.ships[targetId]!.hp - 7],
    ]);
  });

  it("母港への着弾: HP の棒の前の値を持つ", () => {
    const s = game();
    const hp = s.players[1]!.hq.hp;
    const ev: GameEvent[] = [{ type: "DamageDealt", to: { hq: 1 }, amount: 6, hpAfter: hp - 6, kind: "main" }];
    const p = planEffects(ev, s, s, 1);
    expect(p.hqHpBefore.get(1)).toBe(hp);
    expect(p.cues).toMatchObject([{ kind: "impact", hpBefore: hp, hpAfter: hp - 6 }]);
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

  it("脱落で複数の艦が沈むときは、時間をずらして順に沈む", () => {
    const s = game();
    const ships = Object.values(s.ships).filter((x) => x.owner === 1).slice(0, 3);
    expect(ships.length).toBeGreaterThan(1);
    const events: GameEvent[] = ships.map((x) => ({ type: "ShipSunk", shipId: x.id, by: 0 }) as GameEvent);
    const after = structuredClone(s);
    for (const x of ships) delete after.ships[x.id];
    const p = planEffects(events, s, after, 1);
    const sinks = p.cues.filter((c) => c.kind === "sink").map((c) => c.at);
    expect(sinks).toHaveLength(ships.length);
    for (let i = 1; i < sinks.length; i++) expect(sinks[i]! - sinks[i - 1]!).toBeCloseTo(EFFECT_TIMES.sinkStagger);
    expect(p.held).toHaveLength(ships.length);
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
    const damaged: { key: string; x: number; y: number; z: number; ratio: number; lift: number }[] = [];
    const obj = new THREE.Object3D();
    const h: EffectsHost = {
      tileWorld: (t) => new THREE.Vector3(t.x, 0, t.y),
      shipObject: () => obj,
      damagedUnits: () => damaged,
      shipLength: () => 0.8,
      showShipHp: (id, hp) => log.push(`hp ${id} ${hp}`),
      showHqHp: (owner, hp) => log.push(`hq ${owner} ${hp}`),
      hideShipMarks: (id) => log.push(`hide ${id}`),
      releaseShip: (id) => log.push(`release ${id}`),
    };
    return { h, log, obj, damaged };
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

  it("HP の棒はなめらかに減り(途中の値を通る)、撃った艦は向きを変えず位置は元に戻る。数字が出る", async () => {
    const { before, after, events, shipId, targetId } = shoot();
    const plan = planEffects(events, before, after, 1);
    const { h, log, obj } = host();
    obj.rotation.y = 0.3;
    obj.position.set(2, 0, 2);
    const fx = new EffectsLayer(h);
    void fx.play(plan);
    let t = 0;
    fx.update(t);
    let turned = false;
    let numbers = 0;
    while (t < plan.total + 0.2) {
      t += 1 / 30;
      fx.update(t);
      if (Math.abs(obj.rotation.y - 0.3) > 1e-6) turned = true;
      numbers = Math.max(numbers, fx.texts.active);
    }
    const hpLog = log.filter((l) => l.startsWith(`hp ${targetId} `)).map((l) => Number(l.split(" ")[2]));
    const hpAfter = after.ships[targetId]!.hp;
    expect(hpLog.length).toBeGreaterThan(2);
    expect(hpLog.at(-1)).toBe(hpAfter);
    // 単調に減る
    for (let i = 1; i < hpLog.length; i++) expect(hpLog[i]).toBeLessThanOrEqual(hpLog[i - 1]!);
    expect(turned).toBe(false);
    expect(obj.rotation.y).toBeCloseTo(0.3);
    expect(obj.position.x).toBeCloseTo(2);
    expect(obj.position.z).toBeCloseTo(2);
    expect(numbers).toBeGreaterThan(0);
    expect(shipId).toBeTruthy();
  });

  it("母港への着弾で、母港の HP の棒を減らす", async () => {
    const s = game();
    const hp = s.players[1]!.hq.hp;
    const ev: GameEvent[] = [{ type: "DamageDealt", to: { hq: 1 }, amount: 6, hpAfter: hp - 6, kind: "main" }];
    const plan = planEffects(ev, s, s, 1);
    const { h, log } = host();
    const fx = new EffectsLayer(h);
    void fx.play(plan);
    let t = 0;
    fx.update(t);
    while (t < plan.total + 0.2) fx.update((t += 1 / 30));
    expect(log.filter((l) => l.startsWith("hq 1 ")).at(-1)).toBe(`hq 1 ${hp - 6}`);
  });

  it("損傷の煙: 損傷した艦がいる間だけ煙の粒子が出続ける", () => {
    const { h, damaged } = host();
    const fx = new EffectsLayer(h);
    let t = 0;
    for (let i = 0; i < 30; i++) fx.update((t += 1 / 30));
    expect(fx.particles.active).toBe(0);
    damaged.push({ key: "a", x: 1, y: 0, z: 1, ratio: 0.1, lift: 0.3 });
    for (let i = 0; i < 30; i++) fx.update((t += 1 / 30));
    expect(fx.particles.active).toBeGreaterThan(0);
    damaged.length = 0;
    for (let i = 0; i < 90; i++) fx.update((t += 1 / 30));
    expect(fx.particles.active).toBe(0);
  });

  it("撃沈: 水面に油膜と輪が残り、終わったら(打ち切りでも)飾りは消える", async () => {
    const { before, after, events } = shoot(1);
    const plan = planEffects(events, before, after, 1);
    const { h } = host();
    const fx = new EffectsLayer(h);
    void fx.play(plan);
    let t = 0;
    let most = 0;
    fx.update(t);
    while (t < plan.total - 0.6) {
      fx.update((t += 1 / 30));
      most = Math.max(most, fx.group.children.length);
    }
    // 粒子・数字のほかに、輪・油膜が足されている
    expect(most).toBeGreaterThan(2);
    fx.finishAll();
    // 残るのは 粒子・数字・カードの演出の層 だけ
    expect(fx.group.children.length).toBe(3);
  });

  it("母港の陥落: カメラが寄り、帯と効果音が出て、6 割で廃墟に差し替わり、終わるとカメラを戻す", async () => {
    const s = game();
    const plan = planEffects([{ type: "PlayerEliminated", player: 1, by: 0 }], s, s, 1);
    const calls: string[] = [];
    const { h } = host();
    const hq = new THREE.Group();
    h.hqObject = () => hq;
    h.ruinHq = (o) => calls.push(`ruin ${o}`);
    h.cameraTo = (_t, d) => {
      calls.push(`cam ${d}`);
      return () => calls.push("cam-restore");
    };
    h.announceHqFall = (o) => calls.push(`banner ${o}`);
    h.sfx = (n) => calls.push(`sfx ${n}`);
    const fx = new EffectsLayer(h);
    void fx.play(plan);
    let t = 0;
    fx.update(t);
    const at = plan.cues[0]!.at;
    while (t < at + 0.1) fx.update((t += 1 / 30));
    expect(calls).toEqual(["cam 6.5", "banner 1", "sfx fall"]);
    let tilted = false;
    while (t < plan.total * 0.55) {
      fx.update((t += 1 / 30));
      if (Math.abs(hq.rotation.z) > 0.01) tilted = true;
    }
    expect(calls).not.toContain("ruin 1");
    expect(tilted).toBe(true);
    while (t < plan.total * 0.7) fx.update((t += 1 / 30));
    expect(calls).toContain("ruin 1");
    while (t < plan.total + 0.2) fx.update((t += 1 / 30));
    expect(calls.at(-1)).toBe("cam-restore");
    expect(calls.filter((c) => c === "ruin 1")).toHaveLength(1);
  });

  it("陥落した母港の煙の柱: 廃墟がある間は出続ける", () => {
    const { h } = host();
    h.fallenHqs = () => [{ key: "hq1", x: 1, y: 0, z: 1 }];
    const fx = new EffectsLayer(h);
    let t = 0;
    for (let i = 0; i < 90; i++) fx.update((t += 1 / 30));
    expect(fx.particles.active).toBeGreaterThan(10);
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
