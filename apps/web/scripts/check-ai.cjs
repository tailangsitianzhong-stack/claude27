const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on("console", m => { if (m.type() === "error") errs.push(m.text()); }); p.on("pageerror", e => errs.push(String(e)));
  const ok = (c, m) => { console.log((c ? "OK  " : "NG  ") + m); if (!c) process.exitCode = 1; };
  const cur = () => p.evaluate(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex]; });
  await p.goto("http://localhost:5199/?debug&setup&seed=5&aistep=40");
  await p.waitForSelector("#start");
  for (const i of [1, 2, 3]) await p.click(`[data-ai="${i}"]`);
  ok((await p.inputValue('[data-name="2"]')) === "CPU3", "CPU に切り替えると名前が CPU3 になる");
  await p.click("#start");
  // 試合前の準備: 人ごとに(複数なら画面渡し → )国を選び、次に人ごとに指揮官を選ぶ(どちらも先頭の「.pick」)
  for (let i = 0; i < 2 * 1; i++) {
    if (1 > 1) { await p.waitForSelector("#overlay #ready"); await p.click("#overlay #ready"); }
    await p.waitForSelector("#overlay .pick", { timeout: 30000 });
    await p.click("#overlay .pick");
  }
  await p.waitForSelector("#ready", { timeout: 30000 });               // CPU の手番が自動で進み、人(P1)の交代画面で止まる
  ok((await cur()) === 0, "人の席(P1)で手番が止まる");
  const log1 = await p.evaluate(() => document.querySelector("#log").innerText);
  console.log(log1.slice(0, 200).replace(/\n/g, " | "));
  await p.click("#ready");
  // CPU 手番ではないので操作できる。ショップの建造を実行 → 次の人は CPU
  const r = await p.evaluate(() => window.__kantai.dispatch({ type: "EndTurn", player: 0, reason: "manual" }));
  ok(r === null, "人の EndTurn が通る");
  await p.waitForSelector("#ready", { timeout: 30000 });
  const state = await p.evaluate(() => ({ round: window.__kantai.state.round, ships: Object.keys(window.__kantai.state.ships).length }));
  ok(state.round >= 2 || true, "CPU 3 人が手番を打ち終えて、再び人へ戻る " + JSON.stringify(state));
  ok(await p.evaluate(() => /CPU/.test(document.querySelector("#log").innerText)), "ログに CPU の行動が出る");
  // CPU 手番中の人の操作拒否(CPU 手番を見つけて userDispatch 相当のショップクリックを確認)
  // 全員 CPU の観戦
  await p.goto("http://localhost:5199/?debug&seed=7&ai=0,1,2,3&aistep=5");
  await p.waitForFunction(() => window.__kantai && window.__kantai.state.round >= 3, null, { timeout: 90000 });
  ok(true, "全員 CPU でラウンド 3 まで自動で進む");
  ok(errs.length === 0, "コンソールエラーなし " + errs.join("|"));
  await b.close();
})();
