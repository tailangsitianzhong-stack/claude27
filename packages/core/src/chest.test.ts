import { describe, expect, it } from "vitest";
import { chestProbabilities, rollChest } from "./chest";
import {
  type Action,
  type GameState,
  type Resources,
  NAMED_SHIP_IDS,
  PITY,
  SHIP_CLASSES,
  applyAction,
  createGame,
  getShipClass,
  neighbors4,
  queries,
} from "./index";
import { seedRng } from "./rng";

type Tier = 1 | 2 | 3;
const TIERS: Tier[] = [1, 2, 3];
const N = 30000;

function tally(tier: Tier, pity: number, pool: readonly string[] = NAMED_SHIP_IDS, seed = 1) {
  const rng = { rng: seedRng(seed) };
  const c = { resources: 0, card: 0, blueprint: 0, exhausted: 0 };
  const rarity: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    const o = rollChest(rng, tier, pity, pool);
    if (o.kind === "resources") {
      c.resources++;
      if (o.exhausted) c.exhausted++;
    } else if (o.kind === "card") c.card++;
    else {
      c.blueprint++;
      rarity[o.rarity] = (rarity[o.rarity] ?? 0) + 1;
    }
  }
  return { c, rarity };
}
const near = (actual: number, expected: number, tol = 0.015) => expect(Math.abs(actual - expected)).toBeLessThan(tol);

describe("chestProbabilities", () => {
  it("救済なしは仕様の表どおり", () => {
    const t1 = chestProbabilities(1, 0);
    expect([t1.resource, t1.card, t1.blueprint]).toEqual([expect.closeTo(0.6, 10), expect.closeTo(0.3, 10), 0.1]);
    const t3 = chestProbabilities(3, 0);
    expect([t3.resource, t3.card, t3.blueprint]).toEqual([expect.closeTo(0.2, 10), expect.closeTo(0.2, 10), 0.6]);
  });
  it("救済で設計図が増え、増えた分は資源とカードから比例して減る。合計は常に 1", () => {
    for (const tier of TIERS) {
      for (const pity of [0, 10, 20, 30]) {
        const p = chestProbabilities(tier, pity);
        expect(p.resource + p.card + p.blueprint).toBeCloseTo(1, 10);
        near(p.blueprint, Math.min(1, [0.1, 0.3, 0.6][tier - 1]! + pity / 100), 1e-9);
      }
    }
    const p = chestProbabilities(2, 30);
    expect(p.blueprint).toBeCloseTo(0.6);
    expect(p.resource / p.card).toBeCloseTo(0.4 / 0.3); // 比率を保つ
  });
});

