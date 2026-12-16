/**
 * 艦の移動のアニメーションの設定(docs/m7-ship-motion-plan.md §3-4)。端末ごとに localStorage に覚える。
 * - fast(速い)= 既定。8 マスで約 1.5 秒
 * - normal(ふつう)= ゆっくり(0.6 倍の速さ)
 * - off(なし)= 瞬間移動。OS の「動きを減らす」(prefers-reduced-motion)のときの既定
 */
export type MotionMode = "fast" | "normal" | "off";

export const MOTION_KEY = "kantai.motion";
export const MOTION_MODES: readonly MotionMode[] = ["fast", "normal", "off"];
export const MOTION_LABEL: Readonly<Record<MotionMode, string>> = { fast: "速い", normal: "ふつう", off: "なし" };
/** GameView.motionScale に渡す倍率 */
export const MOTION_SCALE: Readonly<Record<MotionMode, number>> = { fast: 1, normal: 0.6, off: 0 };

const isMode = (s: unknown): s is MotionMode => s === "fast" || s === "normal" || s === "off";

/** 覚えている設定。なければ、動きを減らす設定の端末は off、それ以外は fast */
export function loadMotion(storage: Pick<Storage, "getItem"> | null, reducedMotion: boolean): MotionMode {
  let saved: string | null = null;
  try {
    saved = storage?.getItem(MOTION_KEY) ?? null;
  } catch {
    // 保存先が使えない(プライベートブラウズなど)
  }
  return isMode(saved) ? saved : reducedMotion ? "off" : "fast";
}

export function saveMotion(storage: Pick<Storage, "setItem"> | null, mode: MotionMode): void {
  try {
    storage?.setItem(MOTION_KEY, mode);
  } catch {
    // 覚えられなくても動作に影響はない
  }
}

/** 次の設定(押すたびに 速い → ふつう → なし → 速い) */
export const nextMotion = (m: MotionMode): MotionMode => MOTION_MODES[(MOTION_MODES.indexOf(m) + 1) % MOTION_MODES.length]!;
