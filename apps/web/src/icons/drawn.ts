/**
 * 描いてある絵(24×24 の格子の中身)。外部の画像は使わない。
 * 様式(P1 で確定): 暗い輪郭(L)+ 明るい塗り + 白い小さなハイライト。線だけの絵は、太い暗い線の上に細い明るい線を重ねて輪郭にする。
 * 新しく描いたら、PENDING(pending.ts)から ID を外す。
 */
export const L = "#0a2038"; // 輪郭
export const HI = "#ffffff"; // ハイライト
const stroke = `stroke="${L}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"`;
/** 線だけの絵の輪郭(太い暗い線)と芯(細い明るい線) */
const line = (d: string, color: string, w = 2) => `<path d="${d}" fill="none" stroke="${L}" stroke-width="${w + 2.6}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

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
};
