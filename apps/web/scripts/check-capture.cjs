/**
 * 鉱山の占領ポップアップ(M7-b R2)の確認。Playwright。デスクトップとスマホ。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-capture.cjs [出力先]
 */
const { chromium, devices } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};

/** ページ内: 手番の人の艦 2 隻を、中立の鉱山の隣へ置く(盤面を直接書き換えて、描き直す) */
function placeBesideMine() {
  const k = window.__kantai;
  const t = k.truth;
  const me = t.turnOrder[t.turnIndex];
  const n = t.map.size;
  const hex = t.map.grid === "hex";
  const dirs = hex ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y);
  const mine = Object.values(t.mines).find((m) => m.owner === null && dirs.filter(([dx, dy]) => free({ x: m.pos.x + dx, y: m.pos.y + dy })).length >= 2);
  const spots = dirs.map(([dx, dy]) => ({ x: mine.pos.x + dx, y: mine.pos.y + dy })).filter(free);
  const own = Object.values(t.ships).filter((s) => s.owner === me);
  own[0].pos = spots[0];
  own[0].hp = 5;
  own[1].pos = spots[1];
  own[1].hp = 9;
  k.view.updateEntities(k.state, []);
  k.view.focusOn(mine.pos);
  return { mine: mine.id, mpos: mine.pos, ships: [own[0].id, own[1].id], spots: spots.slice(0, 2), me };
}

