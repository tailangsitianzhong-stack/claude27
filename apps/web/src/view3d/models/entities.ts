import * as THREE from "three";
import { type Coord, type GameState, RULES, distance, getShipClass } from "@kantai/core";
import { boardBounds, boundsCenter, hash01, tileToWorld } from "../coords";
import { buildIslands } from "./island";
import { buildChest, buildHQ, buildMine, type Animated } from "./props";
import { buildHpBar } from "./hpBar";
import { buildShip, type Heading } from "./ship";
import { sharedMaterial } from "./builder";
import { PLAYER_COLORS } from "../palette";

/** 霧の中の影(見失った敵艦の最後に見た位置、docs/m6-fog.md §7) */
export interface GhostShip {
  classId: string;
  owner: number;
  pos: Coord;
}

/** 影の濃さ(元の不透明度に掛ける) */
export const GHOST_OPACITY = 0.32;

let ghostMat: THREE.MeshStandardMaterial | null = null;
/** 共有の材質(頂点色)の、影用の半透明版 */
function ghostShared(): THREE.MeshStandardMaterial {
  if (!ghostMat) {
    ghostMat = sharedMaterial().clone();
    ghostMat.transparent = true;
    ghostMat.opacity = GHOST_OPACITY;
    ghostMat.depthWrite = false;
  }
  return ghostMat;
}

/** 影の艦: 旗と航跡のない艦を半透明にする */
export function buildGhost(state: GameState, g: GhostShip): THREE.Object3D {
  const ship = buildShip(g.classId, g.owner, headingFor(state, g.owner, g.pos), 0, { icon: { tint: PLAYER_COLORS[g.owner % 4]! } });
  // 材質は他の艦や島と共有しているので、書き換えずに半透明の写しに差し替える
  const shared = sharedMaterial();
  ship.object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.material) {
      const ghostOf = (m: THREE.Material): THREE.Material => {
        if (m === shared) return ghostShared();
        const c = m.clone();
        c.transparent = true;
        c.opacity *= GHOST_OPACITY;
        c.depthWrite = false;
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(ghostOf) : ghostOf(mesh.material);
    }
    o.castShadow = false;
    o.renderOrder = 5;
  });
  ship.object.userData.ghost = true;
  return ship.object;
}

/**
 * 艦の向き: 最寄りの敵の母港の方向。敵がいなければ盤面の中心。
 * 正方形は縦横のうち遠い方の軸、六角は 6 方向のうち最も近い向き。
 */
export function headingFor(state: GameState, owner: number, pos: Coord): Heading {
  let best: Coord | null = null;
  let bestD = Infinity;
  for (const p of state.players) {
    if (p.id === owner || !p.alive) continue;
    const d = distance(state.map, p.hq.pos, pos);
    if (d < bestD) {
      bestD = d;
      best = p.hq.pos;
    }
  }
  if (state.map.grid === "hex") {
    const from = tileToWorld(pos, state.map);
    const to = best ? tileToWorld(best, state.map) : boundsCenter(boardBounds(state.map));
    if (to.x === from.x && to.z === from.z) return { dx: 1, dz: 0 };
    const step = Math.PI / 3;
    const a = Math.round(Math.atan2(to.z - from.z, to.x - from.x) / step) * step;
    return { dx: Math.cos(a), dz: Math.sin(a) };
  }
  const c = state.map.size / 2 - 0.5;
  const tx = (best?.x ?? c) - pos.x;
  const ty = (best?.y ?? c) - pos.y;
  if (tx === 0 && ty === 0) return { dx: 1, dz: 0 };
  return Math.abs(tx) >= Math.abs(ty) ? { dx: Math.sign(tx), dz: 0 } : { dx: 0, dz: Math.sign(ty) };
}

export interface Entities {
  group: THREE.Group;
  /** 毎フレーム呼ぶ(t は秒) */
  update(t: number): void;
}

/**
 * 盤面の上のものを全部まとめて作る: 島の装飾・鉱山・宝箱・母港・艦。
 * tops = マスの上面の高さ。ユニットはその高さに置く。
 */
export function buildEntities(state: GameState, tops: Float32Array, ghosts: readonly GhostShip[] = []): Entities {
  const group = new THREE.Group();
  const anims: Animated[] = [];
  const size = state.map.size;
  const top = (c: Coord) => tops[c.y * size + c.x]!;
  const place = (a: Animated, c: Coord, lift = 0) => {
    const w = tileToWorld(c, state.map);
    a.object.position.set(w.x, top(c) + lift, w.z);
    group.add(a.object);
    anims.push(a);
  };

  // 島: 鉱山・宝箱の載るマスは盛り上げない
  const occupied = new Set<number>();
  for (const m of Object.values(state.mines)) occupied.add(m.pos.y * size + m.pos.x);
  for (const c of Object.values(state.chests)) occupied.add(c.pos.y * size + c.pos.x);
  const islands = buildIslands(state.map, occupied);
  if (islands) group.add(islands);

  for (const p of state.players) {
    const hq = buildHQ(p.id, hash01(p.id, 0, 40) * 6);
    const bar = buildHpBar(p.hq.hp, RULES.hq.hp, 0.62);
    if (bar) hq.object.add(bar);
    place(hq, p.hq.pos);
  }
  for (const m of Object.values(state.mines)) place(buildMine(m, hash01(m.pos.x, m.pos.y, 41) * 6), m.pos);
  for (const c of Object.values(state.chests)) place(buildChest(c, hash01(c.pos.x, c.pos.y, 42) * 6), c.pos);
  for (const s of Object.values(state.ships)) {
    const phase = hash01(s.pos.x, s.pos.y, 43) * 6;
    const ship = buildShip(s.classId, s.owner, headingFor(state, s.owner, s.pos), phase);
    const bar = buildHpBar(s.hp, getShipClass(s.classId)?.hp ?? s.hp, 0.6);
    if (bar) ship.object.add(bar); // 頭上の HP の棒(減っているときだけ)
    place({ object: ship.object, update: ship.update }, s.pos);
  }
  for (const g of ghosts) place({ object: buildGhost(state, g), update: () => {} }, g.pos);
  // 旗艦の印: 金の輪(負傷中の指揮官は艦にいない)
  for (const p of state.players) {
    const cmd = p.commander;
    const flag = cmd && cmd.injuredTurns === 0 && cmd.shipId ? state.ships[cmd.shipId] : undefined;
    if (!flag) continue;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 6, 28), new THREE.MeshBasicMaterial({ color: 0xffd54a }));
    ring.rotation.x = Math.PI / 2;
    place({ object: ring, update: (t) => ring.scale.setScalar(1 + Math.sin(t * 3) * 0.04) }, flag.pos, 0.05);
  }
  return { group, update: (t) => anims.forEach((a) => a.update(t)) };
}
