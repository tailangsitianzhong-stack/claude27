import { type GameState, queries } from "@kantai/core";
import type { SeatInfo } from "@kantai/net";
import { icon } from "../icons";
import { PLAYER_COLORS, PLAYER_SHAPES } from "../view3d/palette";
import { esc } from "./text";

export interface SetupPlayer {
  name: string;
  ai: boolean;
}

/** 任意ルール(開始画面・待合室で選ぶ) */
export interface SetupOptions {
  /** 戦場の霧(docs/m6-fog.md) */
  fog: boolean;
}

/** 霧の切り替えボタン(開始画面と待合室で同じ見た目) */
const fogButton = (on: boolean) =>
  `<div class="seg">戦場の霧 <button id="fog" class="kind ${on ? "on" : ""}" aria-pressed="${on}">${icon("ui:fog", { size: 18, tip: false })} ${on ? "あり" : "なし"}</button></div>`;
const FOG_HINT = "霧あり: 自分の艦・母港・鉱山の近くしか見えません。";

/** 霧のボタンを押したら切り替えて、見た目も直す */
function bindFog(root: HTMLElement, get: () => boolean, set: (v: boolean) => void): void {
  const b = root.querySelector<HTMLButtonElement>("#fog");
  b?.addEventListener("click", () => {
    set(!get());
    b.classList.toggle("on", get());
    b.setAttribute("aria-pressed", String(get()));
    b.innerHTML = `${icon("ui:fog", { size: 18, tip: false })} ${get() ? "あり" : "なし"}`;
  });
}

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** 全画面のオーバーレイ(開始画面・手番の交代・結果)。1 つだけ表示する */
export class Overlay {
  constructor(private el: HTMLElement) {}

  hide(): void {
    this.el.className = "";
    this.el.innerHTML = "";
  }

  /** 開始画面: 人数と名前、マップの seed */
  showSetup(defaultSeed: number, onStart: (players: SetupPlayer[], seed: number, opts: SetupOptions) => void, onOnline?: () => void): void {
    this.el.className = "show";
    let count = 4;
    let fog = false;
    const ai = [false, false, false, false];
    const render = () => {
      const rows = Array.from({ length: count }, (_, i) => `
        <label class="prow"><span class="chip" style="background:${hex(PLAYER_COLORS[i]!)}">${PLAYER_SHAPES[i]}</span>
        <input data-name="${i}" value="${ai[i] ? `CPU${i + 1}` : `P${i + 1}`}" maxlength="10">
        <button data-ai="${i}" class="kind ${ai[i] ? "on" : ""}">${ai[i] ? "CPU" : "人"}</button></label>`).join("");
      this.el.innerHTML = `<div class="card">
        <h1>戦艦カードバトル</h1>
        <p class="sub">実在の戦艦で戦う、ターン制の海戦ゲーム(ホットシート)</p>
        <div class="seg">人数 ${[2, 3, 4].map((n) => `<button data-n="${n}" class="${n === count ? "on" : ""}">${n} 人</button>`).join("")}</div>
        ${rows}
        <label class="prow">マップ seed <input id="seed" type="number" value="${defaultSeed}" min="1"></label>
        ${fogButton(fog)}
        <button id="start" class="big">ゲーム開始</button>
        ${onOnline ? `<button id="online" class="big alt">オンライン対戦へ</button>` : ""}
        <p class="hint">右のボタンで「人」と「CPU」を切り替え。人の持ち時間は 120 秒。母港を最後まで守った人の勝ち。40 ラウンドで決着しなければスコア判定。${FOG_HINT}</p></div>`;
      bindFog(this.el, () => fog, (v) => (fog = v));
      if (onOnline) this.el.querySelector("#online")!.addEventListener("click", onOnline);
      this.el.querySelectorAll<HTMLButtonElement>("[data-ai]").forEach((b) =>
        b.addEventListener("click", () => {
          const i = Number(b.dataset.ai);
          const input = this.el.querySelector<HTMLInputElement>(`[data-name="${i}"]`)!;
          const wasDefault = input.value === (ai[i] ? `CPU${i + 1}` : `P${i + 1}`);
          ai[i] = !ai[i];
          b.classList.toggle("on", ai[i]);
          b.textContent = ai[i] ? "CPU" : "人";
          if (wasDefault) input.value = ai[i] ? `CPU${i + 1}` : `P${i + 1}`; // 名前を直していないときだけ付け替える
        }),
      );
      this.el.querySelectorAll<HTMLButtonElement>("[data-n]").forEach((b) =>
        b.addEventListener("click", () => {
          count = Number(b.dataset.n);
          const keep = Array.from(this.el.querySelectorAll<HTMLInputElement>("[data-name]")).map((i) => i.value);
          const seed = (this.el.querySelector("#seed") as HTMLInputElement).value;
          render();
          keep.slice(0, count).forEach((v, i) => ((this.el.querySelector(`[data-name="${i}"]`) as HTMLInputElement).value = v));
          (this.el.querySelector("#seed") as HTMLInputElement).value = seed;
        }),
      );
      this.el.querySelector("#start")!.addEventListener("click", () => {
        const players = Array.from(this.el.querySelectorAll<HTMLInputElement>("[data-name]")).map((i, k) => ({ name: i.value.trim() || `P${k + 1}`, ai: ai[k]! }));
        const seed = Math.max(1, Math.floor(Number((this.el.querySelector("#seed") as HTMLInputElement).value)) || 1);
        onStart(players, seed, { fog });
      });
    };
    render();
  }

