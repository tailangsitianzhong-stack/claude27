import { type GameState, SHIP_CLASSES, createGame } from "@kantai/core";
import type { Chest, Mine } from "@kantai/core";

/**
 * 3D モデルの見た目確認用ギャラリー(URL に ?gallery)。
 * 全部海のマップに、全艦種・鉱山・宝箱・母港・島のかたまりを格子状に並べた偽の GameState を作る。
 */
export function buildGalleryState(): GameState {
  const { state } = createGame({ seed: 1, players: [0, 1, 2, 3].map((i) => ({ name: `P${i + 1}`, kind: "human" as const })) });
  const n = state.map.size;
  state.map.terrain = Array(n * n).fill("sea") as typeof state.map.terrain;
  const set = (x: number, y: number, t: "sea" | "shoal" | "island" | "hq") => {
    state.map.terrain[y * n + x] = t;
  };

  // 艦 32 種(8 列 × 4 行。名艦・汎用艦 16 + 国の汎用艦 16)。持ち主は列ごとに 0〜3
  state.ships = {};
  Object.keys(SHIP_CLASSES).forEach((classId, i) => {
    const x = 2 + (i % 8) * 3, y = 2 + Math.floor(i / 8) * 3;
    const id = `gs${i}`;
    state.ships[id] = { id, owner: i % 4, classId, pos: { x, y }, hp: 10, moveUsed: 0, acted: false, traitState: {} };
  });

  // 鉱山: 金 Lv1〜3、鉄 Lv1〜3、大鉱脈。持ち主なし / あり / 占領中
  state.mines = {};
  const mineDefs: [Mine["kind"], Mine["level"], number | null, Mine["capture"]][] = [
    ["gold", 1, null, null], ["gold", 2, 0, null], ["gold", 3, 1, null],
    ["iron", 1, null, null], ["iron", 2, 2, null], ["iron", 3, 3, null],
    ["rich", 3, null, { by: 1, shipId: "gs0" }],
  ];
  mineDefs.forEach(([kind, level, owner, capture], i) => {
    const pos = { x: 1 + i * 2, y: 14 };
    set(pos.x, pos.y, "island");
    state.mines[`gm${i}`] = { id: `gm${i}`, kind, pos, level, owner, capture };
  });

  // 宝箱 T1〜T3 の未開封・開封済み
  state.chests = {};
  ([1, 2, 3] as const).forEach((tier, i) => {
    for (const opened of [false, true]) {
      const pos = { x: 2 + i * 3 + (opened ? 1 : 0) * 8 - (opened ? 0 : 0), y: 17 };
      set(pos.x, pos.y, "island");
      const c: Chest = { id: `gc${tier}${opened ? "o" : "c"}`, tier, pos, opened };
      state.chests[c.id] = c;
    }
  });

  // 母港 4 つ
  state.players.forEach((p, i) => {
    p.hq.pos = { x: 17, y: 2 + i * 3 };
    set(p.hq.pos.x, p.hq.pos.y, "hq");
  });

  // 島のかたまり
  for (let y = 9; y <= 12; y++) for (let x = 15; x <= 18; x++) if ((x + y) % 5 !== 0) set(x, y, "island");
  set(14, 10, "shoal");
  return state;
}
