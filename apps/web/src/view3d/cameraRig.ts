import * as THREE from "three";
import { CAMERA, cameraPosition, clamp, clampTarget, defaultDistanceFor, normalizeAngle, panDelta } from "./cameraMath";
import { type BoardBounds, boardBounds, boundsCenter, boundsSpan } from "./coords";

/**
 * 俯瞰カメラの操作。
 * - Q / E: 90° ずつ回転(六角の三角盤は 60° ずつ。なめらかに追従)
 * - ホイール: ズーム
 * - 右ドラッグ・中ドラッグ・矢印キー・WASD: 移動
 * 状態は「目標値」に向かって指数的に近づける(rotate や zoom は目標値だけ変える)。
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private target: { x: number; z: number };
  private targetGoal: { x: number; z: number };
  private azimuth = 0;
  private azimuthGoal = 0;
  private distance: number = CAMERA.defaultDistance;
  private distanceGoal: number = CAMERA.defaultDistance;
  private readonly elevation = (CAMERA.elevationDeg * Math.PI) / 180;
  private keys = new Set<string>();

  private bounds: BoardBounds;
  private rotateStep = Math.PI / 2;

  constructor(size: number, aspect: number) {
    this.bounds = boardBounds(size);
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.5, 300);
    this.target = boundsCenter(this.bounds);
    this.targetGoal = { ...this.target };
    this.apply();
  }

  /** 注視点(ワールド XZ)。影の範囲を追従させる用 */
  get focusPoint(): { x: number; z: number } {
    return this.target;
  }

  /** 盤面の範囲が変わったとき: 中央を向き、距離を初期値に戻す */
  setBoard(bounds: BoardBounds, rotateStep = Math.PI / 2): void {
    this.rotateStep = rotateStep;
    const b = this.bounds;
    if (b.minX === bounds.minX && b.maxX === bounds.maxX && b.minZ === bounds.minZ && b.maxZ === bounds.maxZ) return;
    this.bounds = bounds;
    this.targetGoal = boundsCenter(bounds);
    this.distanceGoal = defaultDistanceFor(Math.round(boundsSpan(bounds)));
    this.snap();
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 90°(六角は 60°)回転。dir = 1 で時計回り(視点が右へ回る) */
  rotate(dir: 1 | -1): void {
    this.azimuthGoal += dir * this.rotateStep;
  }

  zoom(factor: number): void {
    this.distanceGoal = clamp(this.distanceGoal * factor, CAMERA.minDistance, CAMERA.maxDistance);
  }

  /** いまの距離の目標(元へ戻す用) */
  get zoomGoal(): number {
    return this.distanceGoal;
  }
  /** 距離をこの値にする(なめらかに) */
  zoomTo(distance: number): void {
    this.distanceGoal = clamp(distance, CAMERA.minDistance, CAMERA.maxDistance);
  }

  /** 画面の右・奥へ、ワールド単位で移動 */
  pan(right: number, forward: number): void {
    const d = panDelta(right, forward, this.azimuthGoal);
    this.targetGoal = clampTarget({ x: this.targetGoal.x + d.x, z: this.targetGoal.z + d.z }, this.bounds);
  }

  /** ドラッグの移動量(画面のピクセル)をワールドの移動に変換して動かす */
  panByPixels(dxPx: number, dyPx: number, viewportHeightPx: number): void {
    // 注視点での 1 ピクセルあたりのワールド長
    const worldPerPx = (2 * Math.tan((this.camera.fov * Math.PI) / 360) * this.distance) / viewportHeightPx;
    this.pan(-dxPx * worldPerPx, dyPx * worldPerPx * (1 / Math.sin(this.elevation)));
  }

  keyDown(code: string): void {
    this.keys.add(code);
  }
  keyUp(code: string): void {
    this.keys.delete(code);
  }

  /** 毎フレーム。dt は秒 */
  update(dt: number): void {
    const speed = this.distance * 0.9 * dt;
    const k = this.keys;
    const right = (k.has("ArrowRight") || k.has("KeyD") ? 1 : 0) - (k.has("ArrowLeft") || k.has("KeyA") ? 1 : 0);
    const fwd = (k.has("ArrowUp") || k.has("KeyW") ? 1 : 0) - (k.has("ArrowDown") || k.has("KeyS") ? 1 : 0);
    if (right || fwd) this.pan(right * speed, fwd * speed);

    const a = 1 - Math.exp(-CAMERA.rotateSmoothing * dt);
    this.azimuth += (this.azimuthGoal - this.azimuth) * a;
    this.distance += (this.distanceGoal - this.distance) * a;
    this.target.x += (this.targetGoal.x - this.target.x) * a;
    this.target.z += (this.targetGoal.z - this.target.z) * a;
    // 角度が溜まりすぎないよう、目標と現在を同じだけ正規化する
    const shift = this.azimuthGoal - normalizeAngle(this.azimuthGoal);
    this.azimuth -= shift;
    this.azimuthGoal -= shift;
    this.apply();
  }

  /** 注視点だけをなめらかに移す(手番の母港へ寄る用) */
  panTo(x: number, z: number): void {
    this.targetGoal = clampTarget({ x, z }, this.bounds);
  }

  /** 注視点と距離を指定して即座に移す(ギャラリーの接写・スクリーンショット用) */
  focus(x: number, z: number, distance: number, azimuthDeg = 0): void {
    this.targetGoal = { x, z };
    this.distanceGoal = clamp(distance, CAMERA.minDistance * 0.25, CAMERA.maxDistance);
    this.azimuthGoal = (azimuthDeg * Math.PI) / 180;
    this.snap();
  }

  /** テスト・スクリーンショット用: 補間を待たずに目標へ移す */
  snap(): void {
    this.azimuth = this.azimuthGoal;
    this.distance = this.distanceGoal;
    this.target = { ...this.targetGoal };
    this.apply();
  }

  private apply(): void {
    const p = cameraPosition(this.target, this.azimuth, this.elevation, this.distance);
    this.camera.position.set(p.x, p.y, p.z);
    this.camera.lookAt(this.target.x, 0, this.target.z);
    this.camera.updateMatrixWorld();
  }
}
