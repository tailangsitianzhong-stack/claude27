import { describe, expect, it } from "vitest";
import { type GameState, HIDDEN, queries, shipVisibleTo } from "@kantai/core";
import { AI_STEP_MS, type ClientMsg, type ServerMsg } from "./protocol";
import { type Conn, OFFLINE_GRACE_MS, Room, type Transport } from "./room";

const TURN = 120_000;

/** 偽の通信: 接続の一覧と、接続ごとに届いた電文を持つ */
class FakeIo implements Transport {
  list: Conn[] = [];
  inbox = new Map<string, ServerMsg[]>();
  conns() {
    return this.list.map((c) => ({ ...c }));
  }
  send(id: string, msg: ServerMsg) {
    this.inbox.get(id)!.push(structuredClone(msg));
  }
  bind(id: string, seat: number | null) {
    this.list.find((c) => c.id === id)!.seat = seat;
  }
  open(id: string) {
    this.list.push({ id, seat: null });
    this.inbox.set(id, []);
  }
  drop(id: string) {
    const c = this.list.find((x) => x.id === id)!;
    this.list = this.list.filter((x) => x.id !== id);
    return c.seat;
  }
  /** その接続に届いた、最後の type の電文 */
  last<T extends ServerMsg["t"]>(id: string, t: T): Extract<ServerMsg, { t: T }> | undefined {
    return [...this.inbox.get(id)!].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined;
  }
  clear() {
    for (const k of this.inbox.keys()) this.inbox.set(k, []);
  }
}

/** 準備中の人が全員、候補の先頭を選ぶ(国の段階 → 指揮官の段階の順に、両方) */
function pickAll(io: FakeIo, send: (id: string, msg: ClientMsg) => void) {
  for (const stage of ["nation", "commander"] as const) {
    for (const c of io.list) {
      const prep = io.last(c.id, "prep");
      if (!prep || prep.stage !== stage || prep.mine !== null || prep.offers.length === 0) continue;
      send(c.id, stage === "nation" ? { t: "pick", nation: prep.offers[0]! } : { t: "pick", commander: prep.offers[0]! });
    }
  }
}

let tokenN = 0;
function setup() {
  const io = new FakeIo();
  const room = new Room("ABCDE", null, io, { turnTimeMs: TURN, newToken: () => `tok${++tokenN}`, randomSeed: () => 0.5 });
  let now = 1_000_000;
  const send = (id: string, msg: ClientMsg) => room.handle(id, msg, now);
  const join = (id: string, name: string, create = false) => {
    io.open(id);
    send(id, { t: "hello", name, create });
  };
  const close = (id: string) => room.closed(id, io.drop(id), now);
  const clock = {
    get now() {
      return now;
    },
    set now(t: number) {
      now = t;
    },
  };
  /** 次の alarm の時刻まで進めて alarm を呼ぶ */
  const tick = () => {
    const t = room.nextAlarm();
    if (t === null) throw new Error("alarm がない");
    now = Math.max(now, t);
    return room.alarm(now);
  };
  return { io, room, send, join, close, clock, tick };
}

