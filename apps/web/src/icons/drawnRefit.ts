/**
 * 勲章・改装の絵(M15、手描き SVG、24×24)。人は描かない。勲章は円盤とリボンだけ(星や放射線は使わない)。
 * 改装は「元の能力の絵 + 右下の緑の丸(+ / −)」で、何が上がるかを見分けられるようにする。
 */
import { DRAWN, HI, L, line, stroke } from "./drawn";

const sprite = (id: string, tf = "translate(-.6 -.6) scale(.84)") => `<g transform="${tf}">${DRAWN[id]}</g>`;
/** 右下の小さな丸(+ / − / ++) */
const mark = (kind: "+" | "-" | "++") => {
  const plus = (cx: number) => `<path d="M${cx - 2} 18.6h4M${cx} 16.6v4" stroke="${HI}" stroke-width="1.6" stroke-linecap="round"/>`;
  const body = kind === "-" ? `<path d="M16.4 18.6h4" stroke="${HI}" stroke-width="1.8" stroke-linecap="round"/>` : kind === "+" ? plus(18.4) : `${plus(16.6)}${plus(20.6)}`;
  const w = kind === "++" ? `<rect x="12.6" y="14.2" width="11" height="8.8" rx="4.4" fill="#43a047" ${stroke}/>` : `<circle cx="18.4" cy="18.6" r="4.6" fill="#43a047" ${stroke}/>`;
  return w + body;
};

/** 勲章: V 字のリボン + 縁のある円盤 */
const medal = (disc: string, rim: string) =>
  `<path d="M4.4 1.2h5.4l3.4 8.6H7.8zM19.6 1.2h-5.4l-3.4 8.6h5.4z" fill="#3f7fbf" ${stroke}/><path d="M7.2 1.6l3.2 7.8M16.8 1.6l-3.2 7.8" stroke="#e8f1fa" stroke-width="1.2" opacity=".75"/>` +
  `<circle cx="12" cy="15.4" r="7.2" fill="${disc}" ${stroke}/><circle cx="12" cy="15.4" r="4.4" fill="none" stroke="${rim}" stroke-width="1.5"/>` +
  `<path d="M7.8 13.2a4.8 4.8 0 0 1 2.4-2.6" fill="none" stroke="${HI}" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`;

export const REFIT_ICONS: Record<string, string> = {
  "medal:bronze": medal("#c98a4b", "#8a5427"),
  "medal:silver": medal("#cfd8e3", "#7d8a99"),
  "medal:gold": medal("#ffd166", "#b8860b"),
  // 古参: 長いつばめ尾の旗(在籍の長い艦)
  "st:veteran": `${line("M5.2 22V2.4", "#eceff1", 1.8)}<path d="M6.2 3.2h14.6l-3.4 3.4 3.4 3.4H6.2z" fill="#26a69a" ${stroke}/><path d="M7.6 5.2h7" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`,
  // 改装(操作): 斜めのスパナ
  "ui:refit": `<path d="M15.6 2.4a5 5 0 0 0-4.4 6.6L3.4 16.8a2.2 2.2 0 0 0 3.1 3.1l7.8-7.8a5 5 0 0 0 6.6-4.4l-3 1.6-2.6-1-1-2.6z" fill="#b0bec5" ${stroke}/><circle cx="5" cy="18.4" r="1" fill="${L}"/><path d="M12.8 7.2a3 3 0 0 1 1.6-2.6" fill="none" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,
  // 名前をつける: 鉛筆
  "ui:rename": `<path d="M15.4 3.6l5 5L9 20l-5.8.8L4 15z" fill="#ffd166" ${stroke}/><path d="M15.4 3.6l1.8-1.8a1.4 1.4 0 0 1 2 0l3 3a1.4 1.4 0 0 1 0 2l-1.8 1.8z" fill="#ef9a9a" ${stroke}/><path d="M4 15l5 5" stroke="${L}" stroke-width="1.3"/><path d="M3.2 20.8 4.4 17l2.6 2.6z" fill="#37474f"/><path d="M6.6 14.6l8.6-8.6" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`,
  "refit:gun": sprite("stat:atk") + mark("+"),
  "refit:armor": sprite("stat:arm") + mark("+"),
  "refit:engine": sprite("stat:mov") + mark("+"),
  "refit:longgun": sprite("stat:rng") + mark("+"),
  "refit:magazine": sprite("res:powder") + mark("-"),
  // 観測装置: 台に乗った望遠鏡
  "refit:optics": `<path d="M3.4 10.6 15.6 4.4l1.8 3.6L5.2 14.2z" fill="#90a4ae" ${stroke}/><path d="M15 3.4l3.2-1.6 2.6 5.2-3.2 1.6z" fill="#cfd8dc" ${stroke}/><path d="M10 11.2 7.6 20M10 11.2l2.4 8.8" stroke="${L}" stroke-width="3.4" stroke-linecap="round"/><path d="M10 11.2 7.6 20M10 11.2l2.4 8.8" stroke="#a1887f" stroke-width="1.6" stroke-linecap="round"/><path d="M5.6 10.4l8.4-4.2" stroke="${HI}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>` + mark("+"),
  "refit:highspeed": sprite("stat:mov") + mark("++"),
  // 魚雷発射管増設: 横向きの魚雷(葉巻形 + スクリュー)
  "refit:torpedo_tubes": `<path d="M2.6 10.4c0-1.6 1.4-2.6 3.4-2.6h10.4v5.2H6c-2 0-3.4-1-3.4-2.6z" fill="#b0bec5" ${stroke}/><path d="M16.4 7.8h1.8l2.8-2.2v9.6l-2.8-2.2h-1.8z" fill="#78909c" ${stroke}/><path d="M5.2 9.2h8" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/><path d="M8.6 7.8v5.2" stroke="#ef5350" stroke-width="1.4"/>` + mark("+"),
  // 水上偵察機: 上から見た小さな機体(主翼・尾翼・フロート)
  "refit:seaplane": `<rect x="4.4" y="12" width="3.6" height="7" rx="1.8" fill="#78909c" ${stroke}/><rect x="16" y="12" width="3.6" height="7" rx="1.8" fill="#78909c" ${stroke}/><rect x="1.6" y="7.6" width="20.8" height="4.6" rx="1.4" fill="#cfd8dc" ${stroke}/><rect x="10.2" y="2" width="3.6" height="19" rx="1.8" fill="#64b5f6" ${stroke}/><rect x="6.8" y="16.8" width="10.4" height="3.2" rx="1" fill="#cfd8dc" ${stroke}/><path d="M3.4 9.4h5.6M11.4 4v4" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".75"/>`,
  // 三式弾: 砲弾の先から小さな粒が扇形に散る
  "refit:type3": `<g transform="rotate(45 9 15)"><path d="M9 4.8c2.4 2 3.4 4.4 3.4 6.8v9.4H5.6v-9.4c0-2.4 1-4.8 3.4-6.8z" fill="#c8a165" ${stroke}/><path d="M5.6 17.2h6.8" stroke="#b5651d" stroke-width="1.8"/><path d="M7.4 9.6v6" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/></g>${[[16.2, 3.2], [20.2, 4.4], [21, 8.6], [17.8, 7.4], [14.6, 6.8], [19.2, 11.6]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#ffb74d" stroke="${L}" stroke-width="1"/>`).join("")}`,
};
