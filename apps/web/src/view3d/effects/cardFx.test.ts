import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CARD_DEFS, type GameEvent, type GameState, applyAction, createGame, queries } from "@kantai/core";
import { CARD_FX, GENERIC_FX, PERSIST_CAP, cardFx, fxUnits, persistentItems } from "./cardFx";
import { CardFxLayer, PERSIST_PARTICLE_CAP } from "./cardLayer";
import { ParticlePool } from "./particles";
import { EFFECT_TIMES, planEffects } from "./plan";

const game = (n = 2): GameState => structuredClone(createGame({ seed: 3, players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, kind: "human" as const })) }).state);

/** 手番の人にカードを 1 枚持たせて出す */
function play(defId: string, opts: { target?: "ownShip" | "sea"; n?: number; setup?: (s: GameState, me: number) => void } = {}) {
  const s = game(opts.n);
  const me = queries.currentPlayerId(s);
  const id = `t_${defId}`;
  s.cards[id] = { id, defId };
  s.players[me]!.hand = [id];
  s.players[me]!.resources = { gold: 300, iron: 50, powder: 50 };
  const ship = queries.shipsOf(s, me)[0]!;
  opts.setup?.(s, me);
  const target = opts.target === "ownShip" ? { shipId: ship.id } : opts.target === "sea" ? { tile: [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => ({ x: ship.pos.x + dx!, y: ship.pos.y + dy! })).find((c) => queries.isFreeTile(s, c))! } : undefined;
  const r = applyAction(s, { type: "PlayCard", player: me, cardId: id, ...(target ? { target } : {}) });
  if (!r.ok) throw new Error(r.error.message);
  return { before: s, after: r.state, events: r.events, me, shipId: ship.id };
}

describe("カードの演出の表(cardFx)", () => {
  it("今あるカード 18 枚はすべて表に載っている。載っていないカードは共通の演出", () => {
    for (const d of CARD_DEFS) expect(CARD_FX[d.id], d.id).toBeDefined();
    expect(cardFx("no_such_card")).toBe(GENERIC_FX);
  });

  it("天候: 霧・嵐は相手の艦に、凪は自分の艦に。持続の演出もある", () => {
    expect(CARD_FX.fog).toMatchObject({ target: "otherShips", tone: "fog" });
    expect(CARD_FX.storm).toMatchObject({ target: "otherShips", tone: "storm", persist: "rain" });
    expect(CARD_FX.calm).toMatchObject({ target: "ownShips", tone: "calm" });
  });

  it("出す先: 自分の艦・相手の艦・母港・金鉱山・大艦巨砲(ATK 14 以上)・雷撃の艦", () => {
    const s = game();
    const own = fxUnits(s, "ownShips", 0);
    const other = fxUnits(s, "otherShips", 0);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((u) => "ship" in u.ref && s.ships[u.ref.ship]!.owner === 0)).toBe(true);
    expect(other.every((u) => "ship" in u.ref && s.ships[u.ref.ship]!.owner !== 0)).toBe(true);
    expect(fxUnits(s, "ownHq", 1)).toEqual([{ key: "hq:1", ref: { hq: 1 }, tile: s.players[1]!.hq.pos }]);
    const gold = Object.values(s.mines).find((m) => m.kind === "gold")!;
    gold.owner = 0;
    expect(fxUnits(s, "ownGoldMines", 0).map((u) => u.key)).toContain(`m:${gold.id}`);
    // 初めの艦は駆逐艦(雷撃)と哨戒艇: 雷撃は 1 隻、ATK 14 以上は無し
    expect(fxUnits(s, "ownTorpedo", 0)).toHaveLength(1);
    expect(fxUnits(s, "ownBigGuns", 0)).toHaveLength(0);
    expect(fxUnits(s, "none", 0)).toEqual([]);
  });
});