describe("待合室", () => {
  it("作る → 入る → CPU を足す → 部屋主だけが始められる", () => {
    const { io, room, send, join } = setup();
    join("a", "Alice", true);
    expect(io.last("a", "welcome")).toMatchObject({ code: "ABCDE", seat: 0 });
    join("b", "Bob");
    expect(io.last("a", "lobby")!.seats.map((s) => s.name)).toEqual(["Alice", "Bob"]);
    expect(io.last("b", "lobby")).toMatchObject({ host: 0, you: 1 });
    send("b", { t: "cpu", add: true });
    expect(io.last("b", "error")!.message).toContain("部屋主");
    send("a", { t: "cpu", add: true });
    expect(io.last("b", "lobby")!.seats.map((s) => s.kind)).toEqual(["human", "human", "cpu"]);
    send("b", { t: "start" });
    expect(room.data!.phase).toBe("lobby");
    send("a", { t: "start", seed: 7 });
    expect(room.data!.phase).toBe("prep");
    pickAll(io, send);
    expect(room.data!.phase).toBe("playing");
    expect(room.data!.state!.players.map((p) => p.kind)).toEqual(["human", "human", "ai"]);
  });

  it("無い部屋には入れない。使われている部屋コードでは作れない。試合中の部屋には新しく入れない", () => {
    const { io, send, join } = setup();
    join("x", "X");
    expect(io.last("x", "error")).toMatchObject({ fatal: true });
    join("a", "A", true);
    join("b", "B", true);
    expect(io.last("b", "error")!.message).toContain("使われています");
    io.open("c");
    send("c", { t: "hello", name: "C" });
    send("a", { t: "start" });
    join("d", "D");
    expect(io.last("d", "error")!.message).toContain("試合中");
  });

  it("待合室で抜けた人の席は消え、後ろの席が詰まる。部屋主が抜けたら次の人が部屋主", () => {
    const { io, room, join, close } = setup();
    join("a", "A", true);
    join("b", "B");
    join("c", "C");
    close("a");
    expect(room.data!.seats.map((s) => s.name)).toEqual(["B", "C"]);
    expect(io.list.find((c) => c.id === "c")!.seat).toBe(1);
    expect(io.last("c", "lobby")).toMatchObject({ host: 0, you: 1 });
  });

  it("名前は 10 文字まで、タグの文字は落とす", () => {
    const { room, join } = setup();
    join("a", "<b>とても長い名前ですよね</b>", true);
    expect(room.data!.seats[0]!.name).toBe("bとても長い名前です");
  });
});

