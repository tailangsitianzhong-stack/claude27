import * as THREE from "three";
import { type Coord, type GameEvent, type GameState, RULES, getShipClass, neighborsOf } from "@kantai/core";
import { EffectsLayer } from "./effects/EffectsLayer";
import type { SfxName } from "./effects/sfx";
import { EMPTY_PLAN, type EffectPlan, type ShipNote, planEffects, shipNoteOf } from "./effects/plan";
import { persistentItems } from "./effects/cardFx";
import { WeatherAmbient, type Weather, weatherOf } from "./effects/weather";
import { CameraRig } from "./cameraRig";
import { type BoardGeo, boardBounds, boundsCenter, boundsSpan, tileToWorld, indexToTile, worldToTile } from "./coords";
import { hullClear } from "./motion/clearance";
import { detourTiles } from "./motion/detour";
import { motionFor } from "./motion/params";
import { planTrajectory, yawOf } from "./motion/trajectory";
import { Highlights } from "./highlights";
import { buildStatics, type Entities, type GhostShip } from "./models/entities";
import { ShipLayer } from "./models/shipLayer";
import { disposeGroup } from "./dispose";
import type { HighlightLayerName } from "./palette";
import { buildTiles } from "./terrain";

type TileCallback = (tile: Coord | null) => void;

/** 動かす艦(ShipMoved の中身) */
export interface ShipMove {
  shipId: string;
  from: Coord;
  path: readonly Coord[];
}
export interface MoveOptions {
  /** 再生の速さの倍率(待ち行列が溜まったときに上げる) */
  speed?: number;
  /** カメラを艦に付いていかせる(CPU・相手の手) */
  follow?: boolean;
  /** 戦闘の演出(docs/m9-effects.md)。行動の出来事(見えている分)と、行動の前の盤面 */
  effects?: { events: readonly GameEvent[]; before: GameState };
}

/** 演出の長さの基準になる「艦の動き」の倍率(「ふつう」= 0.6 のとき、演出は基準の長さ) */
const EFFECT_BASE_MOTION = 0.6;
/** ドラッグ(カメラ移動)とクリックを区別するしきい値(ピクセル) */
const CLICK_SLOP = 5;
/** 指のタップは、マウスより動きやすいので許容を広げる */
const TOUCH_SLOP = 10;

