/**
 * 対戦部屋の中身(M5)。Durable Object から切り離した純粋なロジックで、時刻と通信は外から渡す。
 * - 盤面(GameState)はここだけが持つ。ブラウザには viewFor で伏せた見え方を送る。
 * - 行動は core の applyAction で検証する(手番・資源・射程など)。席と action.player が違えば拒否する。
 * - 持ち時間・CPU の手番・切断した人の代打は、nextAlarm() の時刻に alarm() を呼んでもらって進める。
 */
import { type Action, type Coord, type GameEvent, type GameState, type NationId, type PlayerId, ConfigError, NATION_IDS, applyAction, createGame, eventsFor, prematchOffers, queries, randomNation, randomOffer, viewFor, visibleTiles, seesAll } from "@kantai/core";
import { POLICY, decide, pickPrematchCommander, pickPrematchNation } from "@kantai/ai";
import { AFK_TIMEOUTS, AI_STEP_MS, type ClientMsg, MAX_SEATS, MIN_SEATS, NAME_MAX, PREP_TIME_MS, type SeatInfo, type ServerMsg, type Step } from "./protocol";

export interface Seat {
  name: string;
  kind: "human" | "cpu";
  /** 再接続の合言葉(人だけ) */
  token: string | null;
  /** 接続が切れた時刻(つながっていれば null) */
  offlineSince: number | null;
  /** 続けて時間切れになった回数 */
  timeouts: number;
  /** 時間切れが続いたので CPU が代わりに打つ(本人が "back" を送るまで) */
  afk: boolean;
}

/** 試合前の準備(M11): 試合の設定と、席ごとの候補・選んだもの */
export interface PrepData {
  seed: number;
  fog: boolean;
  /** 席ごとの指揮官の候補(prematchOffers(seed, 人数)) */
  offers: string[][];
  /** 選んだ指揮官(まだなら null)。CPU は準備に入った時点で決まる */
  picks: (string | null)[];
  /** いま選んでいる物(M13)。古い保存データには無い = commander */
  stage?: "nation" | "commander";
  /** 選んだ国(まだなら null)。CPU は準備に入った時点で決まる。古い保存データには無い = 国なし */
  nations?: (NationId | null)[];
  /** 制限時間(epoch ms)。過ぎたら残りをランダムに決めて始める */
  deadline: number;
}

/** 保存する部屋の状態(Durable Object のストレージに丸ごと書く) */
export interface RoomData {
  v: 1;
  code: string;
  phase: "lobby" | "prep" | "playing" | "finished";
  /** 準備中だけ(古い保存データには無い) */
  prep?: PrepData | null;
  /** 部屋主の席(-1 = いない) */
  host: number;
  seats: Seat[];
  state: GameState | null;
  /** deadline・pausedLeft が属する手番(state.turn) */
  turn: number;
  /** 人の手番の締め切り(epoch ms) */
  deadline: number | null;
  /** 全員が切断して止めたときの、手番の残り時間 */
  pausedLeft: number | null;
  /** CPU(または代打)が次に打つ時刻 */
  aiAt: number | null;
  /** ブラウザが CPU の手を見せ終わる時刻 */
  playbackUntil: number;
  /** 誰も接続していなくなった時刻 */
  idleSince: number | null;
}

export interface Conn {
  id: string;
  seat: number | null;
}

/** 接続の一覧と送信(Durable Object では WebSocket、テストでは偽物) */
export interface Transport {
  conns(): Conn[];
  send(connId: string, msg: ServerMsg): void;
  bind(connId: string, seat: number | null): void;
}

export interface RoomOptions {
  /** 手番の持ち時間(既定: ルールの turnTimeSec) */
  turnTimeMs?: number;
  newToken?: () => string;
  randomSeed?: () => number;
}