describe("準備(試合前に国 → 指揮官を選ぶ)", () => {
  /** 国の段階 */
  function inNationPrep() {
    const t = setup();
    t.join("a", "A", true);
    t.join("b", "B");
    t.send("a", { t: "cpu", add: true });
    t.send("a", { t: "start", seed: 11 });
    return t;
  }
  /** 指揮官の段階(a は英国、b はドイツを選んだ後) */
  function inPrep() {
    const t = inNationPrep();
    t.send("a", { t: "pick", nation: "UK" });
    t.send("b", { t: "pick", nation: "DE" });
    return t;
  }

  it("開始でまず国の段階: 選べる国すべてが届き、CPU は先に決まっている。何を選んだかは伏せる", () => {
    const { io, room, send } = inNationPrep();
    const a = io.last("a", "prep")!;
    expect(a).toMatchObject({ stage: "nation", you: 0, mine: null, done: [false, false, true], offers: ["JP", "US", "UK", "DE", "FR", "IT", "RU", "CN", "KR", "IN"] });
    expect(a.nations).toBeUndefined();
    send("a", { t: "pick", nation: "XX" as never });
    expect(io.last("a", "error")!.message).toContain("選べません");
    send("a", { t: "pick", commander: "x" });
    expect(io.last("a", "error")!.message).toContain("選べません");
    send("a", { t: "pick", nation: "JP" });
    expect(io.last("a", "prep")).toMatchObject({ stage: "nation", mine: "JP", done: [true, false, true] });
    expect(io.last("b", "prep")).toMatchObject({ stage: "nation", mine: null, done: [true, false, true] });
    send("a", { t: "pick", nation: "US" });
    expect(io.last("a", "error")!.message).toContain("もう選んで");
    send("b", { t: "pick", nation: "JP" }); // 重複してよい
    const b = io.last("b", "prep")!;
    expect(b.stage).toBe("commander");
    expect(b.nations).toEqual(["JP", "JP", room.data!.prep!.nations![2]]);
    expect(room.data!.prep!.deadline).toBeGreaterThan(0);
  });

  it("国の時間切れは、まだの人をランダムにして指揮官の段階へ。試合の国になる", () => {
    const { io, room, send, tick } = inNationPrep();
    send("a", { t: "pick", nation: "DE" });
    tick();
    expect(room.data!.prep!.stage).toBe("commander");
    expect(room.data!.prep!.nations!.every((n) => n !== null)).toBe(true);
    pickAll(io, send);
    expect(room.data!.phase).toBe("playing");
    const st = room.data!.state!;
    expect(st.players[0]!.nation).toBe("DE");
    expect(st.players.map((p) => p.nation)).toEqual(room.data!.state!.config.players.map((p) => p.nation));
    expect(Object.values(st.ships).filter((x) => x.owner === 0).map((x) => x.classId).sort()).toEqual(["de_destroyer", "de_patrol"]);
  });

  it("開始で準備に入り、各自に自分の候補 3 人だけが届く。CPU は先に決まっている", () => {
    const { io, room } = inPrep();
    expect(room.data!.phase).toBe("prep");
    const a = io.last("a", "prep")!;
    const b = io.last("b", "prep")!;
    expect(a).toMatchObject({ stage: "commander", you: 0, mine: null, done: [false, false, true] });
    expect(a.offers).toHaveLength(3);
    expect(b.offers).toEqual(room.data!.prep!.offers[1]);
    expect(a.leftMs).toBeGreaterThan(0);
    expect(io.last("a", "sync")).toBeUndefined();
  });

  it("選ぶと「選び終えた」だけが他人に届く(何を選んだかは伏せる)。変更・候補外は拒否。全員そろうと試合開始", () => {
    const { io, room, send } = inPrep();
    const offers = io.last("a", "prep")!.offers;
    send("a", { t: "pick", commander: "nope" });
    expect(io.last("a", "error")!.message).toContain("候補");
    send("a", { t: "pick", commander: offers[1]! });
    expect(io.last("a", "prep")).toMatchObject({ mine: offers[1], done: [true, false, true] });
    const b = io.last("b", "prep")!;
    expect(b.done).toEqual([true, false, true]);
    expect(b.mine).toBeNull();
    send("a", { t: "pick", commander: offers[0]! });
    expect(io.last("a", "error")!.message).toContain("もう選んで");
    const bo = io.last("b", "prep")!.offers;
    send("b", { t: "pick", commander: bo[2]! });
    expect(room.data!.phase).toBe("playing");
    const st = room.data!.state!;
    expect(st.players.map((p) => p.nation).slice(0, 2)).toEqual(["UK", "DE"]);
    expect(st.players.map((p) => p.commander?.defId)).toEqual([offers[1], bo[2], room.data!.state!.config.players[2]!.commander]);
    expect(st.players.every((p) => p.commander !== null)).toBe(true);
    expect(io.last("b", "sync")!.state.players[0]!.commander!.defId).toBe(offers[1]); // 始まったら全員に見える
  });

  it("制限時間が来たら、まだの人は候補からランダムで始まる", () => {
    const { io, room, send, tick } = inPrep();
    send("a", { t: "pick", commander: io.last("a", "prep")!.offers[0]! });
    expect(room.nextAlarm()).toBe(room.data!.prep!.deadline);
    tick();
    expect(room.data!.phase).toBe("playing");
    expect(room.data!.state!.players[1]!.commander!.defId).toBeTruthy();
    expect(room.data!.prep).toBeNull();
  });

  it("準備中に切断・再接続しても席は残り、戻ると準備の画面が届く", () => {
    const { io, room, close, join } = inPrep();
    const token = io.last("b", "welcome")!.token;
    close("b");
    expect(room.data!.seats).toHaveLength(3);
    expect(io.last("a", "presence")!.seats[1]!.online).toBe(false);
    io.open("b2");
    room.handle("b2", { t: "hello", name: "B", token }, 0);
    expect(io.last("b2", "prep")).toMatchObject({ stage: "commander", you: 1, mine: null });
    void join;
  });
});

