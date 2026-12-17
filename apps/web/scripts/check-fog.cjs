/**
 * 戦場の霧(M6)の表示の確認。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-fog.cjs [出力先]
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
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  p.on("pageerror", (e) => errs.push(String(e)));

  // ---- 開始画面で霧を選ぶ → 交代画面は不透明
  await p.goto("http://localhost:5199/?debug&setup&seed=5");
  await p.waitForSelector("#fog");
  expect("霧の既定はなし", await p.$eval("#fog", (e) => e.classList.contains("on")), false);
  await p.click("#fog");
  expect("押すと霧あり", await p.$eval("#fog", (e) => e.textContent.trim()), "あり");
  await p.click('[data-n="2"]'); // 人数を変えても選択は残る
  expect("人数を変えても霧ありのまま", await p.$eval("#fog", (e) => e.classList.contains("on")), true);
  await p.screenshot({ path: out + "/f0_setup.png" });
  await p.click("#start");
  // 試合前の準備: 人ごとに(複数なら画面渡し → )国を選び、次に人ごとに指揮官を選ぶ(どちらも先頭の「.pick」)
  for (let i = 0; i < 2 * 2; i++) {
    if (2 > 1) { await p.waitForSelector("#overlay #ready"); await p.click("#overlay #ready"); }
    await p.waitForSelector("#overlay .pick", { timeout: 30000 });
    await p.click("#overlay .pick");
  }
  await p.waitForSelector("#ready");
  expect("霧ありの試合", await p.evaluate(() => window.__kantai.state.config.fog), true);
  expect("交代画面は不透明", await p.$eval("#overlay", (e) => e.className), "show dim solid");

  // ---- 人 vs CPU(霧あり)
  await p.goto("http://localhost:5199/?debug&fog&n=2&ai=1&seed=5&aistep=20");
  await p.waitForFunction(() => window.__kantai && window.__kantai.state);
  // CPU が先手なら、人(席 0)の手番まで待つ
  await p.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] === 0; }, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  const start = await p.evaluate(() => {
    const k = window.__kantai;
    const me = k.state.turnOrder[k.state.turnIndex];
    const enemyTruth = Object.values(k.truth.ships).filter((s) => s.owner !== me).length;
    const enemyShown = Object.values(k.state.ships).filter((s) => s.owner !== me).length;
    const fog = k.view.highlights.layers.get("fog").count;
    return { me, enemyTruth: enemyTruth > 0, enemyShown, fogTiles: fog > 1000, info: document.querySelector("#info").textContent.includes("戦場の霧") };
  });
  expect("開始時: 敵艦は霧の中(本当はいる)", start, { me: 0, enemyTruth: true, enemyShown: 0, fogTiles: true, info: true });
  await p.evaluate(() => window.__kantai.view.rig.focus(20, 20, 62));
  await p.waitForTimeout(800);
  await p.screenshot({ path: out + "/f1_board.png" });

  // 検証用に自艦を直接動かしてから 1 マス移動させる(移動で盤面が更新される)
  const hop = (where) =>
    p.evaluate((where) => {
      const k = window.__kantai;
      const t = k.truth;
      const n = t.map.size;
      const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y);
      const ring = (o, d) => { const r = []; for (let dx = -d; dx <= d; dx++) r.push({ x: o.x + dx, y: o.y + (d - Math.abs(dx)) }, { x: o.x + dx, y: o.y - (d - Math.abs(dx)) }); return r; };
      const ship = Object.values(t.ships).filter((s) => s.owner === 0).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
      const enemy = Object.values(t.ships).find((s) => s.owner === 1);
      const center = where === "enemy" ? enemy.pos : t.players[0].hq.pos;
      let spot = null;
      for (let d = 3; d <= 8 && !spot; d++) for (const c of ring(center, d)) if (!spot && free(c)) spot = c;
      ship.pos = spot;
      ship.moveUsed = 0;
      let next = null;
      for (const c of ring(spot, 1)) if (!next && free(c)) next = c;
      const err = k.dispatch({ type: "MoveShip", player: 0, shipId: ship.id, path: [next] });
      return { err, enemyShown: Object.values(k.state.ships).filter((s) => s.owner === 1).length, ghosts: k.ghosts.length };
    }, where);
  const near = await hop("enemy");
  expect("敵艦の近くでは敵艦が見える", { err: near.err, seen: near.enemyShown > 0, ghosts: near.ghosts }, { err: null, seen: true, ghosts: 0 });
  await p.evaluate(() => window.__kantai.view.focusOn(Object.values(window.__kantai.state.ships).find((s) => s.owner === 1).pos));
  await p.waitForTimeout(1200);
  await p.screenshot({ path: out + "/f2_seen.png" });
  const back = await hop("home");
  expect("離れると見失い、最後に見た位置に影が残る", { err: back.err, enemyShown: back.enemyShown, ghosts: back.ghosts > 0 }, { err: null, enemyShown: 0, ghosts: true });
  const g = await p.evaluate(() => window.__kantai.ghosts[0]);
  await p.evaluate((pos) => window.__kantai.view.focusOn(pos), g.pos);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: out + "/f3_ghost.png" });
  // 影のマスの説明
  const hover = await p.evaluate((pos) => {
    const { view } = window.__kantai;
    const s = view.tileToScreen(pos);
    const r = view.renderer.domElement.getBoundingClientRect();
    return s ? { x: r.left + s.x, y: r.top + s.y } : null;
  }, g.pos);
  if (hover) {
    await p.mouse.move(hover.x, hover.y);
    await p.waitForTimeout(300);
    const text = await p.$eval("#hover", (e) => e.textContent);
    expect("影のマスの説明", /見失った/.test(text) && /霧で見えない/.test(text), true);
  }

  // 手番を終えて CPU の手番を見せても、影は残る(見る人の手番 2 回まで)
  await p.evaluate(() => window.__kantai.dispatch({ type: "EndTurn", player: 0, reason: "manual" }));
  await p.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] === 0; }, null, { timeout: 30000 });
  expect("CPU の手番の後も影が残る(または再び見えた)", await p.evaluate(() => window.__kantai.ghosts.length > 0 || Object.values(window.__kantai.state.ships).some((s) => s.owner === 1)), true);
  expect("エラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
