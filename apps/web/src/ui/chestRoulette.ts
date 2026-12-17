import { getCardDef, getShipClass } from "@kantai/core";
import { icon } from "../icons/index";
import type { ChestItem, ChestReveal } from "./chestReveal";

/**
 * 宝箱のルーレット(docs/m10-chest-roulette.md §3)。駒が右から左へ流れ、だんだん遅くなって本当の結果で止まる。
 * 開けた本人にだけ出す(出すかどうかは呼ぶ側が決める)。タップで一気に結果へ。止まったら結果を大きく見せる。
 */
const CELL = 84;
const GAP = 8;
export const PITCH = CELL + GAP;
/** 回る時間(秒。速さ 1 のとき)と、結果を見せる時間 */
export const SPIN_SECONDS = 3;
export const RESULT_SECONDS = 1.5;

const RES_NAME = { gold: "金", iron: "鉄", powder: "火薬" } as const;
const TIER_NAME = { 1: "銅", 2: "銀", 3: "金" } as const;

export interface ItemView {
  /** 絵の ID */
  icon: string;
  /** 駒の下の短い文字 */
  short: string;
  /** 結果の見出し */
  title: string;
  /** レア度(設計図だけ) */
  rarity: string | null;
}

/** 駒の見た目(絵・名前)を決める純粋な関数 */
export function itemView(item: ChestItem): ItemView {
  switch (item.kind) {
    case "resource":
      return { icon: `res:${item.res}`, short: `+${item.amount}`, title: `${RES_NAME[item.res]} +${item.amount}`, rarity: null };
    case "card": {
      const name = getCardDef(item.defId)?.name ?? item.defId;
      return { icon: `card:${item.defId}`, short: name, title: `カード「${name}」`, rarity: null };
    }
    case "blueprint": {
      const name = getShipClass(item.classId)?.name ?? item.classId;
      return { icon: `ship:${item.classId}`, short: name, title: `設計図「${name}」`, rarity: item.rarity };
    }
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function cellHtml(item: ChestItem, win = false): string {
  const v = itemView(item);
  return `<div class="rc k-${item.kind}${v.rarity ? ` r-${v.rarity}` : ""}${win ? " win" : ""}">${icon(v.icon, { size: 40, tip: false })}<span>${esc(v.short)}</span></div>`;
}

/** 止まる位置(トラックの移動量 px)。窓の中央に、結果の駒が(駒の幅の ±25% ずれて)来る */
export function landingOffset(stopIndex: number, windowWidth: number, jitter: number, cell = CELL, gap = GAP): number {
  return stopIndex * (cell + gap) + cell / 2 - windowWidth / 2 + jitter * cell * 0.25;
}

export const easeOutCubic = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);

export interface RouletteOptions {
  /** 1 = ふつうの長さ。大きいほど短い(速い) */
  speed?: number;
  /** 回さず、結果だけ見せる(動きなし) */
  instant?: boolean;
  /** 駒が中央を通るたびに呼ぶ(音) */
  tick?: () => void;
  /** 止まったとき(レア度つき) */
  landed?: (rarity: string | null) => void;
  /** 結果の表示が終わる(閉じる)前に、画面の更新を止めていたものを戻すなどの後始末 */
  onClose?: () => void;
}

export class ChestRoulette {
  private timer = 0;
  private raf = 0;
  private finish: (() => void) | null = null;

  constructor(private root: HTMLElement) {
    root.addEventListener("click", () => this.skip());
  }

  get open(): boolean {
    return this.finish !== null;
  }

  /** 見せる。閉じたら解決する。出ている最中に呼ばれたら、前のものを閉じてから */
  show(reveal: ChestReveal, opts: RouletteOptions = {}): Promise<void> {
    this.close();
    const speed = Math.max(0.1, opts.speed ?? 1);
    const root = this.root;
    root.className = `tier${reveal.tier}`;
    root.innerHTML = `<div class="rp"><div class="rt">宝箱 <b>${TIER_NAME[reveal.tier]}</b>(T${reveal.tier})</div>
      <div class="rw"><div class="rtrack">${reveal.strip.map((it, i) => cellHtml(it, i === reveal.stopIndex)).join("")}</div><div class="rmark"></div></div>
      <div class="rres" aria-live="polite"></div><div class="rhint">タップでとばす</div></div>`;
    root.classList.add("show");
    const track = root.querySelector<HTMLElement>(".rtrack")!;
    const win = root.querySelector<HTMLElement>(".rw")!;
    const resEl = root.querySelector<HTMLElement>(".rres")!;
    const hint = root.querySelector<HTMLElement>(".rhint")!;
    const wnd = () => win.clientWidth || 320;
    const jitter = (parseInt(reveal.chestId.replace(/\D/g, "") || "0", 10) % 7) / 3 - 1; // −1〜+1。結果は同じで、止まる位置だけ少し変える
    // 駒の幅は CSS(スマホは小さい)から測る
    const cellW = (track.firstElementChild as HTMLElement | null)?.offsetWidth || CELL;
    const pitch = cellW + GAP;
    const total = landingOffset(reveal.stopIndex, wnd(), jitter, cellW, GAP);
    const dur = (SPIN_SECONDS / speed) * 1000;
    let spinning = !opts.instant;
    let lastCell = -1;
    const place = (x: number) => (track.style.transform = `translateX(${-x}px)`);

    return new Promise<void>((resolve) => {
      const landed = () => {
        if (!spinning && this.finish === null) return;
        spinning = false;
        cancelAnimationFrame(this.raf);
        place(total);
        const v = itemView(reveal.item);
        root.classList.add("landed");
        if (v.rarity) root.classList.add(`r-${v.rarity}`);
        const big = v.rarity === "SR" || v.rarity === "LR"; // 高レアは大きく、影絵から色が付く
        resEl.innerHTML = `<span class="${big ? "rsil" : ""}">${icon(v.icon, { size: big ? 76 : 44, tip: false })}</span><b>${esc(v.title)}</b>${v.rarity ? `<em class="rar r-${v.rarity}">${v.rarity}</em>` : ""}`;
        hint.textContent = "タップで閉じる";
        opts.landed?.(v.rarity);
        this.timer = window.setTimeout(() => this.close(), (RESULT_SECONDS / speed) * 1000);
      };
      this.finish = () => {
        cancelAnimationFrame(this.raf);
        clearTimeout(this.timer);
        this.finish = null;
        root.classList.remove("show", "landed");
        root.innerHTML = "";
        opts.onClose?.();
        resolve();
      };
      this.skipSpin = () => landed();
      if (!spinning) {
        landed();
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const k = (now - t0) / dur;
        const x = total * easeOutCubic(k);
        place(x);
        const cell = Math.floor((x + wnd() / 2) / pitch);
        if (cell !== lastCell) {
          lastCell = cell;
          opts.tick?.();
        }
        if (k >= 1) landed();
        else this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    });
  }

  private skipSpin: (() => void) | null = null;

  /** タップ: 回っている間は結果へ、止まっていれば閉じる */
  skip(): void {
    if (!this.finish) return;
    if (this.root.classList.contains("landed")) this.close();
    else this.skipSpin?.();
  }

  close(): void {
    this.finish?.();
  }
}
