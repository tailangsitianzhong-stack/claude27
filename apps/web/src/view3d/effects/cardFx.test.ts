import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CARD_DEFS, SHIP_CLASSES, type GameEvent, type GameState, applyAction, createGame, queries } from "@kantai/core";
import { CARD_FX, GENERIC_FX, PERSIST_CAP, cardFx, fxUnits, persistentItems } from "./cardFx";
import { CAST_UNIT_CAP, CardFxLayer, PERSIST_PARTICLE_CAP, PROP_CAP, STORM_BOLT_EVERY } from "./cardLayer";
import { AMBIENT, CLEAR, WeatherAmbient, mixAmbient, weatherOf } from "./weather";
import type { SfxName } from "./sfx";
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
    const meshes = () => layer.group.children.filter((c) => c !== layer.persistPool.group).length;
    expect(meshes()).toBe(1);
    const dome = layer.group.children.find((c) => c !== layer.persistPool.group)!.children[0] as THREE.Mesh;
    expect(dome.geometry).toBeInstanceOf(THREE.SphereGeometry);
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

describe("戦術カードの発動(C1)", () => {
  /** 発動の合図を作り、少し進めて(層の中身を見る) */
  function run(defId: string, opts: Parameters<typeof play>[1] = {}, secs = 0.5) {
    const sounds: SfxName[] = [];
    const shown = new Map<string, number>();
    const rot = { y: 0.6 };
    const h = { tileWorld: () => new THREE.Vector3(2, 0, 3), shipObject: () => { const o = new THREE.Object3D(); o.rotation.y = rot.y; return o; }, showShipHp: (id: string, hp: number) => void shown.set(id, hp), sfx: (n: SfxName) => void sounds.push(n) };
    const pool = new ParticlePool(80);
    const layer = new CardFxLayer(h, pool);
    const { before, after, events } = play(defId, opts);
    const cue = planEffects(events, before, after, 1).cues.find((c) => c.kind === "cardFx")!;
    if (cue.kind !== "cardFx") throw new Error("cardFx がない");
    const p = layer.cast(cue);
    for (let t = 0; t < secs; t += 0.05) {
      p.update(t, 0.05);
      layer.update(0.05);
      pool.update(0.05);
    }
    const meshes = () => layer.group.children.filter((c) => c !== layer.persistPool.group).length;
    return { layer, pool, p, cue, sounds, meshes, end: () => p.end() };
  }

  it("カードごとに見た目が違う(戦術 8 枚: 修理・一斉・煙・風・金の矢・樽・黒い玉・金貨)", () => {
    expect(["emergency_repair", "salvo", "smoke", "boost", "armor_piercing", "supply_convoy", "mine_laying", "special_tax"].map((d) => cardFx(d).cast)).toEqual(["repair", "volley", "smoke", "gust", "pierce", "supply", "minedrop", "coins"]);
    expect(cardFx("salvo").persist).toBe("ember");
    expect(cardFx("armor_piercing").persist).toBe("ember");
  });

  it("修理: 緑の十字が出て、効果音「heal」。持続はなし", () => {
    const r = run("emergency_repair", { target: "ownShip", setup: (s, me) => (queries.shipsOf(s, me)[0]!.hp = 3) });
    expect(r.sounds).toEqual(["heal"]);
    expect(r.meshes()).toBeGreaterThan(1); // 十字(グループ)と、輪
    expect(r.pool.active).toBeGreaterThan(0);
    r.layer.clearTransient();
    expect(r.meshes()).toBe(0);
  });

  it("一斉射撃: 自分の艦すべての砲口が光り(粒)、効果音「volley」。持続は砲口の火", () => {
    const r = run("salvo", {}, 0.4);
    expect(r.sounds).toEqual(["volley"]);
    expect(r.pool.active).toBeGreaterThan(0);
    const keys = persistentItems(play("salvo").after).map((i) => i.look);
    expect(new Set(keys)).toEqual(new Set(["ember"]));
  });

  it("徹甲弾・増速: 艦の向きに合わせて光・線が出る(効果音「pierce」「gust」)", () => {
    expect(run("armor_piercing", { target: "ownShip" }, 0.5).sounds).toEqual(["pierce"]);
    const g = run("boost", { target: "ownShip" }, 0.5);
    expect(g.sounds).toEqual(["gust"]);
    expect(g.pool.active).toBeGreaterThan(0);
  });

  it("補給船団: 樽が落ちて、積まれる。打ち切れば小道具は消える", () => {
    const r = run("supply_convoy", {}, 0.7);
    expect(r.sounds).toEqual(["thud"]);
    expect(r.meshes()).toBeGreaterThanOrEqual(4);
    r.layer.clearTransient();
    expect(r.meshes()).toBe(0);
  });

  it("機雷: 黒い玉が落ち、着水で水柱・輪・水音(1 回だけ)。置いた本人でなければ出ない", () => {
    const r = run("mine_laying", { target: "sea" }, 1.0);
    expect(r.sounds).toEqual(["splash"]);
    expect(r.pool.active).toBeGreaterThan(0);
  });

  it("臨時徴税: 金貨が降り、効果音「coin」。小道具の数は上限まで", () => {
    const r = run("special_tax", {}, 0.5);
    expect(r.sounds).toEqual(["coin"]);
    expect(r.meshes()).toBeGreaterThan(2);
    expect(r.meshes()).toBeLessThanOrEqual(PROP_CAP + 12);
    for (let t = 0; t < 2; t += 0.1) r.layer.update(0.1);
    expect(r.meshes()).toBe(0);
  });
});

