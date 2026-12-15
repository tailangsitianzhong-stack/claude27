import {
  type Action,
  type BuildOption,
  type GameState,
  type PlayerId,
  type Resources,
  RULES,
  SHIP_CLASSES,
  incomeOf,
  listBuildOptions,
  marketLimits,
  marketPrice,
  queries,
} from "@kantai/core";
import { PLAYER_COLORS, PLAYER_SHAPES } from "../view3d/palette";
import { NATION_NAME, RARITY_LABEL, TRAIT_TEXT, esc } from "./text";

type Tab = "build" | "market";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/**
 * 2D の HUD: 上部の資源バー、右側の造船所・市場パネル。
 * 表示専用。操作は Action を onAction に渡すだけで、ルールの判断は core(applyAction・listBuildOptions)に任せる。
 */
export class Hud {
  private tab: Tab = "build";
  private state: GameState | null = null;
  /** 市場の 1 回あたりの数量 */
  private qty = 5;
  private toastTimer = 0;
  /** 選択中の自分の鉱山(強化ボタン用) */
  private selectedMineId: string | null = null;
  private timerText = "";
  private timerLow = false;

  constructor(
    private bar: HTMLElement,
    private shop: HTMLElement,
    private toast: HTMLElement,
    private onAction: (a: Action) => string | null,
  ) {
    const handle = (e: Event) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (!el || el.hasAttribute("disabled") || !this.state) return;
      this.click(el.dataset.act!, el.dataset);
    };
    bar.addEventListener("click", handle);
    shop.addEventListener("click", handle);
  }

  setSelectedMine(id: string | null): void {
    this.selectedMineId = id;
    if (this.state) this.render(this.state);
  }

  /** 残り時間の表示(再描画なしで更新する) */
  setTimer(sec: number | null): void {
    if (sec === null) this.timerText = "";
    else {
      const t = Math.max(0, Math.ceil(sec));
      this.timerText = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    }
    this.timerLow = sec !== null && sec <= 15;
    this.paintTimer();
  }
  private paintTimer(): void {
    const el = this.bar.querySelector<HTMLElement>(".timer");
    if (!el) return;
    el.textContent = this.timerText;
    el.classList.toggle("low", this.timerLow);
    el.style.display = this.timerText ? "" : "none";
  }

  showMessage(text: string, kind: "ok" | "error" = "error"): void {
    this.toast.textContent = text;
    this.toast.className = `toast ${kind} show`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove("show"), 2600);
  }

  render(state: GameState): void {
    this.state = state;
    const pid = queries.currentPlayerId(state);
    this.renderBar(state, pid);
    this.renderShop(state, pid);
  }

  // ------------------------------------------------------------ 描画

  private renderBar(state: GameState, pid: PlayerId): void {
    const p = queries.getPlayer(state, pid);
    const inc = incomeOf(state, pid);
    const res = (key: keyof Resources, label: string, cls: string) => {
      const plus = inc[key] > 0 ? `<small>+${inc[key]}</small>` : "";
      return `<span class="res ${cls}" title="${label}(ターン開始時の収入 ${inc[key]})"><i></i>${label} <b>${p.resources[key]}</b>${plus}</span>`;
    };
    const fleet = queries.fleetCount(state, pid);
    this.bar.innerHTML = `
      <span class="who" style="--pc:${hex(PLAYER_COLORS[pid]!)}"><span class="shape">${PLAYER_SHAPES[pid]}</span>${esc(p.name)}</span>
      <span class="timer" title="持ち時間"></span>
      <span class="round">ラウンド <b>${state.round}</b>/${state.config.roundLimit}</span>
      ${res("gold", "金", "gold")}${res("iron", "鉄", "iron")}${res("powder", "火薬", "powder")}
      <span class="fleet" title="艦隊(建造中を含む)">艦隊 <b>${fleet}</b>/${RULES.fleetCap}</span>
      <button class="end" data-act="end">ターン終了</button>`;
    this.paintTimer();
  }

  private renderShop(state: GameState, pid: PlayerId): void {
    const tabs = `<div class="tabs">
      <button data-act="tab" data-tab="build" class="${this.tab === "build" ? "on" : ""}">造船</button>
      <button data-act="tab" data-tab="market" class="${this.tab === "market" ? "on" : ""}">市場</button></div>`;
    const body = this.tab === "build" ? this.buildTab(state, pid) : this.marketTab(state, pid);
    const top = this.shop.scrollTop; // 再描画でスクロール位置が戻らないように
    this.shop.innerHTML = tabs + body;
    this.shop.scrollTop = top;
  }

  private buildTab(state: GameState, pid: PlayerId): string {
    const p = queries.getPlayer(state, pid);
    const queue = p.dock.queue
      .map(
        (o, i) => `<div class="q"><b>${esc(nameOf(o.classId))}</b><span>あと ${o.remaining} ターン</span>
          <button data-act="cancel" data-index="${i}" title="返金 50%">取消</button></div>`,
      )
      .join("");
    const empty = Array.from({ length: p.dock.slots - p.dock.queue.length }, () => `<div class="q empty">空きドック</div>`).join("");
    const canExpand = p.dock.slots < RULES.dock.maxSlots;
    const expand = canExpand
      ? `<button data-act="expand" ${p.resources.gold < RULES.dock.expandCost ? "disabled" : ""}>ドック拡張(金 ${RULES.dock.expandCost})</button>`
      : "";
    const opts = listBuildOptions(state, pid);
    const named = opts.filter((o) => o.def.nation).length;
    const mine = this.mineSection(state, pid);
    return `${mine}<h3>ドック ${p.dock.slots}/${RULES.dock.maxSlots}</h3>
      <div class="dock">${queue}${empty}</div>${expand}
      <h3>建造できる艦 <small>名艦の設計図 ${named}/12</small></h3>
      <div class="ships">${opts.map((o) => shipCard(o, p.resources)).join("")}</div>`;
  }

  private mineSection(state: GameState, pid: PlayerId): string {
    const m = this.selectedMineId ? state.mines[this.selectedMineId] : undefined;
    if (!m || m.owner !== pid) return "";
    const kind = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" }[m.kind];
    if (m.kind === "rich" || m.level >= 3) return `<div class="mine"><b>${kind} Lv${m.level}</b> <small>${m.kind === "rich" ? "強化できません" : "最大レベル"}</small></div>`;
    const cost = RULES.mineUpgradeCost[m.level + 1] ?? 0;
    const ok = queries.getPlayer(state, pid).resources.gold >= cost;
    return `<div class="mine"><b>${kind} Lv${m.level}</b>
      <button data-act="upgrade" data-mine="${m.id}" ${ok ? "" : "disabled"}>Lv${m.level + 1} に強化(金 ${cost})</button></div>`;
  }

  private marketTab(state: GameState, pid: PlayerId): string {
    const lim = marketLimits(state, pid);
    const q = this.qty;
    const qtyBtns = [1, 5, 10, 25]
      .map((n) => `<button data-act="qty" data-n="${n}" class="${q === n ? "on" : ""}">×${n}</button>`)
      .join("");
    const row = (label: string, price: string, act: string, enabled: boolean, extra = "") =>
      `<div class="mrow"><span>${label}</span><small>${price}</small>
        <button data-act="${act}" ${enabled ? "" : "disabled"}>${extra}</button></div>`;
    const ironP = marketPrice(state, "iron"), powP = marketPrice(state, "powder");
    return `<h3>数量</h3><div class="qty">${qtyBtns}</div>
      <h3>取引</h3>
      ${row("鉄を買う", `金 ${ironP}/個`, "buy-iron", lim.ironBuy >= q, `金 ${ironP * q} → 鉄 ${q}`)}
      ${row("火薬を買う", `金 ${powP}/個`, "buy-powder", lim.powderBuy >= q, `金 ${powP * q} → 火薬 ${q}`)}
      ${row("鉄を売る", `金 ${RULES.market.ironSellPrice}/個`, "sell-iron", lim.ironSell >= q, `鉄 ${q} → 金 ${RULES.market.ironSellPrice * q}`)}
      <p class="note">火薬は金でしか買えず、売れません。鉄は鉱山からも得られます。</p>`;
  }

  // ------------------------------------------------------------ 操作

  private click(act: string, data: DOMStringMap): void {
    const state = this.state!;
    const player = queries.currentPlayerId(state);
    let action: Action | null = null;
    switch (act) {
      case "tab":
        this.tab = data.tab as Tab;
        this.render(state);
        return;
      case "qty":
        this.qty = Number(data.n);
        this.render(state);
        return;
      case "end": action = { type: "EndTurn", player, reason: "manual" }; break;
      case "build": action = { type: "Build", player, classId: data.cls! }; break;
      case "cancel": action = { type: "CancelBuild", player, index: Number(data.index) }; break;
      case "expand": action = { type: "ExpandDock", player }; break;
      case "upgrade": action = { type: "UpgradeMine", player, mineId: data.mine! }; break;
      case "buy-iron": action = { type: "Buy", player, item: "iron", qty: this.qty }; break;
      case "buy-powder": action = { type: "Buy", player, item: "powder", qty: this.qty }; break;
      case "sell-iron": action = { type: "Sell", player, qty: this.qty }; break;
    }
    if (!action) return;
    const err = this.onAction(action);
    if (err) this.showMessage(err);
  }
}

