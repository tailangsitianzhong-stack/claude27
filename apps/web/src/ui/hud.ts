import { idleShips } from "./edgeMarkers";
import {
  type Action,
  type BuildOption,
  type GameState,
  type PlayerId,
  type Resources,
  type RefitId,
  RULES,
  SHIP_CLASSES,
  incomeOf,
  listBuildOptions,
  marketLimits,
  marketPrice,
  queries,
} from "@kantai/core";
import { THEME_KEY } from "../icons/registry";
import { icon, iconStat as statHtml, iconValue } from "../icons";
import { PLAYER_COLORS, PLAYER_SHAPES } from "../view3d/palette";
import { type HandCard, handOf, needsBoardTarget } from "./cards";
import { type CommanderView, commanderView } from "./commander";
import { NATION_NAME, RARITY_LABEL, TRAIT_TEXT, esc } from "./text";
import { refitView } from "./refit";

export type Tab = "build" | "market" | "hand" | "commander";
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
  /** 選択中の自艦(改装の欄で、その艦の項目を出す) */
  private selectedShipId: string | null = null;
  /** 改装の 1 回目の押下("艦:項目")。同じものをもう一度押すと決定 */
  private refitArm: string | null = null;
  private timerText = "";
  private timerLow = false;
  /** 対象を選んでいる最中のカード(手札の強調用) */
  private pendingCard: string | null = null;
  /** タブが切り替わったとき(旗艦のオーラの表示を切り替える) */
  onTabChange: () => void = () => {};
  /** 表示と操作の主語(オンライン対戦では自分の席。null = 手番の人 = ホットシート) */
  viewer: PlayerId | null = null;
  /** 操作できないときの表示(オンラインで相手の手番など)。null = 操作できる */
  private lockedText: string | null = null;
  /** 手札のカードが押されたとき。盤面で対象を選ぶカードの処理は main.ts が持つ */
  onCardPick: (cardId: string) => string | null = () => null;
  /** 改装の欄で艦が選ばれたとき(盤面の選択も合わせる) */
  onShipPick: (shipId: string) => void = () => {};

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

  get currentTab(): Tab {
    return this.tab;
  }

  /** タブを開く(指揮官が未選択の手番の始めなど) */
  openTab(tab: Tab): void {
    this.tab = tab;
    if (this.state) this.render(this.state);
    this.onTabChange();
  }

  setPendingCard(cardId: string | null): void {
    this.pendingCard = cardId;
    if (cardId) this.tab = "hand";
    if (this.state) this.render(this.state);
  }

  setSelectedShip(id: string | null): void {
    if (this.selectedShipId === id) return;
    this.selectedShipId = id;
    this.refitArm = null;
    if (this.state) this.render(this.state);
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

  setLocked(text: string | null): void {
    if (this.lockedText === text) return;
    this.lockedText = text;
    if (this.state) this.render(this.state);
  }

  render(state: GameState): void {
    this.state = state;
    const pid = this.viewer ?? queries.currentPlayerId(state);
    this.renderBar(state, pid);
    this.renderShop(state, pid);
  }

  // ------------------------------------------------------------ 描画

  private renderBar(state: GameState, pid: PlayerId): void {
    const p = queries.getPlayer(state, pid);
    const inc = incomeOf(state, pid);
    const res = (key: keyof Resources, label: string, cls: string) => {
      const plus = inc[key] > 0 ? `<small>+${inc[key]}</small>` : "";
      return `<span class="res ${cls}" data-tip="${label}(ターン開始時の収入 +${inc[key]})">${icon(`res:${key}`, { size: 22, tip: false })}<b>${p.resources[key]}</b>${plus}</span>`;
    };
    const left = this.lockedText ? 0 : idleShips(state, pid).length;
    const leftAttr = left > 0 ? `data-left="${left}"` : "";
    const fleet = queries.fleetCount(state, pid);
    this.bar.innerHTML = `
      <span class="who" style="--pc:${hex(PLAYER_COLORS[pid]!)}"><span class="shape">${PLAYER_SHAPES[pid]}</span>${p.nation ? icon(`nation:${p.nation}`, { size: 20 }) : ""}${esc(p.name)}</span>
      <span class="tm" data-tip="持ち時間">${icon("st:time", { size: 18, tip: false })}<span class="timer"></span></span>
      <span class="round" data-tip="ラウンド ${state.round}/${state.config.roundLimit}">${icon("st:round", { size: 18, tip: false })}<b>${state.round}</b>/${state.config.roundLimit}</span>
      ${res("gold", "金", "gold")}${res("iron", "鉄", "iron")}${res("powder", "火薬", "powder")}
      <span class="fleet" data-tip="艦隊(建造中を含む)${fleet}/${RULES.fleetCap}">${icon("st:fleet", { size: 20, tip: false })}<b>${fleet}</b>/${RULES.fleetCap}</span>
      ${this.lockedText ? `<span class="wait">${esc(this.lockedText)}</span>` : ""}
      <button class="end" data-act="end" ${leftAttr} ${this.lockedText ? "disabled" : ""}>${icon("ui:endturn", { size: 16, tip: false })}ターン終了</button>`;
    this.paintTimer();
  }

  private renderShop(state: GameState, pid: PlayerId): void {
    const tab = (t: Tab, id: string, label: string) =>
      `<button data-act="tab" data-tab="${t}" class="${this.tab === t ? "on" : ""}">${icon(id, { size: 20, tip: false })}<span>${label}</span></button>`;
    const p = queries.getPlayer(state, pid);
    const tabs = `<div class="tabs">${tab("build", "ui:build", "造船")}${tab("market", "ui:market", "市場")}${tab("hand", "ui:hand", `手札 ${p.hand.length}`)}${tab("commander", "ui:commander", `指揮官${p.commander ? "" : " !"}`)}</div>`;
    const body =
      this.tab === "build" ? this.buildTab(state, pid)
      : this.tab === "market" ? this.marketTab(state, pid)
      : this.tab === "hand" ? this.handTab(state, pid)
      : commanderTab(commanderView(state, pid));
    const top = this.shop.scrollTop; // 再描画でスクロール位置が戻らないように
    this.shop.innerHTML = tabs + body;
    this.shop.scrollTop = top;
  }

  private buildTab(state: GameState, pid: PlayerId): string {
    const p = queries.getPlayer(state, pid);
    const queue = p.dock.queue
      .map(
        (o, i) => `<div class="q">${icon(`ship:${o.classId}`, { size: 36, tip: false })}<b>${esc(nameOf(o.classId))}</b><span data-tip="完成まであと ${o.remaining} ターン">${iconValue("st:cooldown", o.remaining, { size: 16, tip: false })}</span>
          <button data-act="cancel" data-index="${i}" title="返金 50%">取消</button></div>`,
      )
      .join("");
    const empty = Array.from({ length: p.dock.slots - p.dock.queue.length }, () => `<div class="q empty">空きドック</div>`).join("");
    const canExpand = p.dock.slots < RULES.dock.maxSlots;
    const expand = canExpand
      ? `<button data-act="expand" ${p.resources.gold < RULES.dock.expandCost ? "disabled" : ""}>ドック拡張 ${iconValue("res:gold", RULES.dock.expandCost, { size: 16 })}</button>`
      : "";
    const opts = listBuildOptions(state, pid);
    const named = opts.filter((o) => o.def.nation).length;
    const mine = this.mineSection(state, pid);
    return `${this.refitSection(state, pid)}${mine}<h3>ドック ${p.dock.slots}/${RULES.dock.maxSlots}</h3>
      <div class="dock">${queue}${empty}</div>${expand}
      <h3>建造できる艦 <small>名艦の設計図 ${named}/12</small></h3>
      <div class="ships">${opts.map((o) => shipCard(o, p.resources)).join("")}</div>`;
  }

  /** 改装: 母港の隣にいる、改装できる自艦と、その艦に付けられる項目(1 回目の押下で確認、2 回目で決定) */
  private refitSection(state: GameState, pid: PlayerId): string {
    if (this.lockedText) return "";
    const v = refitView(state, pid, this.selectedShipId);
    if (!v.focus) return "";
    const ships = v.ships
      .map((s) => `<button class="rs ${s.shipId === v.focus ? "on" : ""}" data-act="refit-ship" data-ship="${s.shipId}">${icon(`ship:${s.classId}`, { size: 28, tip: false })}<span>${esc(s.name)}</span></button>`)
      .join("");
    const items = v.items
      .map((it) => {
        const armed = this.refitArm === `${v.focus}:${it.id}`;
        const cost = `${iconValue("res:iron", it.iron, { size: 14 })}${iconValue("res:gold", it.gold, { size: 14 })}`;
        return `<button class="ri ${armed ? "armed" : ""} ${it.special ? "sp" : ""}" data-act="refit" data-ship="${v.focus}" data-refit="${it.id}" ${it.problem ? `disabled title="${esc(it.problem)}"` : ""}>
          ${icon(`refit:${it.id}`, { size: 26, tip: false })}<span class="rn"><b>${esc(it.name)}</b>${it.special ? `<em>専用</em>` : ""}<small>${esc(it.text)}</small></span>
          <span class="rc">${armed ? "もう一度で決定" : cost}</span></button>`;
      })
      .join("");
    return `<div class="refit"><h3>${icon("ui:refit", { size: 18, tip: false })} 改装 <small>母港の隣の艦・1 隻 1 回(艦の行動を使う。移動はできる)</small></h3>
      <div class="rships">${ships}</div><div class="ritems">${items}</div></div>`;
  }

  private mineSection(state: GameState, pid: PlayerId): string {
    const m = this.selectedMineId ? state.mines[this.selectedMineId] : undefined;
    if (!m || m.owner !== pid) return "";
    const kind = `${icon(`map:mine-${m.kind}`, { size: 22 })} ${{ gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" }[m.kind]}`;
    if (m.kind === "rich" || m.level >= 3) return `<div class="mine"><b>${kind} Lv${m.level}</b> <small>${m.kind === "rich" ? "強化できません" : "最大レベル"}</small></div>`;
    const cost = RULES.mineUpgradeCost[m.level + 1] ?? 0;
    const ok = queries.getPlayer(state, pid).resources.gold >= cost;
    return `<div class="mine"><b>${kind} Lv${m.level}</b>
      <button data-act="upgrade" data-mine="${m.id}" ${ok ? "" : "disabled"}>Lv${m.level + 1} に強化 ${iconValue("res:gold", cost, { size: 16 })}</button></div>`;
  }

  private handTab(state: GameState, pid: PlayerId): string {
    const hand = handOf(state, pid);
    if (hand.length === 0) return `<p class="note">手札はありません。毎ターン 1 枚引きます(上限 ${RULES.handLimit} 枚)。宝箱からも出ます。</p>`;
    const pending = this.pendingCard ? `<div class="pick">対象を選んでください(盤面をクリック。Esc で取消)</div>` : "";
    return `${pending}<div class="hand">${hand.map((h) => cardHtml(h, this.pendingCard === h.cardId)).join("")}</div>
      <p class="note">手札 ${hand.length}/${RULES.handLimit}。山札 ${state.deck.length} 枚・捨て札 ${state.discard.length} 枚。<br>
      手札が ${RULES.handLimit} 枚のときに引いた札は捨てられるので、要らない札は売って(金 ${RULES.cardSellGold})空けておく。</p>`;
  }

  private marketTab(state: GameState, pid: PlayerId): string {
    const lim = marketLimits(state, pid);
    const q = this.qty;
    const qtyBtns = [1, 5, 10, 25]
      .map((n) => `<button data-act="qty" data-n="${n}" class="${q === n ? "on" : ""}">×${n}</button>`)
      .join("");
    // 場のカードの影響を受けている取引は色で示す(鉄不足 = 相手の鉄の値段が赤、火薬景気 = 持ち主の火薬が緑)
    const fieldHit = (act: string): string => {
      const f = state.field;
      if (f?.defId === "iron_shortage" && f.owner !== pid && act === "buy-iron") return " bad";
      if (f?.defId === "powder_boom" && f.owner === pid && act === "buy-powder") return " good";
      return "";
    };
    const row = (label: string, price: string, act: string, enabled: boolean, extra = "") =>
      `<div class="mrow${fieldHit(act)}"><span>${label}</span><small>${price}</small>
        <button data-act="${act}" ${enabled ? "" : "disabled"}>${extra}</button></div>`;
    const ironP = marketPrice(state, "iron", pid), powP = marketPrice(state, "powder", pid);
    const v = (id: string, n: number) => iconValue(id, n, { size: 18 });
    const per = (id: string, n: number) => `1 個 = ${iconValue(id, n, { size: 14 })}`;
    const trade = (from: string, a: number, to: string, b: number) => `${v(from, a)} <span class="arr">→</span> ${v(to, b)}`;
    return `<h3>数量</h3><div class="qty">${qtyBtns}</div>
      <h3>取引</h3>
      ${row(`${icon("res:iron", { size: 24 })} 買う`, per("res:gold", ironP), "buy-iron", lim.ironBuy >= q, trade("res:gold", ironP * q, "res:iron", q))}
      ${row(`${icon("res:powder", { size: 24 })} 買う`, per("res:gold", powP), "buy-powder", lim.powderBuy >= q, trade("res:gold", powP * q, "res:powder", q))}
      ${row(`${icon("res:iron", { size: 24 })} 売る`, per("res:gold", RULES.market.ironSellPrice), "sell-iron", lim.ironSell >= q, trade("res:iron", q, "res:gold", RULES.market.ironSellPrice * q))}
      <p class="note">火薬は金でしか買えず、売れません。鉄は鉱山からも得られます。</p>`;
  }

  // ------------------------------------------------------------ 操作

  private click(act: string, data: DOMStringMap): void {
    const state = this.state!;
    const player = this.viewer ?? queries.currentPlayerId(state);
    let action: Action | null = null;
    switch (act) {
      case "tab":
        this.tab = data.tab as Tab;
        this.render(state);
        this.onTabChange();
        return;
      case "cmd-choose": action = { type: "ChooseCommander", player, defId: data.def! }; break;
      case "cmd-assign": action = { type: "AssignCommander", player, shipId: data.ship! }; break;
      case "cmd-skill": action = { type: "CommanderSkill", player, ...(data.mine ? { mineId: data.mine } : {}) }; break;
      case "qty":
        this.qty = Number(data.n);
        this.render(state);
        return;
      case "sell": action = { type: "SellCard", player, cardId: data.card! }; break;
      case "card": {
        const err = this.onCardPick(data.card!);
        if (err) this.showMessage(err);
        return;
      }
      case "end": action = { type: "EndTurn", player, reason: "manual" }; break;
      case "build": action = { type: "Build", player, classId: data.cls! }; break;
      case "cancel": action = { type: "CancelBuild", player, index: Number(data.index) }; break;
      case "expand": action = { type: "ExpandDock", player }; break;
      case "upgrade": action = { type: "UpgradeMine", player, mineId: data.mine! }; break;
      case "refit-ship":
        this.selectedShipId = data.ship!;
        this.refitArm = null;
        this.render(state);
        this.onShipPick(data.ship!);
        return;
      case "refit": {
        const k = `${data.ship}:${data.refit}`;
        if (this.refitArm !== k) {
          this.refitArm = k;
          this.render(state);
          return;
        }
        this.refitArm = null;
        action = { type: "RefitShip", player, shipId: data.ship!, refitId: data.refit as RefitId };
        break;
      }
      case "buy-iron": action = { type: "Buy", player, item: "iron", qty: this.qty }; break;
      case "buy-powder": action = { type: "Buy", player, item: "powder", qty: this.qty }; break;
      case "sell-iron": action = { type: "Sell", player, qty: this.qty }; break;
    }
    if (!action) return;
    const err = this.onAction(action);
    if (err) this.showMessage(err);
  }
}