describe("天候(C2)", () => {
  it("weatherOf: 場の霧・嵐・凪だけ。ほかのフィールド・場なしは null", () => {
    expect(weatherOf(play("fog").after)).toBe("fog");
    expect(weatherOf(play("storm").after)).toBe("storm");
    expect(weatherOf(play("calm").after)).toBe("calm");
    expect(weatherOf(play("ceasefire").after)).toBeNull();
    expect(weatherOf(game())).toBeNull();
    expect(weatherOf(null)).toBeNull();
  });

  it("空気: 嵐は暗く、霧は遠景が近くかすみ、凪は明るい。どれも弱め(太陽は晴れの 6 割以上)", () => {
    expect(AMBIENT.storm.sun).toBeLessThan(CLEAR.sun);
    expect(AMBIENT.fog.near).toBeLessThan(CLEAR.near);
    expect(AMBIENT.calm.sun).toBeGreaterThan(CLEAR.sun);
    for (const a of Object.values(AMBIENT)) expect(a.sun).toBeGreaterThan(CLEAR.sun * 0.6);
    expect(mixAmbient(CLEAR, AMBIENT.storm, 0)).toEqual(CLEAR);
    expect(mixAmbient(CLEAR, AMBIENT.storm, 1)).toEqual(AMBIENT.storm);
  });

  it("WeatherAmbient: ゆっくり寄る(約 1.5 秒)。instant ならすぐ。稲妻は一瞬だけ明るく、光と霧に当たる", () => {
    const w = new WeatherAmbient();
    w.set("storm");
    w.update(0.1);
    expect(w.current.sun).toBeLessThan(CLEAR.sun);
    expect(w.current.sun).toBeGreaterThan(AMBIENT.storm.sun + 0.3);
    for (let i = 0; i < 30; i++) w.update(0.1);
    expect(w.current.sun).toBeCloseTo(AMBIENT.storm.sun, 2);
    w.set(null, true);
    expect(w.current).toEqual(CLEAR);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color();
    scene.fog = new THREE.Fog(0, 1, 2);
    const sun = new THREE.DirectionalLight();
    const hemi = new THREE.HemisphereLight();
    w.set("fog", true);
    w.flash(1);
    w.apply(scene, sun, hemi, 40);
    expect(hemi.intensity).toBeGreaterThan(AMBIENT.fog.hemi + 1);
    expect((scene.fog as THREE.Fog).near).toBeCloseTo(40 * AMBIENT.fog.near);
    w.update(0.3);
    w.apply(scene, sun, hemi, 40);
    expect(hemi.intensity).toBeCloseTo(AMBIENT.fog.hemi);
  });

  it("嵐の持続: 艦ごとに雲と暗い水面の置物。ときどき稲妻(雷鳴・閃光)。晴れたら薄れて消える", () => {
    const sounds: SfxName[] = [];
    const flashes: number[] = [];
    const h = { tileWorld: () => new THREE.Vector3(), shipObject: () => new THREE.Object3D(), showShipHp: () => {}, sfx: (n: SfxName) => void sounds.push(n), flash: (p: number) => void flashes.push(p) };
    const layer = new CardFxLayer(h, new ParticlePool(80));
    const items = persistentItems(play("storm").after);
    layer.sync(items);
    layer.update(0.1);
    const decos = () => layer.group.children.filter((c) => c !== layer.persistPool.group && c.children.some((x) => x instanceof THREE.Sprite));
    expect(decos()).toHaveLength(items.length);
    for (let t = 0; t < STORM_BOLT_EVERY[1] + 1; t += 0.1) layer.update(0.1);
    expect(sounds).toContain("thunder");
    expect(flashes.length).toBeGreaterThan(0);
    expect(flashes.every((p) => p < 0.5)).toBe(true); // 持続の稲妻は弱め
    layer.sync([]);
    for (let t = 0; t < 2; t += 0.1) layer.update(0.1);
    expect(layer.group.children.filter((c) => c !== layer.persistPool.group)).toHaveLength(0);
    layer.dispose();
  });

  it("嵐の発動: 稲妻(4 本まで)・強い閃光・雷鳴 1 回。霧・凪は自分の音", () => {
    const sounds: SfxName[] = [];
    const flashes: number[] = [];
    const h = { tileWorld: () => new THREE.Vector3(), shipObject: () => new THREE.Object3D(), showShipHp: () => {}, sfx: (n: SfxName) => void sounds.push(n), flash: (p: number) => void flashes.push(p) };
    const layer = new CardFxLayer(h, new ParticlePool(150));
    for (const d of ["storm", "fog", "calm"]) {
      const { before, after, events } = play(d);
      const cue = planEffects(events, before, after, 1).cues.find((c) => c.kind === "cardFx")!;
      if (cue.kind !== "cardFx") throw new Error();
      const p = layer.cast(cue);
      for (let t = 0; t < cue.dur; t += 0.05) p.update(t, 0.05);
    }
    expect(sounds).toEqual(["thunder", "mist", "calm"]);
    expect(flashes).toEqual([0.9]);
    layer.dispose();
  });
});

