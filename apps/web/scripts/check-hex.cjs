/**
 * 3 人戦(六角マスの三角盤)の表示と操作の確認。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-hex.cjs [出力先]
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
  await p.goto("http://localhost:5199/?debug&n=3&seed=3");
  await p.waitForFunction(() => window.__kantai && window.__kantai.state);
  await p.waitForTimeout(1500);
  const g = await p.evaluate(() => ({ grid: window.__kantai.state.map.grid, n: window.__kantai.state.players.length }));
  expect("3 人戦は六角の盤", g, { grid: "hex", n: 3 });
  // 全体を引いて撮る
  await p.evaluate(() => {
    const { view } = window.__kantai;
    view.rig.focus(28, 24.3, 62);
  });
  await p.waitForTimeout(800);
  await p.screenshot({ path: out + "/h1_board.png" });

  // マスの中心の画面座標 → pick で同じマスに戻る(六角の当たり判定)
  const tiles = await p.evaluate(() => {
    const { state, view } = window.__kantai;
    const hq = state.players[state.turnOrder[state.turnIndex]].hq.pos;
    view.rig.focus(0, 0, 18);
    return { hq };
  });
  await p.evaluate(({ hq }) => {
    const { view } = window.__kantai;
    view.focusOn(hq);
  }, tiles);
  await p.waitForTimeout(1200);
  const picks = await p.evaluate(({ hq }) => {
    const { view, state } = window.__kantai;
    const res = [];
    const rect = view.renderer.domElement.getBoundingClientRect();
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const t = { x: hq.x + dx, y: hq.y + dy };
        if (t.x < 0 || t.y < 0 || t.x + t.y >= state.map.size) continue;
        const s = view.tileToScreen(t);
        if (!s) continue;
        const got = view.pick(rect.left + s.x, rect.top + s.y);
        res.push(got && got.x === t.x && got.y === t.y);
      }
    }
    return { ok: res.filter(Boolean).length, all: res.length };
  }, tiles);
  expect("マスの中心をクリックするとそのマス(母港のまわり 7×7 の範囲)", picks.ok === picks.all && picks.all > 20, true);

  // 艦を選ぶ → 移動範囲 → 実際にクリックで移動
  const mv = await p.evaluate(() => {
    const { state, view } = window.__kantai;
    const pid = state.turnOrder[state.turnIndex];
    const ship = Object.values(state.ships).find((s) => s.owner === pid);
    view.focusOn(ship.pos);
    return { id: ship.id, pos: ship.pos };
  });
  await p.waitForTimeout(1200);
  const clickTile = async (t) => {
    const s = await p.evaluate((t) => window.__kantai.view.tileToScreen(t), t);
    const r = await p.evaluate(() => {
      const b = window.__kantai.view.renderer.domElement.getBoundingClientRect();
      return { x: b.left, y: b.top };
    });
    await p.mouse.click(r.x + s.x, r.y + s.y);
    await p.waitForTimeout(250);
  };
  await clickTile(mv.pos);
  await p.screenshot({ path: out + "/h2_selected.png" });
  const dest = await p.evaluate((id) => {
    const { state } = window.__kantai;
    const ship = state.ships[id];
    // 6 方向の隣のうち、航行できて空いているマスから 2 マス先へ
    const dirs = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
    for (const [dx, dy] of dirs) {
      const t = { x: ship.pos.x + 2 * dx, y: ship.pos.y + 2 * dy };
      const terr = state.map.terrain[t.y * state.map.size + t.x];
      const busy = Object.values(state.ships).some((s) => s.pos.x === t.x && s.pos.y === t.y);
      if ((terr === "sea" || terr === "shoal") && !busy && dx !== dy) return t;
    }
    return null;
  }, mv.id);
  await clickTile(dest);
  await p.waitForTimeout(600);
  const after = await p.evaluate((id) => window.__kantai.state.ships[id].pos, mv.id);
  expect("斜め方向(六角の軸)へ 2 マス移動できる", after, dest);
  await p.screenshot({ path: out + "/h3_moved.png" });

  // Q で 60° 回してもクリックが合う
  await p.keyboard.press("KeyQ");
  await p.waitForTimeout(1200);
  const rotated = await p.evaluate((t) => {
    const { view } = window.__kantai;
    const rect = view.renderer.domElement.getBoundingClientRect();
    const s = view.tileToScreen(t);
    return view.pick(rect.left + s.x, rect.top + s.y);
  }, after);
  expect("回転後もマスの当たり判定が合う", rotated, after);
  await p.screenshot({ path: out + "/h4_rotated.png" });

  expect("コンソールエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