/** 系統の紋章 + 名前(例: 攻撃) */
const themeBadge = (theme: string) => `<span class="badge th">${icon(`theme:${THEME_KEY[theme] ?? "attack"}`, { size: 14, tip: false })}${esc(theme)}</span>`;

function commanderTab(v: CommanderView): string {
  if (!v.chosen) {
    if (v.offers.length === 0) return `<p class="note">この試合に指揮官はいません。</p>`;
    return `<p class="note">指揮官を 1 人選びます(選ぶと変えられません)。選んだら、母港に隣接した艦に乗せると効果が出ます。</p>
      <div class="hand">${v.offers
        .map(
          (o) => `<div class="card k-cmd"><div class="sp">${icon(`cmd:${o.defId}`, { size: 64, tip: false })}</div><div class="sb"><div class="head">${themeBadge(o.theme)}<b>${esc(o.name)}</b></div>
          <div class="ctext">${esc(o.passive)}</div>
          <div class="ctext skl">${icon(`skill:${o.defId}`, { size: 22 })}<span><b>${esc(o.skill)}</b> <span data-tip="使ったあと待つ手番">${iconValue("st:cooldown", o.cooldown, { size: 13, tip: false })}</span> ${esc(o.skillText)}</span></div>
          <div class="foot"><span></span><button data-act="cmd-choose" data-def="${o.defId}">これにする</button></div></div></div>`,
        )
        .join("")}</div>`;
  }
  const c = v.chosen;
  const status = c.injuredTurns > 0 ? `${icon("st:injured", { size: 16 })} <b class="warn">負傷中</b>(あと ${c.injuredTurns} 手番で母港に復帰)` : c.flagship ? `旗艦 <b>${esc(c.flagship)}</b>・オーラ半径 ${c.aura}` : "母港にいます。下の艦に乗せてください";
  const level = c.toNext === null ? "最大" : `あと ${c.toNext} 隻で Lv${c.level + 1}`;
  const sk = c.skill;
  const cd = sk.cooldownNow > 0 ? `あと ${sk.cooldownNow} 手番` : "使えます";
  let skillBtn: string;
  if (sk.needsMine && !sk.problem) {
    skillBtn = sk.mines.map((m) => `<button data-act="cmd-skill" data-mine="${m.id}">${icon(`skill:${c.defId}`, { size: 20, tip: false })} ${esc(sk.name)}: ${esc(m.label)}</button>`).join("");
  } else {
    skillBtn = `<button data-act="cmd-skill" ${sk.problem ? "disabled" : ""}>${icon(`skill:${c.defId}`, { size: 20, tip: false })} ${esc(sk.name)}を使う</button>`;
  }
  const assign = c.assignable.length
    ? c.assignable
        .map(
          (a) => `<div class="q">${icon(`ship:${a.classId}`, { size: 36, tip: false })}<b>${esc(a.name)}</b><span>${statHtml("stat:hp", a.hp)}${a.current ? "・旗艦" : ""}</span>
          ${a.current ? "" : `<button data-act="cmd-assign" data-ship="${a.shipId}" ${a.reason ? `disabled title="${esc(a.reason)}"` : ""}>乗せる</button>`}</div>`,
        )
        .join("")
    : `<div class="q empty">母港に隣接した艦がいません</div>`;
  return `<div class="card k-cmd"><div class="sp">${icon(`cmd:${c.defId}`, { size: 64, tip: false })}</div><div class="sb"><div class="head">${themeBadge(c.theme)}<b>${esc(c.name)}</b> <small><span data-tip="指揮官のレベル">${iconValue("st:level", c.level, { size: 14, tip: false })}</span> <span data-tip="オーラ内の撃沈数">${iconValue("st:kills", c.kills, { size: 14, tip: false })}</span>(${level})</small></div>
      <div class="ctext">${status}</div>
      <div class="ctext">${esc(c.passiveText)}</div></div></div>
    <h3>${icon(`skill:${c.defId}`, { size: 22 })} ${esc(sk.name)} <small><span data-tip="使ったあと待つ手番">${iconValue("st:cooldown", sk.cooldown, { size: 14, tip: false })}</span>${sk.nextCooldown !== sk.cooldown ? `(今は ${sk.nextCooldown})` : ""}・${cd}</small></h3>
    <div class="ctext">${esc(sk.text)}</div>
    <div class="cmdbtns">${skillBtn}</div>
    ${sk.problem ? `<small class="why">${esc(sk.problem)}</small>` : ""}
    <h3>乗せる艦 <small>母港に隣接した艦だけ</small></h3>
    <div class="dock">${assign}</div>
    <p class="note">旗艦が沈むと指揮官は負傷し、${RULES.commander.injuryTurns} 手番のあいだ使えません。オーラ内の艦が敵を沈めると Lv が上がります。</p>`;
}

