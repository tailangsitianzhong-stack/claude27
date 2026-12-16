/**
 * HUD(資源バー・造船・市場・鉱山強化・ターン終了)の操作確認。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-ui.cjs [出力先]
 * 期待どおりでなければ exit 1。
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?seed=3&debug");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  const res = () => p.textContent("#bar .res.gold b").then(Number);
  await p.screenshot({ path: out + "/u1.png" });
  const g0 = await res();
  const firstWho = (await p.textContent("#bar .who")).trim();
  // 手番の初めは指揮官タブが開くので、造船タブへ(指揮官の確認は check-commander.cjs)
  await p.click('#shop button[data-tab=build]');
  // 建造: 駆逐艦
  await p.click('#shop button[data-cls="destroyer"]');
  const g1 = await res();
  expect("駆逐艦の建造で金 −18", g0 - g1, 18);
  expect("建造キューに 1 件", await p.locator("#shop .q:not(.empty)").count(), 1);
  // 空きドックなし → 他のボタンは disabled、強引にクリックしてもエラーにならないこと
  expect("ドック満杯で建造ボタンが全部無効", await p.locator('#shop button[data-act=build]:not([disabled])').count(), 0);
  await p.click('#shop button[data-act=cancel]');
  expect("取消で 50% 返金(金 +9)", (await res()) - g1, 9);
  // 市場
  await p.click('#shop button[data-tab=market]');
  await p.click('#shop button[data-n="10"]');
  await p.click('#shop button[data-act=buy-powder]');
  expect("火薬 ×10 を購入(火薬 +10、金 −20)", [await p.textContent("#bar .res.powder b"), (await res())], ["30", g1 + 9 - 20]);
  await p.screenshot({ path: out + "/u2.png" });
  // 買えない数量
  await p.click('#shop button[data-n="25"]');
  expect("金が足りなければ購入ボタンが無効(鉄 ×25 = 金 75)", await p.locator('#shop button[data-act=buy-iron]').isDisabled(), (await res()) < 75);
  // ターン終了
  await p.click('#bar .end');
  await p.waitForTimeout(300);
  expect("ターン終了で手番が変わる", (await p.textContent("#bar .who")).trim() !== firstWho, true);
  await p.click('#shop button[data-tab=build]');
  // 自分の鉱山を選んで強化
  const pos = await p.evaluate(() => { const {state}=window.__kantai; const pid=state.turnOrder[state.turnIndex]; const m=Object.values(state.mines).find(m=>m.owner===pid&&m.kind==="gold"); const s=window.__kantai.view.tileToScreen(m.pos); return {x:s.x,y:s.y,id:m.id,pid}; });
  await p.mouse.click(pos.x, pos.y);
  await p.waitForTimeout(300);
  expect("自分の鉱山を選ぶと強化パネルが出る", await p.locator("#shop .mine").count(), 1);
  await p.screenshot({ path: out + "/u3.png" });
  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
