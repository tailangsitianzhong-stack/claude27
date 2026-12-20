/**
 * 艦の 3D の物を、艦の ID ごとに持ち続ける層(docs/m7-ship-motion-plan.md §3-2)。
 * 盤面が変わるたびに全部作り直すのではなく、差分だけ反映する:
 * - 新しい艦 → 作る / いなくなった艦 → 消す / 種類か持ち主が変わった(起きないはず)→ 作り直す
 * - 位置・HP・旗艦の印だけが変わった → その艦の物を直す
 * 向きは、覚えている向き(移動した艦の最後の進行方向)があればそれ、なければ headingFor(最寄りの敵の母港)。
 * 移動のアニメーション(P3)は、ここで持ち続ける物を動かす(startMove)。動いている間は、sync で位置・向きを上書きしない。
 * 動いている艦が盤面から消えても(霧に入った・機雷で沈んだ)、動き終わるまでは残して、終わってから消す。
 */
import * as THREE from "three";
import { type Coord, type GameState, type Ship, effectiveStats, getShipClass, isVeteran, medalRank, shipKills } from "@kantai/core";
import { type BoardGeo, tileToWorld, hash01, worldToTile } from "../coords";
import { type Trajectory, sampleAt } from "../motion/trajectory";
import { WakeRibbon } from "./wake";
import { disposeGroup } from "../dispose";
import { headingFor } from "./heading";
import { buildHpBar } from "./hpBar";
import { applyMarker, bobMarker, buildShipMarker } from "./marker";
import { type ShipModel, buildShip } from "./ship";
import { type DecorState, buildDecor, decorKey } from "./decor";

/** 1 隻分 */
export interface ShipEntry {
  id: string;
  classId: string;
  owner: number;
  model: ShipModel;
  /** 表示上のマス(state の位置) */
  pos: Coord;
  hp: number;
  bar: THREE.Group | null;
  ring: THREE.Mesh | null;
  /** 頭上の ▼(持ち主の色) */
  marker: THREE.Sprite;
  /** 勲章の帯・改装の印・古参の旗(M15)と、いま付いている飾りの鍵 */
  decor: THREE.Group | null;
  decorKey: string;
}

/** 盤面の艦 → 飾りの状態 */
export function decorStateOf(state: GameState, s: Ship): DecorState {
  return { rank: medalRank(shipKills(s)), refit: s.refit !== undefined, veteran: isVeteran(s, state.round) };
}

/** 動いている艦 */
interface Motion {
  tr: Trajectory;
  /** 再生の速さの倍率(1 = そのまま) */
  speed: number;
  /** 動き出した時刻(最初の update で決める) */
  start: number | null;
  /** 直前の update の時刻(高さのなめらかな追従用) */
  last: number;
  /** 傾き・船首上げの基準(その艦の軌跡での最大の横加速度・加速度)と、艦尾の位置(艦の長さの半分に近い) */
  refLat: number;
  refAccel: number;
  refSpeed: number;
  /** 盤面から消えた艦: 動き終わったら消す */
  leaving: boolean;
  resolve: () => void;
}

/** マスの段差(浅瀬)を越えるときの高さの追従の速さ(1/秒) */
const HEIGHT_FOLLOW = 10;

/** 旗艦の印の高さ(艦の足元からの持ち上げ) */
const RING_LIFT = 0.05;

