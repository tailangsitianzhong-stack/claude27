/**
 * 宝箱のルーレット(M10 C1)の確認: 流れて止まる・結果が出る・タップでとばす・動きなしは回さない・スマホの幅。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-chest.cjs [出力先]
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected = true, note = "") => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name} ${note || JSON.stringify(actual)}`);
  if (!ok) failed = true;
};
/** 宝箱の隣に手番の艦を置いて開ける */
function openChest(seedHint) {
  const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
  const chest = Object.values(t.chests).find((c) => !c.opened);
  const ship = Object.values(t.ships).find((s) => s.owner === me && !s.acted);
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y) && !Object.values(t.chests).some((m) => m.pos.x === c.x && m.pos.y === c.y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const c = { x: chest.pos.x + dx, y: chest.pos.y + dy };
    if (free(c)) { ship.pos = c; break; }
  }
  k.view.updateEntities(k.state, []);
  return k.dispatch({ type: "Explore", player: me, shipId: ship.id, chestId: chest.id });
}
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  const load = async (page, q) => {
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(`http://localhost:5199/?debug&seed=7&n=2&${q}`);
    await page.waitForFunction(() => window.__kantai);
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const s = document.getElementById("shop"); if (s) s.style.display = "none";
      // 描画が重いと「止まっている間」を取りこぼすので、止まったことを覚えておく
      const r = document.getElementById("roulette");
      new MutationObserver(() => {
        if (!r.classList.contains("landed") || window.__landed) return;
        window.__landed = true;
        const p = r.querySelector(".rp").getBoundingClientRect(), w = r.querySelector(".rc.win").getBoundingClientRect(), rw = r.querySelector(".rw").getBoundingClientRect();
        window.__fit = { inside: p.left >= 0 && p.right <= innerWidth, off: Math.abs(w.left + w.width / 2 - (rw.left + rw.width / 2)) };
      }).observe(r, { attributes: true });
    });
  };

  // 1. 回って止まる
  const p = await b.newPage({ viewport: { width: 900, height: 640 } });
  await load(p, "anim=0.6");
  expect("開ける", await p.evaluate(openChest), null);
  await p.waitForSelector("#roulette.show");
  expect("駒が並ぶ", await p.evaluate(() => document.querySelectorAll("#roulette .rc").length), 44);
  expect("回っている間は結果なし", await p.evaluate(() => document.getElementById("roulette").classList.contains("landed")), false);
  await p.waitForTimeout(1000);
  const x1 = await p.evaluate(() => document.querySelector("#roulette .rtrack").style.transform);
  await p.screenshot({ path: `${out}/chest_spin.png` });
  await p.waitForSelector("#roulette.landed", { timeout: 8000 });
  expect("止まると結果が出る", await p.evaluate(() => document.querySelector("#roulette .rres b")?.textContent.length > 0), true);
  const win = await p.evaluate(() => { const w = document.querySelector("#roulette .rc.win").getBoundingClientRect(), r = document.querySelector("#roulette .rw").getBoundingClientRect(); return Math.abs((w.left + w.width / 2) - (r.left + r.width / 2)); });
  expect("結果の駒が中央に止まる", win < 30, true, `ずれ ${win.toFixed(1)}px`);
  expect("回っている途中だった", x1 !== (await p.evaluate(() => document.querySelector("#roulette .rtrack").style.transform)), true, x1);
  await p.screenshot({ path: `${out}/chest_landed.png` });
  await p.waitForFunction(() => !document.getElementById("roulette").classList.contains("show"), null, { timeout: 6000 });
  expect("自動で閉じる", true);

  await p.close(); // 描画が重いので、使い終えたページは閉じる
  // 2. タップでとばす
  const p2 = await b.newPage({ viewport: { width: 900, height: 640 } });
  await load(p2, "anim=0.6");
  // 重い描画で playwright のクリックが遅れると自然に止まってしまうので、ページの中で直接タップする
  await p2.evaluate(openChest);
  expect("回っている", await p2.evaluate(() => document.getElementById("roulette").classList.contains("show") && !document.getElementById("roulette").classList.contains("landed")), true);
  await p2.evaluate(() => document.getElementById("roulette").click());
  expect("タップで結果へ", await p2.evaluate(() => document.getElementById("roulette").classList.contains("landed")), true);
  await p2.evaluate(() => document.getElementById("roulette").click());
  expect("もう一度タップで閉じる", await p2.evaluate(() => document.getElementById("roulette").classList.contains("show")), false);

  await p2.close();
  // 3. 動きなしは回さず結果だけ
  const p3 = await b.newPage({ viewport: { width: 900, height: 640 } });
  await load(p3, "anim=0");
  await p3.evaluate(openChest);
  await p3.waitForFunction(() => document.getElementById("roulette").classList.contains("landed"), null, { timeout: 6000 });
  expect("動きなし: すぐ結果", true);

  await p3.close();
  // 4. スマホの幅
  const p4 = await b.newPage({ ...devices["iPhone 13"] });
  await load(p4, "anim=0.18"); // 遅くして(約 10 秒)、重い描画でも撮れるように
  await p4.evaluate(openChest);
  await p4.waitForSelector("#roulette.show");
  await p4.waitForTimeout(500);
  await p4.screenshot({ path: `${out}/chest_phone.png` });
  await p4.waitForFunction(() => window.__landed, null, { timeout: 20000 });
  const fit = await p4.evaluate(() => window.__fit);
  expect("スマホ: 画面に収まり、中央に止まる", fit.inside && fit.off < 26, true, JSON.stringify(fit));

  expect("エラーなし", errs.length === 0, true, errs.join(","));
  await b.close();
  if (failed) process.exit(1);
})();
