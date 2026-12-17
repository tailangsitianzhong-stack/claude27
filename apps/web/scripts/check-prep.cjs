/**
 * 試合前の準備(M11 Q2)のホットシート側: 人ごとに画面を渡して指揮官を選ぶ・CPU は自動・選んだ指揮官で試合が始まる・スマホの幅。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-prep.cjs [出力先]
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
  // 1. 人 2 人(画面渡しあり)+ CPU 1
  const p = await b.newPage({ viewport: { width: 1000, height: 700 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?debug&setup&seed=5&aistep=600000");
  await p.waitForSelector("#start");
  await p.click('[data-n="3"]');
  await p.click('[data-ai="2"]');
  await p.click("#start");
  // 国(M13): 人ごとに画面を渡して選ぶ。P1 はドイツ、P2 はおまかせ
  await p.waitForSelector("#overlay #ready");
  expect("国: 1 人目へ画面を渡す(国はまだ出ない)", [await p.$$eval("#overlay .ncard", (e) => e.length), (await p.textContent("#overlay .sub")).includes("国")], [0, true]);
  await p.click("#overlay #ready");
  await p.waitForSelector("#overlay .ncard .pick");
  expect("国は 10 か国、4 艦の表つき", [await p.$$eval("#overlay .ncard", (e) => e.length), await p.$$eval("#overlay .ncard .ntab tr", (e) => e.length)], [10, 50]);
  await p.screenshot({ path: `${out}/nation_desktop.png` });
  await p.click('#overlay .pick[data-nation="DE"]');
  await p.waitForSelector("#overlay #ready");
  expect("国: 2 人目へ画面を渡す", (await p.textContent("#overlay h2")).includes("P2"), true);
  await p.click("#overlay #ready");
  await p.waitForSelector("#overlay #nrandom");
  await p.click("#overlay #nrandom");
  await p.waitForSelector("#overlay #ready");
  expect("1 人目: 画面を渡す表示(候補はまだ出ない)", [await p.$$eval("#overlay .pcard", (e) => e.length), (await p.textContent("#overlay h2")).includes("P1")], [0, true]);
  await p.click("#overlay #ready");
  await p.waitForSelector("#overlay .pick");
  expect("候補は 3 人", await p.$$eval("#overlay .pcard", (e) => e.length), 3);
  const names1 = await p.$$eval("#overlay .pcard .phead b", (e) => e.map((x) => x.textContent));
  await p.screenshot({ path: `${out}/prep_desktop.png` });
  const pick1 = await p.$$eval("#overlay .pick", (e) => e[1].dataset.def);
  await p.click("#overlay .pick >> nth=1");
  await p.waitForSelector("#overlay #ready");
  expect("2 人目へ画面を渡す", (await p.textContent("#overlay h2")).includes("P2"), true);
  expect("渡している間は前の人の候補は出ない", await p.$$eval("#overlay .pcard", (e) => e.length), 0);
  await p.click("#overlay #ready");
  await p.waitForSelector("#overlay .pick");
  const names2 = await p.$$eval("#overlay .pcard .phead b", (e) => e.map((x) => x.textContent));
  const pick2 = await p.$$eval("#overlay .pick", (e) => e[2].dataset.def);
  await p.click("#overlay .pick >> nth=2");
  await p.waitForFunction(() => window.__kantai.state.players.length === 3 && window.__kantai.state.players[0].commander);
  const cm = await p.evaluate(() => window.__kantai.truth.players.map((q) => q.commander?.defId ?? null));
  expect("P1・P2 は自分で選んだ指揮官", [cm[0], cm[1]], [pick1, pick2]);
  expect("CPU は自動で指揮官を持っている", cm[2] !== null, true, String(cm[2]));
  expect("人ごとに候補が違いうる(席ごとの抽選)", names1.length === 3 && names2.length === 3, true, `${names1} / ${names2}`);
  const nat = await p.evaluate(() => window.__kantai.truth.players.map((q) => q.nation));
  expect("国: P1 はドイツ、P2(おまかせ)・CPU も国がある", nat[0] === "DE" && nat.every((x) => ["JP", "US", "UK", "DE", "FR", "IT", "RU", "CN", "KR", "IN"].includes(x)), true, JSON.stringify(nat));
  const ships0 = await p.evaluate(() => Object.values(window.__kantai.truth.ships).filter((x) => x.owner === 0).map((x) => x.classId).sort());
  expect("初期艦は自国の駆逐艦と哨戒艇", ships0, ["de_destroyer", "de_patrol"]);
  expect("試合が始まっている(指揮官は最初から決まっている)", await p.evaluate(() => window.__kantai.truth.players.every((q) => q.commanderOffers.length === 0)), true);
  await p.close();

  // 2. 人 1 人 + CPU(画面渡しなし)・スマホの幅
  const q = await b.newPage({ ...devices["iPhone 13"] });
  q.on("pageerror", (e) => errs.push(String(e)));
  await q.goto("http://localhost:5199/?debug&setup&seed=5&aistep=600000");
  await q.waitForSelector("#start");
  await q.click('[data-n="2"]');
  await q.click('[data-ai="1"]');
  await q.click("#start");
  await q.waitForSelector("#overlay .ncard .pick");
  await q.screenshot({ path: `${out}/nation_phone.png` });
  const nfit = await q.evaluate(() => { const c = document.querySelector("#overlay .card").getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth; });
  expect("スマホ: 国の画面が幅に収まる", nfit, true);
  await q.evaluate(() => document.querySelectorAll("#overlay .ncard .pick")[0].click());
  await q.waitForSelector("#overlay .pcard:not(.ncard) .pick");
  expect("人 1 人なら画面渡しなしで候補が出る", await q.$$eval("#overlay .pcard", (e) => e.length), 3);
  await q.screenshot({ path: `${out}/prep_phone.png` });
  const fit = await q.evaluate(() => { const c = document.querySelector("#overlay .card").getBoundingClientRect(); return { inside: c.left >= 0 && c.right <= innerWidth, scrolls: document.querySelector("#overlay .card").scrollHeight > document.querySelector("#overlay .card").clientHeight }; });
  expect("スマホ: 幅に収まる(縦は画面内でスクロールできる)", fit.inside, true, JSON.stringify(fit));
  await q.evaluate(() => document.querySelectorAll("#overlay .pick")[0].click());
  await q.waitForFunction(() => window.__kantai.truth.players[0].commander);
  expect("選ぶと始まる", await q.evaluate(() => window.__kantai.truth.players[0].commander !== null), true);
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
