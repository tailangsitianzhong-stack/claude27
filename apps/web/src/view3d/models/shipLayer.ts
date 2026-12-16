/**
 * 艦の 3D の物を、艦の ID ごとに持ち続ける層(docs/m7-ship-motion-plan.md §3-2)。
 * 盤面が変わるたびに全部作り直すのではなく、差分だけ反映する:
 * - 新しい艦 → 作る / いなくなった艦 → 消す / 種類か持ち主が変わった(起きないはず)→ 作り直す
 * - 位置・HP・旗艦の印だけが変わった → その艦の物を直す
 * 向きは、覚えている向き(移動した艦の最後の進行方向)があればそれ、なければ headingFor(最寄りの敵の母港)。
 * 移動のアニメーション(P3)は、ここで持ち続ける物を動かす。
 */
import * as THREE from "three";
import { type Coord, type GameState, type Ship, getShipClass } from "@kantai/core";
import { tileToWorld, hash01 } from "../coords";
import { disposeGroup } from "../dispose";
import { headingFor } from "./heading";
import { buildHpBar } from "./hpBar";
import { type ShipModel, buildShip } from "./ship";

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
}

/** 旗艦の印の高さ(艦の足元からの持ち上げ) */
const RING_LIFT = 0.05;

export class ShipLayer {
  readonly group = new THREE.Group();
  private entries = new Map<string, ShipEntry>();
  /** 艦ごとに覚えている向き(rotation.y)。移動のアニメーションの終わりに設定する */
  private yaws = new Map<string, number>();

  /** state に合わせる。tops = マスの上面の高さ */
  sync(state: GameState, tops: Float32Array): void {
    const flags = new Set<string>();
    for (const p of state.players) {
      const c = p.commander;
      if (c && c.injuredTurns === 0 && c.shipId && state.ships[c.shipId]) flags.add(c.shipId);
    }
    for (const [id, e] of this.entries) {
      const s = state.ships[id];
      if (!s || s.classId !== e.classId || s.owner !== e.owner) this.remove(id);
    }
    for (const id of [...this.yaws.keys()]) if (!state.ships[id]) this.yaws.delete(id);
    for (const s of Object.values(state.ships)) {
      const e = this.entries.get(s.id) ?? this.add(state, s);
      this.place(state, tops, e, s);
      this.setHp(e, s.hp, getShipClass(s.classId)?.hp ?? s.hp);
      this.setFlag(e, flags.has(s.id));
    }
  }

  /** 全部消す(盤面を作り直すとき) */
  clear(): void {
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.yaws.clear();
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
    for (const e of this.entries.values()) {
      e.model.update(t);
      if (e.ring) e.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.04);
    }
  }

  dispose(): void {
    this.clear();
  }

  // ------------------------------------------------------------ 内部

  private add(state: GameState, s: Ship): ShipEntry {
    const phase = hash01(s.pos.x, s.pos.y, 43) * 6;
    const model = buildShip(s.classId, s.owner, headingFor(state, s.owner, s.pos), phase);
    model.object.userData.shipId = s.id;
    const e: ShipEntry = { id: s.id, classId: s.classId, owner: s.owner, model, pos: { ...s.pos }, hp: -1, bar: null, ring: null };
    this.entries.set(s.id, e);
    this.group.add(model.object);
    return e;
  }

  private remove(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    this.group.remove(e.model.object);
    disposeGroup(e.model.object);
    this.entries.delete(id);
  }

  /** マスの位置へ置き、向きを決める(覚えた向きがなければ最寄りの敵の母港へ) */
  private place(state: GameState, tops: Float32Array, e: ShipEntry, s: Ship): void {
    e.pos = { ...s.pos };
    const w = tileToWorld(s.pos, state.map);
    e.model.object.position.set(w.x, tops[s.pos.y * state.map.size + s.pos.x]!, w.z);
    const yaw = this.yaws.get(s.id);
    if (yaw !== undefined) e.model.object.rotation.y = yaw;
    else {
      const h = headingFor(state, s.owner, s.pos);
      e.model.object.rotation.y = Math.atan2(-h.dz, h.dx);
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
