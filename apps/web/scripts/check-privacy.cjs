/**
 * 他人の情報を見せない(M11 Q0)の確認: ホットシートで CPU の手番中も資源バー・メニューは自分のもの、オンラインでは他人の資源・造船の中身が届かない。Playwright。
 *   cd apps/server && npx wrangler dev --port 8787 --ip 127.0.0.1;  cd apps/web && npx vite --port 5199 --strictPort
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-privacy.cjs [出力先]
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
const BASE = "http://localhost:5199";
let failed = false;
const expect = (name, actual, expected = true, note = "") => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name} ${note || JSON.stringify(actual)}`);
  if (!ok) failed = true;
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  // 1. ホットシート(席 1 が CPU)
  const p = await b.newPage({ viewport: { width: 900, height: 640 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`${BASE}/?debug&seed=7&n=2&anim=0&ai=1&aistep=600000`);
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  const read = () => p.evaluate(() => {
    const k = window.__kantai, t = k.truth;
    return { bar: document.getElementById("bar").innerText.replace(/\s+/g, " "), shop: document.getElementById("shop").innerText.replace(/\s+/g, " "), cur: t.turnOrder[t.turnIndex], res: t.players.map((q) => q.resources), hand: t.players.map((q) => q.hand.length) };
  });
  // 手番を CPU へ(席 0 が先なら終える)
  let s0 = await read();
  if (s0.cur === 0) {
    await p.evaluate(() => window.__kantai.dispatch({ type: "EndTurn", player: 0, reason: "manual" }));
    await p.waitForTimeout(500);
  }
  const s = await read();
  expect("CPU の手番になった", s.cur, 1);
  expect("CPU の手番中も資源バーは自分(P1)の名前", /^\S+ P1 /.test(s.bar), true, s.bar.slice(0, 40));
  expect("資源バーは自分の金", s.bar.includes(String(s.res[0].gold)), true, s.bar);
  expect("CPU の金は出ていない", s.res[1].gold === s.res[0].gold || !s.bar.includes(String(s.res[1].gold)), true);
  expect("手札の枚数は自分のもの", s.shop.includes(`手札 ${s.hand[0]}`) || s.hand[0] === s.hand[1], true, s.shop.slice(0, 60));
  expect("CPU の手番中は操作できない表示", /CPU の手番/.test(s.bar), true);
  await p.screenshot({ path: `${out}/privacy_hotseat.png` });
  await p.close();

  // 2. オンライン: B から見て A(席 0)の資源・造船の中身が届いていない
  const ctx = async () => { const c = await b.newContext({ viewport: { width: 900, height: 640 } }); const q = await c.newPage(); q.on("pageerror", (e) => errs.push(String(e))); return q; };
  const A = await ctx(), B = await ctx();
  await A.goto(`${BASE}/?debug&setup&anim=0`);
  await A.click("#online"); await A.fill("#oname", "Alice"); await A.click("#create");
  await A.waitForSelector("#overlay .code");
  const code = (await A.textContent("#overlay .code")).trim();
  await B.goto(`${BASE}/?debug&room=${code}&anim=0`);
  await B.fill("#oname", "Bob"); await B.click("#join");
  await B.waitForSelector("#overlay .code");
  await A.waitForFunction(() => document.querySelectorAll("#overlay .seat").length === 2);
  await A.fill("#lseed", "11"); await A.click("#lstart");
  // 国 → 指揮官(どちらも先頭を選ぶ)
  for (const stage of [".ncard", ".pcard:not(.ncard)"])
    for (const P of [A, B]) { await P.waitForSelector(`#overlay ${stage} .pick`, { timeout: 15000 }); await P.click(`#overlay ${stage} .pick`); }

  await A.waitForFunction(() => window.__kantai.net?.inGame);
  await B.waitForFunction(() => window.__kantai.net?.inGame);
  await A.waitForTimeout(1200);
  const view = (P) => P.evaluate(() => { const s = window.__kantai.state; return { res: s.players.map((q) => q.resources.gold), seat: window.__kantai.net.client.seat }; });
  const va = await view(A), vb = await view(B);
  expect("A: 自分(席 0)の金は届き、相手(席 1)は 0", [va.res[0] > 0, va.res[1]], [true, 0]);
  expect("B: 自分(席 1)の金は届き、相手(席 0)は 0", [vb.res[1] > 0, vb.res[0]], [true, 0]);
  // A が造船すると、B には相手の建造の中身が届かない
  await A.evaluate(() => { const k = window.__kantai; k.dispatch; });
  const built = await A.evaluate(async () => {
    const k = window.__kantai; k.hud.openTab("build"); await new Promise((r) => setTimeout(r, 300)); const hudEl = [...document.querySelectorAll("#shop [data-act=build]")].find((x) => !x.disabled); if (!hudEl) return false; hudEl.click(); return true;
  });
  if (built) {
    await B.waitForFunction(() => window.__kantai.state.players[0].dock.queue.length > 0, null, { timeout: 15000 });
    const q = await B.evaluate(() => window.__kantai.state.players[0].dock.queue);
    expect("B から見て相手の建造中の艦の種類は伏せてある", q.every((o) => o.classId === "?"), true, JSON.stringify(q));
  } else console.log("-- 造船ボタンなし(スキップ)");
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
