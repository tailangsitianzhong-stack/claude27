/**
 * 宝箱の見せ分け(M10 C2)のオンライン側: 開けた席だけにルーレットが出て、ほかの席には「宝箱(T2)を開けた」だけが届く。Playwright。
 *   cd apps/server && npx wrangler dev --port 8787 --ip 127.0.0.1
 *   cd apps/web && npx vite --port 5199 --strictPort
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-chest-online.cjs [出力先]
 * 部屋は本物。宝箱を開ける手そのものは、サーバが各席に配る形(開けた席=中身つき、ほかの席=中身なし)の step を画面に直接渡して確かめる。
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
  const page = async () => {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(String(e)));
    return p;
  };
  const A = await page(), B = await page();
  await A.goto(`${BASE}/?debug&setup&anim=0.6`);
  await A.click("#online");
  await A.fill("#oname", "Alice");
  await A.click("#create");
  await A.waitForSelector("#overlay .code");
  const code = (await A.textContent("#overlay .code")).trim();
  await B.goto(`${BASE}/?debug&room=${code}&anim=0.6`);
  await B.fill("#oname", "Bob");
  await B.click("#join");
  await B.waitForSelector("#overlay .code");
  await A.waitForFunction(() => document.querySelectorAll("#overlay .seat").length === 2);
  await A.fill("#lseed", "11");
  await A.click("#lstart");
  // 国 → 指揮官(どちらも先頭を選ぶ)
  for (const stage of [".ncard", ".pcard:not(.ncard)"])
    for (const P of [A, B]) { await P.waitForSelector(`#overlay ${stage} .pick`, { timeout: 15000 }); await P.click(`#overlay ${stage} .pick`); }
  await A.waitForFunction(() => window.__kantai.net?.inGame);
  await B.waitForFunction(() => window.__kantai.net?.inGame);
  await A.waitForTimeout(1500);

  // 席 0 が T2 の宝箱で金 +77 を引いた手。A には中身つき、B には中身なしで届く
  const feed = (P, seat, full) => P.evaluate(({ seat, full }) => {
    const k = window.__kantai, st = JSON.parse(JSON.stringify(k.state));
    delete st.map;
    const before = k.state;
    const evs = [{ type: "ChestOpened", chestId: "chestX", player: 0, tier: 2, ...(full ? { result: "resources" } : {}) }];
    if (full) {
      evs.push({ type: "ResourcesChanged", player: 0, delta: { gold: 77 }, reason: "chest" });
      st.players[0].resources.gold += 77;
    }
    const bar = () => document.getElementById("bar").innerText.replace(/\s+/g, " ");
    const goldBefore = before.players[0].resources.gold;
    k.applyStep({ state: st, events: evs });
    return { goldBefore, bar: bar(), rou: document.getElementById("roulette").classList.contains("show"), toast: document.getElementById("toast").innerText, log: document.getElementById("log").innerText };
  }, { seat, full });
  const ra = await feed(A, 0, true);
  const rb = await feed(B, 1, false);
  expect("A(開けた席)にルーレットが出る", ra.rou, true);
  expect("A: 回している間は金が開ける前のまま", ra.bar.includes(String(ra.goldBefore)) && !ra.bar.includes(String(ra.goldBefore + 77)), true, ra.bar);
  expect("A: 回している間はログに宝箱の行がない", /宝箱/.test(ra.log), false);
  await A.evaluate(() => document.getElementById("roulette").click());
  expect("A: 結果は金 +77", await A.evaluate(() => document.querySelector("#roulette .rres b")?.textContent), "金 +77");
  await A.evaluate(() => document.getElementById("roulette").click());
  const after = await A.evaluate(() => ({ bar: document.getElementById("bar").innerText.replace(/\s+/g, " "), log: document.getElementById("log").innerText }));
  expect("A: 閉じたら金が増える", after.bar.includes(String(ra.goldBefore + 77)), true, after.bar);
  expect("A: 閉じたらログに宝箱の行が出る", /宝箱/.test(after.log), true);
  expect("B(ほかの席)にルーレットは出ない", rb.rou, false);
  expect("B: 種類だけ知らせる", /Alice が宝箱\(T2\)を開けた/.test(rb.toast), true, rb.toast);
  expect("B: ログに中身は出ない", /宝箱/.test(rb.log) && !/→/.test(rb.log.split("\n").filter((l) => /宝箱/.test(l)).join("")), true);
  await B.screenshot({ path: `${out}/chest_online_b.png` });
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