  /** 手番の交代: 次の人に画面を渡す(持ち時間は「開始」を押してから) */
  showHandoff(state: GameState, onReady: () => void): void {
    const p = queries.getPlayer(state, queries.currentPlayerId(state));
    // 霧ありでは、次の人の見え方が後ろに透けないよう、覆いを不透明にする
    this.el.className = state.config.fog ? "show dim solid" : "show dim";
    this.el.innerHTML = `<div class="card small">
      <div class="big-chip" style="background:${hex(PLAYER_COLORS[p.id]!)}">${PLAYER_SHAPES[p.id]}</div>
      <h2>${esc(p.name)} の手番</h2>
      <p class="sub">ラウンド ${state.round} / ${state.config.roundLimit}</p>
      <button id="ready" class="big">手番を開始(${state.config.turnTimeSec} 秒)</button></div>`;
    this.el.querySelector("#ready")!.addEventListener("click", () => {
      this.hide();
      onReady();
    });
  }

  /** 結果: 勝者、順位表(スコア・生存・撃沈額) */
  showResult(state: GameState, reason: "elimination" | "roundLimit" | null, onAgain: (() => void) | null, againLabel = "もう一度遊ぶ", note = ""): void {
    const rows = [...state.players]
      .map((p) => ({ p, score: Math.round(queries.score(state, p.id)) }))
      .sort((a, b) => Number(b.p.alive) - Number(a.p.alive) || b.score - a.score)
      .map(({ p, score }, i) => `<tr class="${p.id === state.winner ? "win" : ""}">
        <td>${i + 1}</td><td><span class="chip s" style="background:${hex(PLAYER_COLORS[p.id]!)}">${PLAYER_SHAPES[p.id]}</span> ${esc(p.name)}</td>
        <td>${p.alive ? `母港 ${p.hq.hp}` : "脱落"}</td><td>${score}</td></tr>`)
      .join("");
    const w = state.winner === null ? null : state.players[state.winner]!;
    this.el.className = "show dim";
    this.el.innerHTML = `<div class="card">
      <h1>${w ? `${PLAYER_SHAPES[w.id]} ${esc(w.name)} の勝ち!` : "引き分け"}</h1>
      <p class="sub">${reason === "elimination" ? "最後まで母港が残った(殲滅勝利)" : reason === "roundLimit" ? `${state.config.roundLimit} ラウンド終了・スコア判定` : ""}</p>
      <table class="rank"><tr><th>順位</th><th>プレイヤー</th><th>状態</th><th>スコア</th></tr>${rows}</table>
      ${onAgain ? `<button id="again" class="big">${esc(againLabel)}</button>` : ""}
      ${note ? `<p class="hint">${esc(note)}</p>` : ""}</div>`;
    if (onAgain) this.el.querySelector("#again")!.addEventListener("click", onAgain);
  }

  // ------------------------------------------------------------ オンライン対戦(M5)

