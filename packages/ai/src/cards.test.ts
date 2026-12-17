import { describe, expect, it } from "vitest";
import { type GameState, type Ship, SHIP_CLASSES, applyAction, createGame, getLegalActions, queries } from "@kantai/core";
import { decide, playAiTurn, POLICY } from "./policy";

// 指揮官の選択は commander.test.ts で見る。ここではカードだけを見たいので選ばない設定にする
const NOCMD = { ...POLICY, commander: "none" };

/** 全面が海の 2 人戦。艦は初期配置を消して、必要なものだけ置く */
function openSea(seed = 1): GameState {
  const s = createGame({ seed, players: [0, 1].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
  s.map.terrain = s.map.terrain.map((t) => (t === "hq" ? "hq" : "sea"));
  s.turnOrder = [0, 1];
  s.turnIndex = 0;
  for (const sh of Object.values(s.ships)) delete s.ships[sh.id];
  for (const m of Object.values(s.mines)) m.owner = null;
  for (const p of s.players) {
    p.resources = { gold: 300, iron: 100, powder: 100 };
    p.hand = [];
  }
  // ドックを埋めて、建造・拡張に金を使わせない(カードの判断だけを見る)
  const order = { classId: "patrol", remaining: 3, paid: { iron: 0, gold: 0 } };
  s.players[0]!.dock = { slots: 2, queue: [order, { ...order }] };
  return s;
}
let n = 0;
function put(s: GameState, owner: number, classId: string, x: number, y: number, patch: Partial<Ship> = {}): Ship {
  const ship: Ship = { id: `x${++n}`, owner, classId, pos: { x, y }, hp: SHIP_CLASSES[classId]!.hp, moveUsed: 0, acted: false, traitState: {}, ...patch };
  s.ships[ship.id] = ship;
  return ship;
}
function give(s: GameState, pid: number, defId: string): string {
  const id = `c${++n}`;
  s.cards[id] = { id, defId };
  s.players[pid]!.hand.push(id);
  return id;
}
const defOf = (s: GameState, a: ReturnType<typeof decide>) => (a.type === "PlayCard" ? s.cards[a.cardId]!.defId : a.type);

describe("AI のカード使用", () => {
  it("傷ついた大型艦には緊急修理を出し、満タンの艦には出さない", () => {
    const s = openSea();
    const ship = put(s, 0, "old_battleship", 10, 10, { hp: 20 });
    give(s, 0, "emergency_repair");
    const a = decide(s, 0, NOCMD);
    expect(a).toMatchObject({ type: "PlayCard", target: { shipId: ship.id } });
    s.ships[ship.id]!.hp = SHIP_CLASSES.old_battleship!.hp;
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("emergency_repair");
  });

  it("一斉射撃は、撃てる艦が 2 隻以上いるときだけ。出したあとは重ねて出さない", () => {
    const s = openSea();
    put(s, 0, "cruiser", 10, 10);
    put(s, 1, "old_battleship", 12, 10, { hp: 20 });
    give(s, 0, "salvo");
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("salvo"); // 撃てる艦が 1 隻
    put(s, 0, "cruiser", 10, 11);
    const a = decide(s, 0, NOCMD);
    expect(defOf(s, a)).toBe("salvo");
    const r = applyAction(s, a);
    expect(r.ok).toBe(true);
    if (r.ok) {
      give(r.state, 0, "salvo");
      expect(defOf(r.state, decide(r.state, 0, NOCMD))).not.toBe("salvo");
    }
  });

  it("徹甲弾は、装甲の厚い敵を撃てる艦に出す", () => {
    const s = openSea();
    const me = put(s, 0, "cruiser", 10, 10);
    put(s, 1, "musashi", 12, 10);
    give(s, 0, "armor_piercing");
    expect(decide(s, 0, NOCMD)).toMatchObject({ type: "PlayCard", target: { shipId: me.id } });
  });

  it("狙われて沈みそうな艦には煙幕を出す。離れていれば出さない", () => {
    const s = openSea();
    const me = put(s, 0, "cruiser", 10, 10, { hp: 20 });
    put(s, 1, "old_battleship", 12, 10);
    give(s, 0, "smoke");
    expect(decide(s, 0, NOCMD)).toMatchObject({ type: "PlayCard", target: { shipId: me.id } });
    s.ships[me.id]!.pos = { x: 30, y: 30 };
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("smoke");
  });

  it("機雷は、敵の大型艦が母港へ向かう道すじに置き、上限を超えて置かない", () => {
    const s = openSea();
    const hq = s.players[0]!.hq.pos;
    put(s, 0, "cruiser", hq.x + 1, hq.y + 1);
    put(s, 1, "old_battleship", hq.x + 6, hq.y + 6);
    give(s, 0, "mine_laying");
    const a = decide(s, 0, NOCMD);
    expect(a).toMatchObject({ type: "PlayCard", target: { tile: expect.anything() } });
    s.traps = Object.fromEntries([1, 2, 3].map((i) => [`t${i}`, { id: `t${i}`, owner: 0, pos: { x: i, y: 0 }, damage: 15 }]));
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("mine_laying");
  });

  it("カードを使う手も getLegalActions に含まれ、AI の手番が最後まで通る", () => {
    for (const seed of [21, 22, 23]) {
      let s = createGame({ seed, players: [0, 1, 2].map((i) => ({ name: `AI${i}`, kind: "ai" as const })) }).state;
      let played = 0;
      for (let step = 0; step < 150 && s.status === "playing"; step++) {
        const cur = queries.currentPlayerId(s);
        const r = playAiTurn(s, cur);
        expect(r.errors).toBe(0);
        for (const a of r.actions) if (a.type === "PlayCard") played++;
        s = r.state;
      }
      expect(played).toBeGreaterThan(0);
      if (s.status === "playing") expect(getLegalActions(s, queries.currentPlayerId(s)).length).toBeGreaterThan(0);
    }
  });

  it("フィールド(M12): 嵐は敵の艦が迫るときに出し、黄金の潮は自分の金鉱山があるときに出す", () => {
    const s = openSea();
    put(s, 0, "cruiser", 10, 10, { acted: true, moveUsed: 6 });
    give(s, 0, "storm");
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("storm");
    for (let i = 0; i < 3; i++) put(s, 1, "destroyer", 14, 9 + i);
    expect(defOf(s, decide(s, 0, NOCMD))).toBe("storm");
    s.field = { defId: "storm", owner: 0, remainingOwnerTurns: 3 };
    expect(defOf(s, decide(s, 0, NOCMD))).not.toBe("storm"); // 同じ札は重ねない
    const t = openSea();
    give(t, 0, "golden_tide");
    expect(defOf(t, decide(t, 0, NOCMD))).not.toBe("golden_tide");
    Object.values(t.mines).filter((m) => m.kind === "gold").slice(0, 2).forEach((m) => (m.owner = 0));
    expect(defOf(t, decide(t, 0, NOCMD))).toBe("golden_tide");
  });

  it("手札が上限 − 1 を超えたら、残す価値の低い札から売る(M12 からフィールドも残す)", () => {
    const s = openSea();
    give(s, 0, "fog");
    give(s, 0, "smoke");
    expect(decide(s, 0, NOCMD).type).toBe("EndTurn");
    s.players[0]!.hand = [];
    const keep = ["smoke", "emergency_repair", "salvo", "boost"].map((d) => give(s, 0, d));
    expect(decide(s, 0, NOCMD).type).toBe("EndTurn"); // 4 枚なら売らない
    const tidal = give(s, 0, "tidal_current");
    expect(decide(s, 0, NOCMD)).toEqual({ type: "SellCard", player: 0, cardId: tidal });
    expect(keep).toHaveLength(4);
  });
});