describe("カードの演出の予定(planEffects)", () => {
  it("帯(cardCast)→ 少し遅れて発動(cardFx)。対象の艦に出る。速さ 0 なら空", () => {
    const { before, after, events, me, shipId } = play("boost", { target: "ownShip" });
    const p = planEffects(events, before, after, 1);
    const cast = p.cues.find((c) => c.kind === "cardCast")!;
    const fx = p.cues.find((c) => c.kind === "cardFx")!;
    expect(cast).toMatchObject({ at: 0, player: me, defId: "boost" });
    expect(fx.at).toBeCloseTo(EFFECT_TIMES.cardFxDelay);
    expect(fx.kind === "cardFx" && fx.units.map((u) => u.key)).toEqual([`s:${shipId}`]);
    expect(p.persistAfter).toBeGreaterThan(fx.at);
    expect(p.total).toBeGreaterThan(EFFECT_TIMES.cardFxDelay + 1);
    expect(planEffects(events, before, after, 0).cues).toHaveLength(0);
  });

  it("嵐: 相手の艦すべてに発動。霧で見えない艦(盤面に無い)には出さない", () => {
    const { before, after, events, me } = play("storm");
    const fx = planEffects(events, before, after, 1).cues.find((c) => c.kind === "cardFx");
    const others = Object.values(after.ships).filter((s) => s.owner !== me);
    expect(fx?.kind === "cardFx" && fx.units.length).toBe(others.length);
    // 見えている盤面から 1 隻消す(霧)→ その艦は出ない
    const hidden = structuredClone(after);
    delete hidden.ships[others[0]!.id];
    const fx2 = planEffects(events, before, hidden, 1).cues.find((c) => c.kind === "cardFx");
    expect(fx2?.kind === "cardFx" && fx2.units.map((u) => u.key)).not.toContain(`s:${others[0]!.id}`);
  });

  it("修理: HP の棒は発動まで前の値、発動の途中で直った値", () => {
    const { before, after, events, shipId } = play("emergency_repair", { target: "ownShip", setup: (s, me) => (queries.shipsOf(s, me)[0]!.hp = 3) });
    const p = planEffects(events, before, after, 1);
    expect(p.hpBefore.get(shipId)).toBe(3);
    const fx = p.cues.find((c) => c.kind === "cardFx");
    expect(fx?.kind === "cardFx" && fx.heal).toEqual({ shipId, hp: after.ships[shipId]!.hp });
  });

  it("機雷: 置いた本人の予定にはマスへの発動、相手(TrapPlaced が届かない)には帯だけ", () => {
    const { before, after, events } = play("mine_laying", { target: "sea" });
    const mine = planEffects(events, before, after, 1);
    expect(mine.cues.map((c) => c.kind)).toEqual(["cardCast", "cardFx"]);
    const theirs = planEffects(events.filter((e: GameEvent) => e.type !== "TrapPlaced"), before, after, 1);
    expect(theirs.cues.map((c) => c.kind)).toEqual(["cardCast"]);
  });

  it("盤面に出さないカード(鉄不足)は帯だけ", () => {
    const { before, after, events } = play("iron_shortage");
    expect(planEffects(events, before, after, 1).cues.map((c) => c.kind)).toEqual(["cardCast"]);
  });
});