describe("フィールドカードの演出(C3)", () => {
  function run(defId: string, opts: Parameters<typeof play>[1] = {}, secs = 0.4) {
    const sounds: SfxName[] = [];
    const h = { tileWorld: () => new THREE.Vector3(2, 0, 3), shipObject: () => { const o = new THREE.Object3D(); o.rotation.y = 0.6; return o; }, showShipHp: () => {}, sfx: (n: SfxName) => void sounds.push(n) };
    const pool = new ParticlePool(150);
    const layer = new CardFxLayer(h, pool);
    const r = play(defId, opts);
    const cue = planEffects(r.events, r.before, r.after, 1).cues.find((c) => c.kind === "cardFx")!;
    if (cue.kind !== "cardFx") throw new Error("cardFx がない");
    const p = layer.cast(cue);
    for (let t = 0; t < secs; t += 0.05) {
      p.update(t, 0.05);
      layer.update(0.05);
      pool.update(0.05);
    }
    const meshes = () => layer.group.children.filter((c) => c !== layer.persistPool.group).length;
    return { ...r, layer, pool, cue, sounds, meshes };
  }
  const goldMines = (s: GameState, me: number) => {
    for (const m of Object.values(s.mines)) if (m.kind === "gold") m.owner = me;
  };

  it("残り 7 枚はカードごとに見た目と音が決まっている", () => {
    expect(["iron_shortage", "powder_boom", "golden_tide", "tidal_current", "ceasefire", "big_guns", "torpedo_warfare"].map((d) => cardFx(d).cast)).toEqual(["glow", "powder", "goldglow", "current", "shield", "turret", "torpwake"]);
    expect(["iron_shortage", "powder_boom", "golden_tide", "tidal_current", "big_guns", "torpedo_warfare"].map((d) => cardFx(d).sound)).toEqual(["warn", "thud", "coin", "gust", "turret", "splash"]);
    expect(["powder_boom", "iron_shortage"].map((d) => cardFx(d).persist)).toEqual([undefined, undefined]);
  });

  it("火薬景気: 樽が 3 つ母港の上に浮かぶ。持続の演出はなし(市場の色で示す)", () => {
    const r = run("powder_boom");
    expect(r.sounds).toEqual(["thud"]);
    expect(r.meshes()).toBeGreaterThanOrEqual(4); // 樽 3 + 輪
    expect(persistentItems(r.after)).toEqual([]);
    r.layer.clearTransient();
    expect(r.meshes()).toBe(0);
  });

  it("鉄不足: 盤面には出さない(帯と警告音だけ)。持続もなし", () => {
    const { before, after, events } = play("iron_shortage");
    expect(planEffects(events, before, after, 1).cues.map((c) => c.kind)).toEqual(["cardCast"]);
    expect(persistentItems(after)).toEqual([]);
  });

  it("黄金の潮: 自分の金鉱山が順に光り(輪が時間差で出る)、持続は鉱山ごとの脈打つ光の置物", () => {
    const r = run("golden_tide", { setup: (s, me) => goldMines(s, me) }, 0.05);
    const mines = Object.values(r.after.mines).filter((m) => m.kind === "gold" && m.owner === r.me);
    expect(mines.length).toBeGreaterThan(1);
    expect(r.cue.units).toHaveLength(mines.length);
    expect(r.sounds).toEqual(["coin"]);
    const rings = r.layer.group.children.filter((c) => c instanceof THREE.Mesh) as THREE.Mesh[];
    expect(rings).toHaveLength(Math.min(mines.length, CAST_UNIT_CAP));
    expect(rings.filter((m) => m.visible)).toHaveLength(1); // 最初の 1 つだけ。残りは順に
    const items = persistentItems(r.after);
    expect(items.map((i) => i.look)).toEqual(mines.map(() => "pulse").slice(0, PERSIST_CAP));
    const layer = new CardFxLayer({ tileWorld: () => new THREE.Vector3(), shipObject: () => null, showShipHp: () => {} }, new ParticlePool(20));
    layer.sync(items);
    layer.update(0.1);
    expect(layer.group.children.filter((c) => c !== layer.persistPool.group && c.children.some((x) => x instanceof THREE.Sprite))).toHaveLength(Math.min(mines.length, PERSIST_CAP));
    layer.dispose();
  });

  it("潮流: 全艦の下を青い流れが走る(音 gust)。持続は流れの線", () => {
    const r = run("tidal_current", {}, 0.5);
    expect(r.cue.units.length).toBe(queries.shipsOf(r.after, r.me).length);
    expect(r.sounds).toEqual(["gust"]);
    expect(r.pool.active).toBeGreaterThan(0);
    expect(new Set(persistentItems(r.after).map((i) => i.look))).toEqual(new Set(["current"]));
  });

  it("水雷戦: 雷撃のある艦だけ。白い輪が時間差で 3 つ(音 splash)。持続は航跡", () => {
    const r = run("torpedo_warfare", {}, 0.05);
    expect(r.cue.units).toHaveLength(1);
    const rings = r.layer.group.children.filter((c) => c instanceof THREE.Mesh) as THREE.Mesh[];
    expect(rings).toHaveLength(3);
    expect(rings.filter((m) => m.visible)).toHaveLength(1);
    for (let t = 0; t < 0.6; t += 0.05) r.layer.update(0.05);
    expect(rings.filter((m) => m.visible).length).toBeGreaterThanOrEqual(2);
    expect(r.sounds).toEqual(["splash"]);
    expect(new Set(persistentItems(r.after).map((i) => i.look))).toEqual(new Set(["wake"]));
  });

  it("大艦巨砲: ATK 14 以上の艦だけ。砲塔が光る(音 turret)。持続は砲口の金の火", () => {
    const big = Object.values(SHIP_CLASSES).find((c) => c.atk >= 14 && c.id.startsWith("g_"))?.id ?? Object.values(SHIP_CLASSES).find((c) => c.atk >= 14)!.id;
    const r = run("big_guns", { setup: (s, me) => (queries.shipsOf(s, me)[0]!.classId = big) }, 0.4);
    expect(r.cue.units).toHaveLength(1);
    expect(r.sounds).toEqual(["turret"]);
    expect(r.pool.active).toBeGreaterThan(0);
    expect(new Set(persistentItems(r.after).map((i) => i.look))).toEqual(new Set(["ember"]));
  });

  it("停戦交渉: 白い光が母港から湧き、膜が持続。上書きされたら薄れて消える", () => {
    const r = run("ceasefire", {}, 0.5);
    expect(r.pool.active).toBeGreaterThan(0);
    expect(persistentItems(r.after).map((i) => i.look)).toEqual(["shield"]);
  });
});

