/**
 * 艦の飾り(M15 R4、docs/m15-medals-refit.md §4): 勲章の数だけ煙突の帯(銅・銀・金)、改装済みは艦首の小さな印、古参は檣の細い旗。
 * 見た目だけ。艦ごとの Mesh は 1 つにまとめる(数が増えても重くならない)。
 */
import * as THREE from "three";
import type { ShipAnchors } from "./ship";
import { PartBuilder, box, cyl, octa } from "./builder";

/** 勲章の色(銅・銀・金)と、改装・古参の印の色 */
export const MEDAL_COLORS = [0xc98a4b, 0xd8e0ea, 0xffd166] as const;
export const REFIT_COLOR = 0x4dd0e1;
export const VETERAN_COLOR = 0x26a69a;

export interface DecorState {
  /** 勲章の段階(0〜3) */
  rank: number;
  refit: boolean;
  veteran: boolean;
}

export const decorKey = (d: DecorState): string => `${d.rank}${d.refit ? "r" : "-"}${d.veteran ? "v" : "-"}`;
export const hasDecor = (d: DecorState): boolean => d.rank > 0 || d.refit || d.veteran;

/** 艦の飾り。何も付かなければ null。座標は艦の局所(揺れる本体 body の子にする) */
export function buildDecor(a: ShipAnchors, d: DecorState): THREE.Group | null {
  if (!hasDecor(d)) return null;
  const b = new PartBuilder();
  const f = a.funnel;
  // 勲章: 煙突に巻く帯。下から 銅 → 銀 → 金(得た段階まで)。煙突より少し太く
  for (let i = 0; i < Math.min(3, d.rank); i++) {
    const y = f.y + f.h * (0.42 + i * 0.19);
    b.add(cyl(10), MEDAL_COLORS[i]!, { pos: [f.x, y, 0], scale: [f.rx * 1.2, 0.016, f.rz * 1.2] });
  }
  // 改装: 艦首の小さな青緑の結晶(短い台の上)
  if (d.refit) {
    b.add(cyl(6), 0x37474f, { pos: [a.bow.x, a.bow.y + 0.012, 0], scale: [0.018, 0.024, 0.018] });
    b.add(octa(), REFIT_COLOR, { pos: [a.bow.x, a.bow.y + 0.05, 0], scale: [0.026, 0.036, 0.026] });
  }
  // 古参: 檣の先の細い旗(つばめ尾にはせず、長い三角)
  if (d.veteran) {
    b.add(box(), VETERAN_COLOR, { pos: [a.mast.x - 0.024, a.mast.y, 0], scale: [0.05, 0.012, 0.004] });
  }
  const mesh = b.build();
  if (!mesh) return null;
  const g = new THREE.Group();
  g.add(mesh);
  g.traverse((o) => {
    o.raycast = () => {}; // 艦の選択(クリック)の邪魔をしない
  });
  return g;
}
