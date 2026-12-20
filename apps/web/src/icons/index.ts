/**
 * アイコンの入口(docs/m5-2-icons-plan.md)。
 *   icon("res:gold")                → <svg> の文字列(HTML に埋め込む)
 *   icon("res:gold", { size: 20 })  → 大きさ(px)を指定
 *   spriteMarkup()                  → すべての絵(<symbol>)。画面に 1 回だけ埋め込む(installSprite)
 * 絵がない ID は「不明」の絵になる(テストで、描き忘れ(PENDING に無い未描画)を検出する)。
 */
import { DRAWN as BASE_DRAWN } from "./drawn";
import { CARD_ICONS } from "./drawnCards";
import { CMD_ICONS } from "./drawnCmd";
import { NATION_ICONS } from "./drawnNations";
import { REFIT_ICONS } from "./drawnRefit";
import { iconLabel } from "./labels";
import { PENDING } from "./pending";
import { kindOf, requiredIds } from "./registry";
import { renderShipIcons } from "./shipIcons";

export { iconLabel } from "./labels";
/** 描いてある絵のすべて(基本 + カード + 指揮官・スキル・系統・特性 + 国の紋) */
const DRAWN: Record<string, string> = { ...BASE_DRAWN, ...CARD_ICONS, ...CMD_ICONS, ...NATION_ICONS, ...REFIT_ICONS };
export { DRAWN, PENDING };

const symbolId = (id: string) => `i-${id.replace(":", "-")}`;

/** 起動時に作る絵(艦: 3D モデルから)。ID → 画像(data URL) */
const GENERATED: Record<string, string> = {};
/** 起動時に作る絵の種類(PENDING には載せない) */
export const GENERATED_KINDS: readonly string[] = ["ship"];

/** 描いてある(または作ってある)か */
export const hasIcon = (id: string): boolean => id in DRAWN || id in GENERATED;

/** すべての絵を <symbol> にまとめたもの */
export function spriteMarkup(): string {
  const symbols = [
    ...Object.entries(DRAWN).map(([id, body]) => `<symbol id="${symbolId(id)}" viewBox="0 0 24 24">${body}</symbol>`),
    ...Object.entries(GENERATED).map(([id, url]) => `<symbol id="${symbolId(id)}" viewBox="0 0 24 24"><image href="${url}" width="24" height="24"/></symbol>`),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${symbols.join("")}</svg>`;
}

export interface IconOptions {
  /** 一辺の大きさ(px)。既定 20 */
  size?: number;
  /** 長押し・重ねたときに出す説明(省略すると名前)。false で出さない */
  tip?: string | false;
  /** 追加の class */
  cls?: string;
}

/** アイコンの <svg>。名前を読み上げ用(aria-label)と長押しの説明(data-tip)に付ける */
export function icon(id: string, opts: IconOptions = {}): string {
  const size = opts.size ?? 20;
  const use = hasIcon(id) ? id : "ui:unknown";
  const label = iconLabel(id).replace(/"/g, "&quot;");
  const tip = opts.tip === false ? "" : ` data-tip="${(opts.tip ?? label).replace(/"/g, "&quot;")}"`;
  return `<svg class="ic${opts.cls ? ` ${opts.cls}` : ""}" width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="${label}"${tip}><use href="#${symbolId(use)}"/></svg>`;
}

/** 絵 + 数字(資源・能力値の表示) */
/** 能力値 1 つ(絵 + 数 + 最大値)。名前は長押し・マウスを重ねると出る */
export function iconStat(id: string, value: string | number, max?: string | number, size = 16): string {
  return `<span class="sv">${icon(id, { size })}<b>${value}</b>${max !== undefined ? `<small>/${max}</small>` : ""}</span>`;
}
export function iconValue(id: string, value: string | number, opts: IconOptions = {}): string {
  return `<span class="icv">${icon(id, opts)}<b>${value}</b></span>`;
}

/** 画面に絵のスプライトを入れる(1 回だけ) */
export function installSprite(doc: Document = document): void {
  if (doc.getElementById("icon-sprite")) return;
  Object.assign(GENERATED, renderShipIcons()); // WebGL が使えなければ空(絵は「不明」になる)
  const host = doc.createElement("div");
  host.id = "icon-sprite";
  host.innerHTML = spriteMarkup();
  doc.body.prepend(host);
}

/** 描いてない ID(PENDING にも載っていないもの = 描き忘れ)。テストが使う */
export function missingIds(): string[] {
  return requiredIds().filter((id) => !hasIcon(id) && !PENDING.has(id) && !GENERATED_KINDS.includes(kindOf(id)));
}

// ------------------------------------------------------------ 長押し・重ねたときの説明

/**
 * data-tip を持つ要素: マウスは重ねると、タッチは 0.4 秒の長押しで、説明を出す。離すと(タッチは少し置いて)消える。
 * ホットシート・オンラインの両方で使う。
 */
export function installTooltips(doc: Document = document): void {
  if ((doc as unknown as { __tips?: boolean }).__tips) return;
  (doc as unknown as { __tips?: boolean }).__tips = true;
  const tip = doc.createElement("div");
  tip.id = "tip";
  doc.body.append(tip);
  let timer = 0;
  let hideTimer = 0;
  const target = (e: Event) => (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
  const show = (el: HTMLElement) => {
    tip.textContent = el.dataset.tip ?? "";
    tip.classList.add("show");
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const x = Math.min(Math.max(6, r.left + r.width / 2 - w / 2), innerWidth - w - 6);
    const below = r.top < 60; // 画面の上端に近いときは下に出す
    tip.style.left = `${x}px`;
    tip.style.top = `${below ? r.bottom + 6 : r.top - tip.offsetHeight - 6}px`;
  };
  const hide = () => {
    clearTimeout(timer);
    clearTimeout(hideTimer);
    tip.classList.remove("show");
  };
  doc.addEventListener("pointerdown", (e) => {
    hide();
    const el = target(e);
    if (el && e.pointerType === "touch") timer = window.setTimeout(() => (show(el), (hideTimer = window.setTimeout(hide, 2500))), 400);
  });
  for (const t of ["pointerup", "pointercancel", "scroll"]) doc.addEventListener(t, () => clearTimeout(timer), true);
  doc.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return clearTimeout(timer);
  });
  doc.addEventListener("mouseover", (e) => {
    const el = target(e);
    if (el && (e as MouseEvent).buttons === 0 && !matchMedia("(pointer: coarse)").matches) show(el);
  });
  doc.addEventListener("mouseout", (e) => target(e) && hide());
}
