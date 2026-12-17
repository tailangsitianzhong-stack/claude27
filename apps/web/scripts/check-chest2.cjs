/**
 * 宝箱の見せ分け(M10 C2)の確認: 止まるまで資源バー・手札・ログを更新しない、CPU が開けたときは種類だけ知らせる、手番交代でルーレットを残さない。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-chest2.cjs [出力先]
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected = true, note = "") => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name} ${note || JSON.stringify(actual)}`);
  if (!ok) failed = true;
};
function openChest() {
  const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
  const chest = Object.values(t.chests).find((c) => !c.opened);
  const ship = Object.values(t.ships).find((s) => s.owner === me && !s.acted);
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y) && !Object.values(t.chests).some((m) => m.pos.x === c.x && m.pos.y === c.y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const c = { x: chest.pos.x + dx, y: chest.pos.y + dy };
    if (free(c)) { ship.pos = c; break; }
  }
  k.view.updateEntities(k.state, []);
  return k.dispatch({ type: "Explore", player: me, shipId: ship.id, chestId: chest.id });
}
const bar = () => document.getElementById("bar").innerText.replace(/\s+/g, " ");
const handTab = () => (document.getElementById("shop").innerText.match(/手札 \d+/) || [""])[0];
const logText = () => document.getElementById("log").innerText;
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = [];
  const load = async (page, q) => {
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(`http://localhost:5199/?debug&n=2&${q}`);
    await page.waitForFunction(() => window.__kantai);
    await page.waitForTimeout(800);
  };

  // 1. 止まるまで、資源バー・手札・ログは開ける前のまま(中身が見えない)。シードを変えて、資源が増える結果を探す
  let seen = false;
  for (const seed of [7, 3, 11, 5, 9, 13]) {
    const p = await b.newPage({ viewport: { width: 900, height: 640 } });
    await load(p, `seed=${seed}&anim=0.6`);
    const r = await p.evaluate(({ openSrc }) => {
      const open = eval(`(${openSrc})`);
      const bar = () => document.getElementById("bar").innerText.replace(/\s+/g, " ");
      const hand = () => (document.getElementById("shop").innerText.match(/手札 \d+/) || [""])[0];
      const me = window.__kantai.truth.turnOrder[window.__kantai.truth.turnIndex];
      const before = { bar: bar(), hand: hand(), res: { ...window.__kantai.truth.players[me].resources }, handN: window.__kantai.truth.players[me].hand.length };
      const err = open();
      const after = window.__kantai.truth.players[me];
      const changed = JSON.stringify(after.resources) !== JSON.stringify(before.res) || after.hand.length !== before.handN;
      return { err, before, changed, during: { bar: bar(), hand: hand(), log: document.getElementById("log").innerText } };
    }, { openSrc: openChest.toString() });
    expect(`開ける(seed ${seed})`, r.err, null);
    if (!r.changed) { await p.close(); continue; }
    seen = true;
    expect("回している間は資源バーが開ける前のまま", r.during.bar, r.before.bar);
    expect("回している間は手札の枚数も開ける前のまま", r.during.hand, r.before.hand);
    expect("回している間はログに宝箱の行がない", /宝箱/.test(r.during.log), false);
    await p.evaluate(() => document.getElementById("roulette").click()); // とばす
    await p.evaluate(() => document.getElementById("roulette").click()); // 閉じる
    const post = await p.evaluate(() => {
      const k = window.__kantai, me = k.truth.turnOrder[k.truth.turnIndex], pl = k.truth.players[me];
      return { bar: document.getElementById("bar").innerText.replace(/\s+/g, " "), hand: (document.getElementById("shop").innerText.match(/手札 \d+/) || [""])[0], res: pl.resources, handN: pl.hand.length, log: document.getElementById("log").innerText };
    });
    expect("閉じたら資源バーが実際の値になる", [post.res.gold, post.res.iron, post.res.powder].every((v) => post.bar.includes(String(v))), true, post.bar);
    expect("閉じたら手札の枚数も実際の値", post.hand, `手札 ${post.handN}`);
    expect("閉じたらログに宝箱の行が出る", /宝箱/.test(post.log), true);
    expect("2 人が人のホットシートでは、ログに中身を残さない", /→/.test(post.log.split("\n").filter((l) => /宝箱/.test(l)).join("")), false);
    await p.close();
    break;
  }
  expect("結果が変わる宝箱で確かめられた", seen, true);

  // 2. 手番を終えたら、ルーレットを残さない
  const p2 = await b.newPage({ viewport: { width: 900, height: 640 } });
  await load(p2, "seed=7&anim=0.6");
  await p2.evaluate(openChest);
  expect("ルーレットが出ている", await p2.evaluate(() => document.getElementById("roulette").classList.contains("show")), true);
  await p2.evaluate(() => { const k = window.__kantai, me = k.truth.turnOrder[k.truth.turnIndex]; k.dispatch({ type: "EndTurn", player: me, reason: "manual" }); });
  expect("手番を終えるとルーレットは閉じる", await p2.evaluate(() => document.getElementById("roulette").classList.contains("show")), false);
  await p2.close();

  // 3. CPU が開けたときは、種類だけ知らせる(ルーレットは出ない・中身は見えない)
  const p3 = await b.newPage({ viewport: { width: 900, height: 640 } });
  await load(p3, "seed=7&anim=0.6&ai=1&aistep=600000");
  const r3 = await p3.evaluate((openSrc) => {
    const k = window.__kantai;
    k.dispatch({ type: "EndTurn", player: k.truth.turnOrder[k.truth.turnIndex], reason: "manual" }); // CPU(席 1)の手番へ
    const open = eval(`(${openSrc})`);
    const err = open();
    return { err, toast: document.getElementById("toast").innerText, rou: document.getElementById("roulette").classList.contains("show"), log: document.getElementById("log").innerText };
  }, openChest.toString());
  expect("CPU が開ける", r3.err, null);
  expect("種類だけ知らせる", /宝箱\(T\d\)を開けた/.test(r3.toast), true, r3.toast);
  expect("CPU の宝箱ではルーレットは出ない", r3.rou, false);
  expect("ログに中身は出ない", /宝箱/.test(r3.log) && !/→/.test(r3.log.split("\n").filter((l) => /宝箱/.test(l)).join("")), true);
  await p3.screenshot({ path: `${out}/chest_cpu.png` });
  await p3.close();

  expect("ページのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
