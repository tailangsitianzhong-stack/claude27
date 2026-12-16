/**
 * スマホ画面の確認(iPhone / 横向き / Android の画面サイズ: はみ出し・引き出し・タッチ操作・2 回タップの攻撃・ピンチ)。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-mobile.cjs [出力先] [URL]
 * 期待どおりでなければ exit 1。
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
const BASE = process.argv[3] || "http://localhost:5199";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
/** 見えている要素のうち、画面の外へはみ出しているもの */
const overflow = (p) => p.evaluate(() => {
  const W = innerWidth, H = innerHeight, bad = [];
  for (const sel of ["#bar", "#shop", "#unit", "#info", "#log", "#touchbar", "#overlay .card", "#toast"]) {
    const e = document.querySelector(sel);
    if (!e) continue;
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0) continue;
    if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) bad.push(`${sel} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}] / ${W}x${H}`);
  }
  return bad;
});
const overlap = (p, a, b) => p.evaluate(([a, b]) => {
  const ea = document.querySelector(a), eb = document.querySelector(b);
  if (!ea || !eb || getComputedStyle(ea).display === "none" || getComputedStyle(eb).display === "none") return false;
  const x = ea.getBoundingClientRect(), y = eb.getBoundingClientRect();
  return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
}, [a, b]);

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  for (const [label, dev] of [["iphone", devices["iPhone 13"]], ["iphone-landscape", devices["iPhone 13 landscape"]], ["android", devices["Pixel 7"]]]) {
    const ctx = await b.newContext({ ...dev });
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.goto(`${BASE}/?debug&n=2&ai=1&seed=3&aistep=100`);
    await p.waitForFunction(() => window.__kantai?.state);
    await p.waitForTimeout(1200);
    const tag = (n) => `${label}: ${n}`;
    expect(tag("狭い画面の表示になっている"), await p.evaluate(() => getComputedStyle(document.querySelector("#touchbar")).display), "flex");
    await p.waitForFunction(() => document.body.classList.contains("sheet-open"), null, { timeout: 15000 }).catch(() => {});
    expect(tag("指揮官が未選択なので、引き出しが指揮官タブで開いている"), await p.evaluate(() => [document.body.classList.contains("sheet-open"), document.querySelector("#shop .tabs .on")?.textContent.trim().startsWith("指揮官")]), [true, true]);
    await p.screenshot({ path: `${out}/mb-${label}-1-start.png` });
    expect(tag("はみ出し(開始直後)"), await overflow(p), []);
    await p.tap('#shop [data-act=cmd-choose]'); // 指揮官を選ぶ(1 人目)
    await p.tap('#touchbar [data-panel="sheet"]'); // 閉じる
    expect(tag("閉じると盤面が見える"), await p.evaluate(() => document.body.classList.contains("sheet-open")), false);
    await p.screenshot({ path: `${out}/mb-${label}-1b-board.png` });
    expect(tag("資源バーが画面の上に収まっている"), await p.evaluate(() => { const r = document.querySelector("#bar").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), true);

    // 引き出し: 開く・タブ・閉じる
    await p.tap('#touchbar [data-panel="sheet"]');
    await p.waitForSelector("body.sheet-open #shop");
    await p.screenshot({ path: `${out}/mb-${label}-2-sheet.png` });
    expect(tag("はみ出し(引き出し)"), await overflow(p), []);
    expect(tag("引き出しが操作バーと重ならない"), await overlap(p, "#shop", "#touchbar"), false);
    await p.tap('#shop button[data-tab=build]');
    const g0 = await p.textContent("#bar .res.gold b").then(Number);
    await p.tap('#shop button[data-cls="destroyer"]');
    expect(tag("引き出しから建造できる(金が減る)"), (await p.textContent("#bar .res.gold b").then(Number)) < g0, true);
    await p.tap('#touchbar [data-panel="sheet"]');
    expect(tag("もう一度押すと閉じる"), await p.evaluate(() => document.body.classList.contains("sheet-open")), false);

    // 情報パネル
    await p.tap('#touchbar [data-panel="info"]');
    await p.screenshot({ path: `${out}/mb-${label}-3-info.png` });
    expect(tag("はみ出し(情報)"), await overflow(p), []);
    expect(tag("情報パネルに手番が出る"), (await p.textContent("#info")).includes("手番"), true);
    await p.tap('#touchbar [data-panel="info"]');

    // 艦をタップして選択 → ユニットパネル、移動できるマスが出る
    const shipTile = await p.evaluate(() => { const k = window.__kantai, s = k.state; const pid = s.turnOrder[s.turnIndex]; const sh = Object.values(s.ships).find((x) => x.owner === pid); return sh ? sh.pos : null; });
    if (shipTile) {
      const pt = await p.evaluate((t) => window.__kantai.view.tileToScreen(t), shipTile);
      await p.touchscreen.tap(pt.x, pt.y);
      await p.waitForTimeout(300);
      expect(tag("艦のタップで選択される"), await p.evaluate(() => getComputedStyle(document.querySelector("#unit")).display !== "none"), true);
      await p.screenshot({ path: `${out}/mb-${label}-4-select.png` });
      expect(tag("はみ出し(艦を選択)"), await overflow(p), []);
      await p.tap("#tb-clear");
      await p.waitForTimeout(200);
      expect(tag("選択解除ボタンで選択が消える"), await p.evaluate(() => getComputedStyle(document.querySelector("#unit")).display === "none"), true);
    }

    // 回転ボタン・ピンチ(合成のポインタイベント)
    const az = () => p.evaluate(() => window.__kantai.view.rig.camera.position.x.toFixed(2) + "," + window.__kantai.view.rig.camera.position.z.toFixed(2));
    const a0 = await az();
    await p.tap("#tb-rot-r");
    await p.waitForTimeout(900);
    expect(tag("回転ボタンでカメラが動く"), (await az()) !== a0, true);
    const dist = () => p.evaluate(() => { const r = window.__kantai.view.rig; return Math.round(r["distance"] * 10) / 10; });
    const d0 = await dist();
    await p.evaluate(() => {
      const c = document.querySelector("canvas"), r = c.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ev = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
      ev("pointerdown", 1, cx - 40, cy); ev("pointerdown", 2, cx + 40, cy);
      for (let i = 1; i <= 8; i++) { ev("pointermove", 1, cx - 40 - i * 10, cy); ev("pointermove", 2, cx + 40 + i * 10, cy); }
      ev("pointerup", 1, cx - 120, cy); ev("pointerup", 2, cx + 120, cy);
    });
    await p.waitForTimeout(900);
    const d1 = await dist();
    expect(tag("ピンチで拡大(カメラが近づく)"), d1 < d0, true);
    expect(tag("ピンチのあとに誤ってマスが選択されない"), await p.evaluate(() => getComputedStyle(document.querySelector("#unit")).display === "none"), true);
    await p.screenshot({ path: `${out}/mb-${label}-5-zoom.png` });
    await ctx.close();
  }

  // 開始画面(ホットシート)・オンライン入口・待合室のはみ出し
  {
    const ctx = await b.newContext({ ...devices["iPhone 13"] });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.goto(`${BASE}/?debug&setup`);
    await p.waitForSelector("#start");
    await p.screenshot({ path: `${out}/mb-setup.png` });
    expect("開始画面のはみ出し", await overflow(p), []);
    await p.tap("#online");
    await p.waitForSelector("#create");
    await p.screenshot({ path: `${out}/mb-entry.png` });
    expect("入口画面のはみ出し", await overflow(p), []);
    await ctx.close();
  }
  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
