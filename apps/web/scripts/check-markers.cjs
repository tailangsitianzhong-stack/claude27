/**
 * 持ち物の目印(M8 K2): 画面の外の港・艦への矢印、「あと N 隻」、母港の被弾の点滅。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-markers.cjs [出力先]
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
async function run(b, label, opts) {
  const p = await (await b.newContext(opts)).newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(1000);
  const touch = !!opts.hasTouch;
  if (await p.evaluate(() => document.body.classList.contains("sheet-open"))) await p.tap('#touchbar [data-panel="sheet"]'); else await p.evaluate(() => (document.getElementById("shop").style.display = "none"));
  const vp = p.viewportSize();
  const arrows = () => p.evaluate(() => [...document.querySelectorAll("#edge button")].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, label: b.getAttribute("aria-label") }; }));
  // 1. 港が画面に入っているときは、港の矢印は出ない
  await p.evaluate(() => { const k = window.__kantai; const hq = k.state.players[k.truth.turnOrder[k.truth.turnIndex]].hq.pos; k.view.rig.focus(hq.x + 0.5, hq.y + 0.5, 14); });
  await p.waitForTimeout(1200);
  expect(`${label}: 港が見えていれば港の矢印なし`, (await arrows()).filter((a) => a.label === "自分の母港へ").length, 0);
  // 2. 遠くへ動かすと、港の矢印が出て、画面の中に収まる
  await p.evaluate(() => window.__kantai.view.rig.focus(34, 34, 14));
  await p.waitForTimeout(1500);
  const a = await arrows();
  expect(`${label}: 港の矢印が出る`, a.filter((x) => x.label === "自分の母港へ").length, 1);
  expect(`${label}: 矢印は画面内`, a.every((x) => x.l >= 0 && x.t >= 0 && x.r <= vp.width && x.b <= vp.height), true);
  await p.screenshot({ path: `${out}/m_${label}_edge.png` });
  // 3. タップで港へ寄る
  const hqBtn = p.locator('#edge button[aria-label="自分の母港へ"]');
  if (touch) await hqBtn.tap(); else await hqBtn.click();
  await p.waitForTimeout(1800);
  expect(`${label}: タップで港が見える所へ寄る`, (await arrows()).filter((x) => x.label === "自分の母港へ").length, 0);
  // 4. あと N 隻
  const left = await p.evaluate(() => { const k = window.__kantai; const me = k.truth.turnOrder[k.truth.turnIndex]; return Object.values(k.truth.ships).filter((s) => s.owner === me).length; });
  const sel = touch ? "#tb-end" : "#bar .end";
  expect(`${label}: 終了ボタンに「あと N 隻」`, await p.evaluate((s) => document.querySelector(s).dataset.left, sel), String(left));
  expect(`${label}: ::after の文字`, await p.evaluate((s) => getComputedStyle(document.querySelector(s), "::after").content, sel), touch ? `"あと${left}"` : `"あと ${left} 隻"`);
  // 動き終えた艦は数えない
  await p.evaluate(() => { const k = window.__kantai; const me = k.truth.turnOrder[k.truth.turnIndex]; const s = Object.values(k.truth.ships).find((x) => x.owner === me); s.acted = true; s.moveUsed = 99; k.dispatch({ type: "Buy", player: me, item: "powder", qty: 1 }); });
  await p.waitForTimeout(300);
  expect(`${label}: 動き終えた艦は数えない`, await p.evaluate((s) => document.querySelector(s).dataset.left, sel), String(left - 1));
  await p.screenshot({ path: `${out}/m_${label}_end.png` });
  // 5. 母港が撃たれると、柱が点滅する(alertUntil が設定される)
  await p.evaluate(() => { const k = window.__kantai; k.view.alertHq(0, 5); k.view.updateEntities(k.state, []); });
  expect(`${label}: エラーなし`, errs, []);
}
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  await run(b, "pc", { viewport: { width: 1360, height: 860 } });
  await run(b, "phone", devices["iPhone 13"]);
  await b.close();
  if (failed) process.exit(1);
})();
