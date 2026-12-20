import * as THREE from "three";
import { getShipClass, type ShipClassDef } from "@kantai/core";
import { PLAYER_COLORS } from "../palette";
import { PartBuilder, box, cyl } from "./builder";
import { buildFlag } from "./flag";
import { BOW_WAVE_SPEED, DYN_TAU, HEEL_MAX_DEG, PITCH_MAX_DEG } from "../motion/params";

/** 艦の向き(ワールド XZ 平面で船首が向く方向) */
export type Heading = { dx: number; dz: number };

type TowerStyle = "pagoda" | "tripod" | "block" | "slim";
interface Style {
  tower: TowerStyle;
  funnels: number;
  barrels: number;
  /** 砲塔の大きさ(1 = 標準) */
  turret?: number;
  /** 幅の指定。なければ艦種の標準 */
  width?: number;
}

/** 艦ごとの見た目の違い。史実の特徴(日本艦のパゴダ式艦橋、英艦の三脚檣、米艦の 3 連装砲塔など)をおおまかに写す */
const STYLE: Record<string, Style> = {
  patrol: { tower: "slim", funnels: 1, barrels: 1 },
  destroyer: { tower: "slim", funnels: 2, barrels: 1 },
  cruiser: { tower: "block", funnels: 2, barrels: 2 },
  old_battleship: { tower: "block", funnels: 2, barrels: 2 },
  mikasa: { tower: "block", funnels: 2, barrels: 2 },
  dreadnought: { tower: "tripod", funnels: 2, barrels: 2 },
  kongo: { tower: "pagoda", funnels: 2, barrels: 2 },
  warspite: { tower: "block", funnels: 1, barrels: 2 },
  hood: { tower: "tripod", funnels: 2, barrels: 2, width: 0.24 },
  nagato: { tower: "pagoda", funnels: 1, barrels: 2 },
  bismarck: { tower: "block", funnels: 1, barrels: 2 },
  vanguard: { tower: "block", funnels: 1, barrels: 2 },
  musashi: { tower: "pagoda", funnels: 1, barrels: 3, turret: 1.15, width: 0.34 },
  missouri: { tower: "block", funnels: 2, barrels: 3, turret: 1.1 },
  yamato: { tower: "pagoda", funnels: 1, barrels: 3, turret: 1.15, width: 0.34 },
  iowa: { tower: "block", funnels: 2, barrels: 3, turret: 1.1, width: 0.26 },
  // 国の汎用艦(M13): 国の特徴を艦橋・煙突・砲の数で出す(日本=パゴダ、英国=三脚檣、米国=箱型・3 連装、ドイツ=1 本煙突・太い砲塔)
  jp_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  jp_destroyer: { tower: "slim", funnels: 3, barrels: 1 },
  jp_cruiser: { tower: "pagoda", funnels: 2, barrels: 2 },
  jp_battleship: { tower: "pagoda", funnels: 2, barrels: 2, turret: 1.05 },
  us_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  us_destroyer: { tower: "slim", funnels: 2, barrels: 1 },
  us_cruiser: { tower: "block", funnels: 2, barrels: 3 },
  us_battleship: { tower: "block", funnels: 2, barrels: 3, turret: 1.05 },
  uk_patrol: { tower: "slim", funnels: 1, barrels: 1, width: 0.19 },
  uk_destroyer: { tower: "tripod", funnels: 1, barrels: 2 },
  uk_cruiser: { tower: "tripod", funnels: 2, barrels: 2 },
  uk_battleship: { tower: "tripod", funnels: 2, barrels: 2, turret: 1.05 },
  de_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  de_destroyer: { tower: "block", funnels: 1, barrels: 1 },
  de_cruiser: { tower: "block", funnels: 1, barrels: 2 },
  de_battleship: { tower: "block", funnels: 1, barrels: 3, turret: 1.1 },
  // 残り 6 か国(N7): フランス = 太い煙突の駆逐艦と 3 連装の砲 / イタリア = 細身の艦橋と長い船体 / ソ連 = 3 連装の砲と三脚檣
  // 中国 = 箱型で幅広の旧式艦 / 韓国 = 平らな箱型の艦橋と 1 本煙突(亀甲船は幅広で低い) / インド = 三脚檣の巡洋艦と幅広の艦(空母)
  fr_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  fr_destroyer: { tower: "block", funnels: 3, barrels: 2 },
  fr_cruiser: { tower: "block", funnels: 2, barrels: 3 },
  fr_battleship: { tower: "block", funnels: 2, barrels: 2, turret: 1.05 },
  it_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  it_destroyer: { tower: "slim", funnels: 2, barrels: 2 },
  it_cruiser: { tower: "slim", funnels: 2, barrels: 2 },
  it_battleship: { tower: "tripod", funnels: 2, barrels: 3 },
  ru_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  ru_destroyer: { tower: "block", funnels: 2, barrels: 1 },
  ru_cruiser: { tower: "block", funnels: 2, barrels: 3 },
  ru_battleship: { tower: "tripod", funnels: 2, barrels: 3, turret: 1.05 },
  cn_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  cn_destroyer: { tower: "block", funnels: 2, barrels: 2 },
  cn_cruiser: { tower: "block", funnels: 2, barrels: 2 },
  cn_battleship: { tower: "block", funnels: 2, barrels: 2, turret: 1.2, width: 0.3 },
  kr_patrol: { tower: "block", funnels: 1, barrels: 1 },
  kr_destroyer: { tower: "block", funnels: 1, barrels: 1 },
  kr_cruiser: { tower: "block", funnels: 1, barrels: 1, turret: 0.9 },
  kr_battleship: { tower: "block", funnels: 1, barrels: 2, turret: 0.9, width: 0.3 },
  in_patrol: { tower: "slim", funnels: 1, barrels: 1 },
  in_destroyer: { tower: "block", funnels: 1, barrels: 1 },
  in_cruiser: { tower: "tripod", funnels: 2, barrels: 2 },
  in_battleship: { tower: "block", funnels: 1, barrels: 1, turret: 0.9, width: 0.32 },
};
const DEFAULT_STYLE: Style = { tower: "block", funnels: 1, barrels: 2 };