/**
 * 3D の盤面表示。ルール(core)の GameState を受け取って描き、マスのホバー・クリックを通知する。
 * ゲームの状態は持たない(表示専用)。
 */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private size = 20;
  private geo: BoardGeo = { size: 20 };
  private ocean!: THREE.Mesh;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  /** 場の天候の空気(光・遠景のかすみ)。「動きなし」では晴れのまま */
  readonly weather = new WeatherAmbient();
  /** 天候の空気を変えるまでの残り(発動の演出が終わってから) */
  private weatherNext: { w: Weather | null; wait: number } | null = null;
  private fogSpan = 40;
  private tiles: THREE.InstancedMesh | null = null;
  private tops: Float32Array = new Float32Array(0);
  /** 艦以外の盤面の物(島・鉱山・宝箱・母港・影)。盤面が変わるたびに作り直す */
  private entities: Entities | null = null;
  /** 艦(ID ごとに持ち続ける。docs/m7-ship-motion-plan.md §3-2) */
  readonly ships = new ShipLayer();
  private highlights: Highlights | null = null;
  private hoverCb: TileCallback = () => {};
  private clickCb: TileCallback = () => {};
  private hovered: Coord | null = null;
  private clock = new THREE.Clock();
  private disposed = false;
  /** 霧の中の影(updateEntities で受け取ったもの。setState で作り直すときにも使う) */
  private ghosts: readonly GhostShip[] = [];
  private cleanups: (() => void)[] = [];
  /** いま描いている盤面(動き終わった後に影を出し直す用) */
  private shown: GameState | null = null;
  /** 最後に計画した動き(検証用) */
  lastPlan: { shipId: string; mode: string; turnRadius: number; duration: number } | null = null;
  /** カメラが付いていく艦 */
  private following: string | null = null;
  /** 戦闘の演出 */
  readonly effects: EffectsLayer;
  /** 最後に作った演出の予定(検証用) */
  lastEffects: EffectPlan = EMPTY_PLAN;
  /** 移動のアニメーションの速さの倍率。0 = 動かさない(瞬間移動) */
  motionScale = 1;
  private dragging: { x: number; y: number; moved: boolean; button: number; touch: boolean } | null = null;
  /** 画面に触れている指(タッチ操作: 1 本 = タップで選択・ドラッグで移動、2 本 = ピンチで拡大縮小・平行移動) */
  private touches = new Map<number, { x: number; y: number }>();
  /** 2 本指の操作をしたら、指を離してもタップとは見なさない */
  private multiTouch = false;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x0a2038);
    this.scene.fog = new THREE.Fog(0x0a2038, 45, 95);
    this.addLights();
    this.addOcean();
    this.scene.add(this.ships.group);
    this.effects = new EffectsLayer({
      tileWorld: (t) => {
        const w = tileToWorld(t, this.geo);
        return new THREE.Vector3(w.x, this.tops[t.y * this.size + t.x] ?? 0, w.z);
      },
      shipObject: (id) => this.ships.get(id)?.model.object ?? null,
      damagedUnits: (ratio) => this.damagedUnits(ratio),
      fallenHqs: () => this.fallenHqs(),
      hqObject: (owner) => this.entities?.hqObject?.(owner) ?? null,
      ruinHq: (owner) => {
        this.hqIntact.delete(owner);
        this.entities?.ruinHq?.(owner);
      },
      cameraTo: (t, d) => this.cameraTo(t, d),
      announceHqFall: (owner) => this.onHqFall?.(owner),
      announceCard: (player, defId) => this.onCardCast?.(player, defId),
      showShipDecor: (id) => this.ships.showDecor(id, null),
      announceShip: (note) => this.onShipNote?.(note),
      sfx: (name, power) => this.sfx?.(name, power),
      flash: (power) => this.weather.flash(power),
      shipLength: (id) => this.ships.get(id)?.model.length ?? 0.8,
      showShipHp: (id, hp) => this.ships.showHp(id, hp),
      showHqHp: (owner, hp) => this.showHqHp(owner, hp),
      hideShipMarks: (id) => this.ships.hideMarks(id),
      releaseShip: (id) => this.ships.release(id),
    });
    this.scene.add(this.effects.group);

    const { clientWidth: w, clientHeight: h } = container;
    this.rig = new CameraRig(this.size, w / Math.max(1, h));
    this.resize();
    this.bindInput();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------ 公開 API

  /** 盤面を作り直して描く。ghosts = 霧の中の影 */
  setState(state: GameState, ghosts: readonly GhostShip[] = []): void {
    this.ghosts = ghosts;
    this.shown = state;
    this.following = null;
    this.hqIntact.clear();
    this.size = state.map.size;
    this.geo = { size: state.map.size, ...(state.map.grid ? { grid: state.map.grid } : {}) };
    const bounds = boardBounds(this.geo);
    this.rig.setBoard(bounds, this.geo.grid === "hex" ? Math.PI / 3 : Math.PI / 2);
    const c = boundsCenter(bounds);
    this.ocean.position.set(c.x, -0.46, c.z);
    this.updateFog();
    for (const obj of [this.tiles, this.entities?.group, this.highlights?.group]) {
      if (obj) {
        this.scene.remove(obj);
        disposeGroup(obj);
      }
    }
    this.highlights?.dispose();
    const { mesh, tops } = buildTiles(state.map);
    this.tiles = mesh;
    this.tops = tops;
    this.scene.add(mesh);
    this.entities = buildStatics(state, tops, this.ghosts, this.hqAlert, this.hqHpShown, this.hqIntact);
    this.scene.add(this.entities.group);
    // 盤面ごと作り直すので、艦も作り直す(向きの記憶も消える)。演出も打ち切る
    this.effects.finishAll();
    this.ships.clear();
    this.ships.sync(state, tops);
    this.syncPersistent(0, true);
    this.highlights = new Highlights(this.geo, tops);
    this.scene.add(this.highlights.group);
    this.setHover(null);
  }

  /**
   * 地形はそのままで、艦・鉱山・宝箱だけ直す(毎ターンの更新用。タイル全体を作り直すより軽い)。ghosts = 霧の中の影。
   * moves の艦は、元の位置から旋回の軌跡で動かす(docs/m7-ship-motion-plan.md §3-3)。全部動き終わったら解決する。
   */
  updateEntities(state: GameState, ghosts: readonly GhostShip[] = [], moves: readonly ShipMove[] = [], opts: MoveOptions = {}): Promise<void> {
    if (!this.tiles) {
      this.setState(state, ghosts);
      return Promise.resolve();
    }
    this.ghosts = ghosts;
    this.shown = state;
    // 動き出す前の向き(sync は止まっている艦の向きを直すので、先に取る)。表示していなかった艦は undefined
    const before = new Map(moves.map((m) => [m.shipId, this.ships.isMoving(m.shipId) ? undefined : this.ships.yawOf(m.shipId)]));
    // 演出: 沈む艦は沈み終わるまで残し、撃たれた艦の HP の棒は着弾まで前の値で見せる
    const plan = opts.effects ? planEffects(opts.effects.events, opts.effects.before, state, (this.motionScale / EFFECT_BASE_MOTION) * (opts.speed ?? 1)) : EMPTY_PLAN;
    this.lastEffects = plan;
    // 脱落した母港は、陥落の演出が終わるまで元の姿で見せる。演出なしなら、帯だけすぐ出す
    const fallen = plan.cues.flatMap((c) => (c.kind === "hqFall" ? [c.owner] : []));
    for (const o of fallen) this.hqIntact.add(o);
    if (plan.cues.length === 0) for (const e of opts.effects?.events ?? []) if (e.type === "PlayerEliminated") this.onHqFall?.(e.player);
    // 演出なし(「動きなし」)でも、カードを出した帯だけはすぐ出す
    if (plan.cues.length === 0) for (const e of opts.effects?.events ?? []) if (e.type === "CardPlayed") this.onCardCast?.(e.player, e.defId);
    // 勲章・改装: 演出のない(見えていない艦・動きなし)ものは、帯だけすぐ出す
    const noted = new Set(plan.cues.flatMap((c) => (c.kind === "medal" || c.kind === "refit" ? [c.shipId] : [])));
    for (const e of opts.effects?.events ?? []) {
      const n = shipNoteOf(e);
      if (n && !noted.has(n.shipId)) this.onShipNote?.(n);
    }
    for (const [id, d] of plan.decorBefore) this.ships.showDecor(id, d);
    this.ships.hold(plan.held);
    for (const [id, hp] of plan.hpBefore) this.ships.showHp(id, hp);
    for (const [owner, hp] of plan.hqHpBefore) this.hqHpShown.set(owner, hp);
    this.ships.sync(state, this.tops, new Set(moves.map((m) => m.shipId)));
    const done = moves.map((m) => this.startMove(state, m, before.get(m.shipId), opts));
    this.rebuildStatics();
    this.syncPersistent(plan.persistAfter);
    if (plan.cues.length > 0) {
      const moved = Promise.all(done);
      const start = () => {
        this.attackCamera(plan);
        return this.effects.play(plan);
      };
      const fx = (plan.afterMoves ? moved.then(start) : start()).then(() => {
        for (const id of plan.decorBefore.keys()) this.ships.showDecor(id, null);
        for (const id of plan.hpBefore.keys()) this.ships.showHp(id, null);
        for (const owner of plan.hqHpBefore.keys()) this.clearHqHp(owner);
        for (const o of fallen) {
          this.hqIntact.delete(o);
          this.entities?.ruinHq?.(o);
        }
      });
      done.push(fx);
    }
    if (done.length === 0) return Promise.resolve();
    return Promise.all(done).then(() => undefined);
  }

  /** 損傷した艦と母港(HP が最大の ratio 以下)。損傷の煙用。演出で遅らせている表示上の HP に合わせる */
  private damagedUnits(ratio: number): { key: string; x: number; y: number; z: number; ratio: number; lift: number }[] {
    if (this.motionScale <= 0) return []; // 「動きなし」は演出なし
    const out = this.ships.damaged(ratio).map((d) => ({ key: d.id, x: d.x, y: d.y, z: d.z, ratio: d.ratio, lift: 0.3 }));
    for (const p of this.shown?.players ?? []) {
      if (!p.alive) continue;
      const hp = this.hqHpShown.get(p.id) ?? p.hq.hp;
      const r = hp / RULES.hq.hp;
      if (hp <= 0 || r > ratio) continue;
      const w = tileToWorld(p.hq.pos, this.geo);
      out.push({ key: `hq${p.id}`, x: w.x, y: this.tops[p.hq.pos.y * this.size + p.hq.pos.x] ?? 0, z: w.z, ratio: r, lift: 0.45 });
    }
    return out;
  }

  /** 母港の HP の棒を、盤面より遅らせて見せる(着弾の演出) */
  private showHqHp(owner: number, hp: number): void {
    this.hqHpShown.set(owner, hp);
    this.entities?.setHqHp?.(owner, hp);
  }
  private clearHqHp(owner: number): void {
    this.hqHpShown.delete(owner);
    const hp = this.shown?.players[owner]?.hq.hp;
    if (hp !== undefined) this.entities?.setHqHp?.(owner, hp);
  }
  private hqHpShown = new Map<number, number>();
  /** 脱落したが、陥落の演出が終わるまで元の姿で見せる母港(持ち主) */
  private hqIntact = new Set<number>();
  /** 母港が陥落した(演出の始まり。「動きなし」では状態の更新の直後)。画面の帯を出す用 */
  onHqFall?: (owner: number) => void;
  /** 効果音(設定でオンのときだけ鳴らす側が決める) */
  sfx?: (name: SfxName, power?: number) => void;
  /** カードを出した(帯を出す用。「動きなし」では状態の更新の直後) */
  onCardCast?: (player: number, defId: string) => void;
  /** 勲章・改装の帯(M15。演出が無くても、見えているものは出す) */
  onShipNote?: (note: ShipNote) => void;

  /** 持続の演出(場の天候・艦についた効果)を、いま見せている盤面に合わせる。「動きなし」では出さない */
  private persistOn = true;
  private syncPersistent(delay: number, instant = false): void {
    this.persistOn = this.motionScale > 0;
    if (!this.persistOn) this.effects.cards.clear();
    else if (this.shown) this.effects.cards.sync(persistentItems(this.shown), delay);
    const w = this.persistOn ? weatherOf(this.shown) : null;
    if (instant || !this.persistOn) {
      this.weatherNext = null;
      this.weather.set(w, true);
    } else if (w !== (this.weatherNext ? this.weatherNext.w : this.weather.target)) this.weatherNext = { w, wait: delay };
  }
  /** いま出している持続の演出の key(確認用) */
  persistentKeys(): string[] {
    return this.effects.cards.activeKeys();
  }

  /** 陥落した母港(廃墟になって煙を出し続ける)。「動きなし」では出さない */
  private fallenHqs(): { key: string; x: number; y: number; z: number }[] {
    if (this.motionScale <= 0) return [];
    const out: { key: string; x: number; y: number; z: number }[] = [];
    for (const p of this.shown?.players ?? []) {
      if (p.alive || this.hqIntact.has(p.id)) continue;
      const w = tileToWorld(p.hq.pos, this.geo);
      out.push({ key: `hq${p.id}`, x: w.x, y: this.tops[p.hq.pos.y * this.size + p.hq.pos.x] ?? 0, z: w.z });
    }
    return out;
  }

  /** 陥落のカメラ: 母港へ寄って近づく。戻す関数を返す(距離だけ戻す) */
  private cameraTo(t: Coord, distance: number): () => void {
    if (this.motionScale <= 0) return () => {};
    const w = tileToWorld(t, this.geo);
    const prev = this.rig.zoomGoal;
    this.following = null;
    this.rig.panTo(w.x, w.z);
    if (prev > distance) this.rig.zoomTo(distance);
    return () => this.rig.zoomTo(prev);
  }

  /**
   * 攻撃のカメラ: 撃つ側と撃たれる側の中間へ、画面からはみ出しそうなときだけ寄せる(いつも動かすと酔う・操作を奪う)。
   * 移動を追っている最中・動きなしのときは動かさない。
   */
  private attackCamera(plan: EffectPlan): void {
    if (this.following || this.motionScale <= 0) return;
    const shot = plan.cues.find((c) => c.kind === "shot");
    const hit = plan.cues.find((c) => c.kind === "impact");
    const a = shot?.kind === "shot" ? shot.fromTile : null;
    const b = shot?.kind === "shot" ? shot.toTile : hit?.kind === "impact" ? hit.tile : null;
    if (!b) return;
    const pts = [a, b].filter((c): c is Coord => !!c).map((c) => {
      const w = tileToWorld(c, this.geo);
      return new THREE.Vector3(w.x, this.tops[c.y * this.size + c.x] ?? 0, w.z);
    });
    // 両方が画面の中ほど(NDC の ±0.7)に見えているなら、動かさない
    const inside = pts.every((p) => {
      const q = p.clone().project(this.rig.camera);
      return Math.abs(q.x) < 0.7 && Math.abs(q.y) < 0.7 && q.z < 1;
    });
    if (inside) return;
    const mid = pts.reduce((m, p) => m.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    this.rig.panTo(mid.x, mid.z);
  }

  /** 母港が撃たれた: 柱を数秒点滅させる(次の盤面の更新から) */
  alertHq(owner: number, seconds = 5): void {
    this.hqAlert.set(owner, this.clock.elapsedTime + seconds);
  }
  private hqAlert = new Map<number, number>();

  /** 画面を見ている人(その人の艦の ▼ を大きく・動ける艦だけ揺らす) */
  setViewer(pid: number | null): void {
    this.ships.setViewer(pid);
  }

  /** 動いている艦を、すべて終点へ飛ばして終える(霧の視点の切り替えの前など) */
  finishMoves(): void {
    this.ships.finishAll();
    this.effects.finishAll();
  }

  /** その艦が動いている最中か(動いている艦は選べない・狙えない) */
  isMoving(shipId: string): boolean {
    return this.ships.isMoving(shipId);
  }

  /** 艦以外の物を作り直す。動いている艦の影は、動き終わるまで出さない */
  private rebuildStatics(): void {
    if (!this.shown) return;
    if (this.entities) {
      this.scene.remove(this.entities.group);
      disposeGroup(this.entities.group);
    }
    const moving = new Set(this.ships.movingIds());
    this.entities = buildStatics(this.shown, this.tops, this.ghosts.filter((g) => !g.id || !moving.has(g.id)), this.hqAlert, this.hqHpShown, this.hqIntact);
    this.scene.add(this.entities.group);
  }

  private startMove(state: GameState, m: ShipMove, startYaw: number | undefined, opts: MoveOptions): Promise<void> {
    const e = this.ships.get(m.shipId);
    const def = e && getShipClass(e.classId);
    if (!e || !def || m.path.length === 0) return Promise.resolve();
    // 止まっている他の艦のマスを通り抜けて見えないよう、通り道にいれば避ける道へ(ルール上の経路は変えない)
    const n = state.map.size;
    const others = new Set(Object.values(state.ships).filter((s) => s.id !== m.shipId).map((s) => s.pos.y * n + s.pos.x));
    const blocked = new Set<number>();
    for (const o of [...Object.values(state.mines), ...Object.values(state.chests)]) blocked.add(o.pos.y * n + o.pos.x);
    const tiles = detourTiles({
      tiles: [m.from, ...m.path],
      occupied: others,
      passable: (c) => {
        if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return false;
        const t = state.map.terrain[c.y * n + c.x];
        return (t === "sea" || t === "shoal") && !blocked.has(c.y * n + c.x);
      },
      neighbors: (c) => neighborsOf(state.map, c, 0),
      key: (c) => c.y * n + c.x,
    });
    const pts = tiles.map((t) => tileToWorld(t, this.geo));
    // 霧から出てきた艦は、最初の区間の向きで現れる
    const yaw0 = startYaw ?? yawOf(pts[1]!.x - pts[0]!.x, pts[1]!.z - pts[0]!.z);
    const onPath = new Set(tiles.map((t) => t.y * n + t.x));
    // 鉱山・宝箱のマスは入れない(経路には入らない)が、旋回で船体がかすめると重なって見えるので、足跡も避ける(ほかの艦は避けない: 港の前に並んでいて、避けると大回りできない)
    const solid = new Set<number>();
    for (const o of [...Object.values(state.mines), ...Object.values(state.chests)]) solid.add(o.pos.y * n + o.pos.x);
    const pointClear = (x: number, z: number): boolean => {
      const t = worldToTile(x, z, this.geo);
      if (!t) return false;
      const i = t.y * n + t.x;
      if (onPath.has(i)) return true;
      const terrain = state.map.terrain[i];
      return (terrain === "sea" || terrain === "shoal") && !solid.has(i);
    };
    // 船体の足跡で見る(中心だけだと、島のへりで船体が島に重なる)
    const isClear = hullClear({ pointClear, length: e.model.length, width: e.model.width, start: pts[0]!, end: pts[pts.length - 1]!, startYaw: yaw0, tileKey: (x, z) => { const t = worldToTile(x, z, this.geo); return t ? `${t.x},${t.y}` : "out"; } });
    const tr = planTrajectory(pts, yaw0, motionFor(def), isClear);
    this.lastPlan = { shipId: m.shipId, mode: tr.mode, turnRadius: tr.turnRadius, duration: tr.duration };
    if (opts.follow && this.motionScale > 0) this.following = m.shipId;
    const hadGhost = this.ghosts.some((g) => g.id === m.shipId);
    return this.ships.startMove(m.shipId, tr, this.motionScale * (opts.speed ?? 1), !state.ships[m.shipId]).then(() => {
      if (this.following === m.shipId) this.following = null;
      if (hadGhost && !this.disposed) this.rebuildStatics();
    });
  }

  /** 霧で見えないマス(暗く覆う)。空配列で消す。clearHighlights では消えない */
  setFog(tiles: readonly Coord[]): void {
    this.highlights?.set("fog", tiles);
  }

  /** ハイライト層のマスを置き換える。空配列で消す */
  /** その層で光らせているマスの数(確認用) */
  highlightCount(layer: HighlightLayerName): number {
    return this.highlights?.count(layer) ?? 0;
  }

  setHighlight(layer: HighlightLayerName, tiles: readonly Coord[]): void {
    this.highlights?.set(layer, tiles);
  }
  clearHighlights(): void {
    this.highlights?.clearAll();
    this.setHover(this.hovered);
  }

  /** 毎フレーム、描画のあとに呼ぶ(マスに付くポップアップの位置合わせ用) */
  onFrame(cb: () => void): void {
    this.frameCb = cb;
  }
  private frameCb: (() => void) | null = null;

  onHover(cb: TileCallback): void {
    this.hoverCb = cb;
  }
  onClick(cb: TileCallback): void {
    this.clickCb = cb;
  }

  /** カメラの注視点をそのマスへなめらかに寄せる */
  focusOn(t: Coord): void {
    const w = tileToWorld(t, this.geo);
    this.rig.panTo(w.x, w.z);
  }

  rotate(dir: 1 | -1): void {
    this.rig.rotate(dir);
  }

  /** 拡大縮小(factor < 1 で近づく) */
  zoom(factor: number): void {
    this.rig.zoom(factor);
  }

  /** マスの上面の中心が、コンテナ内で何ピクセルの位置か(ラベルや UI の配置用)。画面外なら null */
  tileToScreen(t: Coord): { x: number; y: number } | null {
    const w = tileToWorld(t, this.geo);
    const top = this.tops[t.y * this.size + t.x] ?? 0;
    const v = new THREE.Vector3(w.x, top, w.z).project(this.rig.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.container.clientWidth, y: ((1 - v.y) / 2) * this.container.clientHeight };
  }

  /**
   * 画面の座標にあるマス(なければ null)。クリック・ホバーと同じ判定。
   * 光線が箱の上面を作る三角形の境界(辺)をちょうど通ると外れることがあるので、
   * 外れたときは半ピクセルずらして調べ直す。
   */
  pick(clientX: number, clientY: number): Coord | null {
    if (!this.tiles) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    // 辺をちょうど通ると、手前の面を外して奥の側面に当たることがある。
    // 半ピクセルずらした光線も含めて、いちばん手前に当たったものを採る。
    let best: { id: number; d: number } | null = null;
    for (const [dx, dy] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]] as const) {
      this.pointer.set(
        ((clientX + dx - rect.left) / rect.width) * 2 - 1,
        -((clientY + dy - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(this.pointer, this.rig.camera);
      const hit = this.raycaster.intersectObject(this.tiles, false)[0];
      if (hit && hit.instanceId !== undefined && (!best || hit.distance < best.d)) best = { id: hit.instanceId, d: hit.distance };
    }
    return best ? indexToTile(best.id, this.size) : null;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.cleanups.forEach((f) => f());
    for (const obj of [this.tiles, this.entities?.group, this.highlights?.group]) if (obj) disposeGroup(obj);
    this.effects.dispose();
    this.ships.dispose();
    this.highlights?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ------------------------------------------------------------ 内部

  private addLights(): void {
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x1b3a52, 0.85);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff3dc, 1.9);
    this.sun = sun;
    sun.position.set(-8, 22, 6);
    sun.target.position.set(10, 0, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = -24; s.right = 24; s.top = 24; s.bottom = -24; s.near = 1; s.far = 60;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun, sun.target);
  }

  /** 盤面の外まで広がる深い海(縁が宙に浮いて見えないように) */
  private addOcean(): void {
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0x0c3556, roughness: 1 }),
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(20, -0.46, 20);
    ocean.receiveShadow = true;
    this.ocean = ocean;
    ocean.raycast = () => {};
    this.scene.add(ocean);
  }

  /** 霧は盤面の大きさに合わせる(遠景の端で急に消えないように) */
  private updateFog(): void {
    // 近さ・遠さは天候の空気(weather.apply)が毎フレーム決める
    this.fogSpan = boundsSpan(boardBounds(this.geo));
  }

  private setHover(tile: Coord | null): void {
    this.hovered = tile;
    this.highlights?.set("hover", tile ? [tile] : []);
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.rig.setAspect(w / h);
  }

  private frame(): void {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.rig.update(dt);
    if (this.weatherNext && (this.weatherNext.wait -= dt) <= 0) {
      this.weather.set(this.weatherNext.w);
      this.weatherNext = null;
    }
    this.weather.update(dt);
    this.weather.apply(this.scene, this.sun, this.hemi, this.fogSpan);
    this.entities?.update(this.clock.elapsedTime);
    this.ships.update(this.clock.elapsedTime);
    if (this.persistOn !== this.motionScale > 0) this.syncPersistent(0, true); // 「艦の動き」の設定が変わった
    this.effects.update(this.clock.elapsedTime);
    if (this.following) {
      const p = this.ships.movingPosition(this.following);
      if (p) this.rig.panTo(p.x, p.z);
      else this.following = null;
    }
    // 影の範囲(光源のカメラ)は注視点に追従させる。盤面が広くても注視点まわりだけ高精細にする
    const f = this.rig.focusPoint;
    this.sun.position.set(f.x - 8, 22, f.z + 6);
    this.sun.target.position.set(f.x, 0, f.z);
    this.renderer.render(this.scene, this.rig.camera);
    this.frameCb?.();
  }

  private bindInput(): void {
    const el = this.renderer.domElement;

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.container);
    this.cleanups.push(() => ro.disconnect());

    const add = (target: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn, opts);
      this.cleanups.push(() => target.removeEventListener(type, fn));
    };

    add(el, "contextmenu", (e: Event) => e.preventDefault());
    add(el, "pointerdown", (e: PointerEvent) => {
      const touch = e.pointerType === "touch";
      if (touch) {
        this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touches.size >= 2) this.multiTouch = true;
      }
      this.dragging = { x: e.clientX, y: e.clientY, moved: false, button: e.button, touch };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // 既に離された指のイベント(まれに届く)。捕まえられなくても操作は続けられる
      }
    });
    add(el, "pointermove", (e: PointerEvent) => {
      const prev = this.touches.get(e.pointerId);
      if (prev && this.touches.size >= 2) {
        // ピンチ: 2 本の指の間隔で拡大縮小、中心の動きで平行移動
        const [a0, b0] = [...this.touches.values()];
        const dist0 = Math.hypot(a0!.x - b0!.x, a0!.y - b0!.y), c0 = { x: (a0!.x + b0!.x) / 2, y: (a0!.y + b0!.y) / 2 };
        this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a1, b1] = [...this.touches.values()];
        const dist1 = Math.hypot(a1!.x - b1!.x, a1!.y - b1!.y), c1 = { x: (a1!.x + b1!.x) / 2, y: (a1!.y + b1!.y) / 2 };
        if (dist0 > 8 && dist1 > 8) this.rig.zoom(dist0 / dist1);
        this.rig.panByPixels(c1.x - c0.x, c1.y - c0.y, this.container.clientHeight);
        if (this.dragging) this.dragging.moved = true;
        return;
      }
      if (prev) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d = this.dragging;
      if (d) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) > (d.touch ? TOUCH_SLOP : CLICK_SLOP)) d.moved = true;
        // 右・中ボタンのドラッグでカメラを動かす(左ボタンはクリック選択用)。タッチは 1 本指のドラッグで動かす
        if (d.moved && (d.button !== 0 || d.touch) && !this.multiTouch) {
          this.rig.panByPixels(dx, dy, this.container.clientHeight);
          d.x = e.clientX;
          d.y = e.clientY;
        }
        return;
      }
      if (e.pointerType === "touch") return;
      const tile = this.pick(e.clientX, e.clientY);
      if (tile?.x !== this.hovered?.x || tile?.y !== this.hovered?.y) {
        this.setHover(tile);
        this.hoverCb(tile);
      }
    });
    const release = (e: PointerEvent) => {
      const d = this.dragging;
      this.touches.delete(e.pointerId);
      if (this.touches.size === 0) {
        this.dragging = null;
        this.multiTouch = false;
      } else if (d) d.moved = true; // まだ指が残っている: 離した指ではタップにしない
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      return d;
    };
    add(el, "pointerup", (e: PointerEvent) => {
      const multi = this.multiTouch;
      const d = release(e);
      if (!d || d.moved || d.button !== 0 || multi) return;
      const tile = this.pick(e.clientX, e.clientY);
      if (d.touch) {
        // タッチにはホバーがないので、タップしたマスを「指しているマス」にして、予告ダメージなどを出す
        this.setHover(tile);
        this.hoverCb(tile);
      }
      this.clickCb(tile);
    });
    add(el, "pointercancel", (e: PointerEvent) => void release(e));
    add(el, "pointerleave", (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // 指を離しても、タップしたマスの情報は残す
      if (!this.dragging) {
        this.setHover(null);
        this.hoverCb(null);
      }
    });
    add(
      el,
      "wheel",
      (e: WheelEvent) => {
        e.preventDefault();
        this.rig.zoom(Math.exp(e.deltaY * 0.001));
      },
      { passive: false },
    );
    add(window, "keydown", (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (e.code === "KeyQ") this.rotate(-1);
      else if (e.code === "KeyE") this.rotate(1);
      else this.rig.keyDown(e.code);
    });
    add(window, "keyup", (e: KeyboardEvent) => this.rig.keyUp(e.code));
    add(window, "blur", () => ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].forEach((k) => this.rig.keyUp(k)));
  }
}