export class ShipLayer {
  readonly group = new THREE.Group();
  private entries = new Map<string, ShipEntry>();
  /** 艦ごとに覚えている向き(rotation.y)。移動のアニメーションの終わりに設定する */
  private yaws = new Map<string, number>();
  private motions = new Map<string, Motion>();
  /** 航跡のリボン(艦の ID ごと。艦が止まっても消えるまで残る) */
  private wakes = new Map<string, WakeRibbon>();
  /** 演出(沈没)が終わるまで、盤面から消えても表示に残す艦 */
  private held = new Set<string>();
  /** 演出の着弾まで、HP の棒を前の値で見せる(艦の ID → 見せる HP) */
  private hpShown = new Map<string, number>();
  /** 演出の合図まで、飾りを前の状態で見せる(艦の ID → 前の状態。HP の棒の hpShown と同じ考え方) */
  private decorShown = new Map<string, DecorState>();
  /** 沈み始めた艦(損傷の煙を出さない) */
  private sinking = new Set<string>();
  /** 画面を見ている人(その人の艦の ▼ を大きく出す)。null = 決まっていない */
  private viewer: number | null = null;
  private lastState: GameState | null = null;
  private geo: BoardGeo = { size: 0 };
  private tops: Float32Array = new Float32Array(0);

  /**
   * state に合わせる。tops = マスの上面の高さ。
   * keep の艦は、盤面から消えていても消さずに残す(これから動かす艦。動き終わったら消える)。
   * 戻り値: 新しく作った艦の ID
   */
  sync(state: GameState, tops: Float32Array, keep: ReadonlySet<string> = new Set()): Set<string> {
    this.lastState = state;
    this.geo = { size: state.map.size, ...(state.map.grid ? { grid: state.map.grid } : {}) };
    this.tops = tops;
    const added = new Set<string>();
    const flags = new Set<string>();
    for (const p of state.players) {
      const c = p.commander;
      if (c && c.injuredTurns === 0 && c.shipId && state.ships[c.shipId]) flags.add(c.shipId);
    }
    for (const [id, e] of this.entries) {
      const s = state.ships[id];
      const m = this.motions.get(id);
      if (!s && (m || keep.has(id) || this.held.has(id))) {
        if (m) m.leaving = true;
        continue;
      }
      if (!s || s.classId !== e.classId || s.owner !== e.owner) this.remove(id);
    }
    for (const id of [...this.yaws.keys()]) if (!state.ships[id] && !this.entries.has(id)) this.yaws.delete(id);
    for (const s of Object.values(state.ships)) {
      let e = this.entries.get(s.id);
      if (!e) {
        e = this.add(state, s);
        added.add(s.id);
      }
      const m = this.motions.get(s.id);
      if (m) m.leaving = false;
      this.place(state, tops, e, s);
      this.setHp(e, this.hpShown.get(s.id) ?? s.hp, getShipClass(s.classId)?.hp ?? s.hp);
      this.setFlag(e, flags.has(s.id));
      this.setDecor(e, this.decorShown.get(s.id) ?? decorStateOf(state, s));
      this.markerFor(state, e, s);
    }
    return added;
  }

  /** 画面を見ている人を決める(▼ の大きさと、行動済みの暗転が変わる) */
  setViewer(pid: number | null): void {
    if (pid === this.viewer) return;
    this.viewer = pid;
    const st = this.lastState;
    if (!st) return;
    for (const e of this.entries.values()) {
      const s = st.ships[e.id];
      if (s) this.markerFor(st, e, s);
    }
  }

  private markerFor(state: GameState, e: ShipEntry, s: Ship): void {
    const own = s.owner === this.viewer;
    const left = own ? (effectiveStats(state, s).mov - s.moveUsed) : 0;
    applyMarker(e.marker, { own, spent: own && s.acted && left <= 0 });
  }