async function run(b, label, ctxOpts) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  const errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  // スマホ: 指揮官の選択で開いた引き出しを閉じる
  if (await p.evaluate(() => document.body.classList.contains("sheet-open"))) await p.tap('#touchbar [data-panel="sheet"]');
  const info = await p.evaluate(placeBesideMine);
  await p.waitForTimeout(2200);
  const tap = async (c) => {
    const s = await p.evaluate((c) => window.__kantai.view.tileToScreen(c), c);
    if (ctxOpts.hasTouch) await p.touchscreen.tap(s.x, s.y);
    else {
      await p.mouse.move(s.x, s.y);
      await p.mouse.click(s.x, s.y);
    }
    await p.waitForTimeout(300);
  };
  const vp = p.viewportSize();
  const popup = () => p.evaluate(() => {
    const e = document.getElementById("capture");
    const r = e.getBoundingClientRect();
    return { shown: e.style.display !== "none" && e.style.visibility !== "hidden", l: r.left, t: r.top, r: r.right, b: r.bottom, chips: e.querySelectorAll(".cp-ship").length, on: e.querySelector(".cp-ship.on")?.dataset.ship ?? null };
  });
  const inView = (r) => r.l >= 0 && r.t >= 0 && r.r <= vp.width && r.b <= vp.height;

  // 1. 艦を選ぶと、占領できる鉱山の層が出る(情報パネルのヒントにも桃色の説明)
  await tap(info.spots[0]);
  expect(`${label}: 艦を選ぶと情報パネル`, await p.locator("#unit").isVisible(), true);
  expect(`${label}: ヒントに占領の説明`, (await p.textContent("#unit")).includes("占領"), true);
  // 2. 鉱山をタップ → ポップアップ。艦 2 隻のボタン、HP の高い方が既定ではなく、選んでいた艦が選択済み
  await tap(info.mpos);
  let pu = await popup();
  expect(`${label}: ポップアップが出る`, pu.shown, true);
  expect(`${label}: 艦の選択ボタンが 2 つ`, pu.chips, 2);
  expect(`${label}: 選んでいた艦が選択済み`, pu.on, info.ships[0]);
  expect(`${label}: 画面内に収まる`, inView(pu), true);
  if (ctxOpts.hasTouch) {
    const tb = await p.evaluate(() => document.getElementById("touchbar").getBoundingClientRect().top);
    expect(`${label}: タッチバーに重ならない`, pu.b <= tb, true);
    const go = await p.evaluate(() => document.querySelector("#capture .cp-go").getBoundingClientRect().height);
    expect(`${label}: 占領ボタンが指で押せる大きさ(44px 以上)`, go >= 44, true);
  }
  await p.screenshot({ path: `${out}/c_${label}_popup.png` });
  expect(`${label}: 絵文字を使っていない`, /\p{Extended_Pictographic}/u.test(await p.evaluate(() => document.getElementById("capture").innerText)), false);
  // 3. カメラを回しても、ポップアップが鉱山に付いてくる
  // 注視点を鉱山からずらして回す(鉱山が注視点だと回しても動かない)
  await p.evaluate((c) => window.__kantai.view.focusOn({ x: c.x + 3, y: c.y }), info.mpos);
  await p.waitForTimeout(1200);
  pu = await popup();
  const m0 = await p.evaluate((c) => window.__kantai.view.tileToScreen(c), info.mpos);
  const l0 = pu.l;
  await p.evaluate(() => window.__kantai.view.rotate(1));
  await p.waitForTimeout(1200);
  const m1 = await p.evaluate((c) => window.__kantai.view.tileToScreen(c), info.mpos);
  const pu1 = await popup();
  expect(`${label}: 回転で鉱山の画面位置が変わる`, Math.abs(m1.x - m0.x) + Math.abs(m1.y - m0.y) > 5, true);
  expect(`${label}: ポップアップが付いてくる`, Math.abs(pu1.l - l0) > 3 || Math.abs(m1.x - m0.x) < 12, true);
  expect(`${label}: 回転後も画面内`, inView(pu1), true);
  // 4. もう一度タップで閉じる / 閉じるボタン
  await tap(info.mpos);
  expect(`${label}: もう一度タップで閉じる`, (await popup()).shown, false);
  await tap(info.mpos);
  expect(`${label}: 再びタップで開く`, (await popup()).shown, true);
  await p.click("#capture .cp-x");
  await p.waitForTimeout(200);
  expect(`${label}: 閉じるボタンで閉じる`, (await popup()).shown, false);
  // 5. 艦のボタンで切り替えて占領する
  await tap(info.mpos);
  await p.click(`#capture .cp-ship[data-ship="${info.ships[1]}"]`);
  await p.waitForTimeout(200);
  expect(`${label}: 艦ボタンで切り替わる`, (await popup()).on, info.ships[1]);
  await p.click("#capture .cp-go");
  await p.waitForTimeout(500);
  const after = await p.evaluate((i) => {
    const { truth } = window.__kantai;
    return { cap: truth.mines[i.mine].capture, acted: truth.ships[i.ships[1]].acted, other: truth.ships[i.ships[0]].acted };
  }, info);
  expect(`${label}: 占領が始まる(選んだ艦)`, after.cap, { by: info.me, shipId: info.ships[1] });
  expect(`${label}: 選んだ艦は行動済み、もう 1 隻は行動できる`, [after.acted, after.other], [true, false]);
  expect(`${label}: 実行するとポップアップが閉じる`, (await popup()).shown, false);
  await p.screenshot({ path: `${out}/c_${label}_after.png` });
  // 6. 占領中の鉱山は、もう 1 隻でも占領を始められない(ポップアップは出ない)
  await tap(info.spots[0]);
  await tap(info.mpos);
  expect(`${label}: 占領中の鉱山にはポップアップが出ない`, (await popup()).shown, false);
  // 7. 占領中の艦の表示
  await tap(info.spots[1]);
  expect(`${label}: 占領中の艦は「占領中」と出る`, (await p.textContent("#unit")).includes("占領中"), true);
  // 8. 手番を終えて次の手番の始めに確定する(2 人 = 相手を挟んで戻る)
  await p.evaluate(() => { const k = window.__kantai; k.dispatch({ type: "EndTurn", player: k.truth.turnOrder[k.truth.turnIndex], reason: "manual" }); });
  await p.waitForTimeout(300);
  expect(`${label}: 相手の手番ではポップアップは閉じたまま`, (await popup()).shown, false);
  expect(`${label}: エラーなし`, errs, []);
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  await run(b, "pc", { viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  await run(b, "phone", { ...devices["iPhone 13"] });
  await b.close();
  if (failed) process.exit(1);
})();