const COST_LABEL = { gold: "金", iron: "鉄", powder: "火薬" } as const;

function cardHtml(h: HandCard, picking: boolean): string {
  const d = h.def;
  const cost = (Object.keys(COST_LABEL) as (keyof typeof COST_LABEL)[])
    .filter((k) => (d.cost[k] ?? 0) > 0)
    .map((k) => iconValue(`res:${k}`, d.cost[k]!, { size: 16 }))
    .join(" ");
  return `<div class="card k-${d.kind} ${h.reason ? "off" : ""} ${picking ? "picking" : ""}"><div class="sp">${icon(`card:${d.id}`, { size: 64, tip: false })}</div><div class="sb">
    <div class="head"><span class="badge">${d.kind === "field" ? (d.field?.tags?.includes("weather") ? "天候" : "場") : "戦術"}</span><b>${esc(d.name)}</b>
      <span class="cost">${cost || "無料"}</span></div>
    <div class="ctext">${esc(d.text)}</div>
    <div class="foot">${h.reason ? `<small class="why">${esc(h.reason)}</small>` : "<span></span>"}
      <span class="btns"><button class="sell" data-act="sell" data-card="${h.cardId}" data-tip="捨て札にして金 ${RULES.cardSellGold}">${icon("ui:sell", { size: 16, tip: false })}売る</button>
      <button data-act="card" data-card="${h.cardId}" ${h.reason ? "disabled" : ""}>${h.reason ? "使えない" : picking ? "選択中" : needsBoardTarget(d) ? "対象を選ぶ" : "使う"}</button></span></div></div></div>`;
}
function nameOf(classId: string): string {
  return SHIPS[classId] ?? classId;
}
const SHIPS: Record<string, string> = Object.fromEntries(Object.values(SHIP_CLASSES).map((d) => [d.id, d.name]));

