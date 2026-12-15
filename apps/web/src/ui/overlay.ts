import { type GameState, queries } from "@kantai/core";
import { PLAYER_COLORS, PLAYER_SHAPES } from "../view3d/palette";
import { esc } from "./text";

export interface SetupPlayer {
  name: string;
  ai: boolean;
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
  showSetup(defaultSeed: number, onStart: (players: SetupPlayer[], seed: number) => void): void {
    this.el.className = "show";
    let count = 4;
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
        <button id="start" class="big">ゲーム開始</button>
        <p class="hint">右のボタンで「人」と「CPU」を切り替え。人の持ち時間は 120 秒。母港を最後まで守った人の勝ち。40 ラウンドで決着しなければスコア判定。</p></div>`;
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
        onStart(players, seed);
      });
    };
    render();
  }

  /** 手番の交代: 次の人に画面を渡す(持ち時間は「開始」を押してから) */
  showHandoff(state: GameState, onReady: () => void): void {
    const p = queries.getPlayer(state, queries.currentPlayerId(state));
    this.el.className = "show dim";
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
  showResult(state: GameState, reason: "elimination" | "roundLimit" | null, onAgain: () => void): void {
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
      <button id="again" class="big">もう一度遊ぶ</button></div>`;
    this.el.querySelector("#again")!.addEventListener("click", onAgain);
  }
}
