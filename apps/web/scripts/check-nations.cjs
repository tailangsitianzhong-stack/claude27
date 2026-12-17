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
  expect("国の画面に紋が 10 個", emb, ["JP", "US", "UK", "DE", "FR", "IT", "RU", "CN", "KR", "IN"].map((n) => `#i-nation-${n}`));
  expect("おまかせボタンが国の一覧より上", await p.evaluate(() => document.querySelector("#nrandom").getBoundingClientRect().top < document.querySelector(".ncard").getBoundingClientRect().top));
  expect("数値の表は初めは閉じている", await p.$$eval("#overlay .ndet[open]", (e) => e.length), 0);
  await p.click('#overlay .ncard[data-nation="IN"] summary');
  expect("開くと 4 艦の表が見える", await p.evaluate(() => document.querySelector('.ncard[data-nation="IN"] .ntab').getBoundingClientRect().height > 40));
  await p.screenshot({ path: `${out}/nations_pick10.png` });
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
  // スマホ幅: 10 か国の画面で横にはみ出さず、ボタンが指で押せる大きさ
  const m = await b.newContext({ ...devices["iPhone 12"] });
  const q = await m.newPage();
  q.on("pageerror", (e) => errs.push(String(e)));
  await q.goto("http://localhost:5199/?debug&setup&seed=5&aistep=600000");
  await q.waitForSelector("#start");
  await q.tap('[data-n="2"]');
  await q.tap('[data-ai="1"]');
  await q.tap("#start");
  await q.waitForSelector("#overlay .ncard .pick");
  const w = await q.evaluate(() => ({ sw: document.querySelector("#overlay").scrollWidth, cw: document.querySelector("#overlay").clientWidth, h: document.querySelector("#overlay .ncard .pick").getBoundingClientRect().height }));
  expect("スマホ: 横にはみ出さない", w.sw <= w.cw + 1);
  expect("スマホ: 国のボタンが 40px 以上", w.h >= 40, true, `${Math.round(w.h)}px`);
  await q.screenshot({ path: `${out}/nations_pick10_phone.png` });
  // 新しい国の艦が 3D で作れる(英語の画面に出す造船メニュー)
  await q.tap('#overlay .pick[data-nation="KR"]');
  await q.waitForSelector("#overlay .pcard:not(.ncard) .pick");
  await q.tap("#overlay .pick");
  await q.waitForFunction(() => window.__kantai.truth.players[0].nation === "KR");
  const kr = await q.evaluate(() => window.__kantai.truth.players[0].nation + ":" + Object.values(window.__kantai.truth.ships).filter((x) => x.owner === 0).map((x) => x.classId).join());
  expect("韓国の初期艦", kr.startsWith("KR:kr_"), true, kr);
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
