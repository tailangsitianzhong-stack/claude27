/**
 * 艦の移動のアニメーション(M7 P3)の確認。Playwright。
 *   npm run dev -w @kantai/web -- --port 5199   # 別のターミナルで
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-anim.cjs [出力先]
 */
const { chromium } = require("playwright");
const out = process.argv[2] || ".";
let failed = false;
const expect = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK " : "NG "} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (期待 ${JSON.stringify(expected)})`}`);
  if (!ok) failed = true;
};

/** ページ内: 手番の人の艦を、候補の経路のうち通るもので動かす。kind = straight(前へ)/ back(後ろへ = Uターン) */
function moveOwn(arg) {
  const kind = typeof arg === "string" ? arg : arg.kind;
  const reuse = typeof arg === "string" ? false : !!arg.reuse;
  const k = window.__kantai;
  const t = k.truth;
  const n = t.map.size;
  const hex = t.map.grid === "hex";
  const me = t.turnOrder[t.turnIndex];
  const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(t.map.terrain[c.y * n + c.x]) && !Object.values(t.ships).some((s) => s.pos.x === c.x && s.pos.y === c.y);
  const dirs = hex ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const world = (c) => (hex ? { x: c.x + c.y / 2 + 0.5, z: c.y * 0.8660254 + 0.5 } : { x: c.x + 0.5, z: c.y + 0.5 });
  for (const s of Object.values(t.ships).filter((s) => s.owner === me && (reuse || s.moveUsed === 0))) {
    const o = k.view.ships.get(s.id)?.model.object;
    if (!o) continue;
    const fwd = { x: Math.cos(o.rotation.y), z: -Math.sin(o.rotation.y) };
    const w0 = world(s.pos);
    // 前(または後ろ)に近い方向から試す
    const order = dirs
      .map(([dx, dy]) => { const w = world({ x: s.pos.x + dx, y: s.pos.y + dy }); return { dx, dy, dot: (w.x - w0.x) * fwd.x + (w.z - w0.z) * fwd.z }; })
      .sort((a, b) => (kind === "back" ? a.dot - b.dot : b.dot - a.dot));
    for (const { dx, dy, dot } of order) {
      if (kind === "back" ? dot > -0.5 : kind === "straight" ? dot < 0.5 : false) continue;
      for (const len of [3, 2]) {
        const path = [];
        for (let i = 1; i <= len; i++) path.push({ x: s.pos.x + dx * i, y: s.pos.y + dy * i });
        if (!path.every(free)) continue;
        const err = k.dispatch({ type: "MoveShip", player: me, shipId: s.id, path });
        if (!err) return { id: s.id, from: s.pos, to: path[path.length - 1], fwd, start: { x: o.position.x, z: o.position.z }, dest: world(path[path.length - 1]) };
      }
    }
  }
  return null;
}

