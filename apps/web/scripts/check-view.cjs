/**
 * 3D 表示のブラウザ検証(Playwright)。開発サーバーを起動した状態で実行する:
 *
 *   npm run dev -w @kantai/web -- --port 5199      # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-view.cjs [出力ディレクトリ]
 *
 * 確かめること:
 *   1. 全マスの中心をクリックしたとき、同じマスが選ばれる(手前の島に隠れる場合を除く)× 4 方向の回転
 *   2. 実際のマウス操作でホバーすると、情報パネルに内容が出る
 *   3. コンソールにエラーが出ていない
 * スクリーンショットも保存する(見た目の確認用)。問題があれば終了コード 1。
 */
const { chromium } = require("playwright");
const path = require("path");
const OUT = process.argv[2] || process.cwd();
const URL = process.env.VIEW_URL || "http://localhost:5199/?seed=3&debug";

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => window.__kantai);
  // 手番の母港へ寄っているので、全体が見える初期位置に戻す
  await page.evaluate(() => window.__kantai.view.rig.focus(20, 20, 48));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "view-default.png") });

  let failed = false;
  for (const rot of [0, 90, 180, 270]) {
    const r = await page.evaluate(() => {
      const { view, state } = window.__kantai;
      const size = state.map.size;
      const terrain = (x, y) => state.map.terrain[y * size + x];
      const rank = (t) => ({ sea: 0, shoal: 1, hq: 2, island: 3 })[t];
      const tiny = (x, y) => {
        const a = view.tileToScreen({ x, y }), b = view.tileToScreen({ x: x + 1, y }), c = view.tileToScreen({ x, y: y + 1 });
        return !a || !b || !c || Math.min(Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(a.x - c.x, a.y - c.y)) < 7;
      };
      let ok = 0, occluded = 0, small = 0;
      const unexplained = [];
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const s = view.tileToScreen({ x, y });
          if (!s || s.x < 0 || s.y < 0 || s.x > innerWidth || s.y > innerHeight) continue;
          const hit = view.pick(s.x, s.y);
          if (hit && hit.x === x && hit.y === y) ok++;
          // 手前の高い地形(島・母港・浅瀬)に隠れて見えないマスは、見えている島が選ばれるのが正しい
          else if (hit && rank(terrain(hit.x, hit.y)) > rank(terrain(x, y)) && Math.abs(hit.x - x) + Math.abs(hit.y - y) <= 2) occluded++;
          // 遠景で 1 マスが数ピクセルしかない所は、画面の画素の粒度で隣が選ばれることがある
          else if (hit && Math.abs(hit.x - x) + Math.abs(hit.y - y) === 1 && tiny(x, y)) small++;
          else unexplained.push([x, y, hit && [hit.x, hit.y]]);
        }
      return { ok, occluded, small, unexplained };
    });
    console.log(`回転 ${rot}°: 一致 ${r.ok}、高い地形に隠れて別のマス ${r.occluded}、遠景で隣のマス ${r.small}、説明できないずれ ${r.unexplained.length}`);
    if (r.unexplained.length > 0) { failed = true; console.log("  例:", JSON.stringify(r.unexplained.slice(0, 5))); }
    if (rot === 90) await page.screenshot({ path: path.join(OUT, "view-rotated-90.png") });
    await page.keyboard.press("KeyE");
    await page.evaluate(() => window.__kantai.view.rig.snap());
    await page.waitForTimeout(300);
  }

  const t = await page.evaluate(() => {
    const { view, state } = window.__kantai;
    const m = Object.values(state.mines)[0];
    view.rig.focus(m.pos.x + 0.5, m.pos.y + 0.5, 20);
    return { pos: m.pos, screen: view.tileToScreen(m.pos) };
  });
  await page.mouse.move(t.screen.x, t.screen.y);
  await page.waitForTimeout(200);
  const hover = ((await page.textContent("#hover")) || "").replace(/\s+/g, " ").trim();
  const expected = `(${t.pos.x}, ${t.pos.y})`;
  console.log(`ホバー: ${hover}`);
  if (!hover.includes(expected)) { failed = true; console.log(`  期待: ${expected} を含む`); }

  console.log("コンソールエラー:", JSON.stringify(errors));
  if (errors.length) failed = true;
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