const BASE_WIDTH: Record<ShipClassDef["model"]["hull"], number> = {
  patrol: 0.17,
  destroyer: 0.18,
  cruiser: 0.21,
  battleship: 0.28,
};

const NATION_HULL: Record<string, number> = {
  JP: 0x8e98a3,
  UK: 0x7f8c99,
  US: 0x6c7b8a,
  DE: 0x7d8084,
  none: 0x8b939c,
};
const NATION_DECK: Record<string, number> = {
  JP: 0x8a6f4a,
  UK: 0x9c8a62,
  US: 0x777b80,
  DE: 0x8a8672,
  none: 0x8e8b7e,
};
const DARK = 0x3a4048;
const STRUCT = 0xb9c0c9;
const FUNNEL = 0x2b2f35;

/** 艦の長さ・幅(ワールド単位)。モデル生成とテストで共有する */
export function shipDimensions(def: ShipClassDef): { length: number; width: number } {
  const st = STYLE[def.id] ?? DEFAULT_STYLE;
  return { length: 0.4 + def.model.length * 0.55, width: st.width ?? BASE_WIDTH[def.model.hull] };
}

/** 船体の平面形(船首 +x)。x = 前後、y = 左右(押し出し後は z) */
function hullShape(L: number, w: number, bow = 0.3): THREE.Shape {
  const h = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-L / 2, -h * 0.82);
  s.lineTo(-L * 0.28, -h);
  s.lineTo(L / 2 - L * bow, -h);
  s.lineTo(L / 2, 0);
  s.lineTo(L / 2 - L * bow, h);
  s.lineTo(-L * 0.28, h);
  s.lineTo(-L / 2, h * 0.82);
  s.closePath();
  return s;
}