/** 切断した人の手番を CPU が代わりに打つまでの猶予(再読み込みで手番を取られないように) */
export const OFFLINE_GRACE_MS = 20_000;
/** 誰も接続していない部屋を消すまで */
export const IDLE_EXPIRE_MS = 3 * 24 * 3600_000;
/** CPU の 1 手番で打つ手の上限(暴走の保険。ブラウザ版と同じ) */
const AI_MAX_STEPS = 60;

const cleanName = (s: unknown, fallback: string) => {
  const n = typeof s === "string" ? s.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, NAME_MAX) : "";
  return n || fallback;
};

const defaultToken = () => (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto.randomUUID();

/** map を除いた見え方(map は試合中に変わらないので、毎手は送らない) */
function viewWithoutMap(state: GameState, viewer: PlayerId | null): Omit<GameState, "map"> {
  const { map: _map, ...rest } = viewFor({ ...state, map: { ...state.map, terrain: [] } }, viewer);
  return rest;
}

interface RawStep {
  events: GameEvent[];
  /** この手の前の state(霧のとき、見えていた艦を判定するのに使う) */
  before: GameState;
  state: GameState;
  focus?: Coord;
}

/** 移動なら、カメラを寄せる先(実際に止まったマス。霧や機雷で手前に止まることがある) */
function moveFocus(action: Action, after: GameState): { focus?: Coord } {
  if (action.type !== "MoveShip") return {};
  const pos = after.ships[action.shipId]?.pos ?? action.path[action.path.length - 1];
  return pos ? { focus: { ...pos } } : {};
}

/** カメラを寄せる先を見せてよいか(霧の中の行き先は伏せる) */
function focusVisible(st: RawStep, viewer: PlayerId | null): boolean {
  if (!st.focus || seesAll(st.state, viewer) || viewer === null) return true;
  const i = st.focus.y * st.state.map.size + st.focus.x;
  return visibleTiles(st.state, viewer).has(i);
}

export class Room {
  constructor(
    readonly code: string,
    public data: RoomData | null,
    private io: Transport,
    private opts: RoomOptions = {},
  ) {}

  // ------------------------------------------------------------ 入口

  handle(connId: string, msg: ClientMsg, now: number): void {
    const conn = this.io.conns().find((c) => c.id === connId);
    if (!conn || typeof msg !== "object" || msg === null) return;
    switch (msg.t) {
      case "hello": return this.hello(conn, msg, now);
      case "cpu": return this.cpu(conn, msg.add);
      case "start": return this.start(conn, msg.seed, now, msg.fog === true);
      case "pick": return this.pick(conn, msg, now);
      case "act": return this.act(conn, msg.id, msg.action, now);
      case "rematch": return this.rematch(conn);
      case "back": return this.back(conn, now);
      default: this.err(conn, "知らない命令です");
    }
  }

  /** 接続が切れた(io.conns() からは既に外れていてもいなくてもよい) */
  closed(connId: string, seat: number | null, now: number): void {
    const d = this.data;
    if (!d || seat === null || !d.seats[seat]) return;
    if (this.onlineConns(seat, connId).length > 0) return; // 同じ席の別のタブが残っている
    if (d.phase === "lobby") {
      this.removeSeat(seat, connId);
      this.broadcastLobby(connId);
    } else {
      d.seats[seat]!.offlineSince = now;
      this.broadcast({ t: "presence", seats: this.seatInfo(connId) }, connId);
      this.schedule(now, connId);
    }
    if (this.humansOnline(connId) === 0) d.idleSince = now;
  }

  /** 次に alarm() を呼んでほしい時刻(null = 不要) */
  nextAlarm(): number | null {
    const d = this.data;
    if (!d) return null;
    const ts = [d.deadline, d.aiAt, d.phase === "prep" ? (d.prep?.deadline ?? null) : null, d.idleSince === null ? null : d.idleSince + IDLE_EXPIRE_MS].filter((t): t is number => t !== null);
    return ts.length ? Math.min(...ts) : null;
  }

  /** 時刻が来た: 時間切れ・CPU の手番・放置された部屋の削除。"expire" を返したら部屋を消してよい */
  alarm(now: number): "expire" | void {
    const d = this.data;
    if (!d) return "expire";
    if (d.idleSince !== null && now >= d.idleSince + IDLE_EXPIRE_MS && this.humansOnline() === 0) return "expire";
    if (d.phase === "prep" && d.prep && now >= d.prep.deadline) {
      // 時間切れ: まだ選んでいない人の分はランダム(国 → 指揮官の段階へ / 指揮官 → 試合へ)
      const rand = this.opts.randomSeed ?? Math.random;
      if (d.prep.stage === "nation") {
        d.prep.nations = d.prep.nations!.map((n) => n ?? randomNation(rand));
        return this.toCommanderStage(now);
      }
      d.prep.picks = d.prep.picks.map((p, i) => p ?? randomOffer(d.prep!.offers[i]!, rand));
      return this.begin(now);
    }
    if (d.phase !== "playing" || !d.state) return;
    const pid = queries.currentPlayerId(d.state);
    if (d.deadline !== null && now >= d.deadline) {
      d.deadline = null;
      const seat = d.seats[pid]!;
      if (++seat.timeouts >= AFK_TIMEOUTS && !seat.afk) {
        seat.afk = true;
        this.broadcast({ t: "presence", seats: this.seatInfo() });
      }
      this.apply({ type: "EndTurn", player: pid, reason: "timeout" }, now);
    } else if (d.aiAt !== null && now >= d.aiAt) {
      this.runAi(now);
    }
  }

  // ------------------------------------------------------------ 待合室

  private hello(conn: Conn, m: Extract<ClientMsg, { t: "hello" }>, now: number): void {
    if (conn.seat !== null) return this.err(conn, "もう入室しています");
    if (!this.data) {
      if (!m.create) return this.err(conn, "部屋が見つかりません。部屋コードを確かめてください", undefined, true);
      this.data = this.fresh();
    }
    const d = this.data;
    // 再接続: 合言葉が合えば、同じ席に戻る
    const back = m.token ? d.seats.findIndex((s) => s.token === m.token) : -1;
    if (back >= 0) return this.seat(conn, back, now);
    if (m.create && this.humansSeated() > 0) return this.err(conn, "その部屋コードは使われています", undefined, true);
    if (m.create || this.humansSeated() === 0) Object.assign(d, this.fresh()); // 空き部屋は作り直す
    if (d.phase !== "lobby") return this.err(conn, "この部屋は試合中です", undefined, true);
    if (d.seats.length >= MAX_SEATS) return this.err(conn, "満員です(4 人まで)", undefined, true);
    const i = d.seats.length;
    d.seats.push({ name: cleanName(m.name, `P${i + 1}`), kind: "human", token: (this.opts.newToken ?? defaultToken)(), offlineSince: null, timeouts: 0, afk: false });
    if (d.host < 0) d.host = i;
    this.seat(conn, i, now);
  }

  /** 接続を席に結び付けて、今の様子を送る */
  private seat(conn: Conn, i: number, now: number): void {
    const d = this.data!;
    const s = d.seats[i]!;
    this.io.bind(conn.id, i);
    conn.seat = i;
    s.offlineSince = null;
    d.idleSince = null;
    this.io.send(conn.id, { t: "welcome", code: this.code, token: s.token!, seat: i });
    if (d.phase === "lobby") return this.broadcastLobby();
    if (d.phase === "prep") {
      this.sendPrep(conn, now);
      this.broadcast({ t: "presence", seats: this.seatInfo() }, conn.id);
      return;
    }
    this.schedule(now);
    this.sendSync(conn, now);
    this.broadcast({ t: "presence", seats: this.seatInfo() }, conn.id);
  }

  private cpu(conn: Conn, add: boolean): void {
    const d = this.data;
    if (!d || d.phase !== "lobby") return this.err(conn, "待合室でだけ変えられます");
    if (conn.seat !== d.host) return this.err(conn, "部屋主だけが変えられます");
    if (add) {
      if (d.seats.length >= MAX_SEATS) return this.err(conn, "満員です(4 人まで)");
      d.seats.push({ name: `CPU${d.seats.length + 1}`, kind: "cpu", token: null, offlineSince: null, timeouts: 0, afk: false });
    } else {
      const i = d.seats.map((s) => s.kind).lastIndexOf("cpu");
      if (i < 0) return this.err(conn, "CPU の席がありません");
      this.removeSeat(i);
    }
    this.broadcastLobby();
  }

  /** 待合室 → 準備(国 → 指揮官を選ぶ)。CPU の席はここで両方決める */
  private start(conn: Conn, seed: number | undefined, now: number, fog = false): void {
    const d = this.data;
    if (!d || d.phase !== "lobby") return this.err(conn, "待合室でだけ始められます");
    if (conn.seat !== d.host) return this.err(conn, "部屋主だけが始められます");
    if (d.seats.length < MIN_SEATS) return this.err(conn, `${MIN_SEATS} 人以上(CPU を含む)で始めてください`);
    const s = Number.isInteger(seed) && seed! > 0 ? seed! : Math.floor((this.opts.randomSeed ?? Math.random)() * 9000) + 1;
    const offers = prematchOffers(s, d.seats.length);
    const rand = this.opts.randomSeed ?? Math.random;
    d.prep = {
      seed: s,
      fog,
      offers,
      picks: d.seats.map((p, i) => (p.kind === "cpu" ? pickPrematchCommander(offers[i]!, POLICY) : null)),
      stage: "nation",
      nations: d.seats.map((p) => (p.kind === "cpu" ? pickPrematchNation(rand) : null)),
      deadline: now + PREP_TIME_MS,
    };
    d.phase = "prep";
    if (d.prep.nations!.every((n) => n !== null)) return this.toCommanderStage(now);
    this.broadcastPrep(now);
  }

  /** 国がそろった: 指揮官を選ぶ段階へ(国は全員に公開)。制限時間は数え直す */
  private toCommanderStage(now: number): void {
    const prep = this.data!.prep!;
    prep.stage = "commander";
    prep.deadline = now + PREP_TIME_MS;
    if (prep.picks.every((p) => p !== null)) return this.begin(now);
    this.broadcastPrep(now);
  }

  /** 準備中に国・指揮官を選ぶ(変更はできない) */
  private pick(conn: Conn, msg: Extract<ClientMsg, { t: "pick" }>, now: number): void {
    const d = this.data;
    if (!d || d.phase !== "prep" || !d.prep) return this.err(conn, "準備中ではありません");
    if (conn.seat === null) return this.err(conn, "席がありません");
    const prep = d.prep;
    if (prep.stage === "nation") {
      const nation = "nation" in msg ? msg.nation : undefined;
      if (prep.nations![conn.seat] !== null) return this.err(conn, "国はもう選んでいます");
      if (typeof nation !== "string" || !NATION_IDS.includes(nation as NationId)) return this.err(conn, "その国は選べません");
      prep.nations![conn.seat] = nation as NationId;
      if (prep.nations!.every((n) => n !== null)) return this.toCommanderStage(now);
      return this.broadcastPrep(now);
    }
    const commander = "commander" in msg ? msg.commander : undefined;
    if (prep.picks[conn.seat] !== null) return this.err(conn, "指揮官はもう選んでいます");
    if (typeof commander !== "string" || !prep.offers[conn.seat]!.includes(commander)) return this.err(conn, "その指揮官は候補にありません");
    prep.picks[conn.seat] = commander;
    if (prep.picks.every((p) => p !== null)) return this.begin(now);
    this.broadcastPrep(now);
  }

  /** 全員の選択がそろった: 試合を作って始める */
  private begin(now: number): void {
    const d = this.data!;
    const prep = d.prep!;
    try {
      d.state = createGame({
        seed: prep.seed,
        players: d.seats.map((p, i) => {
          const nation = prep.nations?.[i];
          return { name: p.name, kind: p.kind === "cpu" ? ("ai" as const) : ("human" as const), commander: prep.picks[i]!, ...(nation ? { nation } : {}) };
        }),
        ...(prep.fog ? { fog: true } : {}),
        ...(this.opts.turnTimeMs ? { turnTimeSec: Math.round(this.opts.turnTimeMs / 1000) } : {}),
      }).state;
    } catch (e) {
      // 起こらないはず(人数は待合室で確かめている)。待合室へ戻す
      d.phase = "lobby";
      d.prep = null;
      this.broadcast({ t: "error", message: e instanceof ConfigError ? e.message : "試合を作れませんでした" });
      return this.broadcastLobby();
    }
    d.phase = "playing";
    d.prep = null;
    d.turn = -1;
    d.deadline = d.pausedLeft = d.aiAt = null;
    d.playbackUntil = now;
    this.schedule(now);
    for (const c of this.io.conns()) if (c.seat !== null) this.sendSync(c, now);
  }

  private rematch(conn: Conn): void {
    const d = this.data;
    if (!d || d.phase !== "finished") return this.err(conn, "試合が終わってから使えます");
    if (conn.seat !== d.host) return this.err(conn, "部屋主だけが使えます");
    d.phase = "lobby";
    d.state = null;
    d.prep = null;
    for (const s of d.seats) Object.assign(s, { timeouts: 0, afk: false });
    d.deadline = d.pausedLeft = d.aiAt = null;
    // 切断したままの人は外す
    for (let i = d.seats.length - 1; i >= 0; i--) if (d.seats[i]!.kind === "human" && this.onlineConns(i).length === 0) this.removeSeat(i);
    this.broadcastLobby();
  }

  /** 席を外して、後ろの席の接続を詰める(待合室だけ) */
  private removeSeat(i: number, closingId?: string): void {
    const d = this.data!;
    d.seats.splice(i, 1);
    for (const c of this.io.conns()) {
      if (c.id === closingId || c.seat === null) continue;
      if (c.seat === i) this.io.bind(c.id, null);
      else if (c.seat > i) this.io.bind(c.id, c.seat - 1);
    }
    if (d.host === i) d.host = d.seats.findIndex((s) => s.kind === "human");
    else if (d.host > i) d.host--;
  }

  // ------------------------------------------------------------ 試合

  private act(conn: Conn, id: number, action: Action, now: number): void {
    const d = this.data;
    if (!d || d.phase !== "playing" || !d.state) return this.err(conn, "試合中ではありません", id);
    if (conn.seat === null || typeof action !== "object" || action === null || action.player !== conn.seat) return this.err(conn, "自分の行動だけを送れます", id);
    if (d.state.players[conn.seat]?.kind !== "human") return this.err(conn, "その席は CPU です", id);
    const pid = queries.currentPlayerId(d.state);
    if (pid !== conn.seat) return this.err(conn, "相手の手番です", id);
    if (this.apply(action, now, { connId: conn.id, id })) d.seats[conn.seat]!.timeouts = 0;
  }

  private back(conn: Conn, now: number): void {
    const d = this.data;
    if (!d || conn.seat === null || !d.seats[conn.seat]?.afk) return;
    d.seats[conn.seat]!.afk = false;
    d.seats[conn.seat]!.timeouts = 0;
    this.schedule(now);
    this.broadcast({ t: "presence", seats: this.seatInfo() });
  }

  /** 1 手を進めて配る */
  private apply(action: Action, now: number, reply?: { connId: string; id: number }): boolean {
    const d = this.data!;
    const before = d.state!;
    const r = applyAction(before, action);
    if (!r.ok) {
      if (reply) this.io.send(reply.connId, { t: "error", message: r.error.message, reply: reply.id });
      return false;
    }
    d.state = r.state;
    this.schedule(now);
    this.broadcastSteps([{ events: r.events, before, state: r.state, ...moveFocus(action, r.state) }], false, now, reply);
    return true;
  }

  /** CPU(または代打)の 1 手番を、まとめて打って配る。ブラウザは AI_STEP_MS 間隔で 1 手ずつ見せる */
  private runAi(now: number): void {
    const d = this.data!;
    let state = d.state!;
    const pid = queries.currentPlayerId(state);
    const steps: RawStep[] = [];
    for (let n = 1; state.status === "playing" && queries.currentPlayerId(state) === pid; n++) {
      let action: Action = n > AI_MAX_STEPS ? { type: "EndTurn", player: pid, reason: "manual" } : decide(state, pid);
      let r = applyAction(state, action);
      if (!r.ok) {
        action = { type: "EndTurn", player: pid, reason: "manual" };
        r = applyAction(state, action);
        if (!r.ok) break; // 起こらないはず
      }
      steps.push({ events: r.events, before: state, state: r.state, ...moveFocus(action, r.state) });
      state = r.state;
    }
    d.state = state;
    d.aiAt = null;
    d.playbackUntil = Math.max(now, d.playbackUntil) + steps.length * AI_STEP_MS;
    this.schedule(now);
    this.broadcastSteps(steps, true, now);
  }

  /**
   * 締め切り・CPU の時刻を決め直す。
   * - 手番が変わったら、人なら(CPU の手を見せ終わってから)持ち時間を数え始める。
   * - CPU の席、または切断から猶予を過ぎた人の席は、CPU が打つ。
   * - 誰も接続していなければ止める(戻ってきたら残り時間から再開)。
   */
  private schedule(now: number, closingId?: string): void {
    const d = this.data!;
    const s = d.state;
    if (d.phase !== "playing" || !s) return;
    if (s.status === "finished") {
      d.phase = "finished";
      d.deadline = d.aiAt = d.pausedLeft = null;
      return;
    }
    const pid = queries.currentPlayerId(s);
    if (s.turn !== d.turn) {
      d.turn = s.turn;
      d.deadline = d.pausedLeft = null;
    }
    if (this.humansOnline(closingId) === 0) {
      if (d.deadline !== null) d.pausedLeft = Math.max(0, d.deadline - now);
      d.deadline = d.aiAt = null;
      return;
    }
    const seat = d.seats[pid]!;
    const playback = Math.max(now, d.playbackUntil);
    if (seat.kind === "cpu") {
      d.deadline = null;
      d.aiAt = Math.max(now, playback - AI_STEP_MS);
      return;
    }
    // 人の手番: 持ち時間を数える(止めていたなら残りから)
    if (d.deadline === null) {
      d.deadline = d.pausedLeft !== null ? now + d.pausedLeft : playback + this.turnTimeMs();
      d.pausedLeft = null;
    }
    if (seat.afk) d.aiAt = Math.max(now, playback - AI_STEP_MS);
    else d.aiAt = seat.offlineSince === null ? null : Math.max(seat.offlineSince + OFFLINE_GRACE_MS, playback - AI_STEP_MS);
  }

  // ------------------------------------------------------------ 送信

  private sendSync(conn: Conn, now: number): void {
    const d = this.data!;
    this.io.send(conn.id, {
      t: "sync",
      state: viewFor(d.state!, conn.seat),
      you: conn.seat!,
      seats: this.seatInfo(),
      host: d.host,
      turnLeftMs: this.turnLeft(now),
    });
  }

  private broadcastSteps(raw: RawStep[], ai: boolean, now: number, reply?: { connId: string; id: number }): void {
    const cache = new Map<number | null, Step[]>();
    const turnLeftMs = this.turnLeft(now);
    for (const c of this.io.conns()) {
      let steps = cache.get(c.seat);
      if (!steps) {
        steps = raw.map((st) => ({
          events: eventsFor(st.before, st.state, st.events, c.seat),
          state: viewWithoutMap(st.state, c.seat),
          ...(st.focus && focusVisible(st, c.seat) ? { focus: st.focus } : {}),
        }));
        cache.set(c.seat, steps);
      }
      this.io.send(c.id, { t: "steps", steps, ai, turnLeftMs, ...(reply?.connId === c.id ? { reply: reply.id } : {}) });
    }
  }

  private sendPrep(conn: Conn, now: number, seats = this.seatInfo()): void {
    const d = this.data!;
    const prep = d.prep!;
    const you = conn.seat!;
    const leftMs = Math.max(0, prep.deadline - now);
    if (prep.stage === "nation") {
      const nations = prep.nations!;
      this.io.send(conn.id, { t: "prep", stage: "nation", seats, host: d.host, you, offers: [...NATION_IDS], mine: nations[you] ?? null, done: nations.map((n) => n !== null), leftMs });
      return;
    }
    this.io.send(conn.id, {
      t: "prep",
      stage: "commander",
      seats,
      host: d.host,
      you,
      offers: prep.offers[you] ?? [],
      mine: prep.picks[you] ?? null,
      done: prep.picks.map((p) => p !== null),
      leftMs,
      ...(prep.nations ? { nations: prep.nations.map((n) => n ?? "") } : {}),
    });
  }

  private broadcastPrep(now: number): void {
    const seats = this.seatInfo();
    for (const c of this.io.conns()) if (c.seat !== null) this.sendPrep(c, now, seats);
  }

  private broadcastLobby(closingId?: string): void {
    const d = this.data!;
    const seats = this.seatInfo(closingId);
    for (const c of this.io.conns()) {
      if (c.id === closingId || c.seat === null) continue;
      this.io.send(c.id, { t: "lobby", seats, host: d.host, you: c.seat });
    }
  }

  private broadcast(msg: ServerMsg, exceptId?: string): void {
    for (const c of this.io.conns()) if (c.id !== exceptId && c.seat !== null) this.io.send(c.id, msg);
  }

  private err(conn: Conn, message: string, reply?: number, fatal?: boolean): void {
    this.io.send(conn.id, { t: "error", message, ...(reply !== undefined ? { reply } : {}), ...(fatal ? { fatal } : {}) });
  }

  // ------------------------------------------------------------ 補助

  private fresh(): RoomData {
    return { v: 1, code: this.code, phase: "lobby", host: -1, seats: [], state: null, turn: -1, deadline: null, pausedLeft: null, aiAt: null, playbackUntil: 0, idleSince: null };
  }

  private turnTimeMs(): number {
    return this.opts.turnTimeMs ?? this.data!.state!.config.turnTimeSec * 1000;
  }

  private turnLeft(now: number): number | null {
    const d = this.data!;
    return d.deadline !== null ? Math.max(0, d.deadline - now) : d.pausedLeft;
  }

  private onlineConns(seat: number, exceptId?: string): Conn[] {
    return this.io.conns().filter((c) => c.seat === seat && c.id !== exceptId);
  }

  private humansOnline(exceptId?: string): number {
    const d = this.data!;
    return d.seats.filter((s, i) => s.kind === "human" && this.onlineConns(i, exceptId).length > 0).length;
  }

  private humansSeated(): number {
    return this.data!.seats.filter((s) => s.kind === "human").length;
  }

  seatInfo(exceptId?: string): SeatInfo[] {
    return this.data!.seats.map((s, i) => ({ name: s.name, kind: s.kind, online: s.kind === "cpu" || this.onlineConns(i, exceptId).length > 0, afk: s.afk }));
  }
}
