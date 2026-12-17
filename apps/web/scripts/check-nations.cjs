/**
 * 国(M13 N2): 紋・HUD・情報パネル・造船メニュー(自国の 4 艦)・国の選択画面。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-nations.cjs [出力先]
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected = true, note = "") => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name} ${note || JSON.stringify(actual)}`);
  if (!ok) failed = true;
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1000, height: 700 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?debug&setup&seed=5&aistep=600000");
  await p.waitForSelector("#start");
  await p.click('[data-n="2"]');
  await p.click('[data-ai="1"]');
  await p.click("#start");
  await p.waitForSelector("#overlay .ncard .pick");
  const emb = await p.$$eval("#overlay .ncard .phead svg use", (e) => e.map((x) => x.getAttribute("href")));
  expect("国の画面に紋が 4 つ", emb, ["#i-nation-JP", "#i-nation-US", "#i-nation-UK", "#i-nation-DE"]);
  await p.click('#overlay .pick[data-nation="JP"]');
  await p.waitForSelector("#overlay .pcard:not(.ncard) .pick");
  await p.click("#overlay .pick");
  await p.waitForFunction(() => window.__kantai.state.players.length === 2 && window.__kantai.state.players[0].commander);
  const nat = await p.evaluate(() => window.__kantai.truth.players.map((q) => q.nation));
  expect("P1 は日本", nat[0], "JP");
  // 国の紋が HUD の名前の横と情報パネルにある
  expect("HUD に自分の国の紋", await p.$$eval("#bar .who svg use", (e) => e.map((x) => x.getAttribute("href"))), ["#i-nation-JP"]);
  await p.click('#bar [data-act="tab-info"], #bar .info, [data-tab="info"]').catch(() => {});
  const nrow = await p.$$eval("#info .nrow", (e) => e.length).catch(() => -1);
  expect("情報パネルに全員の国の紋", nrow, 2);
  // 造船メニュー: 自国の 4 艦だけ
  await p.evaluate(() => window.__kantai.hud?.openTab?.("build"));
  const ids = await p.$$eval("#shop button[data-cls]", (e) => e.map((x) => x.dataset.cls));
  expect("造船メニューは日本の 4 艦", ids.slice(0, 4), ["jp_patrol", "jp_destroyer", "jp_cruiser", "jp_battleship"]);
  await p.screenshot({ path: `${out}/nations_build.png` });
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
