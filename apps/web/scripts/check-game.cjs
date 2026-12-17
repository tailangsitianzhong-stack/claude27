/**
 * ホットシート対戦の通し確認(開始画面 → 手番交代 → 移動 → 攻撃 → タイマー → 勝敗)。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-game.cjs [出力先]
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
  await p.goto("http://localhost:5199/?debug&setup");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForSelector("#overlay.show #start");
  await p.screenshot({ path: out + "/g1_setup.png" });

  // 2 人で開始
  await p.click('#overlay [data-n="2"]');
  expect("名前の入力欄が 2 つ", await p.locator("#overlay [data-name]").count(), 2);
  await p.fill('#overlay [data-name="0"]', "アリス");
  await p.fill("#seed", "3");
  await p.click("#start");
  // 試合前の準備: 人ごとに(複数なら画面渡し → )国を選び、次に人ごとに指揮官を選ぶ(どちらも先頭の「.pick」)
  for (let i = 0; i < 2 * 2; i++) {
    if (2 > 1) { await p.waitForSelector("#overlay #ready"); await p.click("#overlay #ready"); }
    await p.waitForSelector("#overlay .pick", { timeout: 30000 });
    await p.click("#overlay .pick");
  }
  await p.waitForSelector("#overlay.show #ready");
  const first = await p.evaluate(() => window.__kantai.state.players[window.__kantai.state.turnOrder[0]].name);
  expect("交代画面に手番の人の名前", (await p.textContent("#overlay h2")).includes(first), true);
  expect("交代画面の間は時計が止まっている", await p.textContent("#bar .timer"), "");
  await p.screenshot({ path: out + "/g2_handoff.png" });

  // 持ち時間を 3 秒にして開始(タイムアウトの確認)
  await p.evaluate(() => (window.__kantai.state.config.turnTimeSec = 3));
  await p.click("#ready");
  await p.waitForTimeout(600);
  expect("時計が動いている(0:0x)", /^0:0[0-3]$/.test((await p.textContent("#bar .timer")).trim()), true);
  const who0 = (await p.textContent("#bar .who")).trim();
  await p.waitForSelector("#overlay.show #ready", { timeout: 6000 }); // 時間切れで次の手番の交代画面
  const who1 = await p.evaluate(() => window.__kantai.state.players[window.__kantai.state.turnOrder[window.__kantai.state.turnIndex]].name);
  expect("時間切れで手番が変わる", who1 !== first, true);
  expect("時間切れの回数が記録される", await p.evaluate(() => window.__kantai.state.players.some((q) => q.consecutiveTimeouts === 1)), true);

  // 通常の持ち時間で次の手番を開始 → 艦を選んで移動
  await p.evaluate(() => (window.__kantai.state.config.turnTimeSec = 120));
  await p.click("#ready");
  await p.waitForTimeout(400);
  const info = await p.evaluate(() => {
    const { state, view } = window.__kantai;
    const pid = state.turnOrder[state.turnIndex];
    const ship = Object.values(state.ships).find((s) => s.owner === pid && s.classId === "patrol") || Object.values(state.ships).find((s) => s.owner === pid);
    view.rig.focus(ship.pos.x + 0.5, ship.pos.y + 0.5, 14);
    return { id: ship.id, pos: ship.pos };
  });
  await p.waitForTimeout(300);
  const clickTile = async (x, y) => {
    const s = await p.evaluate(([x, y]) => window.__kantai.view.tileToScreen({ x, y }), [x, y]);
    await p.mouse.move(s.x, s.y);
    await p.mouse.click(s.x, s.y);
    await p.waitForTimeout(250);
  };
  await clickTile(info.pos.x, info.pos.y);
  expect("艦を選ぶと情報パネルが出る", await p.locator("#unit").isVisible(), true);
  // 移動先: 2 マス以上離れた海マス
  const dest = await p.evaluate((id) => {
    const { state } = window.__kantai;
    const ship = state.ships[id];
    const n = state.map.size;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [3, 0], [0, 3]]) {
      const x = ship.pos.x + dx, y = ship.pos.y + dy;
      if (x >= 0 && y >= 0 && x < n && y < n && state.map.terrain[y * n + x] === "sea" && !Object.values(state.ships).some((s) => s.pos.x === x && s.pos.y === y)) return { x, y };
    }
  }, info.id);
  await clickTile(dest.x, dest.y);
  const moved = await p.evaluate((id) => window.__kantai.state.ships[id].pos, info.id);
  expect("クリックで艦が移動した", moved, dest);
  expect("ログに移動が出る", (await p.textContent("#log")).includes("移動"), true);

  // 攻撃: 敵艦を隣に置いて撃つ
  const atk = await p.evaluate((id) => {
    const { state } = window.__kantai;
    const me = state.ships[id];
    const enemy = Object.values(state.ships).find((s) => s.owner !== me.owner);
    enemy.pos = { x: me.pos.x + 1, y: me.pos.y };
    me.acted = false;
    return { enemy: enemy.id, hp: enemy.hp, ex: enemy.pos.x, ey: enemy.pos.y, me: me.pos };
  }, info.id);
  await p.evaluate((a) => window.__kantai.view.rig.focus(a.ex + 0.5, a.ey + 0.5, 12), atk);
  await p.evaluate(() => window.__kantai.view.updateEntities(window.__kantai.state));
  await p.waitForTimeout(300);
  await clickTile(atk.me.x, atk.me.y); // いったん解除→再選択で計画を作り直す
  await clickTile(atk.me.x, atk.me.y);
  await p.mouse.move(...(await p.evaluate((a) => { const s = window.__kantai.view.tileToScreen({ x: a.ex, y: a.ey }); return [s.x, s.y]; }, atk)));
  await p.waitForTimeout(250);
  expect("ホバーで攻撃予告が出る", (await p.textContent("#unit")).includes("ダメージ"), true);
  await p.screenshot({ path: out + "/g3_attack_preview.png" });
  await clickTile(atk.ex, atk.ey);
  const after = await p.evaluate((id) => window.__kantai.state.ships[id]?.hp ?? 0, atk.enemy);
  expect("攻撃で敵艦の HP が減った(または沈んだ)", after < atk.hp, true);

  // 勝敗: 相手の母港を HP 1 にして、艦で撃つ → 結果画面
  const win = await p.evaluate(() => {
    const { state } = window.__kantai;
    const pid = state.turnOrder[state.turnIndex];
    const foe = state.players.find((q) => q.id !== pid);
    const hq = foe.hq;
    hq.hp = 1;
    const ship = Object.values(state.ships).find((s) => s.owner === pid && !s.acted) || null;
    return { pid, foe: foe.id, hqPos: hq.pos, shipId: ship && ship.id };
  });
  await p.evaluate((w) => {
    const { state, view } = window.__kantai;
    // 艦を母港の隣へ移し、行動できる状態にする
    const ship = state.ships[w.shipId] || Object.values(state.ships).find((s) => s.owner === w.pid);
    ship.pos = { x: w.hqPos.x + 1, y: w.hqPos.y + 1 };
    ship.acted = false;
    ship.moveUsed = 0;
    state.players[w.pid].resources.powder = 50;
    view.updateEntities(state);
    view.rig.focus(w.hqPos.x + 0.5, w.hqPos.y + 0.5, 10);
  }, win);
  await p.waitForTimeout(300);
  const shipPos = await p.evaluate((w) => { const s = Object.values(window.__kantai.state.ships).find((x) => x.owner === w.pid && x.pos.x === w.hqPos.x + 1 && x.pos.y === w.hqPos.y + 1); return s.pos; }, win);
  await clickTile(shipPos.x, shipPos.y);
  await clickTile(win.hqPos.x, win.hqPos.y);
  await p.waitForSelector("#overlay.show .rank", { timeout: 3000 });
  expect("勝敗が決まり結果画面が出る", (await p.textContent("#overlay h1")).includes("勝ち"), true);
  expect("殲滅勝利の表示", (await p.textContent("#overlay .sub")).includes("殲滅"), true);
  expect("勝者が撃った側", await p.evaluate(() => window.__kantai.state.winner), win.pid);
  await p.screenshot({ path: out + "/g4_result.png" });
  await p.click("#again");
  await p.waitForSelector("#overlay.show #start");
  expect("もう一度遊ぶで開始画面に戻る", true, true);

  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
