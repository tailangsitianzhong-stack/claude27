/**
 * 勲章・改装・艦の名前(M15 R3)の画面の確認。Playwright。
 *   npx vite --port 5199 --strictPort   # 別のターミナルで(apps/web)
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-refit.cjs [出力先]
 * 期待どおりでなければ exit 1。
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
/** 手番の人の、母港の隣の艦(1 隻目)をカメラの中央に寄せて、画面の位置を返す */
const ownShip = async (p) => {
  const id = await p.evaluate(() => {
    const k = window.__kantai, st = k.state, me = st.turnOrder[st.turnIndex];
    const s = Object.values(st.ships).filter((x) => x.owner === me).sort((a, b) => a.id.localeCompare(b.id))[0];
    st.players[me].resources = { gold: 300, iron: 300, powder: 30 };
    k.hud.render(st);
    k.view.rig.focus(s.pos.x + 0.5, s.pos.y + 0.5, 8);
    return s.id;
  });
  await p.waitForTimeout(700);
  const at = await p.evaluate((id) => window.__kantai.view.tileToScreen(window.__kantai.state.ships[id].pos), id);
  return { id, ...at };
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  // ---------------------------------------------------------------- PC
  {
    const p = await b.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.goto("http://localhost:5199/?seed=3&debug");
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    const s = await ownShip(p);
    await p.mouse.click(s.x, s.y);
    await p.waitForTimeout(300);
    const unit = await p.textContent("#unit");
    expect("自艦のパネルに撃沈数と未改装", [unit.includes("撃沈 0"), unit.includes("未改装")], [true, true]);
    expect("母港の隣なので「改装する」ボタン", await p.locator("#unit [data-act=open-refit]").count(), 1);
    await p.click("#unit [data-act=open-refit]");
    await p.waitForTimeout(200);
    expect("造船タブに改装の欄(汎用 6 + 専用 1)", [await p.locator("#shop .tabs .on").textContent().then((t) => t.trim()), await p.locator("#shop .refit .ri").count(), await p.locator("#shop .refit .ri.sp").count()], ["造船", 7, 1]);
    await p.screenshot({ path: out + "/rf1-pc.png" });
    const before = await p.evaluate(() => { const st = window.__kantai.state; return { ...st.players[st.turnOrder[st.turnIndex]].resources }; });
    await p.click("#shop .refit .ri[data-refit=gun]");
    expect("1 回目は確認だけ(まだ改装しない)", [await p.locator("#shop .refit .ri.armed").count(), await p.evaluate((id) => window.__kantai.state.ships[id].refit ?? null, s.id)], [1, null]);
    await p.click("#shop .refit .ri[data-refit=gun]");
    await p.waitForTimeout(300);
    const after = await p.evaluate((id) => { const st = window.__kantai.state; return { refit: st.ships[id].refit, acted: st.ships[id].acted, res: st.players[st.ships[id].owner].resources }; }, s.id);
    expect("2 回目で改装(鉄・金が減り、行動済み)", [after.refit, after.acted, before.iron - after.res.iron, before.gold - after.res.gold > 0], ["gun", true, before.iron - after.res.iron > 0 ? before.iron - after.res.iron : -1, true]);
    const unit2 = await p.textContent("#unit");
    expect("パネルに改装と ATK の上乗せ", [unit2.includes("主砲換装"), await p.locator("#unit .ub em.up").count() > 0, await p.locator("#unit [data-act=open-refit]").count()], [true, true, 0]);
    expect("改装した艦はまだ動ける(移動のマスが出る)", await p.evaluate(() => window.__kantai.view.highlightCount("move") > 0), true);
    expect("ログに改装", (await p.textContent("#log")).includes("主砲換装"), true);
    // 名前
    p.once("dialog", (d) => d.accept("しらなみ"));
    await p.click("#unit [data-act=rename]");
    await p.waitForTimeout(200);
    expect("名前をつけるとパネルに出る", await p.textContent("#unit .nick").catch(() => null), "「しらなみ」");
    expect("名前は端末に保存", await p.evaluate(() => localStorage.getItem("kantai.shipNames")?.includes("しらなみ")), true);
    await p.screenshot({ path: out + "/rf2-pc.png" });
    // 相手の艦: 勲章・改装は見える。名前のボタンは無い
    const e = await p.evaluate(() => {
      const k = window.__kantai, st = k.state, me = st.turnOrder[st.turnIndex];
      const x = Object.values(st.ships).find((v) => v.owner !== me);
      x.kills = 3; x.refit = "armor";
      k.view.rig.focus(x.pos.x + 0.5, x.pos.y + 0.5, 8);
      return x.id;
    });
    await p.waitForTimeout(700);
    const ep = await p.evaluate((id) => window.__kantai.view.tileToScreen(window.__kantai.state.ships[id].pos), e);
    await p.mouse.click(ep.x, ep.y);
    await p.waitForTimeout(300);
    const eu = await p.textContent("#unit");
    expect("相手の艦の勲章・改装が見える", [eu.includes("銀の勲章"), eu.includes("装甲増設"), await p.locator("#unit [data-act=rename]").count()], [true, true, 0]);
    await p.screenshot({ path: out + "/rf3-pc-enemy.png" });
    await p.close();
  }
  // ---------------------------------------------------------------- スマホ
  for (const [label, dev] of [["iphone", devices["iPhone 13"]], ["android", devices["Pixel 7"]]]) {
    const ctx = await b.newContext({ ...dev });
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.goto("http://localhost:5199/?seed=3&debug");
    await p.waitForFunction(() => window.__kantai?.state);
    await p.waitForTimeout(1000);
    if (await p.evaluate(() => document.body.classList.contains("sheet-open"))) await p.tap('#touchbar [data-panel="sheet"]');
    const s = await ownShip(p);
    await p.touchscreen.tap(s.x, s.y);
    await p.waitForTimeout(300);
    expect(`${label}: パネルの「改装する」が押せる大きさ`, await p.evaluate(() => { const r = document.querySelector("#unit [data-act=open-refit]")?.getBoundingClientRect(); return !!r && r.height >= 26 && r.right <= innerWidth; }), true);
    await p.screenshot({ path: `${out}/rf4-${label}-panel.png` });
    await p.tap("#unit [data-act=open-refit]");
    await p.waitForTimeout(300);
    expect(`${label}: 引き出しが開き、改装の欄が見える`, await p.evaluate(() => { const r = document.querySelector("#shop .refit")?.getBoundingClientRect(); return [document.body.classList.contains("sheet-open"), !!r && r.width > 0 && r.right <= innerWidth + 1]; }), [true, true]);
    await p.tap("#shop .refit .ri[data-refit=engine]");
    await p.screenshot({ path: `${out}/rf5-${label}-sheet.png` });
    await p.tap("#shop .refit .ri[data-refit=engine]");
    await p.waitForTimeout(300);
    expect(`${label}: 引き出しの中で改装できる`, await p.evaluate((id) => window.__kantai.state.ships[id].refit, s.id), "engine");
    await ctx.close();
  }
  expect("エラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