/** ページ内: 動いている間の位置と向きを記録する(requestAnimationFrame ごと) */
function record(id) {
  return new Promise((resolve) => {
    const k = window.__kantai;
    const o = k.view.ships.get(id).model.object;
    const samples = [];
    const t0 = performance.now();
    const tick = () => {
      samples.push({ t: performance.now() - t0, x: o.position.x, z: o.position.z, yaw: o.rotation.y, moving: k.view.isMoving(id) });
      if (k.view.isMoving(id) && samples.length < 2000) requestAnimationFrame(tick);
      else resolve(samples);
    };
    tick();
  });
}

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  p.on("pageerror", (e) => errs.push(String(e)));
  const ready = async (q) => {
    await p.goto(`http://localhost:5199/?debug&${q}`);
    await p.waitForFunction(() => window.__kantai && window.__kantai.state);
    await p.waitForTimeout(500);
  };

  // ---- 前へまっすぐ
  await ready("seed=7&n=2");
  const a = await p.evaluate(moveOwn, "straight");
  expect("前へ動かせた", !!a, true);
  const shown = await p.evaluate((id) => {
    const k = window.__kantai;
    const o = k.view.ships.get(id).model.object;
    return { moving: k.view.isMoving(id), x: o.position.x, z: o.position.z };
  }, a.id);
  expect("盤面は行き先、表示はまだ元の位置で動いている", { moving: shown.moving, atStart: Math.hypot(shown.x - a.start.x, shown.z - a.start.z) < 0.05 }, { moving: true, atStart: true });
  const s1 = await p.evaluate(record, a.id);
  const last = s1[s1.length - 1];
  const dur = last.t;
  expect("2 秒ほどで止まる", dur > 200 && dur < 2600, true);
  expect("止まると行き先のマスの中心", Math.hypot(last.x - a.dest.x, last.z - a.dest.z) < 0.02, true);
  // ソフトウェア描画ではフレームの間隔が長いので、距離ではなく速さで見る
  let maxSpeed = 0;
  for (let i = 2; i < s1.length - 1; i++) maxSpeed = Math.max(maxSpeed, Math.hypot(s1[i].x - s1[i - 1].x, s1[i].z - s1[i - 1].z) / Math.max(1e-3, (s1[i].t - s1[i - 1].t) / 1000));
  expect("飛ばずに動く(速さ < 15 マス/秒)", maxSpeed < 15, true);
  const yawAfter = await p.evaluate((id) => window.__kantai.view.ships.get(id).model.object.rotation.y, a.id);
  await p.evaluate(() => window.__kantai.view.updateEntities(window.__kantai.state, window.__kantai.ghosts));
  expect("止まった向きを覚えている", Math.abs((await p.evaluate((id) => window.__kantai.view.ships.get(id).model.object.rotation.y, a.id)) - yawAfter) < 1e-6, true);

  // ---- 後ろへ(Uターン): 前へ出てから大回り
  // 港の前は鉱山・母港に挟まれて大回りできないことがある(その場合は経路どおりに切り替わる)ので、大回りできる盤を探す
  let u = null, plan = null;
  for (const sd of [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    await ready(`seed=${sd}&n=2&anim=0`);
    // まず沖へ(瞬間移動)。同じ艦をもう一度動かして、後ろへ(Uターン)
    const out = await p.evaluate(moveOwn, "straight");
    if (!out) continue;
    await p.evaluate(() => (window.__kantai.view.motionScale = 0.3));
    u = await p.evaluate(moveOwn, { kind: "back", reuse: true });
    plan = u && (await p.evaluate(() => window.__kantai.view.lastPlan));
    if (plan && plan.mode === "pursuit") break;
  }
  expect("後ろへ動かせた(大回りの軌跡)", plan && plan.mode, "pursuit");
  if (u) {
    const s2 = await p.evaluate(record, u.id);
    const early = s2.find((q) => Math.hypot(q.x - u.start.x, q.z - u.start.z) > 0.15);
    expect("Uターン: 最初は前へ進む", !!early && (early.x - u.start.x) * u.fwd.x + (early.z - u.start.z) * u.fwd.z > 0, true);
    // 経路の直線からの横のずれ(大回り)
    const dx = u.dest.x - u.start.x, dz = u.dest.z - u.start.z, L = Math.hypot(dx, dz);
    const side = Math.max(...s2.map((q) => Math.abs(((q.x - u.start.x) * dz - (q.z - u.start.z) * dx) / L)));
    expect("Uターン: 横へ大きく回る(> 0.3 マス)", side > 0.3, true);
    // 鉱山・宝箱の(経路以外の)マスに、艦の中心が入り込まない(島のへりすれすれを通らない)
    const near = await p.evaluate(({ from, to }) => {
      const t = window.__kantai.truth;
      const lo = { x: Math.min(from.x, to.x) - 1, y: Math.min(from.y, to.y) - 1 }, hi = { x: Math.max(from.x, to.x) + 1, y: Math.max(from.y, to.y) + 1 };
      return [...Object.values(t.mines), ...Object.values(t.chests)].map((o) => o.pos).filter((q) => q.x >= lo.x && q.x <= hi.x && q.y >= lo.y && q.y <= hi.y);
    }, { from: u.from, to: u.to });
    const minDist = Math.min(1e9, ...near.flatMap((q) => s2.map((r) => Math.hypot(Math.max(q.x - r.x, 0, r.x - (q.x + 1)), Math.max(q.y - r.z, 0, r.z - (q.y + 1))))));
    expect("Uターン: 鉱山・宝箱のマスの外側を通る(中心がマスの上にない)", minDist > 0.05, true);
    const end = s2[s2.length - 1];
    expect("Uターン: 行き先で止まる", Math.hypot(end.x - u.dest.x, end.z - u.dest.z) < 0.02, true);
  }

  // ---- 動いている艦は選べない。ほかの艦は操作できる(検査の描画は遅いので、動きを 1/4 の速さにする)
  await ready("seed=7&n=2&anim=0.25");
  const c = await p.evaluate(moveOwn, "straight");
  const clicks = await p.evaluate((id) => {
    const k = window.__kantai;
    // 右のパネルに隠れないように、艦を画面の中央へ
    const w = k.view.ships.get(id).model.object.position;
    k.view.rig.focus(w.x, w.z, 14);
    const s = k.state;
    const me = s.turnOrder[s.turnIndex];
    const other = Object.values(s.ships).find((x) => x.owner === me && x.id !== id);
    return { moving: k.view.tileToScreen(s.ships[id].pos), other: other && k.view.tileToScreen(other.pos) };
  }, c.id);
  const rect = await p.$eval("#stage canvas", (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await p.mouse.click(rect.x + clicks.moving.x, rect.y + clicks.moving.y);
  await p.waitForTimeout(80);
  expect("動いている艦を押すと断られる", (await p.$eval("#toast", (e) => e.textContent)).includes("動いている艦"), true);
  if (clicks.other) {
    await p.mouse.click(rect.x + clicks.other.x, rect.y + clicks.other.y);
    await p.waitForTimeout(80);
    expect("動いている間も、ほかの艦は選べる", await p.evaluate(() => window.__kantai.view.highlights.layers.get("select").count), 1);
  }
  expect("押した時点でまだ動いていた", await p.evaluate((id) => window.__kantai.view.isMoving(id), c.id), true);
  await p.waitForFunction((id) => !window.__kantai.view.isMoving(id), c.id, { timeout: 12000 });

  // ---- CPU: 移動が見え終わるまで次の手を打たない
  await ready("seed=3&n=2&ai=0,1&aistep=40");
  const cpu = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const k = window.__kantai;
        let moves = 0, overlap = 0, maxMoving = 0, prevMoving = null, truthAt = null;
        const t0 = performance.now();
        const tick = () => {
          const ids = k.view.ships.movingIds();
          maxMoving = Math.max(maxMoving, ids.length);
          const id = ids[0] ?? null;
          if (id && id !== prevMoving) { moves++; truthAt = k.truth; }
          else if (id && k.truth !== truthAt) overlap++; // 同じ艦が動いている間に次の手が打たれた
          prevMoving = id;
          if (performance.now() - t0 < 9000) requestAnimationFrame(tick);
          else resolve({ moves, overlap, maxMoving });
        };
        tick();
      }),
  );
  expect("CPU の移動が見える", cpu.moves >= 2, true);
  expect("CPU: 動いている間は次の手を打たない", { overlap: cpu.overlap, maxMoving: cpu.maxMoving }, { overlap: 0, maxMoving: 1 });

  // ---- ?anim=0 は瞬間移動
  await ready("seed=7&n=2&anim=0");
  const z = await p.evaluate(moveOwn, "straight");
  const zs = await p.evaluate((id) => { const k = window.__kantai; const o = k.view.ships.get(id).model.object; return { moving: k.view.isMoving(id), x: o.position.x, z: o.position.z }; }, z.id);
  expect("anim=0: すぐ行き先", { moving: zs.moving, atDest: Math.hypot(zs.x - z.dest.x, zs.z - z.dest.z) < 1e-6 }, { moving: false, atDest: true });

  // ---- 六角(3 人戦)
  await ready("seed=9&n=3");
  const h = (await p.evaluate(moveOwn, "back")) ?? (await p.evaluate(moveOwn, "any"));
  expect("六角: 動かせた", !!h, true);
  if (h) {
    const s3 = await p.evaluate(record, h.id);
    const e3 = s3[s3.length - 1];
    expect("六角: 行き先で止まる", Math.hypot(e3.x - h.dest.x, e3.z - h.dest.z) < 0.02, true);
  }

  // ---- 霧: 自艦の移動は見える。CPU の艦が霧に入るときは、動き終わってから影が出る
  await ready("seed=5&n=2&ai=1&fog&aistep=40");
  await p.waitForFunction(() => { const s = window.__kantai.state; return s.turnOrder[s.turnIndex] === 0; }, null, { timeout: 30000 });
  const f = await p.evaluate(moveOwn, "straight");
  expect("霧: 自艦は動く", !!f && (await p.evaluate((id) => window.__kantai.view.isMoving(id), f.id)), true);

  // ---- 設定(速い → ふつう → なし)。端末に覚える。「動きを減らす」の端末は既定でなし
  await p.goto("http://localhost:5199/?debug&seed=7&n=2");
  await p.evaluate(() => localStorage.removeItem("kantai.motion"));
  await p.reload();
  await p.waitForFunction(() => window.__kantai && window.__kantai.state);
  const mode = () => p.$eval("#motion-mode", (e) => e.textContent.trim());
  expect("既定は速い", [await mode(), await p.evaluate(() => window.__kantai.view.motionScale)], ["速い", 1]);
  await p.click("#motion-mode");
  expect("1 回押すとふつう(0.6 倍)", [await mode(), await p.evaluate(() => window.__kantai.view.motionScale)], ["ふつう", 0.6]);
  await p.click("#motion-mode");
  expect("もう 1 回でなし(瞬間移動)", [await mode(), await p.evaluate(() => window.__kantai.view.motionScale)], ["なし", 0]);
  await p.reload();
  await p.waitForFunction(() => window.__kantai && window.__kantai.state);
  expect("覚えている", await mode(), "なし");
  const off = await p.evaluate(moveOwn, "straight");
  expect("なし: すぐ行き先", await p.evaluate((id) => !window.__kantai.view.isMoving(id), off.id), true);
  await p.evaluate(() => localStorage.removeItem("kantai.motion"));
  const rp = await b.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: "reduce" });
  await rp.goto("http://localhost:5199/?debug&seed=7&n=2");
  await rp.waitForFunction(() => window.__kantai && window.__kantai.state);
  expect("動きを減らす端末の既定はなし", await rp.$eval("#motion-mode", (e) => e.textContent.trim()), "なし");
  await rp.close();

  expect("コンソールのエラーなし", errs, []);
  await b.close();
  process.exit(failed ? 1 : 0);
})();