/** シェイプを高さ depth だけ上向きに押し出す(底が y = 0) */
function extrudeUp(shape: THREE.Shape, depth: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

/** 砲塔の前後位置(艦長に対する割合)。前部・後部に振り分ける */
function turretSlots(n: number): { x: number; z: number; back: boolean }[] {
  const F = (x: number, z = 0) => ({ x, z, back: false });
  const B = (x: number, z = 0) => ({ x, z, back: true });
  switch (n) {
    case 1: return [F(0.3)];
    case 2: return [F(0.3), B(-0.34)];
    case 3: return [F(0.33), F(0.18), B(-0.34)];
    case 4: return [F(0.34), F(0.19), B(-0.3), B(-0.43)];
    default: return [F(0.35), F(0.21), B(-0.28), B(-0.42), F(0.03, 0.0)];
  }
}

/** 動いているときの状態(傾き・船首上げ・船首の波の目標)。止まっているときは 0 */
export interface ShipDynamics {
  /** 横向きの加速度を、その艦の最大(最高速² ÷ 旋回半径)で割った値(-1〜1。左回り = 正) */
  lateral: number;
  /** 加速度を、その艦の最大で割った値(-1〜1。加速 = 正) */
  accel: number;
  /** 速さ(マス/秒) */
  speed: number;
}

/** 勲章の帯・改装の印・古参の旗を付ける位置(艦の座標。船首が +x。揺れる本体 body の子として置く) */
export interface ShipAnchors {
  /** 1 本目の煙突(艦橋のすぐ後ろ): 中心の x・足元の y・高さ・横方向の半径(x 方向 / z 方向) */
  funnel: { x: number; y: number; h: number; rx: number; rz: number };
  /** 艦首の甲板(改装の印) */
  bow: { x: number; y: number };
  /** 檣の先(古参の旗) */
  mast: { x: number; y: number };
}

export interface ShipModel {
  object: THREE.Group;
  anchors: ShipAnchors;
  /** 動きの目標を渡す(毎フレーム)。実際の傾きは update の中で時間をかけて追う */
  setDynamics(d: ShipDynamics): void;
  /** 揺れ・旗のはためき・航跡の更新(t は秒) */
  update(t: number): void;
  /** 揺れる本体(船体・旗)。航跡は含まない */
  body: THREE.Object3D;
  /** 船体の前後の長さと幅(ワールド単位) */
  length: number;
  width: number;
}

export interface ShipLook {
  /** 絵(アイコン)用: 旗と航跡を付けず、持ち主の色の代わりにこの色を帯・艦首甲板に使う */
  icon?: { tint: number };
}

/**
 * 艦の低ポリモデル。船首が +x、上が +y。
 * 艦種(hull / length / turrets)・国・艦ごとの STYLE から手続き的に作る。
 * owner のプレイヤー色は、舷側の帯・艦首甲板・旗で示す。
 */
export function buildShip(classId: string, owner: number, heading: Heading = { dx: 1, dz: 0 }, phase = 0, look: ShipLook = {}): ShipModel {
  const def = getShipClass(classId);
  const nation = def?.nation ?? "none";
  const st = STYLE[classId] ?? DEFAULT_STYLE;
  const hullType = def?.model.hull ?? "cruiser";
  const nTurrets = def?.model.turrets ?? 2;
  const { length: L, width: W } = def ? shipDimensions(def) : { length: 0.8, width: 0.22 };
  const hullColor = NATION_HULL[nation] ?? NATION_HULL.none!;
  const deckColor = NATION_DECK[nation] ?? NATION_DECK.none!;
  const pc = look.icon?.tint ?? PLAYER_COLORS[owner % 4]!;
  const big = hullType === "battleship";
  const hullH = big ? 0.11 : hullType === "cruiser" ? 0.1 : 0.085;
  const deckY = 0.04 + hullH; // 甲板面の高さ

  const b = new PartBuilder();

  // 船体: 水線下(暗い)→ 舷側(国色)→ プレイヤー色の帯 → 甲板
  b.add(extrudeUp(hullShape(L, W * 0.92, 0.28), 0.1), DARK, { pos: [0, -0.06, 0] });
  b.add(extrudeUp(hullShape(L, W, 0.3), hullH), hullColor, { pos: [0, 0.04 - 0.0, 0] });
  b.add(extrudeUp(hullShape(L * 1.005, W * 1.02, 0.3), 0.022), pc, { pos: [0, 0.04 + hullH * 0.45, 0] });
  b.add(extrudeUp(hullShape(L * 0.96, W * 0.86, 0.3), 0.012), deckColor, { pos: [0, deckY, 0] });
  // 艦首甲板のプレイヤー色(真上から見ても持ち主が分かる)
  const bowPatch = new THREE.Shape();
  bowPatch.moveTo(L * 0.5 * 0.9, 0);
  bowPatch.lineTo(L * 0.2, -W * 0.36);
  bowPatch.lineTo(L * 0.2, W * 0.36);
  bowPatch.closePath();
  b.add(extrudeUp(bowPatch, 0.006), pc, { pos: [0, deckY + 0.012, 0] });

  const topY = deckY + 0.012;

  // 艦橋
  const tx = big ? -0.04 * L : -0.02 * L;
  let mastTop = topY;
  switch (st.tower) {
    case "pagoda": { // 日本艦: 積み重ねた箱
      const widths = [0.115, 0.1, 0.085, 0.065, 0.05];
      let y = topY;
      widths.forEach((ww, i) => {
        const hh = i === 0 ? 0.04 : 0.032;
        b.add(box(), STRUCT, { pos: [tx, y + hh / 2, 0], scale: [ww * 1.05, hh, ww * (big ? 1.2 : 1.05)] });
        y += hh;
      });
      b.add(box(), DARK, { pos: [tx, y + 0.012, 0], scale: [0.04, 0.024, 0.045] });
      mastTop = y + 0.024;
      break;
    }
    case "tripod": { // 英艦: 三脚檣 + 司令塔
      b.add(box(), STRUCT, { pos: [tx, topY + 0.03, 0], scale: [0.1, 0.06, 0.14] });
      for (const [dx, dz] of [[-0.035, 0.035], [-0.035, -0.035], [0.04, 0]] as const) {
        b.add(cyl(5), DARK, { pos: [tx + dx * 0.5, topY + 0.09, dz * 0.6], rot: [dz * 0.6, 0, -dx * 1.4], scale: [0.006, 0.12, 0.006] });
      }
      b.add(box(), STRUCT, { pos: [tx, topY + 0.15, 0], scale: [0.045, 0.025, 0.06] });
      mastTop = topY + 0.165;
      break;
    }
    case "block": { // 箱型の艦橋
      const sz = hullType === "battleship" ? 1 : 0.8;
      b.add(box(), STRUCT, { pos: [tx, topY + 0.035 * sz, 0], scale: [0.1 * sz, 0.07 * sz, 0.13 * sz] });
      b.add(box(), STRUCT, { pos: [tx - 0.004, topY + 0.085 * sz, 0], scale: [0.065 * sz, 0.035 * sz, 0.085 * sz] });
      b.add(box(), DARK, { pos: [tx + 0.02 * sz, topY + 0.075 * sz, 0], scale: [0.02, 0.012, 0.09 * sz] });
      mastTop = topY + 0.103 * sz;
      break;
    }
    case "slim": {
      b.add(box(), STRUCT, { pos: [tx, topY + 0.025, 0], scale: [0.07, 0.05, 0.08] });
      b.add(box(), STRUCT, { pos: [tx, topY + 0.06, 0], scale: [0.04, 0.025, 0.06] });
      mastTop = topY + 0.07;
      break;
    }
  }
  // 檣(マスト)
  const mastH = big ? 0.07 : 0.06;
  b.add(cyl(4), DARK, { pos: [tx, mastTop + mastH / 2, 0], scale: [0.005, mastH, 0.005] });
  const poleTop = mastTop + mastH;

  // 煙突(艦橋の後ろ)
  const fr = hullType === "patrol" ? 0.028 : big ? 0.04 : 0.034;
  const fh = hullType === "patrol" ? 0.06 : big ? 0.1 : 0.08;
  const anchors: ShipAnchors = {
    funnel: { x: tx - L * 0.14, y: topY, h: fh, rx: fr * 1.25, rz: fr },
    bow: { x: L * 0.4, y: deckY + 0.012 },
    mast: { x: tx, y: mastTop + mastH * 0.55 },
  };
  for (let i = 0; i < st.funnels; i++) {
    const fx = tx - L * (0.14 + i * 0.12);
    b.add(cyl(8, 0.85, 1), hullColor, { pos: [fx, topY + fh / 2, 0], scale: [fr * 1.25, fh, fr] });
    b.add(cyl(8, 1, 1), FUNNEL, { pos: [fx, topY + fh + 0.006, 0], scale: [fr * 1.1, 0.014, fr * 0.9] });
  }

  // 砲塔
  const ts = (st.turret ?? 1) * (hullType === "patrol" ? 0.75 : hullType === "destroyer" ? 0.8 : 1);
  const slots = turretSlots(nTurrets);
  const barrels = st.barrels;
  slots.forEach((s, i) => {
    const high = i % 2 === 1 && !s.back; // 前部の 2 基目は背負い式で一段高く
    const y = topY + (high ? 0.045 * ts : 0);
    const x = s.x * L;
    if (high) b.add(box(), hullColor, { pos: [x, topY + 0.022 * ts, s.z], scale: [0.14 * ts, 0.045 * ts, 0.11 * ts] });
    b.add(cyl(8), hullColor, { pos: [x, y + 0.015 * ts, s.z], scale: [0.065 * ts, 0.03 * ts, 0.065 * ts] });
    b.add(box(), DARK, { pos: [x, y + 0.04 * ts, s.z], scale: [0.09 * ts, 0.03 * ts, 0.085 * ts] });
    const dir = s.back ? -1 : 1;
    for (let k = 0; k < barrels; k++) {
      const zz = s.z + (k - (barrels - 1) / 2) * 0.026 * ts * (barrels === 3 ? 1 : 1.3);
      b.add(cyl(5), 0x23272c, {
        pos: [x + dir * 0.075 * ts, y + 0.042 * ts, zz],
        rot: [0, 0, Math.PI / 2],
        scale: [0.0085 * ts, 0.11 * ts, 0.0085 * ts],
      });
    }
  });

  // 船尾の小さな構造(短艇・クレーン風)
  if (hullType !== "patrol") b.add(box(), STRUCT, { pos: [-L * 0.2, topY + 0.012, 0], scale: [0.05, 0.025, 0.05] });

  const body = b.build()!;

  // 旗
  const flagPole = new PartBuilder();
  flagPole.add(cyl(4), DARK, { pos: [tx, poleTop + 0.03, 0], scale: [0.003, 0.06, 0.003] });
  const pole = flagPole.build(false)!;
  const flag = buildFlag(owner, 0.06, phase);
  flag.object.position.set(tx, poleTop + 0.06, 0);

  // 航跡(半透明の白い楔形)
  const wakeShape = new THREE.Shape();
  wakeShape.moveTo(-L * 0.45, 0);
  wakeShape.lineTo(-L * 0.45 - 0.2, -W * 0.65);
  wakeShape.lineTo(-L * 0.45 - 0.17, W * 0.65);
  wakeShape.closePath();
  const wakeGeo = new THREE.ShapeGeometry(wakeShape);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false });
  const wake = new THREE.Mesh(wakeGeo, wakeMat);
  wake.position.y = 0.006;
  wake.renderOrder = 2;
  wake.raycast = () => {};

  // 船首の波: 船首から両舷へ広がる白い三角(速さで大きく・濃く)。船体より低く置いて、舷の外にはみ出した分が見える
  const bowGeo = new THREE.ShapeGeometry(
    new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-0.34, -W * 1.05), new THREE.Vector2(-0.34, W * 1.05)]), // 先端が原点(拡大しても船首の位置は動かない)
  );
  bowGeo.rotateX(-Math.PI / 2);
  const bowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  const bowWave = new THREE.Mesh(bowGeo, bowMat);
  bowWave.position.set(L / 2 + 0.06, 0.012, 0);
  bowWave.renderOrder = 2;
  bowWave.raycast = () => {};
  bowWave.visible = false;

  const bob = new THREE.Group(); // 揺れる部分(船体・旗)
  bob.scale.set(1, 1.35, 1); // 上から見て分かりやすいよう、背を少し高くする(デフォルメ)
  if (look.icon) bob.add(body);
  else bob.add(body, pole, flag.object);
  const root = new THREE.Group();
  if (look.icon) root.add(bob);
  else root.add(bob, wake, bowWave);
  root.rotation.y = Math.atan2(-heading.dz, heading.dx);

  // 動きによる傾き(目標と、時間をかけて追った現在の値)
  const goal: ShipDynamics = { lateral: 0, accel: 0, speed: 0 };
  const cur: ShipDynamics = { lateral: 0, accel: 0, speed: 0 };
  let lastT: number | null = null;
  const HEEL = (HEEL_MAX_DEG * Math.PI) / 180;
  const PITCH = (PITCH_MAX_DEG * Math.PI) / 180;

  return {
    object: root,
    anchors,
    body: bob,
    length: L,
    width: W,
    setDynamics(d: ShipDynamics) {
      goal.lateral = Math.max(-1, Math.min(1, d.lateral));
      goal.accel = Math.max(-1, Math.min(1, d.accel));
      goal.speed = d.speed;
    },
    update(t: number) {
      const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      const k = 1 - Math.exp(-dt / DYN_TAU);
      cur.lateral += (goal.lateral - cur.lateral) * k;
      cur.accel += (goal.accel - cur.accel) * k;
      cur.speed += (goal.speed - cur.speed) * k;
      const sp = Math.min(1.2, cur.speed / BOW_WAVE_SPEED);
      bob.position.y = Math.sin(t * 1.6 + phase) * 0.012;
      // ロール(船首の軸まわり): 旋回の外側へ傾ける。左回り(lateral > 0)は右舷が下がる向き
      bob.rotation.x = Math.sin(t * 1.15 + phase * 1.3) * 0.025 + cur.lateral * HEEL;
      // ピッチ(横軸まわり): 加速で船首が上がり、減速で下がる
      bob.rotation.z = Math.sin(t * 1.4 + phase * 0.7) * 0.02 + cur.accel * PITCH;
      flag.update(t);
      // 動いている間は、止まっているときの小さな航跡を薄くする(リボンが代わりに出る)
      wakeMat.opacity = (0.14 + Math.sin(t * 2 + phase) * 0.04) * (1 - Math.min(1, sp * 1.5));
      bowMat.opacity = Math.min(0.6, sp * 0.7);
      bowWave.visible = sp > 0.03;
      bowWave.scale.set(0.5 + sp * 0.7, 1, 0.5 + sp * 0.5);
    },
  };
}