describe("就役・占領の演出(C4)", () => {
  it("就役: ShipLaunched で pop(launch)。見えない艦(盤面にない)は出さない", () => {
    const s = game();
    const ship = Object.values(s.ships)[0]!;
    const ev: GameEvent[] = [{ type: "ShipLaunched", player: ship.owner, shipId: ship.id, classId: ship.classId, pos: ship.pos }];
    const p = planEffects(ev, s, s, 1);
    expect(p.cues).toEqual([{ kind: "pop", at: 0, dur: EFFECT_TIMES.pop, mode: "launch", player: ship.owner, tile: ship.pos }]);
    const hidden = structuredClone(s);
    delete hidden.ships[ship.id];
    expect(planEffects(ev, s, hidden, 1).cues).toEqual([]);
    expect(planEffects(ev, s, s, 0).cues).toEqual([]);
  });

  it("占領: MineCaptured で pop(capture) が鉱山のマスに出る。続く演出は少し待つ", () => {
    const s = game();
    const m = Object.values(s.mines)[0]!;
    const ev: GameEvent[] = [{ type: "MineCaptured", mineId: m.id, player: 0, previousOwner: null }];
    const p = planEffects(ev, s, s, 1);
    expect(p.cues).toMatchObject([{ kind: "pop", mode: "capture", player: 0, tile: m.pos }]);
  });

  it("層: pop は輪と粒子を出し、占領の輪は時間差", () => {
    const pool = new ParticlePool(60);
    const layer = new CardFxLayer({ tileWorld: () => new THREE.Vector3(), shipObject: () => null, showShipHp: () => {} }, pool);
    layer.pop(new THREE.Vector3(1, 0, 1), "launch", 0x3b82f6);
    layer.update(0.05);
    pool.update(0.05);
    expect(pool.active).toBeGreaterThan(0);
    layer.clearTransient();
    layer.pop(new THREE.Vector3(1, 0, 1), "capture", 0x3b82f6);
    const rings = layer.group.children.filter((c) => c instanceof THREE.Mesh) as THREE.Mesh[];
    expect(rings).toHaveLength(2);
    expect(rings.filter((r) => r.visible)).toHaveLength(1);
    layer.dispose();
  });
});
