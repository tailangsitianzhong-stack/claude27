/**
 * アイコン一覧ページ(/icons.html)と、長押し・重ねたときの説明の確認。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-icons.cjs [出力先]
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  // パソコン: 一覧ページ + マウスを重ねる
  const p = await (await b.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 })).newPage();
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/icons.html");
  await p.waitForSelector(".cell");
  const total = await p.$$eval(".cell", (e) => e.length);
  const todo = await p.$$eval(".cell.todo", (e) => e.length);
  expect("一覧の数と、描いてある数", [total > 100, total - todo >= 9], [true, true]);
  expect("描いてある絵は実際に描画される(幅がある)", await p.$$eval(".cell:not(.todo) svg.ic", (e) => e.every((s) => s.getBoundingClientRect().width > 0)), true);
  await p.screenshot({ path: `${out}/ic-gallery.png`, clip: { x: 0, y: 0, width: 1100, height: 520 } });
  for (const f of ["f-gray", "f-prot", "f-deut"]) {
    await p.click(`[data-f=${f}]`);
    await p.screenshot({ path: `${out}/ic-${f}.png`, clip: { x: 0, y: 0, width: 1100, height: 330 } });
  }
  await p.click("[data-f='']");
  await p.hover(".cell:not(.todo) svg.ic");
  await p.waitForSelector("#tip.show");
  expect("マウスを重ねると名前が出る", (await p.textContent("#tip")).length > 0, true);
  await p.mouse.move(5, 5);
  await p.waitForFunction(() => !document.querySelector("#tip.show"));
  expect("離すと消える", await p.$("#tip.show"), null);

  // スマホ: 長押し(0.4 秒)で説明
  const m = await (await b.newContext({ ...devices["iPhone 13"] })).newPage();
  m.on("pageerror", (e) => errs.push(String(e)));
  await m.goto("http://localhost:5199/icons.html");
  await m.waitForSelector(".cell");
  const press = (ms) => m.evaluate((ms) => new Promise((res) => {
    const el = document.querySelector(".cell:not(.todo) svg.ic"), r = el.getBoundingClientRect();
    const ev = (t) => el.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: "touch", clientX: r.left + 5, clientY: r.top + 5, bubbles: true }));
    ev("pointerdown"); setTimeout(() => { const shown = !!document.querySelector("#tip.show"); ev("pointerup"); res(shown); }, ms);
  }), ms);
  expect("短いタップでは出ない", await press(150), false);
  expect("0.4 秒以上の長押しで出る", await press(700), true);
  await m.screenshot({ path: `${out}/ic-mobile.png` });
  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
