/**
 * 指揮官・スキル・系統・特性の絵(手描き SVG、24×24)。
 * 人は描かない(docs/m5-2-icons-plan.md §7)。指揮官は帽子・ヘルメット・肩章などの象徴と、系統の色の背景で見分ける。
 */
import { HI, L, hull, line, stroke } from "./drawn";
import { CARD_ICONS, shell, sprite } from "./drawnCards";

/** 系統の色 */
const THEME = { attack: "#e53935", economy: "#f9a825", mobility: "#00acc1", defense: "#1e88e5", intel: "#8e24aa", raid: "#6d4c41" } as const;
/** 指揮官の絵の背景(系統の色を暗くしたもの) */
const BG = { gunnery: "#b71c1c", supply: "#8d6e00", assault: "#bf360c", defense: "#1565c0", intel: "#6a1b9a", pirate: "#4e342e" } as const;

const badge = (fill: string, inner: string) => `<circle cx="12" cy="12" r="9.8" fill="${fill}" ${stroke}/>${inner}<path d="M6.4 8.2a6.6 6.6 0 0 1 3-3" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round" opacity=".45"/>`;
const backdrop = (fill: string) => `<rect x="1.2" y="1.2" width="21.6" height="21.6" rx="4.6" fill="${fill}" ${stroke}/><circle cx="12" cy="13" r="8.4" fill="${HI}" opacity=".12"/>`;
/** 制帽(色違い) */
const cap = (top: string, band: string, visor: string) =>
  `<path d="M2.8 11c0-3.4 4.2-5.8 9.2-5.8s9.2 2.4 9.2 5.8c0 1-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.6-1.6-1.6z" fill="${top}" ${stroke}/><path d="M4.4 12.6h15.2v3H4.4z" fill="${band}" ${stroke}/><path d="M5.8 14.1h12.4" stroke="#ffd166" stroke-width="1"/><path d="M4.4 15.6h15.2c-1.2 2.8-4.4 3.8-7.6 3.8s-6.4-1-7.6-3.8z" fill="${visor}" ${stroke}/><circle cx="12" cy="9.8" r="2" fill="#ffd166" stroke="${L}" stroke-width="1.1"/>`;
const star = (x: number, y: number, r: number, fill: string) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    return `${(x + Math.cos(a) * rr).toFixed(2)} ${(y + Math.sin(a) * rr).toFixed(2)}`;
  });
  return `<path d="M${pts.join("L")}z" fill="${fill}" stroke="${L}" stroke-width="1" stroke-linejoin="round"/>`;
};
const W = `fill="${HI}"`;

