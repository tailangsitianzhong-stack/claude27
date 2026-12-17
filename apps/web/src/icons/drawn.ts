/**
 * 描いてある絵(24×24 の格子の中身)。外部の画像は使わない。
 * 様式(P1 で確定): 暗い輪郭(L)+ 明るい塗り + 白い小さなハイライト。線だけの絵は、太い暗い線の上に細い明るい線を重ねて輪郭にする。
 * 新しく描いたら、PENDING(pending.ts)から ID を外す。
 */
export const L = "#0a2038"; // 輪郭
export const HI = "#ffffff"; // ハイライト
export const stroke = `stroke="${L}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"`;
/** 線だけの絵の輪郭(太い暗い線)と芯(細い明るい線) */
export const line = (d: string, color: string, w = 2) => `<path d="${d}" fill="none" stroke="${L}" stroke-width="${w + 2.6}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

/** 鉱山の岩山(色の違う鉱石を上に置く) */
const mound = `<path d="M1.8 20.6 8.2 8.8l3.4 4.2 2.8-3.4 7.8 11z" fill="#8d6e63" ${stroke}/><path d="M8.2 8.8 6 12.8M14.4 9.6l1.4 3" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".45"/>`;
const nugget = (d: string, fill: string) => `<path d="${d}" fill="${fill}" stroke="${L}" stroke-width="1.1" stroke-linejoin="round"/>`;
/** 小さな艦影(艦隊・撃沈の絵) */
export const hull = (x: number, y: number, s: number, fill: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 6h14l-2.4 4.4H2.2z" fill="${fill}" ${stroke}/><path d="M3.8 2.8h5.8V6H3.8z" fill="#eceff1" ${stroke}/><path d="M5.6 0h2v2.8h-2z" fill="#ffb74d" ${stroke}/></g>`;
/** 回る矢印(右回り)。左回りは鏡に写す */
const rotCw = `${line("M19.2 12a7.2 7.2 0 1 1-2.3-5.3", "#e8f1fa", 2.2)}${line("M17.6 2.6v4.6H13", "#e8f1fa", 2.2)}`;