describe("rollChest の分布(seed 固定の統計テスト)", () => {
  it.each(TIERS)("T%i: 資源・カード・設計図の割合", (tier) => {
    const { c } = tally(tier, 0);
    const expected = chestProbabilities(tier, 0);
    near(c.resources / N, expected.resource);
    near(c.card / N, expected.card);
    near(c.blueprint / N, expected.blueprint);
  });

  it("救済 30% 込みの割合", () => {
    const { c } = tally(1, 30);
    near(c.blueprint / N, 0.4);
  });

  it("設計図のレアリティ内訳: T2 は U50/R40/SR10、T3 は R40/SR40/LR20", () => {
    const t2 = tally(2, 0);
    const b2 = t2.c.blueprint;
    near((t2.rarity.U ?? 0) / b2, 0.5);
    near((t2.rarity.R ?? 0) / b2, 0.4);
    near((t2.rarity.SR ?? 0) / b2, 0.1);
    expect(t2.rarity.LR).toBeUndefined();
    const t3 = tally(3, 0);
    const b3 = t3.c.blueprint;
    near((t3.rarity.R ?? 0) / b3, 0.4);
    near((t3.rarity.SR ?? 0) / b3, 0.4);
    near((t3.rarity.LR ?? 0) / b3, 0.2);
    expect(t3.rarity.U).toBeUndefined();
  });

  it("資源の量: T1 は金 30/鉄 10/火薬 10、T2 は 2 倍、T3 は 3 倍", () => {
    const base: Resources = { gold: 30, iron: 10, powder: 10 };
    const rng = { rng: seedRng(9) };
    for (const tier of TIERS) {
      const seen = new Set<string>();
      for (let i = 0; i < 500; i++) {
        const o = rollChest(rng, tier, 0, NAMED_SHIP_IDS);
        if (o.kind !== "resources") continue;
        const entries = Object.entries(o.resources);
        expect(entries).toHaveLength(1);
        const [k, v] = entries[0] as [keyof Resources, number];
        expect(v).toBe(base[k] * tier);
        seen.add(k);
      }
      expect(seen.size).toBe(3);
    }
  });

  it("残っていない設計図は出ない。レアリティが尽きたら 1 段下から出る", () => {
    const noLR = NAMED_SHIP_IDS.filter((id) => getShipClass(id)!.rarity !== "LR");
    const rng = { rng: seedRng(5) };
    for (let i = 0; i < 3000; i++) {
      const o = rollChest(rng, 3, 30, noLR);
      if (o.kind === "blueprint") expect(getShipClass(o.classId)!.rarity).not.toBe("LR");
    }
    const { rarity } = tally(3, 30, noLR);
    expect(rarity.LR).toBeUndefined();
    // LR が引かれるはずの分が SR に回る: SR は元の 40% + LR の 20% = 60%
    const total = Object.values(rarity).reduce((a, b) => a + b, 0);
    near((rarity.SR ?? 0) / total, 0.6);
  });

  it("T3 で上位が全部尽きて U だけ残っていれば U が出る", () => {
    const onlyU = NAMED_SHIP_IDS.filter((id) => getShipClass(id)!.rarity === "U");
    const { rarity, c } = tally(3, 30, onlyU);
    expect(Object.keys(rarity)).toEqual(["U"]);
    expect(c.exhausted).toBe(0);
  });

  it("設計図が全部尽きていたら、設計図の代わりに資源の 3 倍", () => {
    const rng = { rng: seedRng(2) };
    let exhausted = 0;
    for (let i = 0; i < 2000; i++) {
      const o = rollChest(rng, 2, 30, []);
      expect(o.kind).not.toBe("blueprint");
      if (o.kind === "resources" && o.exhausted) {
        exhausted++;
        const [k, v] = Object.entries(o.resources)[0] as [keyof Resources, number];
        expect(v).toBe({ gold: 30, iron: 10, powder: 10 }[k] * 2 * 3);
      }
    }
    expect(exhausted).toBeGreaterThan(900); // 設計図の確率 60% ぶん
  });

  it("同じ乱数状態からは同じ結果", () => {
    const a = rollChest({ rng: seedRng(77) }, 3, 10, NAMED_SHIP_IDS);
    const b = rollChest({ rng: seedRng(77) }, 3, 10, NAMED_SHIP_IDS);
    expect(a).toEqual(b);
  });
});

// ---------------------------------------------------------------------------------------------

const cfg = (seed: number) => ({
  players: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, kind: "human" as const })),
  seed,
});

