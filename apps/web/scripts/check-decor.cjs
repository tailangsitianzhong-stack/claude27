/**
 * 勲章・改装の 3D の印と演出(M15 R4)の確認。Playwright。
 *   npx vite --port 5199 --strictPort   # 別のターミナルで(apps/web)
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-decor.cjs [出力先]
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
/** 手番の人の艦と敵艦を、射程内(2 マス)に置く。敵艦の HP = hp */
function setup(hp) {
  const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
  const ship = Object.values(t.ships).find((s) => s.owner === me);
  const enemy = Object.values(t.ships).find((s) => s.owner !== me);
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y);
  for (const [dx, dy] of [[2, 0], [0, 2], [-2, 0], [0, -2], [1, 0], [0, 1]]) {
    const c = { x: ship.pos.x + dx, y: ship.pos.y + dy };
    if (free(c)) { enemy.pos = c; break; }
  }
  enemy.hp = hp;
  t.players[me].resources = { gold: 300, iron: 300, powder: 30 };
  k.view.updateEntities(k.state, []);
  k.view.rig.focus(ship.pos.x + 0.5, ship.pos.y + 0.5, 6);
  return { ship: ship.id, enemy: enemy.id, me };
}
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));

  // 1. 撃沈 → 最初の勲章: 予定に medal、演出の間は帯なし、終わると帯が付く。帯の文字も出る
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  let i = await p.evaluate(setup, 1);
  await p.waitForTimeout(600);
  expect("撃つ", await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i), null);
  expect("予定: 発砲・着弾・沈没・勲章", await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind)), ["shot", "impact", "sink", "medal"]);
  expect("演出の前は帯なし(前の状態で待つ)", await p.evaluate((id) => window.__kantai.view.ships.get(id).decor === null, i.ship), true);
  await p.waitForFunction(() => document.querySelector("#cast.show")?.textContent.includes("銅の勲章"), null, { timeout: 8000 }).catch(() => {});
  expect("帯に勲章の名前", await p.evaluate(() => [document.querySelector("#cast")?.textContent.includes("銅の勲章"), document.querySelector("#cast")?.textContent.includes("撃沈 1")]), [true, true]);
  expect("合図で帯が付く", await p.evaluate((id) => window.__kantai.view.ships.get(id).decor !== null, i.ship), true);
  await p.screenshot({ path: `${out}/dc_medal.png` });
  await p.evaluate(() => window.__kantai.motion);
  expect("演出が終わっても帯は残る", await p.evaluate((id) => window.__kantai.view.ships.get(id).decorKey, i.ship), "1--");

  // 2. 改装: 予定に refit、合図で印が付く、帯に改装の名前
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 22);
  await p.waitForTimeout(600);
  expect("改装する", await p.evaluate((i) => window.__kantai.dispatch({ type: "RefitShip", player: i.me, shipId: i.ship, refitId: "longgun" }), i), null);
  expect("予定: refit", await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind)), ["refit"]);
  await p.waitForFunction(() => document.querySelector("#cast.show")?.textContent.includes("長砲身"), null, { timeout: 8000 }).catch(() => {});
  expect("帯に改装の名前", await p.evaluate(() => document.querySelector("#cast")?.textContent.includes("長砲身")), true);
  await p.waitForTimeout(500);
  expect("粒子が出ている", await p.evaluate(() => window.__kantai.view.effects.particles.active > 0), true);
  await p.screenshot({ path: `${out}/dc_refit.png` });
  await p.evaluate(() => window.__kantai.motion);
  expect("改装の印が付いている", await p.evaluate((id) => window.__kantai.view.ships.get(id).decorKey, i.ship), "0r-");

  // 3. 見た目の確認用: 勲章 3 段・改装・古参を全部付けた艦の近景(銅・銀・金の帯が見分けられる)
  await p.evaluate((i) => {
    const k = window.__kantai, s = k.truth.ships[i.ship];
    s.kills = 6; s.refit = "gun"; s.bornRound = k.truth.round - 9;
    for (const st of new Set([k.state])) { const v = st.ships[i.ship]; v.kills = 6; v.refit = "gun"; v.bornRound = st.round - 9; }
    k.view.updateEntities(k.state, []);
    k.view.rig.focus(s.pos.x + 0.5, s.pos.y + 0.5, 2.6);
  }, i);
  await p.waitForTimeout(700);
  expect("勲章 3 段・改装・古参が付く", await p.evaluate((id) => window.__kantai.view.ships.get(id).decorKey, i.ship), "3rv");
  await p.screenshot({ path: `${out}/dc_full.png` });

  // 4. 動きなし(anim=0): 演出は無いが、帯と飾りはすぐ付く
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 22);
  expect("動きなしで改装", await p.evaluate((i) => window.__kantai.dispatch({ type: "RefitShip", player: i.me, shipId: i.ship, refitId: "armor" }), i), null);
  expect("演出の予定なし", await p.evaluate(() => window.__kantai.view.lastEffects.cues.length), 0);
  await p.waitForTimeout(300);
  expect("帯はすぐ出て、印も付く", await p.evaluate((id) => [document.querySelector("#cast")?.textContent.includes("装甲増設"), window.__kantai.view.ships.get(id).decorKey], i.ship), [true, "0r-"]);

  expect("エラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
