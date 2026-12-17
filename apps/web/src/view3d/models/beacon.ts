import * as THREE from "three";
import { PLAYER_COLORS } from "../palette";
import type { Animated } from "./props";

/** 光の柱の高さ(マスの幅 = 1)。宝箱の柱(最大 1.3)より高く、細い */
export const BEAM_HEIGHT = { hq: 2.3, mine: 1.8, neutral: 1.2 } as const;
const BEAM_R = 0.05;
const WHITE = 0xffffff;

function beam(color: number, height: number, opacity: number, x = 0, additive = false): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, ...(additive ? { blending: THREE.AdditiveBlending } : {}), depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(BEAM_R * 0.6, BEAM_R, height, 8, 1, true), mat);
  mesh.position.set(x, 0.1 + height / 2, 0);
  mesh.raycast = () => {};
  mesh.renderOrder = 4;
  return { mesh, mat };
}

/** 根元の輪(宝箱の柱との見分け): 平らな細い輪 */
function ring(color: number, radius: number, opacity: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.014, 5, 32),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  mesh.rotation.x = Math.PI / 2;
  mesh.position.y = 0.05;
  mesh.raycast = () => {};
  mesh.renderOrder = 4;
  return mesh;
}

export interface BeaconSpec {
  /** 持ち主(null = 中立) */
  owner: number | null;
  kind: "hq" | "mine";
  /** 占領しようとしている側(占領中の鉱山。点滅する別の柱を横に立てる) */
  capturer?: number | null;
  /** 母港が撃たれた直後など、点滅させたい */
  alert?: boolean;
  /** この時刻(描画の時計の秒)まで点滅する(撃たれた直後) */
  alertUntil?: number;
}

/**
 * 港・鉱山の光の柱。持ち主の色の細い柱 + 根元の輪。中立の鉱山は弱い白い柱(輪なし)。
 * 占領中の鉱山には、占領側の色の柱が点滅して並ぶ。原点 = マスの上面の中心。
 */
export function buildBeacon(spec: BeaconSpec, phase = 0): Animated {
  const root = new THREE.Group();
  const anim: ((t: number) => void)[] = [];
  const neutral = spec.owner === null;
  const col = neutral ? WHITE : PLAYER_COLORS[spec.owner! % 4]!;
  const h = spec.kind === "hq" ? BEAM_HEIGHT.hq : neutral ? BEAM_HEIGHT.neutral : BEAM_HEIGHT.mine;
  const base = neutral ? 0.16 : spec.kind === "hq" ? 0.85 : 0.75;
  const main = beam(col, h, base, 0, neutral); // 持ち主の色は、海の青に混ざらないよう加算合成にしない
  root.add(main.mesh);
  if (!neutral) root.add(ring(col, spec.kind === "hq" ? 0.5 : 0.36, 0.55));
  anim.push((t) => {
    const pulse = Math.sin(t * 2 + phase) * 0.05;
    main.mat.opacity = spec.alert || t < (spec.alertUntil ?? 0) ? (Math.floor(t * 4) % 2 === 0 ? 0.8 : 0.15) : base + (neutral ? pulse * 0.4 : pulse);
  });
  if (spec.capturer != null) {
    const c = beam(PLAYER_COLORS[spec.capturer % 4]!, BEAM_HEIGHT.mine, 0.7, 0.12);
    root.add(c.mesh);
    anim.push((t) => (c.mesh.visible = Math.floor(t * 3) % 2 === 0));
  }
  return { object: root, update: (t) => anim.forEach((f) => f(t)) };
}
