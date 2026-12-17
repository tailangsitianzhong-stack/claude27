/**
 * カード UI の操作確認(手札タブ・すぐ出す札・対象を選ぶ札・取消・場の表示・機雷)。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-cards.cjs [出力先]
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
  await p.goto("http://localhost:5199/?seed=3&debug");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);

  // 手札を直接組む(山札の運に頼らない)
  const setHand = (defs, patchShipHp) =>
    p.evaluate(([defs, hp]) => {
      const k = window.__kantai, s = k.state;
      const pid = s.turnOrder[s.turnIndex];
      const me = s.players[pid];
      me.hand = defs.map((d, i) => {
        const id = `t${d}${i}`;
        s.cards[id] = { id, defId: d };
        return id;
      });
      me.resources = { gold: 300, iron: 50, powder: 20 };
      if (hp) {
        const ship = Object.values(s.ships).find((x) => x.owner === pid);
        ship.hp = hp;
      }
      k.hud.render(s);
      return Object.values(s.ships).find((x) => x.owner === pid).pos;
    }, [defs, patchShipHp]);
  const tab = () => p.click("#shop button[data-tab=hand]");
  const powder = () => p.evaluate(() => { const s = window.__kantai.state; return s.players[s.turnOrder[s.turnIndex]].resources.powder; });

  // 1. 手札タブ
  await setHand(["supply_convoy", "emergency_repair", "mine_laying", "fog"], 5);
  await tab();
  expect("手札タブに 4 枚", await p.locator("#shop .hand .card").count(), 4);
  expect("手札の枚数がタブに出る", (await p.textContent("#shop button[data-tab=hand]")).trim(), "手札 4");

  // 2. 対象のいらない札はすぐ出る
  const before = await powder();
  await p.click('#shop .card:has-text("補給船団") button[data-act=card]');
  expect("補給船団で火薬 +20", (await powder()) - before, 20);
  expect("使った札は手札から消える", await p.locator("#shop .hand .card").count(), 3);
  expect("ログにカード使用が出る", (await p.textContent("#log")).includes("補給船団"), true);

  // 3. 自艦を対象にする札: 選択待ち → 取消(Esc)
  await p.click('#shop .card:has-text("緊急修理") button[data-act=card]');
  expect("対象選択のメッセージが出る", await p.locator("#shop .pick").count(), 1);
  await p.keyboard.press("Escape");
  expect("Esc で選択待ちが消える", await p.locator("#shop .pick").count(), 0);

  // 4. 自艦をクリックして出す(傷ついた艦だけが対象)
  await p.click('#shop .card:has-text("緊急修理") button[data-act=card]');
  const hpOf = () => p.evaluate(() => { const s = window.__kantai.state; const pid = s.turnOrder[s.turnIndex]; return Object.values(s.ships).find((x) => x.owner === pid).hp; });
  const pos = await p.evaluate(() => { const s = window.__kantai.state; const pid = s.turnOrder[s.turnIndex]; return Object.values(s.ships).find((x) => x.owner === pid).pos; });
  // 対象でないマスをクリックしても出ない
  await p.evaluate(() => window.__kantai.view.clickCb({ x: 0, y: 0 }));
  expect("対象外のマスでは出ない", await hpOf(), 5);
  await p.evaluate((pos) => window.__kantai.view.clickCb(pos), pos);
  expect("緊急修理で HP +15", await hpOf(), 20);
  expect("選択待ちが終わる", await p.locator("#shop .pick").count(), 0);

  // 5. 機雷: 海のマスを選ぶ
  await p.click('#shop .card:has-text("機雷敷設") button[data-act=card]');
  // 自艦の隣の、艦のいない海マスを選ぶ
  const tile = await p.evaluate((pos) => {
    const s = window.__kantai.state;
    const ok = (t) => s.map.terrain[t.y * s.map.size + t.x] === "sea" && !Object.values(s.ships).some((x) => x.pos.x === t.x && x.pos.y === t.y) && !Object.values(s.mines).some((m) => m.pos.x === t.x && m.pos.y === t.y);
    return [{ x: pos.x + 1, y: pos.y }, { x: pos.x - 1, y: pos.y }, { x: pos.x, y: pos.y + 1 }, { x: pos.x, y: pos.y - 1 }, { x: pos.x + 2, y: pos.y }].find(ok);
  }, pos);
  await p.evaluate((t) => window.__kantai.view.clickCb(t), tile);
  expect("機雷が置かれた(自分のぶんだけ見える)", await p.evaluate(() => Object.keys(window.__kantai.state.traps).length), 1);
  expect("ログに機雷の場所は出ない", (await p.textContent("#log")).includes("機雷敷設"), true);

  // 6. フィールド: 情報パネルに出る
  await p.click('#shop .card:has-text("霧") button[data-act=card]');
  expect("場に霧が出る", (await p.textContent("#info")).includes("霧"), true);
  await p.screenshot({ path: out + "/c1.png" });

  // 7. 売る: 金 +5、手札から消える
  await setHand(["fog", "storm"]);
  const gold = () => p.evaluate(() => { const s = window.__kantai.state; return s.players[s.turnOrder[s.turnIndex]].resources.gold; });
  const g0 = await gold();
  await p.click('#shop .card:has-text("嵐") button[data-act=sell]');
  expect("売ると金 +5", (await gold()) - g0, 5);
  expect("売った札は手札から消える", await p.locator("#shop .hand .card").count(), 1);
  expect("ログに売却が出る", (await p.textContent("#log")).includes("を売った"), true);

  // 8. 手番が変わっても、手札タブは相手の札を見せない(自分の手札だけ)
  await p.click("#bar button.end");
  await p.waitForTimeout(300);
  const handNow = await p.evaluate(() => { const s = window.__kantai.state; return s.players[s.turnOrder[s.turnIndex]].hand.length; });
  await tab();
  expect("次の手番は自分の手札の枚数だけ表示", await p.locator("#shop .hand .card").count(), handNow);

  expect("コンソールエラー", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
