/**
 * 止まっている他の艦のマスをすり抜けないか(M9 後の修正)。Playwright。
 *   NODE_PATH=$(npm root -g) node apps/web/scripts/check-detour.cjs
 */
const { chromium } = require("playwright");
let failed = false;
const expect = (name, ok, extra = "") => {
  console.log(`${ok ? "OK " : "NG "} ${name} ${extra}`);
  if (!ok) failed = true;
};
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 900, height: 640 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://localhost:5199/?debug&seed=7&n=2&anim=1");
  await p.waitForFunction(() => window.__kantai);
  await p.waitForTimeout(800);
  const r = await p.evaluate(async () => {
    const k = window.__kantai, v = k.view, st = k.state, n = st.map.size;
    const free = (c) => c.x >= 0 && c.y >= 0 && c.x < n && c.y < n && ["sea", "shoal"].includes(st.map.terrain[c.y * n + c.x]) && !Object.values(st.mines).some((m) => m.pos.x === c.x && m.pos.y === c.y) && !Object.values(st.chests).some((m) => m.pos.x === c.x && m.pos.y === c.y);
    // 横一列に海が 5 マス、その上下の行も海の場所を探す
    let line = null;
    for (let y = 1; y < n - 1 && !line; y++) for (let x = 0; x + 4 < n && !line; x++) {
      const row = [0, 1, 2, 3, 4].map((i) => ({ x: x + i, y }));
      if (row.every(free) && row.every((c) => free({ x: c.x, y: c.y - 1 }) && free({ x: c.x, y: c.y + 1 }))) line = row;
    }
    if (!line) return { skip: true };
    const ships = Object.values(st.ships).filter((s) => s.owner === Object.values(st.ships)[0].owner);
    const a = ships[0], bb = ships[1];
    a.pos = line[0]; bb.pos = line[2];
    v.updateEntities(st, []);
    v.rig.focus(line[2].x + 0.5, line[2].y + 0.5, 8);
    v.renderer.setAnimationLoop(null);
    let fake = v.clock.elapsedTime;
    v.clock.getDelta = () => { fake += 0.03; v.clock.elapsedTime = fake; return 0.03; };
    for (let i = 0; i < 5; i++) v.frame();
    const after = structuredClone(st);
    after.ships[a.id].pos = line[4];
    const done = v.updateEntities(after, [], [{ shipId: a.id, from: line[0], path: line.slice(1) }]);
    let fin = false;
    done.then(() => (fin = true));
    const bp = v.ships.get(bb.id).model.object.position;
    let min = 9, frames = 0;
    while (!fin && frames < 2000) {
      v.frame();
      frames++;
      const pos = v.ships.movingPosition(a.id);
      if (pos) min = Math.min(min, Math.hypot(pos.x - bp.x, pos.z - bp.z));
      await Promise.resolve();
    }
    return { min, frames, fin };
  });
  if (r.skip) console.log("SKIP 直線の海が見つからない");
  else {
    expect("動き終わる", r.fin, JSON.stringify(r));
    expect("止まっている艦から 0.45 マス以上離れて通る", r.min > 0.45, `最接近 ${r.min.toFixed(2)}`);
  }
  expect("エラーなし", errs.length === 0, errs.join(","));
  await b.close();
  if (failed) process.exit(1);
})();
