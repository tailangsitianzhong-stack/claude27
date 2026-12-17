// 中継サーバ(wrangler dev)を、2 人 + CPU 1 席で通しで確かめる。
// 使い方: npx wrangler dev --port 8787 を動かしたまま node apps/server/scripts/check-online.mjs [http://127.0.0.1:8787]
const BASE = process.argv[2] ?? "http://127.0.0.1:8787";
const WS = BASE.replace(/^http/, "ws");
let ng = 0;
const ok = (cond, label, v) => {
  console.log(`${cond ? "OK " : "NG "} ${label}${v === undefined ? "" : `: ${JSON.stringify(v)}`}`);
  if (!cond) ng++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(name, code) {
    this.name = name;
    this.code = code;
    this.msgs = [];
    this.state = null;
    this.seat = null;
  }
  open() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`${WS}/api/rooms/${this.code}/ws`);
      this.ws.onopen = () => res();
      this.ws.onerror = (e) => rej(e);
      this.ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        this.msgs.push(m);
        if (m.t === "welcome") (this.seat = m.seat), (this.token = m.token);
        if (m.t === "sync") this.state = m.state;
        if (m.t === "steps") for (const s of m.steps) this.state = { ...s.state, map: this.state.map };
      };
    });
  }
  send(m) {
    this.ws.send(JSON.stringify(m));
  }
  /** 条件を満たす電文が来るまで待つ */
  async wait(pred, ms = 8000) {
    const t0 = Date.now();
    for (;;) {
      const m = this.msgs.find(pred);
      if (m) return m;
      if (Date.now() - t0 > ms) return null;
      await sleep(30);
    }
  }
  take() {
    const m = this.msgs;
    this.msgs = [];
    return m;
  }
  current() {
    return this.state.turnOrder[this.state.turnIndex];
  }
}

const { code } = await (await fetch(`${BASE}/api/new`)).json();
ok(/^[A-Z2-9]{5}$/.test(code), "部屋コード", code);

const bad = new Client("x", code);
await bad.open();
bad.send({ t: "hello", name: "X" });
ok((await bad.wait((m) => m.t === "error"))?.fatal === true, "作る前の部屋には入れない");
bad.ws.close();

const a = new Client("A", code);
const b = new Client("B", code);
await a.open();
a.send({ t: "hello", name: "Alice", create: true });
ok((await a.wait((m) => m.t === "welcome"))?.seat === 0, "部屋主は席 0");
await b.open();
b.send({ t: "hello", name: "Bob" });
ok((await b.wait((m) => m.t === "welcome"))?.seat === 1, "2 人目は席 1");
a.send({ t: "cpu", add: true });
const lobby = await a.wait((m) => m.t === "lobby" && m.seats.length === 3);
ok(!!lobby, "CPU を足した待合室", lobby?.seats.map((s) => s.kind));
a.send({ t: "start", seed: 11 });
const na = await a.wait((m) => m.t === "prep" && m.stage === "nation");
ok(na?.offers.includes("JP") && na?.mine === null, "準備はまず国を選ぶ", na?.offers);
a.send({ t: "pick", nation: "UK" });
b.send({ t: "pick", nation: "JP" });
const pa = await a.wait((m) => m.t === "prep" && m.stage === "commander");
const pb = await b.wait((m) => m.t === "prep" && m.stage === "commander");
ok(pa?.nations?.[0] === "UK" && pa?.nations?.[1] === "JP", "全員が国を選ぶと公開される", pa?.nations);
ok(pa?.offers.length === 3 && pb?.offers.length === 3, "準備で自分の候補 3 人が届く", pa?.offers);
a.send({ t: "pick", commander: pa.offers[0] });
b.send({ t: "pick", commander: pb.offers[0] });
const sa = await a.wait((m) => m.t === "sync");
const sb = await b.wait((m) => m.t === "sync");
ok(sa && sb, "開始で sync が届く");
ok(sa.state.players[0].nation === "UK" && sa.state.players[1].nation === "JP", "選んだ国で試合が始まる", sa.state.players.map((p) => p.nation));
ok(sb.state.players[0].hand.every((c) => c === "?"), "相手の手札は伏せてある", sb.state.players[0].hand.length);
ok(sa.turnLeftMs > 100000 || sa.turnLeftMs === null, "持ち時間", sa.turnLeftMs);

// 何周か回す: 手番の人は EndTurn、CPU はサーバが打つ
let id = 0;
let sawAi = false;
for (let k = 0; k < 7; k++) {
  const cur = a.current();
  const me = cur === 0 ? a : cur === 1 ? b : null;
  if (me) {
    me.take();
    const other = me === a ? b : a;
    other.take();
    const rid = ++id;
    me.send({ t: "act", id: rid, action: { type: "EndTurn", player: cur } });
    const r = await me.wait((m) => m.t === "steps" && m.reply === rid);
    ok(!!r, `席 ${cur} の手番終了が反映`);
    ok(!!(await other.wait((m) => m.t === "steps")), "相手にも届く");
  } else {
    const s = await a.wait((m) => m.t === "steps" && m.ai);
    sawAi = sawAi || !!s;
    ok(!!s && s.steps.length > 0, "CPU の手番が届く", s?.steps.length);
    a.take();
    b.take();
    // 見せ終わるまでの時間は待たない(サーバの持ち時間はその分だけ後ろにずれている)
  }
}
ok(sawAi, "CPU が打った");

// 手番でない人の行動は拒否
const notCur = a.current() === 0 ? b : a;
notCur.take();
notCur.send({ t: "act", id: 99, action: { type: "EndTurn", player: notCur.seat } });
ok((await notCur.wait((m) => m.t === "error" && m.reply === 99))?.message === "相手の手番です", "手番でない人は拒否");

// 切断 → 合言葉で同じ席に戻る
const token = b.token;
b.ws.close();
ok(!!(await a.wait((m) => m.t === "presence" && m.seats[1].online === false)), "切断が相手に伝わる");
const b2 = new Client("B2", code);
await b2.open();
b2.send({ t: "hello", name: "Bob", token });
const back = await b2.wait((m) => m.t === "sync");
ok(back?.you === 1, "再接続で同じ席に戻る", back?.you);
ok(back?.state.map.terrain.length > 0, "再接続で盤面全体が届く");

a.ws.close();
b2.ws.close();
console.log(ng ? `NG ${ng} 件` : "すべて OK");
process.exit(ng ? 1 : 0);
