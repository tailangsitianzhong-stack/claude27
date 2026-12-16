/**
 * オンライン対戦のブラウザ側の接続(M5)。部屋(Durable Object)と WebSocket でつなぎ、届いた電文をそのまま渡す。
 * - 合言葉(token)は部屋コードごとに localStorage に覚え、切れたら自動でつなぎ直して同じ席に戻る。
 * - 盤面の判断はしない(main.ts が電文を見て画面を更新する)。
 */
import type { Action } from "@kantai/core";
import type { ClientMsg, ServerMsg } from "@kantai/net";

const TOKEN_KEY = (code: string) => `kantai.token.${code}`;
export const NAME_KEY = "kantai.name";

/** 中継サーバの場所。既定は画面と同じ場所(開発中は vite が /api を wrangler dev へ中継する)。?server= で変えられる */
export function serverBase(): string {
  const p = new URLSearchParams(location.search).get("server");
  return (p ?? location.origin).replace(/\/$/, "");
}

export async function newRoomCode(): Promise<string> {
  const r = await fetch(`${serverBase()}/api/new`);
  if (!r.ok) throw new Error(`部屋コードを取れませんでした(${r.status})`);
  return ((await r.json()) as { code: string }).code;
}

export interface OnlineHandlers {
  onMessage(msg: ServerMsg): void;
  /** 接続の状態が変わった(reconnecting = 切れてつなぎ直している) */
  onStatus(status: "open" | "reconnecting" | "closed", detail?: string): void;
}

export class OnlineClient {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private retries = 0;
  private stopped = false;
  seat: number | null = null;
  token: string | null;

  constructor(
    readonly code: string,
    private name: string,
    private create: boolean,
    private h: OnlineHandlers,
  ) {
    this.token = localStorage.getItem(TOKEN_KEY(code));
    this.connect();
  }

  private connect(): void {
    const url = `${serverBase().replace(/^http/, "ws")}/api/rooms/${this.code}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      const hello: ClientMsg = { t: "hello", name: this.name, ...(this.token ? { token: this.token } : {}), ...(this.create ? { create: true } : {}) };
      ws.send(JSON.stringify(hello));
      this.h.onStatus("open");
    };
    ws.onmessage = (e) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      if (m.t === "welcome") {
        this.seat = m.seat;
        this.token = m.token;
        this.create = false; // つなぎ直すときは「入る」
        localStorage.setItem(TOKEN_KEY(this.code), m.token);
      }
      if (m.t === "error" && m.fatal) {
        this.stopped = true;
        localStorage.removeItem(TOKEN_KEY(this.code));
        ws.close();
      }
      this.h.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      if (this.stopped) return this.h.onStatus("closed");
      // 切れた: 間を空けてつなぎ直す(合言葉で同じ席に戻る)
      if (++this.retries > 8) {
        this.stopped = true;
        return this.h.onStatus("closed", "サーバにつながりません");
      }
      this.h.onStatus("reconnecting");
      setTimeout(() => !this.stopped && this.connect(), Math.min(8000, 500 * 2 ** (this.retries - 1)));
    };
  }

  /** 行動を送る。返事(steps.reply / error.reply)と対応させる番号を返す */
  act(action: Action): number {
    const id = this.nextId++;
    this.send({ t: "act", id, action });
    return id;
  }

  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** 部屋を出る(合言葉も忘れる) */
  leave(): void {
    this.stopped = true;
    localStorage.removeItem(TOKEN_KEY(this.code));
    this.ws?.close();
  }

  /** 検証用: 接続を切る(自動でつなぎ直す) */
  dropForTest(): void {
    this.ws?.close();
  }
}