describe("持続の演出(state から作る)", () => {
  it("場の嵐は相手の艦ごとに、効果(煙幕)はその艦に、一斉射撃は自分の艦すべてに、臨時徴税は母港に", () => {
    const storm = play("storm");
    const items = persistentItems(storm.after);
    const others = Object.values(storm.after.ships).filter((s) => s.owner !== storm.me);
    expect(items.filter((i) => i.defId === "storm")).toHaveLength(others.length);
    expect(items.every((i) => i.look === "rain")).toBe(true);

    const smoke = play("smoke", { target: "ownShip" });
    expect(persistentItems(smoke.after).map((i) => i.key)).toEqual([`smoke|s:${smoke.shipId}`]);

    const salvo = play("salvo");
    expect(persistentItems(salvo.after).filter((i) => i.defId === "salvo")).toHaveLength(queries.shipsOf(salvo.after, salvo.me).length);

    const tax = play("special_tax");
    expect(persistentItems(tax.after).map((i) => i.key)).toEqual([`special_tax|hq:${tax.me}`]);
  });

  it("持続の演出が無いカード(修理・補給船団)は出さない。効果が切れれば消える", () => {
    expect(persistentItems(play("supply_convoy").after)).toEqual([]);
    const smoke = play("smoke", { target: "ownShip" });
    const gone = structuredClone(smoke.after);
    gone.effects = [];
    expect(persistentItems(gone)).toEqual([]);
  });

  it("上限: 多くても PERSIST_CAP まで", () => {
    const s = play("storm", { n: 4 }).after;
    for (let i = 0; i < 40; i++) s.ships[`x${i}`] = { ...Object.values(s.ships).find((x) => x.owner !== s.field!.owner)!, id: `x${i}` };
    expect(persistentItems(s).length).toBe(PERSIST_CAP);
  });
});

/** 盤面のない窓口(位置は原点) */
function host() {
  const shown = new Map<string, number>();
  return {
    shown,
    h: { tileWorld: () => new THREE.Vector3(), shipObject: () => new THREE.Object3D(), showShipHp: (id: string, hp: number) => void shown.set(id, hp) },
  };
}

describe("CardFxLayer", () => {
  it("sync: 増えた分は delay の後に出し始め、減った分は薄れて消える", () => {
    const { h } = host();
    const layer = new CardFxLayer(h, new ParticlePool(50));
    const items = persistentItems(play("storm").after);
    layer.sync(items, 1);
    expect(layer.activeKeys().sort()).toEqual(items.map((i) => i.key).sort());
    layer.update(0.5);
    expect(layer.persistPool.active).toBe(0); // まだ待っている
    for (let i = 0; i < 20; i++) layer.update(0.1);
    expect(layer.persistPool.active).toBeGreaterThan(0);
    expect(layer.persistPool.active).toBeLessThanOrEqual(PERSIST_PARTICLE_CAP);
    layer.sync([]);
    expect(layer.activeKeys()).toEqual([]);
    for (let i = 0; i < 40; i++) layer.update(0.1);
    expect(layer.persistPool.active).toBe(0);
    layer.dispose();
  });

  it("停戦の膜は 1 つ作られ、消えると片付く。clear で全部消える", () => {
    const { h } = host();
    const layer = new CardFxLayer(h, new ParticlePool(50));
    const items = persistentItems(play("ceasefire").after);
    expect(items.map((i) => i.look)).toEqual(["shield"]);
    layer.sync(items);
    layer.update(0.1);
    layer.update(0.1);
    const meshes = () => layer.group.children.filter((c) => c instanceof THREE.Mesh).length;
    expect(meshes()).toBe(1);
    layer.clear();
    expect(meshes()).toBe(0);
    expect(layer.activeKeys()).toEqual([]);
    layer.dispose();
  });

  it("発動: 粒子を出し、修理は途中で HP の棒を上げる(打ち切っても上がる)", () => {
    const { h, shown } = host();
    const pool = new ParticlePool(80);
    const layer = new CardFxLayer(h, pool);
    const { before, after, events, shipId } = play("emergency_repair", { target: "ownShip", setup: (s, me) => (queries.shipsOf(s, me)[0]!.hp = 3) });
    const cue = planEffects(events, before, after, 1).cues.find((c) => c.kind === "cardFx")!;
    if (cue.kind !== "cardFx") throw new Error();
    const p = layer.cast(cue);
    p.update(0.2, 0.2);
    pool.update(0.01);
    expect(pool.active).toBeGreaterThan(0);
    expect(shown.has(shipId)).toBe(false);
    p.update(cue.dur * 0.5, 0.1);
    expect(shown.get(shipId)).toBe(after.ships[shipId]!.hp);
    const p2 = layer.cast(cue);
    shown.clear();
    p2.end();
    expect(shown.get(shipId)).toBe(after.ships[shipId]!.hp);
    layer.dispose();
  });
});