  /**
   * 艦を軌跡に沿って動かす。終わったら(または finishAll・clear で打ち切られたら)解決する。
   * 同じ艦がまだ動いていたら、前の動きは終点まで飛ばして終える。
   * leaving = 盤面からもう消えている艦(動き終わったら消す)
   */
  startMove(id: string, tr: Trajectory, speed = 1, leaving = false): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve();
    this.finish(id);
    if (tr.duration <= 0 || speed <= 0) {
      this.yaws.set(id, sampleAt(tr, tr.duration).yaw);
      if (leaving) this.remove(id);
      else this.rest(e);
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let refLat = 0, refAccel = 0, refSpeed = 0;
      for (const q of tr.poses) {
        refLat = Math.max(refLat, Math.abs(q.speed * q.turnRate));
        refAccel = Math.max(refAccel, Math.abs(q.accel));
        refSpeed = Math.max(refSpeed, q.speed);
      }
      this.motions.set(id, { tr, speed, start: null, last: 0, leaving, refLat: Math.max(refLat, 1e-6), refAccel: Math.max(refAccel, 1e-6), refSpeed: Math.max(refSpeed, 1e-6), resolve });
      this.pose(e, sampleAt(tr, 0), null);
    });
  }

  /** 動いている最中か */
  isMoving(id: string): boolean {
    return this.motions.has(id);
  }
  /** 動いている艦の ID */
  movingIds(): string[] {
    return [...this.motions.keys()];
  }
  /** 動いている艦の、いまの位置(ワールド座標) */
  movingPosition(id: string): { x: number; z: number } | null {
    if (!this.motions.has(id)) return null;
    const p = this.entries.get(id)!.model.object.position;
    return { x: p.x, z: p.z };
  }

  // ------------------------------------------------------------ 演出(docs/m9-effects.md)との窓口

  /** 盤面から消えても、release まで表示に残す(沈没の演出) */
  hold(ids: Iterable<string>): void {
    for (const id of ids) this.held.add(id);
  }
  /** 演出が終わった艦: 盤面にもういなければ消す */
  release(id: string): void {
    this.held.delete(id);
    this.sinking.delete(id);
    if (!this.lastState?.ships[id] && !this.motions.has(id)) this.remove(id);
  }
  /** 着弾まで HP の棒を前の値で見せる(null で盤面の値に戻す) */
  showHp(id: string, hp: number | null): void {
    if (hp === null) this.hpShown.delete(id);
    else this.hpShown.set(id, hp);
    const e = this.entries.get(id);
    const s = this.lastState?.ships[id];
    if (!e) return;
    const max = getShipClass(e.classId)?.hp ?? hp ?? 0;
    this.setHp(e, hp ?? s?.hp ?? e.hp, max);
  }
  /** 勲章・改装の演出が始まるまで、飾りを前の状態で見せる(null で盤面の状態に戻す) */
  showDecor(id: string, d: DecorState | null): void {
    if (d === null) this.decorShown.delete(id);
    else this.decorShown.set(id, d);
    const e = this.entries.get(id);
    const s = this.lastState?.ships[id];
    if (!e || !this.lastState) return;
    this.setDecor(e, d ?? (s ? decorStateOf(this.lastState, s) : { rank: 0, refit: false, veteran: false }));
  }
  /** 沈み始め: ▼・HP の棒・旗艦の輪を消す */
  hideMarks(id: string): void {
    this.sinking.add(id);
    const e = this.entries.get(id);
    if (!e) return;
    e.marker.visible = false;
    if (e.bar) e.bar.visible = false;
    if (e.ring) e.ring.visible = false;
  }

  /** 動いている艦を、すべて終点へ飛ばして終える(視点の切り替えなど) */
  finishAll(): void {
    for (const id of [...this.motions.keys()]) this.finish(id);
  }

  /** 全部消す(盤面を作り直すとき) */
  clear(): void {
    this.finishAll();
    for (const id of [...this.wakes.keys()]) this.dropWake(id);
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.yaws.clear();
    this.held.clear();
    this.hpShown.clear();
    this.decorShown.clear();
    this.sinking.clear();
  }

  /** 損傷した艦(表示上の HP が最大の ratio 以下。沈んでいる最中は除く)。損傷の煙用 */
  damaged(ratio: number): { id: string; x: number; y: number; z: number; ratio: number }[] {
    const out: { id: string; x: number; y: number; z: number; ratio: number }[] = [];
    for (const e of this.entries.values()) {
      if (this.sinking.has(e.id) || e.hp <= 0) continue;
      const max = getShipClass(e.classId)?.hp ?? 0;
      if (max <= 0 || e.hp / max > ratio) continue;
      const p = e.model.object.position;
      out.push({ id: e.id, x: p.x, y: p.y, z: p.z, ratio: e.hp / max });
    }
    return out;
  }

  get(id: string): ShipEntry | undefined {
    return this.entries.get(id);
  }
  /** 表示している艦の ID */
  ids(): string[] {
    return [...this.entries.keys()];
  }

  /** 向きを覚える(以後の sync でもこの向きのまま) */
  setYaw(id: string, yaw: number): void {
    this.yaws.set(id, yaw);
    const e = this.entries.get(id);
    if (e) e.model.object.rotation.y = yaw;
  }
  yawOf(id: string): number | undefined {
    return this.entries.get(id)?.model.object.rotation.y;
  }

  update(t: number): void {
    for (const [id, m] of [...this.motions]) {
      const e = this.entries.get(id)!;
      if (m.start === null) {
        m.start = t;
        m.last = t;
      }
      const elapsed = (t - m.start) * m.speed;
      if (elapsed >= m.tr.duration) this.finish(id);
      else {
        const q = sampleAt(m.tr, elapsed);
        this.pose(e, q, t - m.last);
        m.last = t;
        // 傾き・船首上げ・船首の波の目標。再生を速めたときは、見かけの速さ・加速に合わせる
        e.model.setDynamics({ lateral: (q.speed * q.turnRate) / m.refLat, accel: q.accel / m.refAccel, speed: q.speed * m.speed });
        this.trail(e, q.yaw, q.speed / m.refSpeed, t);
      }
    }
    for (const [id, w] of [...this.wakes]) {
      if (w.update(t) && !this.motions.has(id)) this.dropWake(id);
    }
    for (const e of this.entries.values()) {
      e.model.update(t);
      bobMarker(e.marker, t);
      if (e.ring) e.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.04);
    }
  }

  dispose(): void {
    this.clear();
  }

  // ------------------------------------------------------------ 内部

  /** 艦尾に航跡の点を足す(リボンは艦を動かし始めたときに作る) */
  private trail(e: ShipEntry, yaw: number, k: number, t: number): void {
    let w = this.wakes.get(e.id);
    if (!w) {
      w = new WakeRibbon(e.model.width * 0.5);
      this.wakes.set(e.id, w);
      this.group.add(w.mesh);
    }
    const o = e.model.object.position;
    const back = e.model.length * 0.45;
    w.add(o.x - Math.cos(yaw) * back, o.z + Math.sin(yaw) * back, yaw, Math.min(1, k), t, o.y + 0.012);
  }

  private dropWake(id: string): void {
    const w = this.wakes.get(id);
    if (!w) return;
    this.group.remove(w.mesh);
    w.dispose();
    this.wakes.delete(id);
  }

  /** 姿勢を当てる。dt = 前のフレームからの秒(null なら高さもそのまま合わせる) */
  private pose(e: ShipEntry, p: { x: number; z: number; yaw: number }, dt: number | null): void {
    const o = e.model.object;
    const goal = this.topAt(p.x, p.z) ?? o.position.y;
    const y = dt === null ? goal : o.position.y + (goal - o.position.y) * Math.min(1, dt * HEIGHT_FOLLOW);
    o.position.set(p.x, y, p.z);
    o.rotation.y = p.yaw;
  }

  private topAt(x: number, z: number): number | null {
    const t = worldToTile(x, z, this.geo);
    return t ? (this.tops[t.y * this.geo.size + t.x] ?? null) : null;
  }

  /** 動きを終える: 最後の向きを覚え、マスの中心に置く(盤面から消えた艦は消す) */
  private finish(id: string): void {
    const m = this.motions.get(id);
    if (!m) return;
    this.motions.delete(id);
    const e = this.entries.get(id);
    if (e) {
      e.model.setDynamics({ lateral: 0, accel: 0, speed: 0 });
      this.yaws.set(id, sampleAt(m.tr, m.tr.duration).yaw);
      if (m.leaving && !this.held.has(id)) {
        this.remove(id);
        this.yaws.delete(id);
      } else this.rest(e);
    }
    m.resolve();
  }

  /** 止まっている艦を、表示上のマスの中心に、覚えた向きで置く */
  private rest(e: ShipEntry): void {
    const w = tileToWorld(e.pos, this.geo);
    e.model.object.position.set(w.x, this.tops[e.pos.y * this.geo.size + e.pos.x] ?? 0, w.z);
    const yaw = this.yaws.get(e.id);
    if (yaw !== undefined) e.model.object.rotation.y = yaw;
  }

  private add(state: GameState, s: Ship): ShipEntry {
    const phase = hash01(s.pos.x, s.pos.y, 43) * 6;
    const model = buildShip(s.classId, s.owner, headingFor(state, s.owner, s.pos), phase);
    model.object.userData.shipId = s.id;
    const e: ShipEntry = { id: s.id, classId: s.classId, owner: s.owner, model, pos: { ...s.pos }, hp: -1, bar: null, ring: null, marker: buildShipMarker(s.owner, phase), decor: null, decorKey: "" };
    model.object.add(e.marker);
    this.entries.set(s.id, e);
    this.group.add(model.object);
    return e;
  }

  private remove(id: string): void {
    const m = this.motions.get(id);
    if (m) {
      this.motions.delete(id);
      m.resolve();
    }
    this.dropWake(id);
    const e = this.entries.get(id);
    if (!e) return;
    this.group.remove(e.model.object);
    disposeGroup(e.model.object);
    this.entries.delete(id);
  }

  /** マスの位置へ置き、向きを決める(覚えた向きがなければ最寄りの敵の母港へ) */
  private place(state: GameState, tops: Float32Array, e: ShipEntry, s: Ship): void {
    e.pos = { ...s.pos };
    if (this.motions.has(s.id)) return; // 動いている間は動きに任せる
    const w = tileToWorld(s.pos, state.map);
    e.model.object.position.set(w.x, tops[s.pos.y * state.map.size + s.pos.x]!, w.z);
    const yaw = this.yaws.get(s.id);
    if (yaw !== undefined) e.model.object.rotation.y = yaw;
    else {
      const h = headingFor(state, s.owner, s.pos);
      e.model.object.rotation.y = Math.atan2(-h.dz, h.dx);
    }
  }

  /** 飾り(勲章の帯・改装の印・古参の旗)。状態が変わったときだけ作り直す。艦の本体(揺れる部分)の子 */
  private setDecor(e: ShipEntry, d: DecorState): void {
    const key = decorKey(d);
    if (key === e.decorKey) return;
    e.decorKey = key;
    if (e.decor) {
      e.model.body.remove(e.decor);
      e.decor.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); // 材質は全艦共通なので解放しない
      e.decor = null;
    }
    const g = buildDecor(e.model.anchors, d);
    if (g) {
      e.decor = g;
      e.model.body.add(g);
    }
  }

  /** 頭上の HP の棒(減っているときだけ)。HP が変わったときだけ作り直す */
  private setHp(e: ShipEntry, hp: number, max: number): void {
    if (e.hp === hp) return;
    e.hp = hp;
    if (e.bar) {
      e.model.object.remove(e.bar);
      disposeGroup(e.bar);
    }
    e.bar = buildHpBar(hp, max, 0.6);
    if (e.bar) e.model.object.add(e.bar);
  }

  /** 旗艦の印: 金の輪。艦の子にして、艦と一緒に動かす(向きによらず同じ形) */
  private setFlag(e: ShipEntry, on: boolean): void {
    if (on === !!e.ring) return;
    if (e.ring) {
      e.model.object.remove(e.ring);
      disposeGroup(e.ring);
      e.ring = null;
      return;
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 6, 28), new THREE.MeshBasicMaterial({ color: 0xffd54a }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = RING_LIFT;
    ring.raycast = () => {};
    e.ring = ring;
    e.model.object.add(ring);
  }
}
