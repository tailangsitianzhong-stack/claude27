/**
 * 国の紋(M13 N2、docs/m13-nations.md §5)。24×24 の自作の図形と 2 色だけ。
 * 旗・軍旗・国章の複製はしない。人物・文字・攻撃的な記章は使わない。
 *   日本 = 紅の地に、波と弧     米国 = 紺の盾に、白い横線
 *   英国 = 紺の円に、金の錨     ドイツ = 灰の六角形(鋼板)に、リベット
 *   フランス = 青の地に、白い帆と波   イタリア = 緑の円に、白い羅針図
 *   ソ連 = えんじの地に、白い雪の結晶   中国 = 朱の円に、金の雷紋
 *   韓国 = 青緑の地に、白い亀甲 3 つ   インド = 山吹の円に、白い蓮の花びら
 */
import { stroke } from "./drawn";

const RED = "#c8323c", WHITE = "#f4f1ea", NAVY = "#1f3a68", ROYAL = "#17305a", GOLD = "#d6a93a", STEEL = "#5d6670", IRON = "#22262b";
const BLUE = "#2a4f9c", GREEN = "#2e7a4f", MAROON = "#7a1f2b", VERMIL = "#c8442a", AMBER = "#e0b443", TEAL = "#1f7a7a", SAFFRON = "#e09a1f";
/** 中心 (cx, cy)・半径 r の六角形(頂点が上) */
const hex = (cx: number, cy: number, r: number) => `M${cx} ${cy - r} ${cx + r * 0.866} ${cy - r / 2}v${r} L${cx} ${cy + r} ${cx - r * 0.866} ${cy + r / 2}v${-r}z`;

