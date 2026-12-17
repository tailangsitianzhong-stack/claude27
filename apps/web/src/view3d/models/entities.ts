import * as THREE from "three";
import { type Coord, type GameState, RULES } from "@kantai/core";
import { hash01, tileToWorld } from "../coords";
import { buildIslands } from "./island";
import { buildBeacon } from "./beacon";
import { buildChest, buildHQ, buildHQRuin, buildMine, type Animated } from "./props";
import { buildHpBar } from "./hpBar";
import { disposeGroup } from "../dispose";
import { buildShip } from "./ship";
import { headingFor } from "./heading";
import { ShipLayer } from "./shipLayer";
import { sharedMaterial } from "./builder";
import { PLAYER_COLORS } from "../palette";

/** 霧の中の影(見失った敵艦の最後に見た位置、docs/m6-fog.md §7) */
export interface GhostShip {
  /** 艦の ID(分かっていれば。動いている艦の影は、動き終わるまで出さない) */
  id?: string;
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

export { headingFor } from "./heading";

export interface Entities {
  group: THREE.Group;
  /** 毎フレーム呼ぶ(t は秒) */
  update(t: number): void;
  /** 母港の HP の棒を、この値に作り直す(着弾の演出で、盤面より遅らせて減らす) */
  setHqHp?(owner: number, hp: number): void;
  /** 陥落の演出中の母港の模型(崩れる動きをつける用)。なければ null */
  hqObject?(owner: number): THREE.Object3D | null;
  /** 母港を廃墟に差し替える(光の柱・HP の棒も外す) */
  ruinHq?(owner: number): void;
}

/**
 * 盤面の上の、艦以外のもの: 島の装飾・鉱山・宝箱・母港・霧の中の影。艦は ShipLayer が持つ。
 * tops = マスの上面の高さ。ユニットはその高さに置く。
 */
export function buildStatics(state: GameState, tops: Float32Array, ghosts: readonly GhostShip[] = [], hqAlertUntil: ReadonlyMap<number, number> = new Map(), hqHpShown: ReadonlyMap<number, number> = new Map(), hqIntact: ReadonlySet<number> = new Set()): Entities {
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

  const hqObjs = new Map<number, THREE.Object3D>();
  const hqBars = new Map<number, THREE.Object3D>();
  const putBar = (owner: number, hp: number) => {
    const obj = hqObjs.get(owner);
    if (!obj) return;
    const old = hqBars.get(owner);
    if (old) {
      obj.remove(old);
      disposeGroup(old);
      hqBars.delete(owner);
    }
    const bar = buildHpBar(hp, RULES.hq.hp, 0.62);
    if (bar) {
      obj.add(bar);
      hqBars.set(owner, bar);
    }
  };
  const hqBeacons = new Map<number, Animated>();
  const hqPos = new Map<number, Coord>();
  for (const p of state.players) {
    hqPos.set(p.id, p.hq.pos);
    // 脱落した母港は廃墟。ただし陥落の演出が終わるまでは、元の姿(hqIntact)で見せる
    if (!p.alive && !hqIntact.has(p.id)) {
      place(buildHQRuin(p.id), p.hq.pos);
      continue;
    }
    const hq = buildHQ(p.id, hash01(p.id, 0, 40) * 6);
    hqObjs.set(p.id, hq.object);
    putBar(p.id, hqHpShown.get(p.id) ?? p.hq.hp);
    place(hq, p.hq.pos);
    const beacon = buildBeacon({ owner: p.id, kind: "hq", alertUntil: hqAlertUntil.get(p.id) ?? 0 }, hash01(p.id, 0, 44) * 6);
    hqBeacons.set(p.id, beacon);
    place(beacon, p.hq.pos);
  }
  for (const m of Object.values(state.mines)) {
    place(buildMine(m, hash01(m.pos.x, m.pos.y, 41) * 6), m.pos);
    place(buildBeacon({ owner: m.owner, kind: "mine", capturer: m.capture?.by ?? null }, hash01(m.pos.x, m.pos.y, 45) * 6), m.pos);
  }
  for (const c of Object.values(state.chests)) place(buildChest(c, hash01(c.pos.x, c.pos.y, 42) * 6), c.pos);
  for (const g of ghosts) place({ object: buildGhost(state, g), update: () => {} }, g.pos);
  const ruinHq = (owner: number) => {
    const obj = hqObjs.get(owner);
    const pos = hqPos.get(owner);
    if (!obj || !pos) return;
    const bar = hqBars.get(owner);
    if (bar) disposeGroup(bar);
    hqBars.delete(owner);
    group.remove(obj);
    disposeGroup(obj);
    hqObjs.delete(owner);
    const bc = hqBeacons.get(owner);
    if (bc) {
      group.remove(bc.object);
      disposeGroup(bc.object);
      hqBeacons.delete(owner);
    }
    place(buildHQRuin(owner), pos);
  };
  return { group, update: (t) => anims.forEach((a) => a.update(t)), setHqHp: putBar, hqObject: (o) => hqObjs.get(o) ?? null, ruinHq };
}

/**
 * 盤面の上のものを全部(艦を含めて)まとめて作る。画面(GameView)は buildStatics と ShipLayer を別々に持つ。
 * これは一度だけ作る用(テスト・検証)。
 */
export function buildEntities(state: GameState, tops: Float32Array, ghosts: readonly GhostShip[] = []): Entities {
  const statics = buildStatics(state, tops, ghosts);
  const ships = new ShipLayer();
  ships.sync(state, tops);
  statics.group.add(ships.group);
  return { group: statics.group, update: (t) => { statics.update(t); ships.update(t); } };
}
