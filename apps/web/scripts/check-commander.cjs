/**
 * 指揮官の UI の確認(未選択の手番でタブが開く・選ぶ・艦に乗せる・スキル・情報パネル・CPU が選ぶ)。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-commander.cjs [出力先]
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
  await p.goto("http://localhost:5199/?seed=3&debug&n=2&ai=1");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(1000);
  const me = () => p.evaluate(() => { const s = window.__kantai.state; return s.players[s.turnOrder[s.turnIndex]]; });
  const cur = await p.evaluate(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex]; });
  if (cur !== 0) { // 先手が CPU なら、人の手番まで進める
    await p.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] === 0; }, null, { timeout: 60000 });
    await p.waitForTimeout(500);
  }

  // 1. 未選択の手番で指揮官タブが開き、3 人の候補が出る
  expect("指揮官タブが開いている", await p.locator('#shop .tabs button.on').textContent(), "指揮官 !");
  expect("候補が 3 人", await p.locator("#shop .card.k-cmd").count(), 3);
  expect("情報パネルに未選択の案内", (await p.textContent("#info")).includes("未選択"), true);
  await p.screenshot({ path: out + "/c1_offers.png" });

  // 2. 砲術の鬼が候補に出るようにして選ぶ
  await p.evaluate(() => {
    const k = window.__kantai, s = k.state, me = s.players[0];
    me.commanderOffers = ["gunnery", "pirate", "defense"];
    k.hud.render(s);
  });
  await p.click('#shop button[data-act="cmd-choose"][data-def="gunnery"]');
  await p.waitForTimeout(200);
  expect("砲術の鬼を選んだ", (await me()).commander && (await me()).commander.defId, "gunnery");
  expect("選んだあとは候補が消えて「指揮官」タブ", await p.locator('#shop .tabs button.on').textContent(), "指揮官");
  expect("スキルは旗艦がいないと使えない", await p.locator('#shop button[data-act="cmd-skill"]').isDisabled(), true);
  expect("乗せられる艦が 2 隻(母港に隣接した初期艦)", await p.locator('#shop button[data-act="cmd-assign"]').count(), 2);

  // 3. 艦に乗せる → 旗艦・オーラ・情報パネル
  await p.locator('#shop button[data-act="cmd-assign"]').first().click();
  await p.waitForTimeout(200);
  const flag = (await me()).commander.shipId;
  expect("旗艦が決まった", typeof flag, "string");
  expect("情報パネルに旗艦", (await p.textContent("#info")).includes("旗艦"), true);
  expect("スキルが使える", await p.locator('#shop button[data-act="cmd-skill"]').isDisabled(), false);
  await p.evaluate((id) => window.__kantai.view.focusOn(window.__kantai.state.ships[id].pos), flag);
  await p.evaluate((id) => { const k = window.__kantai, sp = k.state.ships[id].pos; k.view.rig.focus(sp.x + 0.5, sp.y + 0.5, 15); }, flag);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: out + "/c2_assigned.png" });

  // 4. スキル: 集中砲火 → クールダウン 3・効果が情報パネルに出る
  await p.click('#shop button[data-act="cmd-skill"]');
  await p.waitForTimeout(200);
  expect("クールダウンが付いた", (await me()).commander.cooldown, 3); // Lv1・長門でない旗艦なので 3
  await p.screenshot({ path: out + "/c3_skill.png" });
  expect("効果が情報パネルに出る", (await p.textContent("#info")).includes("集中砲火"), true);
  expect("スキルはもう押せない", await p.locator('#shop button[data-act="cmd-skill"]').isDisabled(), true);

  // 5. 艦を選ぶと、ユニットパネルに旗艦と出る
  await p.evaluate((id) => {
    const k = window.__kantai; const ship = k.state.ships[id];
    window.__sel = ship.pos;
  }, flag);
  const s = await p.evaluate((id) => window.__kantai.view.tileToScreen(window.__kantai.state.ships[id].pos), flag);
  const rect = await p.evaluate(() => { const r = window.__kantai.view.renderer.domElement.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await p.mouse.click(rect.x + s.x, rect.y + s.y);
  await p.waitForTimeout(300);
  expect("ユニットパネルに旗艦", (await p.textContent("#unit")).includes("旗艦"), true);

  // 6. ターン終了 → CPU が指揮官を選んで乗せる
  await p.click("#bar button.end");
  await p.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] === 0 && s.round >= 2; }, null, { timeout: 90000 });
  const cpu = await p.evaluate(() => window.__kantai.state.players[1].commander);
  expect("CPU が指揮官を選んだ", !!cpu, true);
  expect("CPU が指揮官を艦に乗せた", !!cpu && typeof cpu.shipId === "string", true);
  expect("ログに指揮官の行", (await p.textContent("#log")).includes("指揮官"), true);

  expect("コンソールエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
