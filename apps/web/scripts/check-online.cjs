/**
 * オンライン対戦の画面の確認(部屋を作る・リンクで入る・CPU を足す・開始・手番の交代・相手の手札が伏せてある・再読み込みで戻る)。Playwright。
 *   cd apps/server && npx wrangler dev --port 8787        # 中継サーバ(別のターミナルで)
 *   npm run dev -w @kantai/web -- --port 5199              # 画面(/api を 8787 へ中継する)
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-online.cjs [出力先]
 * 2 つのブラウザ(別々の localStorage)で、2 人 + CPU 1 席の部屋を回す。期待どおりでなければ exit 1。
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
const BASE = "http://localhost:5199";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
const S = (p) => p.evaluate(() => {
  const k = window.__kantai, s = k.state, n = k.net;
  return { inGame: !!n?.inGame, seat: n?.client.seat ?? null, cur: s.turnOrder[s.turnIndex], turn: s.turn, busy: !!n && (n.queue.length > 0 || n.playing), hands: s.players.map((p) => p.hand) };
});

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  const page = async () => {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    p.on("pageerror", (e) => errs.push(String(e)));
    return p;
  };
  const A = await page();
  const B = await page();

  // A: 開始画面 → オンライン → 部屋を作る
  await A.goto(`${BASE}/?debug&setup`);
  await A.click("#online");
  await A.fill("#oname", "Alice");
  await A.click("#create");
  await A.waitForSelector("#overlay .code");
  const code = (await A.textContent("#overlay .code")).trim();
  expect("部屋コードは 5 文字", /^[A-Z2-9]{5}$/.test(code), true);
  expect("URL に部屋コード", new URL(A.url()).searchParams.get("room"), code);

  // B: 共有リンクで入る
  await B.goto(`${BASE}/?debug&room=${code}`);
  expect("リンクから来ると部屋コードが入っている", await B.inputValue("#ocode"), code);
  await B.fill("#oname", "Bob");
  await B.click("#join");
  await B.waitForSelector("#overlay .code");
  await A.waitForFunction(() => document.querySelectorAll("#overlay .seat").length === 2);
  expect("A の待合室に 2 人", await A.$$eval("#overlay .seat b", (e) => e.map((x) => x.textContent)), ["Alice", "Bob"]);
  expect("B には開始ボタンがない", await B.$("#lstart"), null);

  await A.click("#fog"); // 戦場の霧(M6)
  await A.click("#cpuadd");
  await B.waitForFunction(() => document.querySelectorAll("#overlay .seat").length === 3);
  await A.waitForFunction(() => document.querySelectorAll("#overlay .seat").length === 3);
  expect("待合室を描き直しても霧ありのまま", await A.$eval("#fog", (e) => e.classList.contains("on")), true);
  expect("B にも CPU の席が見える", await B.$$eval("#overlay .seat", (e) => e.map((x) => x.textContent.includes("CPU"))), [false, false, true]);
  await A.screenshot({ path: `${out}/o1-lobby.png` });

  await A.fill("#lseed", "11");
  await A.click("#lstart");
  // 国の段階(M13): 選べる国すべて。A は英国、B はおまかせ
  for (const P of [A, B]) await P.waitForSelector("#overlay .ncard .pick", { timeout: 15000 });
  expect("準備: まず国を選ぶ(10 か国)", [await A.$$eval("#overlay .ncard", (e) => e.length), await B.$$eval("#overlay .ncard", (e) => e.length)], [10, 10]);
  await A.screenshot({ path: `${out}/o1-nation.png` });
  await A.click('#overlay .pick[data-nation="UK"]');
  await A.waitForSelector("#overlay .ncard.chosen");
  await B.click("#overlay #nrandom");
  for (const P of [A, B]) await P.waitForSelector("#overlay .pcard:not(.ncard) .pick", { timeout: 15000 });
  expect("準備: 自分の候補が 3 人出る", [await A.$$eval("#overlay .pcard", (e) => e.length), await B.$$eval("#overlay .pcard", (e) => e.length)], [3, 3]);
  await A.screenshot({ path: `${out}/o1-prep.png` });
  await A.click("#overlay .pick");
  await A.waitForSelector("#overlay .pcard.chosen");
  expect("A が選ぶと、A の画面は選んだ 1 枚だけ残り他の人を待つ", await A.$$eval("#overlay .pcard.off", (e) => e.length), 2);
  await B.waitForFunction(() => document.querySelectorAll("#overlay .rchip.done").length === 2); // A と CPU が選び終え
  expect("B からは「選び終えた」だけ見える(中身は出ない)", await B.$$eval("#overlay .pcard.chosen", (e) => e.length), 0);
  await B.click("#overlay .pick");
  await A.waitForFunction(() => window.__kantai.net?.inGame);
  await B.waitForFunction(() => window.__kantai.net?.inGame);
  const sa = await S(A), sb = await S(B);
  expect("席", [sa.seat, sb.seat], [0, 1]);
  expect("全員の指揮官が試合の最初から決まっている", await A.evaluate(() => window.__kantai.state.players.map((p) => !!p.commander)), [true, true, true]);
  const nat = await A.evaluate(() => window.__kantai.state.players.map((p) => p.nation));
  expect("全員の国が決まっている(A は英国)", nat[0] === "UK" && nat.every((x) => !!x), true, JSON.stringify(nat));
  expect("B から見て A の手札は伏せてある", sb.hands[0].every((c) => c === "?"), true);
  expect("B から見て自分の手札は見える", sb.hands[1].some((c) => c !== "?"), true);
  expect("資源バーは自分の名前", [await A.textContent("#bar .who"), await B.textContent("#bar .who")].map((t) => t.slice(1).trim()), ["Alice", "Bob"]);
  expect("情報パネルに部屋コード", (await A.textContent("#info")).includes(code), true);
  const fogView = (P, other) => P.evaluate((o) => { const s = window.__kantai.state; return { fog: s.config.fog, other: Object.values(s.ships).filter((x) => x.owner === o).length, layer: window.__kantai.view.highlights.layers.get("fog").count > 0 }; }, other);
  expect("霧あり: A から B の艦は見えない", await fogView(A, 1), { fog: true, other: 0, layer: true });
  expect("霧あり: B から A の艦は見えない", await fogView(B, 0), { fog: true, other: 0, layer: true });

  // 数手番まわす: 手番の人は「ターン終了」、相手のボタンは押せない。CPU はサーバが打ち、画面は 1 手ずつ見せる
  let sawCpu = false;
  for (let k = 0; k < 6; k++) {
    const s = await S(A);
    if (s.cur === 2) {
      sawCpu = true;
      await A.waitForFunction(() => { const k = window.__kantai, s = k.state; return s.turnOrder[s.turnIndex] !== 2 && !k.net.playing && k.net.queue.length === 0; }, null, { timeout: 30000 });
      await B.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] !== 2; }, null, { timeout: 30000 });
      continue;
    }
    const [me, other] = s.cur === 0 ? [A, B] : [B, A];
    await me.waitForFunction(() => !window.__kantai.net.playing && window.__kantai.net.queue.length === 0);
    expect(`手番でない人のターン終了は押せない(${k})`, await other.$eval("#bar .end", (e) => e.disabled), true);
    expect(`手番の人は押せる(${k})`, await me.$eval("#bar .end", (e) => e.disabled), false);
    if (k === 0) {
      await me.screenshot({ path: `${out}/o2-myturn.png` });
      // 準備で選んだ国と指揮官が、相手の画面にも出ている(M11・M13)
      expect("手番の人の国と指揮官が相手の画面にも出る", await other.evaluate((pid) => { const p = window.__kantai.state.players[pid]; return !!p.commander && !!p.nation; }, s.cur), true);
    }
    await me.click("#bar .end");
    await other.waitForFunction((t) => window.__kantai.state.turn > t, s.turn);
    await me.waitForFunction((t) => window.__kantai.state.turn > t, s.turn);
  }
  expect("CPU の手番があった", sawCpu, true);
  expect("ログに手番の行がある", (await A.textContent("#log")).length > 0, true);
  expect("両方の手番が一致", (await S(A)).turn, (await S(B)).turn);

  // B が再読み込みしても、同じ席に戻る
  await B.reload();
  await B.waitForFunction(() => window.__kantai.net?.inGame, null, { timeout: 15000 });
  expect("再読み込みで同じ席", (await S(B)).seat, 1);
  // A は CPU の手を 1 手ずつ見せているので、見せ終わってから比べる(待たずに比べると 1 手ずれる)
  await A.waitForFunction(() => !window.__kantai.net.playing && window.__kantai.net.queue.length === 0, null, { timeout: 30000 });
  await B.waitForFunction(() => !window.__kantai.net.playing && window.__kantai.net.queue.length === 0, null, { timeout: 30000 });
  await A.waitForTimeout(500);
  expect("再読み込み後も手番が一致", (await S(B)).turn, (await S(A)).turn);
  await B.screenshot({ path: `${out}/o3-rejoin.png` });

  // 存在しない部屋(描画の重い A・B は閉じてから。ソフトウェア描画では 3 枚目の読み込みが遅れる)
  await A.close();
  await B.close();
  const C = await page();
  await C.goto(`${BASE}/?debug&room=ZZZZZ`);
  await C.fill("#oname", "Carol");
  await C.click("#join");
  await C.waitForSelector("#overlay .err");
  expect("無い部屋はエラー", (await C.textContent("#overlay .err")).includes("見つかりません"), true);

  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