  /** 入口: 名前を決めて、部屋を作るか、部屋コードで入る */
  showOnlineEntry(opts: { name: string; code: string; error?: string }, h: { onCreate: (name: string) => void; onJoin: (name: string, code: string) => void; onBack: () => void }): void {
    this.el.className = "show";
    this.el.innerHTML = `<div class="card">
      <h1>オンライン対戦</h1>
      <p class="sub">部屋を作って、部屋コードを友だちに伝えてください(2〜4 人。空いた席は CPU にできます)</p>
      <label class="prow">名前 <input id="oname" maxlength="10" value="${esc(opts.name)}"></label>
      <button id="create" class="big">部屋を作る</button>
      <div class="prow join">部屋コード <input id="ocode" maxlength="5" value="${esc(opts.code)}" placeholder="ABCDE" autocomplete="off">
        <button id="join" class="kind">入る</button></div>
      ${opts.error ? `<p class="err">${esc(opts.error)}</p>` : ""}
      <button id="back" class="kind">戻る(この端末で遊ぶ)</button></div>`;
    const name = () => (this.el.querySelector("#oname") as HTMLInputElement).value.trim();
    const code = this.el.querySelector("#ocode") as HTMLInputElement;
    code.addEventListener("input", () => (code.value = code.value.toUpperCase()));
    this.el.querySelector("#create")!.addEventListener("click", () => h.onCreate(name()));
    this.el.querySelector("#join")!.addEventListener("click", () => h.onJoin(name(), code.value.trim().toUpperCase()));
    this.el.querySelector("#back")!.addEventListener("click", h.onBack);
  }

  /** 待合室: 部屋コード・席の一覧。部屋主は CPU の増減と開始ができる */
  showLobby(v: { code: string; seats: SeatInfo[]; you: number; host: number; link: string }, h: { onCpu: (add: boolean) => void; onStart: (seed: number | undefined, opts: SetupOptions) => void; onLeave: () => void }): void {
    const isHost = v.you === v.host;
    const keepSeed = (this.el.querySelector("#lseed") as HTMLInputElement | null)?.value ?? "";
    // 待合室は人の出入りで描き直すので、霧の選択は前の画面から引き継ぐ
    let fog = this.el.querySelector("#fog")?.classList.contains("on") ?? false;
    this.el.className = "show";
    const rows = v.seats.map((s, i) => `<div class="prow seat"><span class="chip" style="background:${hex(PLAYER_COLORS[i]!)}">${PLAYER_SHAPES[i]}</span>
      <b>${esc(s.name)}</b>${s.kind === "cpu" ? ` <small>${icon("st:cpu", { size: 16 })}CPU</small>` : ""}${i === v.host ? ` <small>部屋主</small>` : ""}${i === v.you ? ` <small class="you">あなた</small>` : ""}</div>`).join("");
    this.el.innerHTML = `<div class="card">
      <h1>待合室</h1>
      <p class="sub">部屋コード <b class="code">${esc(v.code)}</b></p>
      <p class="hint">このリンクを送ると、そのまま入れます: <input id="llink" readonly value="${esc(v.link)}"></p>
      ${rows}
      ${isHost ? `<div class="seg"><button id="cpuadd" class="kind" ${v.seats.length >= 4 ? "disabled" : ""}>CPU を足す</button>
        <button id="cpurm" class="kind" ${v.seats.some((s) => s.kind === "cpu") ? "" : "disabled"}>CPU を外す</button></div>
        <label class="prow">マップ seed <input id="lseed" type="number" min="1" placeholder="おまかせ" value="${esc(keepSeed)}"></label>
        ${fogButton(fog)}
        <button id="lstart" class="big" ${v.seats.length < 2 ? "disabled" : ""}>試合開始(${v.seats.length} 人)</button>`
        : `<p class="hint">部屋主が試合を始めるのを待っています</p>`}
      <button id="leave" class="kind">部屋を出る</button></div>`;
    (this.el.querySelector("#llink") as HTMLInputElement).addEventListener("focus", (e) => (e.target as HTMLInputElement).select());
    this.el.querySelector("#leave")!.addEventListener("click", h.onLeave);
    if (!isHost) return;
    this.el.querySelector("#cpuadd")!.addEventListener("click", () => h.onCpu(true));
    this.el.querySelector("#cpurm")!.addEventListener("click", () => h.onCpu(false));
    bindFog(this.el, () => fog, (x) => (fog = x));
    this.el.querySelector("#lstart")!.addEventListener("click", () => {
      const n = Math.floor(Number((this.el.querySelector("#lseed") as HTMLInputElement).value));
      h.onStart(n > 0 ? n : undefined, { fog });
    });
  }

  /** つなぎ中・待ち(閉じるボタンなし) */
  showWait(text: string): void {
    this.el.className = "show";
    this.el.innerHTML = `<div class="card small"><p class="sub">${esc(text)}</p></div>`;
  }
}