export const NATION_ICONS: Record<string, string> = {
  // 紅の角丸の地。白い波 2 本と、その上の細い弧(円は塗らない)
  "nation:JP": `<rect x="2" y="2" width="20" height="20" rx="5" fill="${RED}" ${stroke}/><path d="M5.2 15.4c1.6-1.8 3.2-1.8 4.8 0s3.2 1.8 4.8 0 3.2-1.8 4.4-.4M5.2 19c1.6-1.8 3.2-1.8 4.8 0s3.2 1.8 4.8 0 3.2-1.8 4.4-.4" fill="none" stroke="${WHITE}" stroke-width="1.7" stroke-linecap="round"/><path d="M7.4 11.6a5.2 5.2 0 0 1 9.2 0" fill="none" stroke="${WHITE}" stroke-width="1.7" stroke-linecap="round"/>`,
  // 紺の五角形の盾。白い横線 3 本
  "nation:US": `<path d="M12 2.2 21 5v9.2c0 3.4-3.6 6-9 7.6-5.4-1.6-9-4.2-9-7.6V5z" fill="${NAVY}" ${stroke}/><path d="M6.4 8.6h11.2M6 12.2h12M7 15.8h10" fill="none" stroke="${WHITE}" stroke-width="1.8" stroke-linecap="round"/>`,
  // 紺の円。金の錨
  "nation:UK": `<circle cx="12" cy="12" r="10" fill="${ROYAL}" ${stroke}/><circle cx="12" cy="7" r="1.6" fill="none" stroke="${GOLD}" stroke-width="1.5"/><path d="M12 8.6V18M8.6 11h6.8M5.6 13.4c.4 3.2 3 5 6.4 5s6-1.8 6.4-5" fill="none" stroke="${GOLD}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  // 灰の六角形(鋼板)。頂点のリベット 6 つ、中央に細い六角の溝
  "nation:DE": `<path d="M12 1.8 20.8 6.9v10.2L12 22.2 3.2 17.1V6.9z" fill="${STEEL}" ${stroke}/><path d="M12 7 16.4 9.5v5L12 17 7.6 14.5v-5z" fill="none" stroke="${IRON}" stroke-width="1.6" stroke-linejoin="round"/><g fill="${IRON}"><circle cx="12" cy="3.9" r=".9"/><circle cx="19" cy="7.9" r=".9"/><circle cx="19" cy="16.1" r=".9"/><circle cx="12" cy="20.1" r=".9"/><circle cx="5" cy="16.1" r=".9"/><circle cx="5" cy="7.9" r=".9"/></g><path d="M5.8 6.6 12 3" fill="none" stroke="#ffffff" stroke-width="1" stroke-linecap="round" opacity=".35"/>`,
  // 青の角丸の地。白い三角の帆と、下に波 1 本
  "nation:FR": `<rect x="2" y="2" width="20" height="20" rx="5" fill="${BLUE}" ${stroke}/><path d="M12.6 4.6v10.6H6.4z" fill="${WHITE}"/><path d="M13.8 6.8 17.6 15.2h-3.8z" fill="${WHITE}" opacity=".75"/><path d="M5 18.4c1.7-1.6 3.4-1.6 5 0s3.4 1.6 5 0 3.2-1.6 4-.6" fill="none" stroke="${WHITE}" stroke-width="1.7" stroke-linecap="round"/>`,
  // 緑の円。白い羅針図(8 方位の細い線と、中心の輪)
  "nation:IT": `<circle cx="12" cy="12" r="10" fill="${GREEN}" ${stroke}/><path d="M12 4v16M4 12h16" fill="none" stroke="${WHITE}" stroke-width="1.6" stroke-linecap="round"/><path d="M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6" fill="none" stroke="${WHITE}" stroke-width="1" stroke-linecap="round" opacity=".8"/><circle cx="12" cy="12" r="3" fill="${GREEN}" stroke="${WHITE}" stroke-width="1.4"/>`,
  // えんじの角丸の地。白い雪の結晶(6 本の腕と、小さな枝)
  "nation:RU": `<rect x="2" y="2" width="20" height="20" rx="5" fill="${MAROON}" ${stroke}/><g fill="none" stroke="${WHITE}" stroke-width="1.5" stroke-linecap="round"><path d="M12 4.6v14.8M5.6 8.3l12.8 7.4M5.6 15.7l12.8-7.4"/><path d="M10.4 5.9 12 7.4l1.6-1.5M10.4 18.1 12 16.6l1.6 1.5M6.2 10.6l2-.6-.4-2.1M17.8 13.4l-2 .6.4 2.1M6.2 13.4l2 .6-.4 2.1M17.8 10.6l-2-.6.4-2.1"/></g>`,
  // 朱の円。金の雷紋(四角い渦。伝統の文様)
  "nation:CN": `<circle cx="12" cy="12" r="10" fill="${VERMIL}" ${stroke}/><path d="M12 12h2v-2.4H9.6v4.8h7.2V7.2H7.2v9.6H18" fill="none" stroke="${AMBER}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  // 青緑の角丸の地。白い亀甲(小さな六角 3 つを寄せる)
  "nation:KR": `<rect x="2" y="2" width="20" height="20" rx="5" fill="${TEAL}" ${stroke}/><path d="${hex(12, 8.4, 3.6)} ${hex(8.9, 13.8, 3.6)} ${hex(15.1, 13.8, 3.6)}" fill="none" stroke="${WHITE}" stroke-width="1.5" stroke-linejoin="round"/>`,
  // 山吹の円。白い蓮の花びら 5 枚(下の一点から扇に開く)
  "nation:IN": `<circle cx="12" cy="12" r="10" fill="${SAFFRON}" ${stroke}/><g fill="${WHITE}" opacity=".95"><ellipse cx="12" cy="11.6" rx="1.9" ry="4.6" transform="rotate(-64 12 16.4)"/><ellipse cx="12" cy="11.6" rx="1.9" ry="4.6" transform="rotate(-32 12 16.4)"/><ellipse cx="12" cy="11.6" rx="1.9" ry="4.6" transform="rotate(0 12 16.4)"/><ellipse cx="12" cy="11.6" rx="1.9" ry="4.6" transform="rotate(32 12 16.4)"/><ellipse cx="12" cy="11.6" rx="1.9" ry="4.6" transform="rotate(64 12 16.4)"/></g><path d="M7 18.4h10" fill="none" stroke="${WHITE}" stroke-width="1.5" stroke-linecap="round"/>`,
};