export const CMD_ICONS: Record<string, string> = {
  // ---- 系統(丸い紋章)
  "theme:attack": badge(THEME.attack, `<path d="M12 4.8l1.6 3.6 3.8-1.4-1.4 3.8 3.6 1.6-3.6 1.6 1.4 3.8-3.8-1.4L12 19.2l-1.6-3.6-3.8 1.4 1.4-3.8L4.4 12l3.6-1.6-1.4-3.8 3.8 1.4z" ${W}/>`),
  "theme:economy": badge(THEME.economy, `<circle cx="12" cy="12" r="5" fill="none" stroke="${HI}" stroke-width="2"/><path d="M12 9.4v5.2M10 11.2h4" stroke="${HI}" stroke-width="1.6" stroke-linecap="round"/>`),
  "theme:mobility": badge(THEME.mobility, `<path d="M7.2 7.6l4.4 4.4-4.4 4.4M12.4 7.6l4.4 4.4-4.4 4.4" fill="none" stroke="${HI}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  "theme:defense": badge(THEME.defense, `<path d="M12 5.6l5.6 2.1v4c0 3.4-2.6 5.4-5.6 6.6-3-1.2-5.6-3.2-5.6-6.6v-4z" ${W}/>`),
  "theme:intel": badge(THEME.intel, `<g transform="rotate(-28 12 11)"><path d="M4.6 9.8h3.8v2.8H4.6zM8.4 9.2h5v4H8.4zM13.4 8.4h5v5.6h-5z" ${W}/></g><path d="M11.4 13.6 9 18.4M11.4 13.6l2.4 4.8" stroke="${HI}" stroke-width="1.5" stroke-linecap="round"/>`),
  "theme:raid": badge(THEME.raid, `<path d="M13.6 4.6 7.8 13h3.8l-1.4 6.4 6.2-8.8h-3.8z" ${W}/>`),

  // ---- 指揮官(人は描かない。帽子などの象徴 + 背景色)
  // 砲術の鬼: 交差した砲身 + 制帽
  "cmd:gunnery": `${backdrop(BG.gunnery)}${line("M3.6 3.6 10.4 10.4M20.4 3.6l-6.8 6.8", "#b0bec5", 2.4)}<g transform="translate(1.2 4.4) scale(.9)">${cap("#fafafa", "#1a237e", "#263238")}</g>`,
  // 補給の達人: 作業帽 + 積んだ金貨
  "cmd:supply": `${backdrop(BG.supply)}<g transform="translate(.4 .8) scale(.78)">${cap("#d7c49e", "#6d4c41", "#4e342e")}</g>${[19.2, 17, 14.8].map((y) => `<ellipse cx="17" cy="${y}" rx="4" ry="1.7" fill="#f5c518" ${stroke}/>`).join("")}`,
  // 突撃提督: 二角帽 + 赤い羽根飾り
  "cmd:assault": `${backdrop(BG.assault)}<path d="M12.2 9.2c-1.8-2.8-1-5.6 2-6.8.4 2.6-.4 4.8-2 6.8z" fill="#ef5350" stroke="${L}" stroke-width="1.1" stroke-linejoin="round"/><path d="M1.8 17C4 10.8 8 7.6 12 7.6s8 3.2 10.2 9.4c-3-1.6-6.4-2.4-10.2-2.4s-7.2.8-10.2 2.4z" fill="#263238" ${stroke}/><path d="M3.4 15.8c2.6-1.2 5.4-1.8 8.6-1.8s6 .6 8.6 1.8" fill="none" stroke="#ffd166" stroke-width="1.3" stroke-linecap="round"/><circle cx="12" cy="11.4" r="2" fill="#e53935" stroke="${L}" stroke-width="1"/><circle cx="12" cy="11.4" r=".8" fill="${HI}"/>`,
  // 守りの名将: 鉄兜 + 盾の記章
  "cmd:defense": `${backdrop(BG.defense)}<path d="M4 16c0-5.4 3.6-9.2 8-9.2s8 3.8 8 9.2z" fill="#90a4ae" ${stroke}/><rect x="2.4" y="15.6" width="19.2" height="2.8" rx="1.4" fill="#607d8b" ${stroke}/><path d="M12 9.4l2.6 1v1.8c0 1.6-1.2 2.6-2.6 3.2-1.4-.6-2.6-1.6-2.6-3.2v-1.8z" fill="#ffd166" stroke="${L}" stroke-width="1"/><path d="M6.6 12.6c.4-1.8 1.4-3.2 2.8-4" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round" opacity=".7"/>`,
  // 智将: 伸ばした望遠鏡 + 星(遠くを見通す)
  "cmd:intel": `${backdrop(BG.intel)}${star(6.4, 6.6, 3.4, "#ffd54f")}<g transform="rotate(-32 12 13)"><path d="M3.2 11.4h4.4v3.4H3.2z" fill="#ffd166" ${stroke}/><path d="M7.6 10.8h5.4v4.6H7.6z" fill="#ffb300" ${stroke}/><path d="M13 10h7.4v6.2H13z" fill="#ffd166" ${stroke}/><path d="M14.4 11.6h4.6" stroke="${HI}" stroke-width="1.1" stroke-linecap="round" opacity=".8"/></g>${line("M11.6 15.6 8.8 21M11.6 15.6l2.8 5.4", "#cfd8dc", 1.2)}`,
  // 海賊上がり: 三角帽 + 後ろで交差した刀
  "cmd:pirate": `${backdrop(BG.pirate)}${line("M3.4 20.6 18.6 4.4M20.6 20.6 5.4 4.4", "#cfd8dc", 1.6)}${line("M2.6 18.4l3 3M21.4 18.4l-3 3", "#ffd166", 1.6)}<path d="M6.6 10.4c.8-2.2 3-3.6 5.4-3.6s4.6 1.4 5.4 3.6c-3.4 1.4-7.4 1.4-10.8 0z" fill="#37474f" ${stroke}/><path d="M1.8 14.8 6.4 10c3.4 1.6 7.8 1.6 11.2 0l4.6 4.8c-2.6 2.6-6.2 3.8-10.2 3.8s-7.6-1.2-10.2-3.8z" fill="#212121" ${stroke}/><path d="M3 14.8c2.4 2 5.6 3 9 3s6.6-1 9-3" fill="none" stroke="#ffd166" stroke-width="1.2" stroke-linecap="round"/>`,

  // ---- スキル
  // 集中砲火: 的 + 集まる線
  "skill:gunnery": `${line("M2 3.4l3.4 3.2M22 3.4l-3.4 3.2M12 .8v2.8", "#ffd54f", 1.5)}<circle cx="12" cy="13.6" r="8.4" fill="#ef5350" ${stroke}/><circle cx="12" cy="13.6" r="5.6" fill="#fafafa" stroke="${L}" stroke-width="1"/><circle cx="12" cy="13.6" r="2.8" fill="#ef5350" stroke="${L}" stroke-width="1"/>`,
  // 突貫工事: 金槌 + 早送り
  "skill:supply": `${sprite("ui:build", "translate(-1 -1.4) scale(.82)")}${line("M12.8 13.2l3.6 3.6-3.6 3.6M17.6 13.2l3.6 3.6-3.6 3.6", "#80deea", 2.2)}`,
  // 連続攻撃: 回る矢印の中の砲弾
  "skill:assault": `${sprite("st:round", "")}${shell(12, 12, 35, 0.6)}`,
  // 鉄壁: 城壁
  "skill:defense": `<path d="M2.6 4h3.8v3h3.6V4h4v3h3.6V4h3.8v16.4H2.6z" fill="#90a4ae" ${stroke}/><path d="M2.6 11.4h18.8M2.6 15.8h18.8M8.4 7v4.4M15.6 7v4.4M5.2 11.4v4.4M12 11.4v4.4M18.8 11.4v4.4M8.4 15.8v4.6M15.6 15.8v4.6" stroke="${L}" stroke-width="1.1"/><path d="M4.2 8.6h2.6" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,
  // 情報収集: 札 2 枚 + 緑の十字
  "skill:intel": `<rect x="3.4" y="5.4" width="9.4" height="13.6" rx="1.4" fill="#90caf9" ${stroke} transform="rotate(-14 8 12)"/><rect x="8" y="6.4" width="9.4" height="13.6" rx="1.4" fill="#fafafa" ${stroke}/><path d="m12.7 10.4 2 2.8-2 2.8-2-2.8z" fill="#8e24aa" stroke="${L}" stroke-width="1"/><circle cx="18.4" cy="5.8" r="4.4" fill="#43a047" ${stroke}/><path d="M18.4 3.6v4.4M16.2 5.8h4.4" stroke="${HI}" stroke-width="1.8" stroke-linecap="round"/>`,
  // 強奪: 鉱山に立てた黒い旗
  "skill:pirate": `${sprite("map:mine-gold", "translate(-1 2.2) scale(.9)")}<rect x="14.6" y="1.6" width="1.6" height="12.4" rx=".6" fill="#a1623a" stroke="${L}" stroke-width="1"/><path d="M16.2 2.2h6.2l-1.6 2.6 1.6 2.6h-6.2z" fill="#212121" ${stroke}/>`,

  // ---- 特性の紋章
  // 身軽: 羽根
  "trait:nimble": `<path d="M19.8 3.2C12 4.2 6.4 9.6 5 17.8l1.4 1.4c8.2-1.4 13.6-7 13.4-16z" fill="#e0f7fa" ${stroke}/><path d="M3.4 20.8 15.4 8.4M9 14.6l-1.4-3.4M11.6 12l-.8-3.6M9.6 15.2l3.4.6M12.4 12.4l3.4.4" fill="none" stroke="${L}" stroke-width="1.1" stroke-linecap="round"/>`,
  // 雷撃: 魚雷
  "trait:torpedo": CARD_ICONS["card:torpedo_warfare"]!,
  // 酸素魚雷: 雷撃の絵に、航跡の泡(酸素)を 3 つ
  "trait:oxygen_torpedo": `${CARD_ICONS["card:torpedo_warfare"]!}<circle cx="18.6" cy="5" r="1.6" fill="#e1f5fe" ${stroke}/><circle cx="21" cy="8.4" r="1.1" fill="#e1f5fe" ${stroke}/><circle cx="16.4" cy="2.6" r=".9" fill="#e1f5fe" ${stroke}/>`,
  // 護衛: 盾の中の艦
  "trait:escort": `${sprite("stat:arm", "translate(.6 .4) scale(.95)")}${hull(6.8, 7.8, 0.74, "#eceff1")}`,
  // T字戦法: T の字に並んだ艦列
  "trait:t_crossing": `<rect x="2" y="3.4" width="20" height="5.2" rx="2.6" fill="#b0bec5" ${stroke}/><rect x="9.4" y="10.6" width="5.2" height="11.4" rx="2.6" fill="#78909c" ${stroke}/>${line("M12 9v1.2", "#ef5350", 1.4)}<path d="M4.4 5.4h6" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".7"/>`,
  // 弩級の祖: 王冠
  "trait:dreadnought_origin": `<path d="M3.4 17.2 2.4 7.6l5.4 4.4L12 4.4l4.2 7.6 5.4-4.4-1 9.6z" fill="#ffd54f" ${stroke}/><rect x="3.4" y="17.2" width="17.2" height="3.2" rx=".8" fill="#ffb300" ${stroke}/><circle cx="12" cy="18.8" r="1" fill="#e53935"/><circle cx="7.4" cy="18.8" r=".9" fill="#1e88e5"/><circle cx="16.6" cy="18.8" r=".9" fill="#1e88e5"/>`,
  // 歴戦: 勲章
  "trait:veteran": `<path d="M6.6 2h4.4l1.4 7.2-3.4.6z" fill="#e53935" ${stroke}/><path d="M17.4 2H13l-1.4 7.2 3.4.6z" fill="#1e88e5" ${stroke}/><circle cx="12" cy="15.2" r="6" fill="#ffd54f" ${stroke}/>${star(12, 15.2, 3.4, "#ff8f00")}`,
  // 遠距離命中: 遠くの的へ伸びる点線
  "trait:long_range_hit": `<path d="M2.4 20.4 12.4 11" stroke="${L}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="2.4 2.6"/><path d="M2.4 20.4 12.4 11" stroke="#e8f1fa" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2.4 2.6"/><circle cx="16.8" cy="7.2" r="5.2" fill="#ef5350" ${stroke}/><circle cx="16.8" cy="7.2" r="2.8" fill="#fafafa"/><circle cx="16.8" cy="7.2" r="1.2" fill="#ef5350"/>`,
  // 巡洋戦艦: 進んでから撃つ(山形 → 砲弾)
  "trait:battlecruiser": `${line("M2.4 7.6 6.8 12l-4.4 4.4M7.4 7.6l4.4 4.4-4.4 4.4", "#4dd0e1", 2.2)}${shell(17.6, 12, 90, 0.72)}`,
  // 薄い甲板(弱点): 上から落ちる砲弾と、ひびの入った甲板
  "trait:thin_deck": `${shell(12, 7.4, 180, 0.66)}<path d="M2 15.2h20v4.4H2z" fill="#a1623a" ${stroke}/><path d="M10.4 15.2l1.8 2-1.2 2.4M13.6 15.2l-.8 1.6" fill="none" stroke="${L}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>${line("M5 12.4l1.4 1.4M19 12.4l-1.4 1.4", "#ef5350", 1.4)}`,
  // 連合艦隊旗艦: Z 旗(4 色の三角)
  "trait:combined_fleet_flagship": `<rect x="2.6" y="2" width="2.2" height="20" rx=".8" fill="#a1623a" ${stroke}/><path d="M4.8 3.4h16L12.8 9z" fill="#fdd835"/><path d="M4.8 3.4v11.2L12.8 9z" fill="#212121"/><path d="M20.8 3.4v11.2L12.8 9z" fill="#e53935"/><path d="M4.8 14.6h16L12.8 9z" fill="#1e88e5"/><path d="M4.8 3.4h16v11.2h-16z" fill="none" ${stroke}/>`,
  // 精密射撃: 照準 + 斜線の入った盾(装甲を無視)
  "trait:precision_fire": `${sprite("stat:rng", "translate(-.4 -.4) scale(.82)")}<path d="M18.6 13l3.6 1.4v2.8c0 2.4-1.6 3.8-3.6 4.6-2-.8-3.6-2.2-3.6-4.6v-2.8z" fill="#64b5f6" ${stroke}/>${line("M15 21.6l7.2-7.8", "#ef5350", 1.4)}`,
  // 全天候艦: 傘
  "trait:all_weather": `${line("M4 1.8l-.8 2.2M8.6 1.4l-.8 2.2M20 1.8l-.8 2.2", "#90caf9", 1.2)}<path d="M2.4 13C3.2 8 7.2 5 12 5s8.8 3 9.6 8z" fill="#ffb300" ${stroke}/><path d="M12 5v8M7.4 6.4c-1 1.8-1.4 4-1.4 6.6M16.6 6.4c1 1.8 1.4 4 1.4 6.6" fill="none" stroke="${L}" stroke-width="1.1"/>${line("M12 13v6.4a1.8 1.8 0 0 0 3.6 0", "#cfd8dc", 1.5)}`,
  // 不沈艦: 浮き輪
  "trait:unsinkable": `<circle cx="12" cy="12" r="6.6" fill="none" stroke="${L}" stroke-width="7.6"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#fafafa" stroke-width="4.8"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#e53935" stroke-width="4.8" stroke-dasharray="5.18 5.18" transform="rotate(-20 12 12)"/>`,
  // 降伏調印: 封蝋つきの文書
  "trait:surrender_signing": `<path d="M5 2.4h10.4L19 6v15.6H5z" fill="#fff8e1" ${stroke}/><path d="M15.4 2.4V6H19" fill="none" stroke="${L}" stroke-width="1.2" stroke-linejoin="round"/><path d="M7.6 8h6M7.6 11h8.6M7.6 14h5" stroke="#90a4ae" stroke-width="1.2" stroke-linecap="round"/><circle cx="15.2" cy="17.6" r="3.2" fill="#c62828" stroke="${L}" stroke-width="1.2"/><circle cx="15.2" cy="17.6" r="1.4" fill="none" stroke="#ef9a9a" stroke-width=".9"/>`,
  // 46cm 主砲: 大きな砲弾 + 周りに飛び散る
  "trait:main_gun_46cm": `${line("M2.6 5.6l2.2 1.8M21.4 5.6l-2.2 1.8M2.6 18.4l2.2-1.8M21.4 18.4l-2.2-1.8M1.6 12h2.4M20 12h2.4", "#ff8a65", 1.5)}${shell(12, 12, 0, 1.05)}`,
  // 高速戦艦: 艦 + 稲妻
  "trait:fast_battleship": `${hull(2.2, 9.6, 1.3, "#78909c")}<path d="M18.4 1.4 14.2 8h3l-1.4 4.6 5.2-7.2h-3l1.6-4z" fill="#ffd54f" stroke="${L}" stroke-width="1.1" stroke-linejoin="round"/>`,
};