export const DRAWN: Record<string, string> = {
  // 金貨: 縁のある丸い硬貨
  "res:gold": `<circle cx="12" cy="12" r="9.2" fill="#f5c518" ${stroke}/><circle cx="12" cy="12" r="5.8" fill="#ffd95a" stroke="#b8860b" stroke-width="1.3"/><path d="M8.4 8.6a5 5 0 0 1 3-1.3" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round"/><path d="M12 9.4v5.2M10.2 11.2h3.6" stroke="#b8860b" stroke-width="1.3" stroke-linecap="round"/>`,
  // 鉄: 台形のインゴット(上面が明るい)
  "res:iron": `<path d="M2.8 17.2 5.6 9.4h12.8l2.8 7.8z" fill="#9aa4b2" ${stroke}/><path d="M5.6 9.4 7.6 5.6h8.8l2 3.8z" fill="#d5dbe3" ${stroke}/><path d="M7.4 13.2h9.2" stroke="${HI}" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>`,
  // 火薬: 導火線つきの樽
  "res:powder": `<path d="M12 6.8c.2-2 1.6-3 3.4-3.2" fill="none" stroke="${L}" stroke-width="3.6" stroke-linecap="round"/><path d="M12 6.8c.2-2 1.6-3 3.4-3.2" fill="none" stroke="#c9b28a" stroke-width="1.6" stroke-linecap="round"/><path d="m16.8 1.6.7 1.5 1.6.3-1.2 1.1.3 1.6-1.4-.8-1.4.8.3-1.6-1.2-1.1 1.6-.3z" fill="#ffd54f" stroke="#e8743b" stroke-width=".8"/><path d="M6 8.2c0-1.2 2.7-2 6-2s6 .8 6 2v10c0 1.2-2.7 2.2-6 2.2s-6-1-6-2.2z" fill="#c2662d" ${stroke}/><path d="M6 11.2c0 1.2 2.7 2 6 2s6-.8 6-2M6 15.4c0 1.2 2.7 2 6 2s6-.8 6-2" fill="none" stroke="#7a3b14" stroke-width="1.3"/><path d="M8 9.4v8.4" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".55"/>`,
  // HP: ハート
  "stat:hp": `<path d="M12 20.6C4.6 15.6 3 11.6 3 8.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 9 1.8c0 2.8-1.6 6.8-9 11.8z" fill="#ef5350" ${stroke}/><path d="M6.2 8.8c0-1.3.9-2.3 2.2-2.4" fill="none" stroke="${HI}" stroke-width="1.4" stroke-linecap="round" opacity=".85"/>`,
  // ATK: 砲弾(弾頭 + 銅の帯)
  "stat:atk": `<path d="M12 2.2c3 2.7 4.4 5.6 4.4 8.8v8.6a1 1 0 0 1-1 1H8.6a1 1 0 0 1-1-1V11c0-3.2 1.4-6.1 4.4-8.8z" fill="#ffb74d" ${stroke}/><path d="M7.6 15.2h8.8v2.4H7.6z" fill="#a1623a" stroke="${L}" stroke-width="1.2"/><path d="M10 6.4c-.6 1-.9 2-.9 3.2" fill="none" stroke="${HI}" stroke-width="1.4" stroke-linecap="round" opacity=".85"/>`,
  // ARM: 盾
  "stat:arm": `<path d="M12 2.4 20 5.4v6.4c0 5-3.8 8.2-8 9.8-4.2-1.6-8-4.8-8-9.8V5.4z" fill="#64b5f6" ${stroke}/><path d="M12 2.4v19.2c4.2-1.6 8-4.8 8-9.8V5.4z" fill="#3f8fd2" opacity=".55"/><path d="M12 2.4 20 5.4v6.4c0 5-3.8 8.2-8 9.8-4.2-1.6-8-4.8-8-9.8V5.4z" fill="none" ${stroke}/><path d="M7 7.2v4.4" stroke="${HI}" stroke-width="1.4" stroke-linecap="round" opacity=".85"/>`,
  // 射程: 照準(円 + 十字 + 中心の赤い点)
  "stat:rng": `${line("M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6z", "#e8f1fa", 1.6)}${line("M12 0.8v6M12 17.2v6M0.8 12h6M17.2 12h6", "#e8f1fa", 1.6)}<circle cx="12" cy="12" r="2.2" fill="#ef5350" stroke="${L}" stroke-width="1.2"/>`,
  // 移動力: 進む向きの二重の山形(航跡)
  "stat:mov": `${line("M4.6 5.6 11 12l-6.4 6.4", "#4dd0e1", 2.4)}${line("M12 5.6 18.4 12 12 18.4", "#80deea", 2.4)}`,
  // 火薬の消費: 小さな火薬樽 + 弾(撃つのに火薬が要る)
  "stat:powder": `<path d="M4.6 8c0-1.1 2.4-1.9 5.4-1.9s5.4.8 5.4 1.9v9.2c0 1.1-2.4 2-5.4 2s-5.4-.9-5.4-2z" fill="#c2662d" ${stroke}/><path d="M4.6 11c0 1.1 2.4 1.9 5.4 1.9s5.4-.8 5.4-1.9" fill="none" stroke="#7a3b14" stroke-width="1.2"/><path d="M17.4 7.4h4.6M17.4 11h4.6M17.4 14.6h4.6" stroke="${L}" stroke-width="3.2" stroke-linecap="round"/><path d="M17.4 7.4h4.6M17.4 11h4.6M17.4 14.6h4.6" stroke="#ffb74d" stroke-width="1.4" stroke-linecap="round"/>`,
  // 不明: 点線の四角(絵がまだない物の代わり)
  "ui:unknown": `<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="3" fill="#1d3550" stroke="#7f9db6" stroke-width="1.5" stroke-dasharray="2.6 2.2"/><path d="M9.6 9.4a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.2.9-1.2 1.8" fill="none" stroke="#b7cfe4" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1" fill="#b7cfe4"/>`,
  // ---- 状態・指標
  // ラウンド: ひと回りする二本の矢印
  "st:round": `${line("M4.8 10.6a7.4 7.4 0 0 1 12.8-4", "#80deea", 2)}${line("M18.4 2.8v4h-4", "#80deea", 2)}${line("M19.2 13.4a7.4 7.4 0 0 1-12.8 4", "#80deea", 2)}${line("M5.6 21.2v-4h4", "#80deea", 2)}`,
  // 持ち時間: ストップウォッチ
  "st:time": `<path d="M10 1.8h4v2.6h-4z" fill="#ffb74d" ${stroke}/><circle cx="12" cy="13.6" r="8.2" fill="#e8f1fa" ${stroke}/><path d="M12 13.6V8.4M12 13.6l3.4 2.2" stroke="${L}" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="13.6" r="1.3" fill="#ef5350"/><path d="M6.4 11a6 6 0 0 1 2.6-3.2" fill="none" stroke="#9ec3e6" stroke-width="1.4" stroke-linecap="round"/>`,
  // 艦隊: 前後に並んだ二隻
  "st:fleet": `${hull(9.2, 2.6, 0.92, "#78909c")}${hull(1.4, 9.6, 1, "#b0bec5")}`,
  // 指揮官の Lv: 階級章の山形 3 本
  "st:level": `${line("M5.6 9 12 4.6 18.4 9", "#ffd166", 2.4)}${line("M5.6 14 12 9.6 18.4 14", "#ffd166", 2.4)}${line("M5.6 19 12 14.6 18.4 19", "#ffd166", 2.4)}`,
  // 撃沈数: 傾いて沈む艦と波
  "st:kills": `<g transform="rotate(-26 12 12)">${hull(4.4, 4.4, 1.1, "#ef5350")}</g><path d="M1 16.4c1.8-1.3 3.2-1.3 5 0s3.2 1.3 5 0 3.2-1.3 5 0 3.2 1.3 5 0 1.6-1.2 2-1.2V23H1z" fill="#1e88e5" stroke="${L}" stroke-width="1.4" stroke-linejoin="round"/><path d="M3.4 19.4h3M10 20.4h4" stroke="#90caf9" stroke-width="1.2" stroke-linecap="round"/>`,
  // 待ち時間(建造・スキルの残り): 砂時計
  "st:cooldown": `<path d="M7 4.6h10c0 4-3.4 5.4-3.4 7.4s3.4 3.4 3.4 7.4H7c0-4 3.4-5.4 3.4-7.4S7 8.6 7 4.6z" fill="#e3f2fd" ${stroke}/><path d="M8.8 6.6h6.4c-.6 1.8-2.4 2.8-3.2 4-.8-1.2-2.6-2.2-3.2-4zM8.6 18.6c.4-1.9 2.2-2.8 3.4-3.4 1.2.6 3 1.5 3.4 3.4z" fill="#ffd166"/><path d="M5 2.4h14v2.4H5zM5 19.2h14v2.4H5z" fill="#a1623a" ${stroke}/>`,
  // 行動済み: 灰色の丸にチェック
  "st:acted": `<circle cx="12" cy="12" r="9" fill="#78909c" ${stroke}/><path d="m7.4 12.4 3.1 3.1 6.1-6.4" fill="none" stroke="${HI}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  // 負傷: 白い丸に赤十字
  "st:injured": `<circle cx="12" cy="12" r="9.2" fill="#fafafa" ${stroke}/><path d="M10 5.6h4V10h4.4v4H14v4.4h-4V14H5.6v-4H10z" fill="#e53935" stroke="${L}" stroke-width="1.1" stroke-linejoin="round"/>`,
  // 回線が切れた: 電波の弧に斜線
  "st:offline": `${line("M3.4 9.8a12.2 12.2 0 0 1 17.2 0", "#90a4ae", 2)}${line("M6.8 13.4a7.4 7.4 0 0 1 10.4 0", "#90a4ae", 2)}<circle cx="12" cy="17.6" r="2" fill="#90a4ae" stroke="${L}" stroke-width="1.2"/>${line("M4.2 3.4 19.8 20.6", "#ef5350", 2.2)}`,
  // CPU: 足の生えた半導体の板
  "st:cpu": `${line("M9 6V2.6M12 6V2.6M15 6V2.6M9 21.4V18M12 21.4V18M15 21.4V18M6 9H2.6M6 12H2.6M6 15H2.6M21.4 9H18M21.4 12H18M21.4 15H18", "#cfd8dc", 1.3)}<rect x="5.6" y="5.6" width="12.8" height="12.8" rx="2" fill="#26a69a" ${stroke}/><rect x="9" y="9" width="6" height="6" rx="1" fill="#80cbc4" stroke="${L}" stroke-width="1.1"/>`,
  // ---- 操作
  // 戦場の霧(任意ルール): 霧の帯に半分隠れた艦影
  "ui:fog": `${hull(4.4, 6.4, 1.1, "#78909c")}<path d="M2.4 13.6c2.4-1.2 4.4 1.2 6.8 0s4.4 1.2 6.8 0 3.4.4 5.6 0v3.2c-2.2.4-3.4-.4-5.6 0s-4.4-1.2-6.8 0-4.4-1.2-6.8 0z" fill="#cfd8dc" ${stroke}/><path d="M4 18.6c2.4-1.2 4.4 1.2 6.8 0s4.4 1.2 6.8 0 1.8.4 3 0v2.8c-1.2.4-1.8-.4-3 0s-4.4-1.2-6.8 0-4.4-1.2-6.8 0z" fill="#b0bec5" ${stroke}/>`,
  // 効果音: スピーカー(オン = 音の波、オフ = 赤い斜線)
  "ui:sound-on": `<path d="M3.6 9.4h3.6L12.4 5v14l-5.2-4.4H3.6z" fill="#e8f1fa" ${stroke}/>${line("M15.6 9.2a4.2 4.2 0 0 1 0 5.6", "#e8f1fa", 2)}${line("M18.2 6.6a8 8 0 0 1 0 10.8", "#e8f1fa", 2)}`,
  "ui:sound-off": `<path d="M3.6 9.4h3.6L12.4 5v14l-5.2-4.4H3.6z" fill="#90a4ae" ${stroke}/>${line("M16 9.4l5 5.2M21 9.4l-5 5.2", "#ef5350", 2.2)}`,
  "ui:menu": line("M4.4 6.4h15.2M4.4 12h15.2M4.4 17.6h15.2", "#e8f1fa", 2.4),
  "ui:info": `<circle cx="12" cy="12" r="9.4" fill="#42a5f5" ${stroke}/><circle cx="12" cy="7.4" r="1.6" fill="${HI}"/><path d="M12 11v6.6" stroke="${HI}" stroke-width="2.8" stroke-linecap="round"/>`,
  "ui:rotr": rotCw,
  "ui:rotl": `<g transform="matrix(-1 0 0 1 24 0)">${rotCw}</g>`,
  // 選択の解除: 丸に ×
  // 鉱山の占領: 岩場に立てた旗(人は描かない)
  "ui:capture": `<path d="M3.2 21h17.6" stroke="${L}" stroke-width="4.4" stroke-linecap="round"/><path d="M3.2 21h17.6" stroke="#b08968" stroke-width="2.2" stroke-linecap="round"/><path d="M7.4 21V3.4" stroke="${L}" stroke-width="4.2" stroke-linecap="round"/><path d="M7.4 21V3.4" stroke="#eceff1" stroke-width="2" stroke-linecap="round"/><path d="M8.4 4.2c3.6-1.8 5.6 1.6 9.2 0 .8-.4 1.6-.4 2.2-.2v8.2c-.6-.2-1.4-.2-2.2.2-3.6 1.8-5.6-1.6-9.2 0z" fill="#ff7043" ${stroke}/>`,
  "ui:clear": `<circle cx="12" cy="12" r="9.2" fill="#546e7a" ${stroke}/><path d="m8.4 8.4 7.2 7.2m0-7.2-7.2 7.2" stroke="${HI}" stroke-width="2.4" stroke-linecap="round"/>`,
  // ターン終了: 次へ(三角 + 縦棒)
  "ui:endturn": `<path d="M4.6 4.8 15.2 12 4.6 19.2z" fill="${HI}" ${stroke}/><rect x="16.2" y="4.8" width="3.4" height="14.4" rx=".8" fill="${HI}" ${stroke}/>`,
  // 造船: 金槌
  "ui:build": `<g transform="rotate(40 12 12)"><rect x="10.6" y="8" width="2.8" height="14" rx="1" fill="#a1623a" ${stroke}/><path d="M5 3.2h11.4l2.6 1.6v2.8H5z" fill="#b0bec5" ${stroke}/><path d="M6.6 4.8h7" stroke="${HI}" stroke-width="1.2" stroke-linecap="round" opacity=".8"/></g>`,
  // 市場: 天秤
  "ui:market": `<path d="M11 5.6h2v12.6h-2z" fill="#a1623a" ${stroke}/><path d="M6.6 21.2h10.8l-1.6-3H8.2z" fill="#a1623a" ${stroke}/><path d="M5.2 7.2 2.4 13.6M5.2 7.2 8 13.6M18.8 7.2 16 13.6M18.8 7.2l2.8 6.4" stroke="${L}" stroke-width="1.1"/>${line("M4 7.2h16", "#ffd166", 1.8)}<circle cx="12" cy="5" r="1.8" fill="#ffd166" stroke="${L}" stroke-width="1.3"/><path d="M1.4 13.6h8a4 4 0 0 1-8 0zM14.6 13.6h8a4 4 0 0 1-8 0z" fill="#ffd166" ${stroke}/>`,
  // 手札: 扇に広げた 3 枚の札
  "ui:hand": `<rect x="7.6" y="4.4" width="8.8" height="13" rx="1.4" fill="#90caf9" ${stroke} transform="rotate(-22 12 20)"/><rect x="7.6" y="4.4" width="8.8" height="13" rx="1.4" fill="#ffe082" ${stroke} transform="rotate(22 12 20)"/><rect x="7.6" y="3.6" width="8.8" height="13.4" rx="1.4" fill="#fafafa" ${stroke}/><path d="m12 7.4 2.2 2.8-2.2 2.8-2.2-2.8z" fill="#ef5350" stroke="${L}" stroke-width="1"/>`,
  // 指揮官: 海軍の制帽(人は描かない)
  "ui:commander": `<path d="M2.8 11c0-3.4 4.2-5.8 9.2-5.8s9.2 2.4 9.2 5.8c0 1-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.6-1.6-1.6z" fill="#fafafa" ${stroke}/><path d="M4.4 12.6h15.2v3H4.4z" fill="#1a237e" ${stroke}/><path d="M5.8 14.1h12.4" stroke="#ffd166" stroke-width="1"/><path d="M4.4 15.6h15.2c-1.2 2.8-4.4 3.8-7.6 3.8s-6.4-1-7.6-3.8z" fill="#263238" ${stroke}/><circle cx="12" cy="9.8" r="2" fill="#ffd166" stroke="${L}" stroke-width="1.1"/><path d="M6 9.4c.6-1.4 2-2.4 3.6-2.8" fill="none" stroke="#cfd8dc" stroke-width="1.2" stroke-linecap="round"/>`,
  // 売る: 値札
  "ui:sell": `<path d="M2.8 11.4V4.2a1.4 1.4 0 0 1 1.4-1.4h7.2l9.8 9.8-8.6 8.6z" fill="#ffd166" ${stroke}/><circle cx="7.4" cy="7.4" r="1.7" fill="${L}"/><path d="M10.4 13.4l3-3M12.6 15.6l3-3" stroke="#b8860b" stroke-width="1.4" stroke-linecap="round"/>`,
  // ---- 盤面の物
  "map:mine-gold": `${mound}${nugget("M6.4 17.8l1.6-2.2 2.2.6.4 2-2 1.2z", "#f5c518")}${nugget("M12.8 16.8l1.4-2 2 .8-.2 2-1.8.8z", "#f5c518")}${nugget("M9.8 13.6l1-1.4 1.4.5-.1 1.4-1.3.5z", "#ffd95a")}`,
  "map:mine-iron": `${mound}${nugget("M6.4 17.8l1.6-2.2 2.2.6.4 2-2 1.2z", "#cfd8dc")}${nugget("M12.8 16.8l1.4-2 2 .8-.2 2-1.8.8z", "#9aa4b2")}${nugget("M9.8 13.6l1-1.4 1.4.5-.1 1.4-1.3.5z", "#cfd8dc")}`,
  // 大鉱脈: 金と紫の結晶、きらめき
  "map:mine-rich": `${mound}${nugget("M10.4 19.4 8.8 15.2l2.6-4.2 2.6 4.2-1.6 4.2z", "#ba68c8")}${nugget("M5.2 18.6l1.4-2 2 .6.3 1.8-1.8 1z", "#f5c518")}${nugget("M14.6 18l1.4-2 2 .8-.2 1.8-1.8.8z", "#4dd0e1")}<path d="m18.6 1.8.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="#fff59d" stroke="${L}" stroke-width=".9" stroke-linejoin="round"/>`,
  // 宝箱
  "map:chest": `<path d="M2.8 11h18.4v8.4a1.2 1.2 0 0 1-1.2 1.2H4a1.2 1.2 0 0 1-1.2-1.2z" fill="#a1623a" ${stroke}/><path d="M2.8 11V8.6C2.8 5.4 6.2 3.8 12 3.8s9.2 1.6 9.2 4.8V11z" fill="#c17d48" ${stroke}/><path d="M7.2 4.4v16.2M16.8 4.4v16.2" stroke="#ffd166" stroke-width="1.8"/><path d="M2.8 11h18.4" stroke="${L}" stroke-width="1.5"/><rect x="10.2" y="9.2" width="3.6" height="4.4" rx=".8" fill="#ffd166" stroke="${L}" stroke-width="1.2"/><path d="M4.6 7.4c.8-1.2 2-1.8 3.6-2" fill="none" stroke="${HI}" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>`,
  // 機雷: 角の生えた球
  "map:trap": `${line("M12 7V3.6M7 9.2 4.6 7.2M17 9.2l2.4-2M6 13.6H3M18 13.6h3M12 19.8v2.6", "#90a4ae", 1.4)}<circle cx="12" cy="13.4" r="6.4" fill="#37474f" ${stroke}/>${[[12, 3.4], [4.4, 7], [19.6, 7], [2.8, 13.6], [21.2, 13.6]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.4" fill="#ef5350" stroke="${L}" stroke-width="1"/>`).join("")}<path d="M8.8 11.6a3.8 3.8 0 0 1 2.4-2.2" fill="none" stroke="${HI}" stroke-width="1.3" stroke-linecap="round" opacity=".6"/>`,
  // 母港: 錨
  // 発見(霧の中で敵艦を見つけた): ギザギザの吹き出しに「!」
  "map:spotted": `<path d="m12 1.8 2.2 4.4 4.8-1.6-1.2 4.8 4.4 2.6-4.4 2.6 1.2 4.8-4.8-1.6L12 22.2l-2.2-4.4-4.8 1.6 1.2-4.8L1.8 12l4.4-2.6L5 4.6l4.8 1.6z" fill="#ffca28" ${stroke}/><path d="M12 7.6v5.6" stroke="#bf360c" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="16.4" r="1.5" fill="#bf360c"/>`,
  "map:hq": `${line("M12 6.8v13.6M7.8 9.8h8.4M4.2 13.2c.6 4.2 3.6 7.2 7.8 7.2s7.2-3 7.8-7.2", "#ffd166", 2.2)}${line("M2.4 15.4 4.2 13l2.4 1.4M21.6 15.4 19.8 13l-2.4 1.4", "#ffd166", 2.2)}<circle cx="12" cy="4.4" r="2.2" fill="none" stroke="${L}" stroke-width="4.4"/><circle cx="12" cy="4.4" r="2.2" fill="none" stroke="#ffd166" stroke-width="1.8"/>`,
};
