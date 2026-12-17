/**
 * 宝箱の演出(M10 C3)の確認: 宝箱をタップすると確率表、開けると蓋の光の合図、SR/LR の設計図は影絵から色が付く。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-chest3.cjs [出力先]
 */
const { chromium } = require("playwright");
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
  const p = await b.newPage({ viewport: { width: 900, height: 640 } });
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.12");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  await p.evaluate(() => { document.getElementById("shop").style.display = "none"; });

  // 1. 宝箱のマスをタップ → 確率表
  const info = await p.evaluate(() => {
    const k = window.__kantai, c = Object.values(k.state.chests).find((x) => !x.opened);
    k.view.focusOn(c.pos);
    return { pos: c.pos, tier: c.tier };
  });
  await p.waitForTimeout(1500);
  let panel = { shown: false, text: "" };
  for (const dy of [0, 8, 16, -8, 24]) {
    const xy = await p.evaluate(({ pos, dy }) => { const s = window.__kantai.view.tileToScreen(pos); const r = document.querySelector("#stage canvas").getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y + dy, sx: s.x, sy: s.y }; }, { pos: info.pos, dy });
    await p.mouse.move(xy.x, xy.y);
    await p.mouse.click(xy.x, xy.y);
    await p.waitForTimeout(400);
    panel = await p.evaluate(() => ({ shown: getComputedStyle(document.getElementById("unit")).display !== "none", text: document.getElementById("unit").innerText }));
    if (panel.shown) break;
  }
  expect("宝箱をタップすると確率表が出る", panel.shown && /宝箱 T\d/.test(panel.text) && /資源 \d+%/.test(panel.text) && /設計図 \d+%/.test(panel.text), true, panel.text.replace(/\s+/g, " "));
  await p.screenshot({ path: `${out}/chest_odds.png` });

  // 2. 開けると蓋の光(合図が出て、柱が立つ)
  await p.evaluate(() => { window.__cues = []; const v = window.__kantai.view; const orig = v.updateEntities.bind(v); v.updateEntities = (...a) => { const r = orig(...a); window.__cues.push(...v.lastEffects.cues.map((c) => c.kind)); return r; }; });
  await p.evaluate(() => {
    const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
    const chest = Object.values(t.chests).find((c) => !c.opened);
    const ship = Object.values(t.ships).find((s) => s.owner === me && !s.acted);
    const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y) && !Object.values(t.chests).some((m) => m.pos.x === c.x && m.pos.y === c.y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = { x: chest.pos.x + dx, y: chest.pos.y + dy }; if (free(c)) { ship.pos = c; break; } }
    k.view.updateEntities(k.state, []);
    window.__cues = [];
    k.dispatch({ type: "Explore", player: me, shipId: ship.id, chestId: chest.id });
  });
  expect("蓋の光の合図が出る", await p.evaluate(() => window.__cues.includes("chestOpen")), true);
  await p.evaluate(() => { const r = document.getElementById("roulette"); r.click(); r.click(); }); // ルーレットを閉じて 3D を見る
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${out}/chest_light.png` });

  // 3. SR/LR は影絵から色が付く(見た目の部品: 大きな絵 + rsil)
  const rare = await p.evaluate(async () => {
    const mod = await import("/src/ui/chestRoulette.ts");
    const root = document.getElementById("roulette");
    const R = new mod.ChestRoulette(root);
    const strip = Array.from({ length: 44 }, () => ({ kind: "resource", res: "gold", amount: 30 }));
    strip[36] = { kind: "blueprint", classId: "yamato", rarity: "LR" };
    R.show({ chestId: "c9", tier: 3, item: strip[36], strip, stopIndex: 36 }, { instant: true });
    return { has: !!root.querySelector(".rres .rsil"), cls: root.className };
  });
  expect("LR は大きな影絵つきの結果", rare.has && /r-LR/.test(rare.cls), true, rare.cls);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/chest_rare.png` });
  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