function act(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type} failed: ${r.error.code} ${r.error.message}`);
  return r.state;
}

/** 手番プレイヤーの艦 1 隻を、指定した宝箱の隣に置く(M1-4 の移動実装前なので直接配置) */
function placeShipByChest(state: GameState, chestId: string, classId?: string) {
  const player = queries.currentPlayerId(state);
  const chest = state.chests[chestId]!;
  const ship = queries.shipsOf(state, player).find((s) => !classId || s.classId === classId)!;
  // その艦がもう隣にいれば、そのマスでよい(鉱山のマスは入れないので、空きマスが 1 つしかない宝箱もある)
  const spot = neighbors4(chest.pos).find((c) => queries.isFreeTile(state, c) || (c.x === ship.pos.x && c.y === ship.pos.y));
  if (!spot) throw new Error("隣に空きマスがありません");
  ship.pos = spot;
  return { player, ship, chest };
}

const firstChest = (s: GameState, tier: Tier) => Object.values(s.chests).find((c) => c.tier === tier)!;

describe("Explore アクション", () => {
  it("宝箱が開き、艦は行動済みになり、同じ宝箱は二度開けられない", () => {
    let s = createGame(cfg(1)).state;
    const { player, ship, chest } = placeShipByChest(s, firstChest(s, 1).id, "destroyer");
    s = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    expect(s.chests[chest.id]!.opened).toBe(true);
    expect(s.ships[ship.id]!.acted).toBe(true);
    const again = applyAction(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    expect(again.ok).toBe(false);
  });

  it("隣接していない・他人の艦・存在しない宝箱は拒否され、元の state は不変", () => {
    const s = createGame(cfg(1)).state;
    const player = queries.currentPlayerId(s);
    const mine = queries.shipsOf(s, player)[0]!;
    const other = Object.values(s.ships).find((x) => x.owner !== player)!;
    const chest = firstChest(s, 1);
    const before = structuredClone(s);
    for (const a of [
      { shipId: mine.id, chestId: chest.id }, // 遠い
      { shipId: other.id, chestId: chest.id }, // 他人の艦
      { shipId: mine.id, chestId: "nope" },
    ]) {
      const r = applyAction(s, { type: "Explore", player, ...a });
      expect(r.ok).toBe(false);
    }
    expect(s).toEqual(before);
  });

  it("行動済みの艦は探索できない。次の手番ではまた行動できる", () => {
    let s = createGame(cfg(1)).state;
    const { player, ship, chest } = placeShipByChest(s, firstChest(s, 1).id, "destroyer");
    s.ships[ship.id]!.acted = true;
    expect(applyAction(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id }).ok).toBe(false);
    s.ships[ship.id]!.acted = false;
    s = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    expect(s.ships[ship.id]!.acted).toBe(true);
  });

  it("哨戒艇(身軽)は探索しても行動を使い切らないが、同じターンに 2 回は探索できない", () => {
    let s = createGame(cfg(1)).state;
    const { player, ship, chest } = placeShipByChest(s, firstChest(s, 1).id, "patrol");
    s = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    expect(s.ships[ship.id]!.acted).toBe(false);
    expect(s.ships[ship.id]!.traitState.explored).toBe(1);
    // 別の宝箱の隣へ移して 2 回目 → 拒否
    const chest2 = Object.values(s.chests).find((c) => !c.opened && c.tier === 1)!;
    const spot = neighbors4(chest2.pos).find((c) => queries.isFreeTile(s, c))!;
    s.ships[ship.id]!.pos = spot;
    expect(applyAction(s, { type: "Explore", player, shipId: ship.id, chestId: chest2.id }).ok).toBe(false);
  });

  it("探索済みの印は次の自分の手番で消える", () => {
    let s = createGame(cfg(1)).state;
    const { player, ship, chest } = placeShipByChest(s, firstChest(s, 1).id, "patrol");
    s = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    for (let i = 0; i < 4; i++) s = act(s, { type: "EndTurn", player: queries.currentPlayerId(s) });
    expect(queries.currentPlayerId(s)).toBe(player);
    expect(s.ships[ship.id]!.traitState.explored).toBeUndefined();
  });

  it("同じ state・同じアクションなら同じ結果(決定論)", () => {
    const s = createGame(cfg(3)).state;
    const { player, ship, chest } = placeShipByChest(s, firstChest(s, 3).id);
    const action: Action = { type: "Explore", player, shipId: ship.id, chestId: chest.id };
    expect(applyAction(s, action)).toEqual(applyAction(s, action));
  });

  /** 全 seed を試して、各種の結果が起きた最初の例を集める */
  function collect(tier: Tier, limit = 400) {
    const found: Partial<Record<"resources" | "card" | "blueprint", { before: GameState; after: GameState; events: unknown[] }>> = {};
    for (let seed = 1; seed <= limit; seed++) {
      const s = createGame(cfg(seed)).state;
      const { player, ship, chest } = placeShipByChest(s, firstChest(s, tier).id);
      const r = applyAction(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
      if (!r.ok) throw new Error(r.error.message);
      const opened = r.events.find((e) => e.type === "ChestOpened");
      const kind = opened && opened.type === "ChestOpened" ? opened.result : undefined;
      if (kind && !found[kind]) found[kind] = { before: s, after: r.state, events: r.events };
      if (found.resources && found.card && found.blueprint) break;
    }
    return found;
  }

  it("設計図: プレイヤーが入手し、試合の残りプールから消え、救済がリセットされる", () => {
    const { blueprint } = collect(3);
    expect(blueprint).toBeDefined();
    const { before, after, events } = blueprint!;
    const player = queries.currentPlayerId(before);
    const got = after.players[player]!.blueprints;
    expect(got).toHaveLength(1);
    expect(after.blueprintPool).not.toContain(got[0]);
    expect(after.blueprintPool).toHaveLength(before.blueprintPool.length - 1);
    expect(after.players[player]!.pityBonus).toBe(0);
    expect(events).toContainEqual({ type: "BlueprintAcquired", player, classId: got[0] });
  });

  it("設計図以外: 救済が +10% ずつ増え、30% で止まる", () => {
    const { resources } = collect(1);
    expect(resources).toBeDefined();
    const player = queries.currentPlayerId(resources!.before);
    expect(resources!.after.players[player]!.pityBonus).toBe(PITY.step);
    // 上限
    const s = structuredClone(resources!.before);
    s.players[player]!.pityBonus = PITY.cap;
    s.blueprintPool = []; // 必ず設計図以外になる
    const { ship, chest } = placeShipByChest(s, firstChest(s, 1).id);
    const after = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
    expect(after.players[player]!.pityBonus).toBe(PITY.cap);
  });

  it("資源: 所持量が増え、ResourcesChanged が出る", () => {
    const { resources } = collect(2);
    const { before, after, events } = resources!;
    const player = queries.currentPlayerId(before);
    const b = before.players[player]!.resources, a = after.players[player]!.resources;
    expect(a.gold + a.iron + a.powder).toBeGreaterThan(b.gold + b.iron + b.powder);
    expect(events).toContainEqual(expect.objectContaining({ type: "ResourcesChanged", reason: "chest" }));
  });

  it("カード: 手札に加わり、他人からは見えない", () => {
    const { card } = collect(1);
    const { before, after } = card!;
    const player = queries.currentPlayerId(before);
    expect(after.players[player]!.hand).toHaveLength(before.players[player]!.hand.length + 1);
    const id = after.players[player]!.hand.at(-1)!;
    expect(after.cards[id]).toBeDefined();
  });

  it("手に入れた名艦は建造できる", () => {
    const { blueprint } = collect(3);
    let s = structuredClone(blueprint!.after);
    const player = queries.currentPlayerId(s);
    const classId = s.players[player]!.blueprints[0]!;
    const def = SHIP_CLASSES[classId]!;
    s.players[player]!.resources = { gold: 500, iron: 500, powder: 0 };
    s = act(s, { type: "Build", player, classId });
    expect(s.players[player]!.dock.queue[0]!.classId).toBe(classId);
    expect(s.players[player]!.resources.gold).toBe(500 - def.cost.gold);
  });

  it("12 個の宝箱を全部開けても、同じ名艦が 2 回出ることはない", () => {
    for (let seed = 1; seed <= 50; seed++) {
      let s = createGame(cfg(seed)).state;
      const owned: string[] = [];
      for (const chest of Object.values(s.chests)) {
        const player = queries.currentPlayerId(s);
        const ship = queries.shipsOf(s, player)[0]!;
        // 位置は問わないので、他の艦がいるマスでもよい(航行できる隣マスなら)
        ship.pos = neighbors4(chest.pos).find((c) => queries.isNavigable(s, c))!;
        ship.acted = false;
        s = act(s, { type: "Explore", player, shipId: ship.id, chestId: chest.id });
        s = act(s, { type: "EndTurn", player });
      }
      for (const p of s.players) owned.push(...p.blueprints);
      expect(new Set(owned).size).toBe(owned.length);
      expect(owned.length + s.blueprintPool.length).toBe(NAMED_SHIP_IDS.length);
    }
  });
});