describe("試合", () => {
  /** 部屋主(席 0)が先手になる seed で始める(手番順は seed で決まる) */
  function started(cpu = false, fog = false) {
    for (let seed = 1; ; seed++) {
      const t = setup();
      t.join("a", "A", true);
      if (cpu) t.send("a", { t: "cpu", add: true });
      else t.join("b", "B");
      t.send("a", { t: "start", seed, ...(fog ? { fog: true } : {}) });
      pickAll(t.io, t.send);
      if (queries.currentPlayerId(t.room.data!.state!) === 0) return t;
    }
  }

  it("開始時に全員へ sync。相手の手札と候補の指揮官は伏せる", () => {
    const { io } = started();
    const a = io.last("a", "sync")!;
    const b = io.last("b", "sync")!;
    expect(a.you).toBe(0);
    expect(b.you).toBe(1);
    expect(a.state.map.terrain.length).toBeGreaterThan(0);
    expect(b.state.players[0]!.hand.every((c) => c === HIDDEN)).toBe(true);
    expect(b.state.players[0]!.commanderOffers.every((c) => c === HIDDEN)).toBe(true);
    expect(b.state.players[1]!.hand.every((c) => c !== HIDDEN)).toBe(true);
    expect(a.turnLeftMs).toBe(TURN);
  });

  it("手番でない人・他人の名前での行動は拒否。正しい行動は全員に配られ、送った人にだけ reply が付く", () => {
    const { io, room, send } = started();
    send("b", { t: "act", id: 1, action: { type: "EndTurn", player: 1 } });
    expect(io.last("b", "error")).toMatchObject({ reply: 1, message: "相手の手番です" });
    send("b", { t: "act", id: 2, action: { type: "EndTurn", player: 0 } });
    expect(io.last("b", "error")).toMatchObject({ reply: 2 });
    send("a", { t: "act", id: 3, action: { type: "Buy", player: 0, item: "iron", qty: 99999 } });
    expect(io.last("a", "error")!.reply).toBe(3); // core のルールで拒否
    io.clear();
    send("a", { t: "act", id: 4, action: { type: "EndTurn", player: 0 } });
    const sa = io.last("a", "steps")!;
    const sb = io.last("b", "steps")!;
    expect(sa.reply).toBe(4);
    expect(sb.reply).toBeUndefined();
    expect(sa.steps[0]!.events.some((e) => e.type === "TurnEnded")).toBe(true);
    expect("map" in sa.steps[0]!.state).toBe(false);
    expect(queries.currentPlayerId(room.data!.state!)).toBe(1);
    expect(sb.turnLeftMs).toBe(TURN);
  });

  it("持ち時間が切れたら、サーバが手番を終わらせる", () => {
    const { io, room, tick, clock } = started();
    const t0 = clock.now;
    tick();
    expect(clock.now).toBe(t0 + TURN);
    const ev = io.last("b", "steps")!.steps[0]!.events;
    expect(ev).toContainEqual({ type: "TurnEnded", player: 0, reason: "timeout" });
    expect(queries.currentPlayerId(room.data!.state!)).toBe(1);
  });

  it("CPU の手番はまとめて打って配り、見せ終わる時間だけ次の人の持ち時間を遅らせる", () => {
    const { io, room, send, tick, clock } = started(true);
    send("a", { t: "act", id: 1, action: { type: "EndTurn", player: 0 } });
    expect(room.data!.deadline).toBeNull();
    expect(room.nextAlarm()).toBe(clock.now);
    io.clear();
    tick();
    const m = io.last("a", "steps")!;
    expect(m.ai).toBe(true);
    expect(m.steps.length).toBeGreaterThan(1);
    expect(m.steps.at(-1)!.events.some((e) => e.type === "TurnEnded")).toBe(true);
    expect(queries.currentPlayerId(room.data!.state!)).toBe(0);
    expect(m.turnLeftMs).toBe(m.steps.length * AI_STEP_MS + TURN);
  });

  it("手番中に切断しても、猶予のあいだは待つ。猶予を過ぎたら CPU が代わりに打つ。合言葉で同じ席に戻れる", () => {
    const { io, room, send, close, join, tick, clock } = started();
    send("a", { t: "act", id: 1, action: { type: "EndTurn", player: 0 } });
    const token = io.last("b", "welcome")!.token;
    const t0 = clock.now;
    close("b");
    expect(io.last("a", "presence")!.seats[1]!.online).toBe(false);
    expect(room.nextAlarm()).toBe(t0 + OFFLINE_GRACE_MS);
    io.clear();
    tick();
    expect(io.last("a", "steps")!.ai).toBe(true);
    expect(queries.currentPlayerId(room.data!.state!)).toBe(0);
    // 戻る
    io.open("b2");
    send("b2", { t: "hello", name: "B", token });
    expect(io.last("b2", "welcome")!.seat).toBe(1);
    expect(io.last("b2", "sync")!.you).toBe(1);
    expect(io.last("a", "presence")!.seats[1]!.online).toBe(true);
    void join;
  });

  it("3 回続けて時間切れになると CPU が代わりに打つ。back を送れば自分に戻る", () => {
    const { io, room, send, tick } = started(true);
    for (let k = 0; k < 3; k++) {
      expect(room.data!.seats[0]!.afk).toBe(false);
      tick(); // 人の時間切れ
      tick(); // CPU の手番
    }
    expect(room.data!.seats[0]!.afk).toBe(true);
    expect(io.last("a", "presence")!.seats[0]!.afk).toBe(true);
    // 人の手番だが、CPU が代わりに打つ
    expect(queries.currentPlayerId(room.data!.state!)).toBe(0);
    io.clear();
    tick();
    expect(io.last("a", "steps")!.ai).toBe(true);
    send("a", { t: "back" });
    expect(room.data!.seats[0]!.afk).toBe(false);
    tick(); // CPU の手番
    expect(queries.currentPlayerId(room.data!.state!)).toBe(0);
    expect(room.data!.aiAt).toBeNull();
    expect(room.data!.deadline).not.toBeNull();
  });

  it("全員が切断したら時計を止め、戻ったら残り時間から再開する", () => {
    const { io, room, send, close, clock } = started();
    const token = io.last("a", "welcome")!.token;
    clock.now += 30_000;
    close("b");
    close("a");
    expect(room.data!.deadline).toBeNull();
    expect(room.data!.pausedLeft).toBe(TURN - 30_000);
    expect(room.nextAlarm()).toBeGreaterThan(clock.now + 24 * 3600_000); // 放置の削除だけ
    clock.now += 3600_000;
    io.open("a2");
    send("a2", { t: "hello", name: "A", token });
    expect(io.last("a2", "sync")!.turnLeftMs).toBe(TURN - 30_000);
    expect(room.data!.deadline).toBe(clock.now + TURN - 30_000);
  });

  it("人 vs CPU を最後まで(人は毎回時間切れ)。終わったら待合室に戻れる", () => {
    const { io, room, send, tick } = started(true);
    let n = 0;
    let aiMs = 0;
    while (room.data!.phase === "playing" && n++ < 2000) {
      const ai = room.data!.aiAt !== null;
      const t = performance.now();
      tick();
      if (ai) aiMs = Math.max(aiMs, performance.now() - t);
    }
    expect(room.data!.phase).toBe("finished");
    expect(room.nextAlarm()).toBeNull();
    // CPU の 1 手番(打つ・伏せる・配る)にかかる時間の目安
    expect(aiMs).toBeLessThan(500);
    send("a", { t: "rematch" });
    expect(room.data!.phase).toBe("lobby");
    expect(io.last("a", "lobby")!.seats.map((s) => s.kind)).toEqual(["human", "cpu"]);
  });

  it("戦場の霧: 人 vs CPU を最後まで。人に届く盤面には、見えている敵艦しか入らない", () => {
    const { io, room, tick } = started(true, true);
    expect(room.data!.state!.config.fog).toBe(true);
    const sync = io.last("a", "sync")!;
    let hiddenSeen = 0;
    let n = 0;
    while (room.data!.phase === "playing" && n++ < 2000) {
      io.clear();
      tick();
      const real = room.data!.state!;
      hiddenSeen += Object.values(real.ships).filter((x) => x.owner !== 0 && !shipVisibleTo(real, x, 0)).length;
      for (const m of io.inbox.get("a")!) {
        if (m.t !== "steps") continue;
        for (const st of m.steps) {
          const v = { ...st.state, map: sync.state.map } as GameState;
          if (v.status === "finished") continue;
          for (const ship of Object.values(v.ships)) expect(shipVisibleTo(v, ship, 0)).toBe(true);
        }
      }
    }
    expect(room.data!.phase).toBe("finished");
    expect(hiddenSeen).toBeGreaterThan(0); // 霧で実際に隠れた艦があった
  });
});
