/**
 * 国の紋(M13 N2、docs/m13-nations.md §5)。24×24 の自作の図形と 2 色だけ。
 * 旗・軍旗・国章の複製はしない。人物・文字・攻撃的な記章は使わない。
 *   日本 = 紅の地に、波と弧     米国 = 紺の盾に、白い横線
 *   英国 = 紺の円に、金の錨     ドイツ = 灰の六角形(鋼板)に、リベット
 */
import { stroke } from "./drawn";

const RED = "#c8323c", WHITE = "#f4f1ea", NAVY = "#1f3a68", ROYAL = "#17305a", GOLD = "#d6a93a", STEEL = "#5d6670", IRON = "#22262b";

export const NATION_ICONS: Record<string, string> = {
  // 紅の角丸の地。白い波 2 本と、その上の細い弧(円は塗らない)
  "nation:JP": `<rect x="2" y="2" width="20" height="20" rx="5" fill="${RED}" ${stroke}/><path d="M5.2 15.4c1.6-1.8 3.2-1.8 4.8 0s3.2 1.8 4.8 0 3.2-1.8 4.4-.4M5.2 19c1.6-1.8 3.2-1.8 4.8 0s3.2 1.8 4.8 0 3.2-1.8 4.4-.4" fill="none" stroke="${WHITE}" stroke-width="1.7" stroke-linecap="round"/><path d="M7.4 11.6a5.2 5.2 0 0 1 9.2 0" fill="none" stroke="${WHITE}" stroke-width="1.7" stroke-linecap="round"/>`,
  // 紺の五角形の盾。白い横線 3 本
  "nation:US": `<path d="M12 2.2 21 5v9.2c0 3.4-3.6 6-9 7.6-5.4-1.6-9-4.2-9-7.6V5z" fill="${NAVY}" ${stroke}/><path d="M6.4 8.6h11.2M6 12.2h12M7 15.8h10" fill="none" stroke="${WHITE}" stroke-width="1.8" stroke-linecap="round"/>`,
  // 紺の円。金の錨
  "nation:UK": `<circle cx="12" cy="12" r="10" fill="${ROYAL}" ${stroke}/><circle cx="12" cy="7" r="1.6" fill="none" stroke="${GOLD}" stroke-width="1.5"/><path d="M12 8.6V18M8.6 11h6.8M5.6 13.4c.4 3.2 3 5 6.4 5s6-1.8 6.4-5" fill="none" stroke="${GOLD}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  // 灰の六角形(鋼板)。頂点のリベット 6 つ、中央に細い六角の溝
  "nation:DE": `<path d="M12 1.8 20.8 6.9v10.2L12 22.2 3.2 17.1V6.9z" fill="${STEEL}" ${stroke}/><path d="M12 7 16.4 9.5v5L12 17 7.6 14.5v-5z" fill="none" stroke="${IRON}" stroke-width="1.6" stroke-linejoin="round"/><g fill="${IRON}"><circle cx="12" cy="3.9" r=".9"/><circle cx="19" cy="7.9" r=".9"/><circle cx="19" cy="16.1" r=".9"/><circle cx="12" cy="20.1" r=".9"/><circle cx="5" cy="16.1" r=".9"/><circle cx="5" cy="7.9" r=".9"/></g><path d="M5.8 6.6 12 3" fill="none" stroke="#ffffff" stroke-width="1" stroke-linecap="round" opacity=".35"/>`,
};

