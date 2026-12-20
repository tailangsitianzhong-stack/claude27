/**
 * 戦闘の演出(M9 E0)の確認: 撃沈の演出の間は艦を残し、終わったら消える / HP の棒は着弾で減る / 演出なしなら即時 / CPU は演出を待つ。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-effects.cjs [出力先]
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};
/** ページ内: 手番の人の艦の射程内(2 マス)に敵艦を置き、HP を hp にする */
function setup(hp) {
  const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
  const ship = Object.values(t.ships).find((s) => s.owner === me);
  const enemy = Object.values(t.ships).find((s) => s.owner !== me);
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y) && !Object.values(t.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y);
  for (const [dx, dy] of [[2, 0], [0, 2], [-2, 0], [0, -2], [1, 0], [0, 1]]) {
    const c = { x: ship.pos.x + dx, y: ship.pos.y + dy };
    if (free(c)) { enemy.pos = c; break; }
  }
  enemy.hp = hp;
  k.view.updateEntities(k.state, []);
  k.view.rig.focus((ship.pos.x + enemy.pos.x) / 2 + 0.5, (ship.pos.y + enemy.pos.y) / 2 + 0.5, 9);
  return { ship: ship.id, enemy: enemy.id, me };
}
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));

  // 1. 撃沈: 演出の間は艦が残り、終わると消える。演出中は粒子が出る
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  let i = await p.evaluate(setup, 1);
  await p.waitForTimeout(600);
  expect("撃つ", await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i), null);
  const kinds = await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind));
  expect("予定: 発砲・着弾・沈没・勲章(最初の撃沈は銅の勲章。M15)", kinds, ["shot", "impact", "sink", "medal"]);
  expect("盤面からはすぐ消える", await p.evaluate((id) => !window.__kantai.state.ships[id], i.enemy), true);
  await p.waitForTimeout(500);
  const mid = await p.evaluate((id) => ({ shown: !!window.__kantai.view.ships.get(id), parts: window.__kantai.view.effects.particles.active }), i.enemy);
  expect("演出の間は表示に残る", mid.shown, true);
  expect("粒子が出ている", mid.parts > 0, true);
  await p.screenshot({ path: `${out}/fx_hit.png` });
  await p.evaluate(() => window.__kantai.motion);
  expect("演出が終わると消える", await p.evaluate((id) => !window.__kantai.view.ships.get(id), i.enemy), true);
  expect("演出は終わっている", await p.evaluate(() => window.__kantai.view.effects.busy), false);

  // 2. 撃沈しない攻撃: HP の棒は着弾まで前の値(棒が出ない = 満タン)、着弾で減る
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 22);
  await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i);
  const bar0 = await p.evaluate((id) => !!window.__kantai.view.ships.get(id).bar, i.enemy);
  await p.evaluate(() => window.__kantai.motion);
  const bar1 = await p.evaluate((id) => !!window.__kantai.view.ships.get(id)?.bar, i.enemy);
  expect("撃った直後は HP の棒が前のまま(満タンで出ない)", bar0, false);
  expect("着弾のあとで HP の棒が出る", bar1, true);

  // 3. 演出なし(anim=0): 予定なし、艦はすぐ消える
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 1);
  await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i);
  expect("演出なし: 予定なし", await p.evaluate(() => window.__kantai.view.lastEffects.cues.length), 0);
  expect("演出なし: すぐ消える", await p.evaluate((id) => !window.__kantai.view.ships.get(id), i.enemy), true);

  // 4. 攻撃のカメラ: 画面の外で撃ち合うときだけ、中間へ寄る。見えているなら動かさない
  const focusOf = () => window.__kantai.view.rig.focusPoint;
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 30);
  await p.waitForTimeout(600);
  const f0 = await p.evaluate(() => ({ ...window.__kantai.view.rig.focusPoint }));
  await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i);
  await p.evaluate(() => window.__kantai.motion);
  await p.waitForTimeout(300);
  const f1 = await p.evaluate(() => ({ ...window.__kantai.view.rig.focusPoint }));
  expect("見えている攻撃ではカメラを動かさない", Math.hypot(f1.x - f0.x, f1.z - f0.z) < 0.05, true);
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  i = await p.evaluate(setup, 30);
  await p.evaluate(() => { const n = window.__kantai.truth.map.size; window.__kantai.view.rig.focus(n * 0.9, n * 0.9, 9); });
  await p.waitForTimeout(600);
  const g0 = await p.evaluate(() => ({ ...window.__kantai.view.rig.focusPoint }));
  await p.evaluate((i) => window.__kantai.dispatch({ type: "Attack", player: i.me, shipId: i.ship, targetId: i.enemy }), i);
  await p.evaluate(() => window.__kantai.motion);
  await p.waitForTimeout(1200);
  const g1 = await p.evaluate(() => ({ ...window.__kantai.view.rig.focusPoint }));
  expect("画面の外の攻撃ではカメラが寄る", Math.hypot(g1.x - g0.x, g1.z - g0.z) > 2, true);

  // 5. 母港への攻撃: 母港の HP の棒は着弾まで前の値、終わると盤面の値
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  const hq = await p.evaluate(() => {
    const k = window.__kantai, st = k.state, me = k.truth.turnOrder[k.truth.turnIndex], o = 1 - me;
    const ship = Object.values(st.ships).find((s) => s.owner === me);
    const before = structuredClone(st), after = structuredClone(st);
    const hp0 = st.players[o].hq.hp;
    after.players[o].hq.hp = hp0 - 9;
    const events = [{ type: "ShotFired", from: ship.id, to: { hq: o } }, { type: "DamageDealt", to: { hq: o }, amount: 9, hpAfter: hp0 - 9, kind: "main" }];
    window.__fxp = k.view.updateEntities(after, [], [], { effects: { events, before } });
    return { o, hp0, shownNow: k.view.hqHpShown.get(o) };
  });
  expect("撃った直後は母港の HP の棒が前の値", hq.shownNow, hq.hp0);
  await p.evaluate(() => window.__fxp);
  expect("演出のあとは母港の表示の上書きが外れる", await p.evaluate((o) => window.__kantai.view.hqHpShown.has(o), hq.o), false);

  // 6. 損傷の煙: HP が 3 割以下の艦がいる間は煙の粒が出る。「動きなし」では出ない
  for (const [anim, want] of [["0.6", true], ["0", false]]) {
    await p.goto(`http://localhost:5199/?debug&seed=7&n=2&anim=${anim}`);
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    await p.evaluate(() => {
      const k = window.__kantai;
      Object.values(k.state.ships)[0].hp = 2;
      k.view.updateEntities(k.state, []);
    });
    await p.waitForTimeout(2500);
    expect(`損傷の煙(動き ${anim})`, await p.evaluate(() => window.__kantai.view.effects.particles.active > 0), want);
  }

  // 7. 母港の陥落: 帯が出る(動きなしでも)、演出が終わると廃墟、煙の柱(動きありのみ)
  for (const anim of ["0.6", "0"]) {
    await p.goto(`http://localhost:5199/?debug&seed=7&n=2&anim=${anim}`);
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    const o = await p.evaluate(() => {
      const k = window.__kantai, st = k.state, me = k.truth.turnOrder[k.truth.turnIndex], o = 1 - me;
      const before = structuredClone(st), after = structuredClone(st);
      after.players[o].alive = false;
      after.players[o].hq.hp = 0;
      for (const s of Object.values(after.ships)) if (s.owner === o) delete after.ships[s.id];
      const events = [{ type: "PlayerEliminated", player: o, by: me }];
      window.__fxp = k.view.updateEntities(after, [], [], { effects: { events, before } });
      return o;
    });
    const intactNow = await p.evaluate((o) => !!window.__kantai.view.entities.hqObject(o), o);
    expect(`陥落(動き ${anim}): 演出が終わるまで元の姿か、動きなしなら即廃墟`, intactNow, anim !== "0");
    await p.waitForFunction(() => document.getElementById("fall").classList.contains("show"), null, { timeout: 8000 });
    expect(`陥落(動き ${anim}): 帯`, await p.evaluate(() => document.getElementById("fall").textContent.includes("母港が陥落")), true);
    await p.evaluate(() => window.__fxp);
    expect(`陥落(動き ${anim}): 終わると廃墟`, await p.evaluate((o) => window.__kantai.view.entities.hqObject(o), o), null);
    await p.waitForTimeout(1500);
    expect(`陥落(動き ${anim}): 煙の柱`, await p.evaluate(() => window.__kantai.view.effects.particles.active > 0), anim !== "0");
  }

  // 8. 効果音: 既定はオフ。ボタンでオン・オフ、端末に覚える
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  expect("効果音の既定はオフ", await p.evaluate(() => document.getElementById("sound-mode").textContent), "オフ");
  await p.click("#sound-mode");
  expect("押すとオン", await p.evaluate(() => document.getElementById("sound-mode").textContent), "オン");
  expect("覚える", await p.evaluate(() => localStorage.getItem("kantai.sound")), "on");
  await p.click("#sound-mode");
  expect("もう一度でオフ", await p.evaluate(() => localStorage.getItem("kantai.sound")), "off");

  // 9. カードの演出(M14 C0): 帯 → 発動。場・効果の持続は盤面から作る。動きなしは帯だけ
  /** ページ内: 手番の人の手札を defId 1 枚にし、出す */
  const playCard = (defId, target) => p.evaluate(([defId, target]) => {
    const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex];
    for (const st of new Set([t, k.state])) {
      st.cards["c9"] = { id: "c9", defId };
      st.players[me].hand = ["c9"];
      st.players[me].resources = { gold: 300, iron: 50, powder: 50 };
    }
    const ship = Object.values(t.ships).find((s) => s.owner === me);
    k.view.rig.focus(ship.pos.x + 0.5, ship.pos.y + 0.5, 9);
    return k.dispatch({ type: "PlayCard", player: me, cardId: "c9", ...(target === "ship" ? { target: { shipId: ship.id } } : {}) });
  }, [defId, target]);
  for (const anim of ["0.6", "0"]) {
    await p.goto(`http://localhost:5199/?debug&seed=7&n=2&anim=${anim}`);
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    expect(`嵐(動き ${anim}): 出せる`, await playCard("storm"), null);
    expect(`嵐(動き ${anim}): 帯が出る`, await p.evaluate(() => { const c = document.getElementById("cast"); return c.classList.contains("show") && c.textContent.includes("嵐"); }), true);
    const kinds = await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind));
    expect(`嵐(動き ${anim}): 予定`, kinds, anim === "0" ? [] : ["cardCast", "cardFx"]);
    if (anim !== "0") {
      await p.waitForTimeout(1000);
      expect("嵐: 発動の粒子", await p.evaluate(() => window.__kantai.view.effects.particles.active > 0), true);
      await p.screenshot({ path: `${out}/fx_card_storm.png` });
    }
    await p.waitForTimeout(1800);
    expect(`嵐(動き ${anim}): 帯は消える`, await p.evaluate(() => document.getElementById("cast").classList.contains("show")), false);
    const keys = await p.evaluate(() => window.__kantai.view.persistentKeys());
    expect(`嵐(動き ${anim}): 持続の演出`, keys.length > 0 && keys.every((k) => k.startsWith("storm|")), anim !== "0");
    if (anim !== "0") {
      expect("嵐: 持続の粒子", await p.evaluate(() => window.__kantai.view.effects.cards.persistPool.active > 0), true);
      await p.screenshot({ path: `${out}/fx_card_storm2.png` });
      // 煙幕(自分の艦の効果)は 1 隻だけ
      await p.evaluate(() => window.__kantai.motion);
      expect("煙幕: 出せる", await playCard("smoke", "ship"), null);
      await p.waitForTimeout(2500);
      const k2 = await p.evaluate(() => window.__kantai.view.persistentKeys().filter((k) => k.startsWith("smoke|")));
      expect("煙幕: その艦だけに持続", k2.length, 1);
      await p.screenshot({ path: `${out}/fx_card_smoke.png` });
    }
  }

  // 10. 戦術カード(M14 C1): 発動の小道具(十字・樽・玉・金貨)が出て、終わると消える。持続は砲口の火など
  const tactics = [
    ["emergency_repair", "ship", true, null],
    ["supply_convoy", "", true, null],
    ["mine_laying", "sea", true, null],
    ["special_tax", "", true, null],
    ["salvo", "", false, "salvo|"],
    ["armor_piercing", "ship", false, "armor_piercing|"],
  ];
  for (const [card, target, props, persist] of tactics) {
    await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    const r = await p.evaluate(([defId, target]) => {
      const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex], n = t.map.size;
      for (const st of new Set([t, k.state])) { st.cards.c9 = { id: "c9", defId }; st.players[me].hand = ["c9"]; st.players[me].resources = { gold: 300, iron: 50, powder: 50 }; }
      const ship = Object.values(t.ships).find((s) => s.owner === me);
      if (defId === "emergency_repair") for (const st of new Set([t, k.state])) st.ships[ship.id].hp = 3;
      let tg;
      if (target === "ship") tg = { shipId: ship.id };
      if (target === "sea") tg = { tile: [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => ({ x: ship.pos.x + dx, y: ship.pos.y + dy })).find((c) => t.map.terrain[c.y * n + c.x] === "sea") };
      return k.dispatch({ type: "PlayCard", player: me, cardId: "c9", ...(tg ? { target: tg } : {}) });
    }, [card, target]);
    expect(`${card}: 出せる`, r, null);
    expect(`${card}: 予定 cardCast → cardFx`, await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind)), ["cardCast", "cardFx"]);
    if (props) {
      await p.waitForFunction(() => window.__kantai.view.effects.cards.props.length > 0, null, { timeout: 6000 }).catch(() => {});
      expect(`${card}: 小道具が出る`, await p.evaluate(() => window.__kantai.view.effects.cards.props.length > 0), true);
    }
    await p.waitForTimeout(3500);
    expect(`${card}: 小道具は残らない`, await p.evaluate(() => window.__kantai.view.effects.cards.props.length), 0);
    if (persist) {
      const ks = await p.evaluate(() => window.__kantai.view.persistentKeys());
      expect(`${card}: 持続の演出`, ks.some((k) => k.startsWith(persist)), true);
    }
  }

  // 11. 天候(M14 C2): 盤面全体の空気(光・かすみ)が天候に寄る。上書きで晴れ替わる。動きなしは晴れのまま
  const playField = (defId) => p.evaluate((defId) => {
    const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex];
    for (const st of new Set([t, k.state])) { st.cards[`f${defId}`] = { id: `f${defId}`, defId }; st.players[me].hand = [`f${defId}`]; st.players[me].resources = { gold: 300, iron: 50, powder: 50 }; }
    return k.dispatch({ type: "PlayCard", player: me, cardId: `f${defId}` });
  }, defId);
  for (const anim of ["0.6", "0"]) {
    await p.goto(`http://localhost:5199/?debug&seed=7&n=2&anim=${anim}`);
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    const sun0 = await p.evaluate(() => window.__kantai.view.weather.current.sun);
    expect(`天候(動き ${anim}): 嵐を出せる`, await playField("storm"), null);
    await p.waitForTimeout(3500);
    const w = await p.evaluate(() => ({ target: window.__kantai.view.weather.target, sun: window.__kantai.view.weather.current.sun }));
    expect(`天候(動き ${anim}): 空気は嵐`, w.target, anim === "0" ? null : "storm");
    expect(`天候(動き ${anim}): 少し暗い`, w.sun < sun0 - 0.3, anim !== "0");
    if (anim !== "0") {
      await p.screenshot({ path: `${out}/fx_weather_storm.png` });
      expect("凪で上書きできる", await playField("calm"), null);
      await p.waitForTimeout(3500);
      const keys = await p.evaluate(() => window.__kantai.view.persistentKeys());
      expect("嵐は晴れ、凪だけ", keys.length > 0 && keys.every((k) => k.startsWith("calm|")), true);
      expect("空気は凪", await p.evaluate(() => window.__kantai.view.weather.target), "calm");
    }
  }

  // 12. フィールドカード(M14 C3): 各カードの発動・持続・市場の色
  const setHand = (defId) => p.evaluate((defId) => {
    const k = window.__kantai, t = k.truth, me = t.turnOrder[t.turnIndex];
    for (const st of new Set([t, k.state])) {
      st.cards.f9 = { id: "f9", defId }; st.players[me].hand = ["f9"]; st.players[me].resources = { gold: 300, iron: 50, powder: 50 };
      for (const m of Object.values(st.mines)) if (m.kind === "gold") m.owner = me;
    }
    return me;
  }, defId);
  const fields = [["powder_boom", true, null], ["golden_tide", true, "golden_tide|m:"], ["tidal_current", true, "tidal_current|s:"], ["torpedo_warfare", true, "torpedo_warfare|s:"], ["ceasefire", true, "ceasefire|hq:"], ["iron_shortage", false, null]];
  for (const [card, cast, persist] of fields) {
    await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
    await p.waitForFunction(() => window.__kantai);
    await p.waitForTimeout(800);
    const me = await setHand(card);
    expect(`${card}: 出せる`, await p.evaluate((me) => window.__kantai.dispatch({ type: "PlayCard", player: me, cardId: "f9" }), me), null);
    expect(`${card}: 予定`, await p.evaluate(() => window.__kantai.view.lastEffects.cues.map((c) => c.kind)), cast ? ["cardCast", "cardFx"] : ["cardCast"]);
    await p.waitForTimeout(3500);
    expect(`${card}: 小道具は残らない`, await p.evaluate(() => window.__kantai.view.effects.cards.props.length), 0);
    const ks = await p.evaluate(() => window.__kantai.view.persistentKeys());
    if (persist) expect(`${card}: 持続の演出`, ks.length > 0 && ks.every((k) => k.startsWith(persist)), true);
    else expect(`${card}: 持続の演出なし`, ks, []);
    // 市場の色: 鉄不足は相手(次の手番)の鉄の買う行が赤、火薬景気は出した本人の火薬の買う行が緑
    if (card === "iron_shortage" || card === "powder_boom") {
      if (card === "iron_shortage") await p.evaluate((me) => window.__kantai.dispatch({ type: "EndTurn", player: me }), me);
      await p.click("#shop button[data-tab=market]");
      expect(`${card}: 市場の行の色`, await p.locator(card === "iron_shortage" ? "#shop .mrow.bad" : "#shop .mrow.good").count(), 1);
    }
  }

  // 13. 就役・占領(M14 C4): 合図 pop が出て、終わると輪が残らない。CPU の手番の帯
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=0.6");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  const popKinds = await p.evaluate(() => {
    const k = window.__kantai, st = k.state, me = k.truth.turnOrder[k.truth.turnIndex];
    const ship = Object.values(st.ships).find((s) => s.owner === me);
    const mine = Object.values(st.mines)[0];
    const ev = [{ type: "ShipLaunched", player: me, shipId: ship.id, classId: ship.classId, pos: ship.pos }, { type: "MineCaptured", mineId: mine.id, player: me, previousOwner: null }];
    k.view.updateEntities(st, [], [], { effects: { events: ev, before: st } });
    return k.view.lastEffects.cues.map((c) => c.kind + ":" + c.mode);
  });
  expect("就役・占領の合図", popKinds, ["pop:launch", "pop:capture"]);
  await p.waitForTimeout(2500);
  expect("輪が残らない", await p.evaluate(() => window.__kantai.view.effects.cards.group.children.filter((c) => c.type === "Mesh").length), 0);
  expect("エラーなし", errs, []);
  await b.close();
  if (failed) process.exit(1);
})();
