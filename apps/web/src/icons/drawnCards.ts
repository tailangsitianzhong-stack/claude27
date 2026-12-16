/**
 * カードの絵(手描き SVG、24×24 の格子)。「何をするか」が一目でわかる記号的な絵。
 * 様式は drawn.ts と同じ(暗い輪郭 + 明るい塗り + 白いハイライト)。人は描かない。
 */
import { DRAWN, HI, L, hull, line, stroke } from "./drawn";

/** 雲・煙のかたまり(丸を重ねて、外側だけに輪郭を付ける) */
export const blob = (cs: readonly (readonly [number, number, number])[], fill: string) =>
  `${cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${L}" stroke="${L}" stroke-width="3.2"/>`).join("")}${cs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`).join("")}`;
/** 砲弾(原点が中心、先が上) */
export const shell = (x: number, y: number, rot: number, s = 0.85) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0-9c2.2 2 3.2 4.2 3.2 6.6V8a1 1 0 0 1-1 1h-4.4a1 1 0 0 1-1-1v-10.4C-3.2-4.8-2.2-7 0-9z" fill="#ffb74d" stroke="${L}" stroke-width="1.7" stroke-linejoin="round"/><path d="M-3.2 3h6.4v2.6h-6.4z" fill="#a1623a" stroke="${L}" stroke-width="1.3"/></g>`;
const barrel = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-6-9.6c0-1.2 2.7-2 6-2s6 .8 6 2v10c0 1.2-2.7 2.2-6 2.2s-6-1-6-2.2z" fill="#c2662d" stroke="${L}" stroke-width="${1.5 / s}" stroke-linejoin="round"/><path d="M-6-6.6c0 1.2 2.7 2 6 2s6-.8 6-2M-6-2.4c0 1.2 2.7 2 6 2s6-.8 6-2" fill="none" stroke="#7a3b14" stroke-width="1.3"/></g>`;
export const wave = (y: number, color = "#5fc4f0", w = 2) => line(`M2.4 ${y}c2-1.3 3.6-1.3 5.6 0s3.6 1.3 5.6 0 3.6-1.3 5.6 0 1.8.8 2.8.4`, color, w);
export const coin = (x: number, y: number, r: number) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#f5c518" ${stroke}/><circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="#ffd95a" stroke="#b8860b" stroke-width="1"/>`;
const arrowUp = (x: number, color: string) => line(`M${x} 12V4.4M${x - 3.4} 7.6 ${x} 4l3.4 3.6`, color, 2.2);
const arrowDown = (x: number, color: string) => line(`M${x} 4v7.6M${x - 3.4} 8.4 ${x} 12l3.4-3.6`, color, 2.2);
export const sprite = (id: string, scaleStr: string) => `<g transform="${scaleStr}">${DRAWN[id]}</g>`;

export const CARD_ICONS: Record<string, string> = {
  // 緊急修理: 艦 + 緑の十字
  "card:emergency_repair": `${hull(2.5, 8.8, 1.3, "#78909c")}<circle cx="17.4" cy="6.6" r="5.2" fill="#43a047" ${stroke}/><path d="M17.4 3.8v5.6M14.6 6.6h5.6" stroke="${HI}" stroke-width="2.2" stroke-linecap="round"/>`,
  // 一斉射撃: 扇形に飛ぶ 3 発
  "card:salvo": `${line("M2.4 20.4 6.6 16.2M2 14.8l3.6-3.6M7.4 21.8l3.6-3.6", "#ff8a65", 1.6)}${shell(9.6, 13.6, 45, 0.78)}${shell(14.6, 8.8, 45, 0.78)}${shell(17.4, 16.6, 45, 0.78)}`,
  // 煙幕: 煙に隠れる艦
  "card:smoke": `${hull(4.5, 13, 1.05, "#78909c")}${blob([[7.5, 11, 4.4], [13, 8.2, 5.2], [18, 11.6, 4], [12.6, 13.6, 4.6]], "#dfe6ec")}<path d="M9.6 7.4c1-1.4 2.2-2 3.6-2.2" fill="none" stroke="${HI}" stroke-width="1.4" stroke-linecap="round"/>`,
  // 増速: 速度線をひく艦
  "card:boost": `${hull(8, 6.5, 1.15, "#78909c")}${line("M1.8 9.2h6M1.8 13h8.4M1.8 16.8h6", "#80deea", 1.8)}${wave(21.2)}`,
  // 徹甲弾: 盾を貫く弾
  "card:armor_piercing": `${sprite("stat:arm", "translate(5.6 1.4) scale(.82)")}${line("M19.2 5.6l1.8-2.2M21 9.6h2M19.2 14.4l1.8 2.2", "#ffd54f", 1.4)}${shell(11.6, 11.6, -90, 0.92)}`,
  // 補給船団: 火薬樽を積んだ艦
  "card:supply_convoy": `${hull(2, 12.6, 1.05, "#78909c")}${barrel(16, 12.4, 0.62)}${barrel(11.6, 13.4, 0.5)}<path d="M17.6 2.6v4.6M15.3 4.9h4.6" stroke="${L}" stroke-width="3.8" stroke-linecap="round"/><path d="M17.6 2.6v4.6M15.3 4.9h4.6" stroke="#66bb6a" stroke-width="1.8" stroke-linecap="round"/>`,
  // 機雷敷設: 波に浮かぶ機雷
  "card:mine_laying": `${sprite("map:trap", "translate(2 -1) scale(.86)")}${wave(20.8)}`,
  // 臨時徴税: 金貨の袋
  "card:special_tax": `<path d="M8 8.4 6.2 3.8h11.6L16 8.4c4 2.2 5 6.6 4.4 10-.4 2.2-3 3.6-8.4 3.6s-8-1.4-8.4-3.6c-.6-3.4.4-7.8 4.4-10z" fill="#a1623a" ${stroke}/><path d="M8.2 8.6h7.6" stroke="#ffd166" stroke-width="1.8" stroke-linecap="round"/>${coin(12, 15.2, 3.7)}<path d="M8.6 5.6c.8-.5 1.8-.8 2.8-.8" fill="none" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`,
  // 霧: 霧のかたまりと、流れる帯
  "card:fog": `${blob([[7, 8, 3.6], [12, 6.2, 4.4], [17, 8.4, 3.6]], "#dfe6ec")}${line("M3 14.4h13M7.6 18.2h13.6M3.6 22h9", "#cfd8dc", 2)}`,
  // 嵐: 黒雲・稲妻・雨
  "card:storm": `${blob([[7.2, 8, 3.8], [12.4, 5.8, 4.6], [17.4, 8.4, 3.6], [12.2, 9.4, 4.2]], "#78909c")}<path d="M13.6 10.2 9.4 17h3l-1.6 5.6 5.4-8h-3.2l1.4-4.4z" fill="#ffd54f" stroke="${L}" stroke-width="1.2" stroke-linejoin="round"/>${line("M5.6 14l-1 3M19 14l-1 3M16.6 18.4l-.8 2.4", "#90caf9", 1.5)}`,
  // 凪: 太陽と静かな波
  "card:calm": `${line("M12 1.4v1.4M3.8 4.6l1 1M20.2 4.6l-1 1M1.8 10.4h1.4M20.8 10.4h1.4", "#ffd54f", 1.4)}<circle cx="12" cy="9.6" r="4.6" fill="#ffd54f" ${stroke}/><path d="M9.4 7.6a3 3 0 0 1 1.8-1.4" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round"/>${wave(16.6)}${wave(20.6, "#80d8f5")}`,
  // 鉄不足: 鉄のインゴットと、上がる値段
  "card:iron_shortage": `${sprite("res:iron", "translate(.4 6.2) scale(.8)")}${arrowUp(19.4, "#ef5350")}`,
  // 火薬景気: 火薬樽と、下がる値段
  "card:powder_boom": `${sprite("res:powder", "translate(.6 4.4) scale(.82)")}${arrowDown(19.4, "#66bb6a")}`,
  // 黄金の潮: 波に乗る金貨
  "card:golden_tide": `${coin(12, 9.2, 5.6)}<path d="M9 7.6a3.4 3.4 0 0 1 2-1.6" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round"/><path d="M2 14.6c2.2-2.6 4.4-2.6 6.6 0s4.4 2.6 6.6 0 4.4-2.6 6.8 0V21.4H2z" fill="#1e88e5" ${stroke}/><path d="M4.4 18h3.6M12 19.2h4.4" stroke="#90caf9" stroke-width="1.3" stroke-linecap="round"/>`,
  // 潮流: 流れる 2 本の矢印
  "card:tidal_current": `${line("M2.4 9.2c2.8-2.8 5.4-2.8 8.2 0s5.4 2.8 8.2 0", "#4dd0e1", 2.2)}${line("M16.8 5.2l4 4-4.4 3", "#4dd0e1", 2.2)}${line("M2.4 17.6c2.8-2.8 5.4-2.8 8.2 0s5.4 2.8 8.2 0", "#80deea", 2.2)}${line("M16.8 13.6l4 4-4.4 3", "#80deea", 2.2)}`,
  // 停戦交渉: 白旗
  "card:ceasefire": `<rect x="4.4" y="2.4" width="2.6" height="19.6" rx="1" fill="#a1623a" ${stroke}/><path d="M7 4.4c3-1.6 5.6 1.6 8.6 0 1.8-1 3.6-1 5.4-.4v9.4c-1.8-.6-3.6-.6-5.4.4-3 1.6-5.6-1.6-8.6 0z" fill="#fafafa" ${stroke}/><path d="M9.2 6.4c1.2-.4 2.2 0 3.4.4" fill="none" stroke="#b0bec5" stroke-width="1.3" stroke-linecap="round"/><circle cx="5.7" cy="2.4" r="1.5" fill="#ffd166" stroke="${L}" stroke-width="1"/>`,
  // 大艦巨砲: 大きな連装砲
  "card:big_guns": `${line("M9 13.6 21 5.6", "#cfd8dc", 2.6)}${line("M8.6 16.8l12.6-8", "#b0bec5", 2.6)}<path d="M2.4 20.4h14.4l-1.4-4H3.8z" fill="#546e7a" ${stroke}/><path d="M3.4 16.4V13c0-1.4 1.6-2.2 4.4-2.2s4.6.8 4.6 2.2v3.4z" fill="#78909c" ${stroke}/><path d="M5.2 13.4h4" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,
  // 水雷戦: 魚雷と航跡
  "card:torpedo_warfare": `<g transform="rotate(-16 12 12)">${line("M1.2 9.4h3M0.8 14.6h3.4", "#80deea", 1.6)}<path d="M4.4 8.2 8 10.4v3.2l-3.6 2.2z" fill="#ef5350" ${stroke}/><path d="M7.2 12c0-2.4 1.8-3.8 4.6-3.8H17c2.4 0 4.2 1.6 4.2 3.8s-1.8 3.8-4.2 3.8h-5.2c-2.8 0-4.6-1.4-4.6-3.8z" fill="#90a4ae" ${stroke}/><path d="M17.2 8.4c2.2.2 4 1.6 4 3.6s-1.8 3.4-4 3.6z" fill="#ef5350" stroke="${L}" stroke-width="1.2" stroke-linejoin="round"/><path d="M9.2 10.4h5.4" stroke="${HI}" stroke-width="1.3" stroke-linecap="round" opacity=".8"/></g>`,
};