function nameOf(classId: string): string {
  return SHIPS[classId] ?? classId;
}
const SHIPS: Record<string, string> = Object.fromEntries(Object.values(SHIP_CLASSES).map((d) => [d.id, d.name]));

function shipCard(o: BuildOption, have: Resources): string {
  const d = o.def;
  const short = (need: number, has: number) => (need > has ? "short" : "");
  const traits = d.traits
    .map((t) => `<span class="trait ${t === "thin_deck" ? "weak" : ""}" title="${esc(TRAIT_TEXT[t].desc)}"><b>${esc(TRAIT_TEXT[t].name)}</b> ${esc(TRAIT_TEXT[t].desc)}</span>`)
    .join("");
  const nation = d.nation ? `<small>${NATION_NAME[d.nation]}</small>` : "";
  return `<div class="ship r-${d.rarity} ${o.canBuild ? "" : "off"}">
    <div class="head"><span class="badge">${RARITY_LABEL[d.rarity]}</span><b>${esc(d.name)}</b>${nation}
      <span class="cost"><span class="${short(o.cost.iron, have.iron)}">鉄 ${o.cost.iron}</span>
      <span class="${short(o.cost.gold, have.gold)}">金 ${o.cost.gold}</span><small>${d.buildTurns}T</small></span></div>
    <div class="stats"><span>HP <b>${d.hp}</b></span><span>ATK <b>${d.atk}</b></span><span>ARM <b>${d.arm}</b></span>
      <span>射程 <b>${d.rng}</b></span><span>移動 <b>${d.mov}</b></span><span>火薬 <b>${d.powder}</b></span></div>
    ${traits}${historyHtml(d)}
    <div class="foot">${o.reason ? `<small class="why">${esc(o.reason)}</small>` : "<span></span>"}
      <button data-act="build" data-cls="${d.id}" ${o.canBuild ? "" : "disabled"}>建造</button></div></div>`;
}

function historyHtml(d: BuildOption["def"]): string {
  const h = d.history;
  if (!h) return "";
  const line = `${h.year} 年 ・ ${h.displacement.toLocaleString("ja-JP")}t(${h.basis}) ・ ${h.guns.calibreCm}cm×${h.guns.count} ・ ${h.speedKn}kn`;
  return `<div class="hist" title="${esc(h.note ?? "")}">${esc(line)}</div><div class="flavor">${esc(h.note ?? d.flavor ?? "")}</div>`;
}