function shipCard(o: BuildOption, have: Resources): string {
  const d = o.def;
  const short = (need: number, has: number) => (need > has ? "short" : "");
  const traits = d.traits
    .map((t) => `<span class="trait ${t === "thin_deck" ? "weak" : ""}">${icon(`trait:${t}`, { size: 18, tip: false })}<span><b>${esc(TRAIT_TEXT[t].name)}</b> ${esc(TRAIT_TEXT[t].desc)}</span></span>`)
    .join("");
  const nation = d.nation ? `${icon(`nation:${d.nation}`, { size: 18, tip: false })}<small>${NATION_NAME[d.nation]}</small>` : "";
  return `<div class="ship r-${d.rarity} ${o.canBuild ? "" : "off"}"><div class="sp">${icon(`ship:${d.id}`, { size: 72, tip: false })}</div><div class="sb">
    <div class="head"><span class="badge">${RARITY_LABEL[d.rarity]}</span><b>${esc(d.name)}</b>${nation}
      <span class="cost"><span class="${short(o.cost.iron, have.iron)}">${iconValue("res:iron", o.cost.iron, { size: 16 })}</span>
      <span class="${short(o.cost.gold, have.gold)}">${iconValue("res:gold", o.cost.gold, { size: 16 })}</span><span data-tip="建造に ${d.buildTurns} ターン">${iconValue("st:cooldown", d.buildTurns, { size: 14, tip: false })}</span></span></div>
    <div class="stats">${statHtml("stat:hp", d.hp)}${statHtml("stat:atk", d.atk)}${statHtml("stat:arm", d.arm)}${statHtml("stat:rng", d.rng)}${statHtml("stat:mov", d.mov)}${statHtml("stat:powder", d.powder)}</div>
    ${traits}${historyHtml(d)}
    <div class="foot">${o.reason ? `<small class="why">${esc(o.reason)}</small>` : "<span></span>"}
      <button data-act="build" data-cls="${d.id}" ${o.canBuild ? "" : "disabled"}>建造</button></div></div></div>`;
}

function historyHtml(d: BuildOption["def"]): string {
  const h = d.history;
  if (!h) return "";
  const line = `${h.year} 年 ・ ${h.displacement.toLocaleString("ja-JP")}t(${h.basis}) ・ ${h.guns.calibreCm}cm×${h.guns.count} ・ ${h.speedKn}kn`;
  return `<div class="hist" title="${esc(h.note ?? "")}">${esc(line)}</div><div class="flavor">${esc(h.note ?? d.flavor ?? "")}</div>`;
}
