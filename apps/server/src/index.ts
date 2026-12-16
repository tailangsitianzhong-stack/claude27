/**
 * オンライン対戦の中継サーバ(Cloudflare Workers + Durable Objects、M5)。
 * - GET /api/new                → 新しい部屋コードを返す(部屋はまだ作らない。最初の hello { create } で作る)
 * - GET /api/rooms/:code/ws     → その部屋(Durable Object 1 つ)への WebSocket
 * - それ以外                    → 画面を配る(公開のとき scripts/deploy.mjs が apps/web/dist を assets.generated.ts に埋め込む)
 * 部屋の中身は @kantai/net の Room。ここは WebSocket・保存・アラームのつなぎだけ。
 */
import { DurableObject } from "cloudflare:workers";
import { ASSETS } from "./assets.generated";
import { type ClientMsg, type Conn, Room, type RoomData, type ServerMsg, type Transport, isRoomCode, randomCode } from "@kantai/net";

export interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
}

/** 1 つの電文の上限(行動 1 つは数百バイト。大きすぎるものは読まずに捨てる) */
const MAX_IN_BYTES = 16 * 1024;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/new") return Response.json({ code: randomCode() }, { headers: { "cache-control": "no-store" } });
    const m = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/ws$/);
    if (m) {
      const code = m[1]!;
      if (!isRoomCode(code)) return new Response("bad room code", { status: 400 });
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    return serveAsset(url.pathname, req.method);
  },
} satisfies ExportedHandler<Env>;

const decoded = new Map<string, Uint8Array>();

function serveAsset(pathname: string, method: string): Response {
  if (method !== "GET" && method !== "HEAD") return new Response("method not allowed", { status: 405 });
  const a = ASSETS[pathname] ?? (pathname.startsWith("/assets/") ? undefined : ASSETS["/index.html"]);
  if (!a) return new Response("not found", { status: 404 });
  // ファイル名にハッシュが付く /assets/ は長く、index.html は毎回確かめる
  const headers = { "content-type": a.type, "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" };
  if (!a.base64) return new Response(method === "HEAD" ? null : a.body, { headers });
  let bytes = decoded.get(pathname);
  if (!bytes) decoded.set(pathname, (bytes = Uint8Array.from(atob(a.body), (c) => c.charCodeAt(0))));
  return new Response(method === "HEAD" ? null : bytes, { headers });
}

interface Attachment {
  id: string;
  seat: number | null;
  code: string;
}

/** 部屋 1 つ。WebSocket は Hibernation API で受け、使っていないあいだは眠る(無料枠の時間を使わない) */
export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null;

  /** 保存してある部屋を読み、Room を組み立てる(眠りから覚めるたびに作り直される) */
  private async load(code?: string): Promise<Room> {
    if (this.room) return this.room;
    const data = (await this.ctx.storage.get<RoomData>("room")) ?? null;
    const roomCode = data?.code ?? code ?? "?????";
    const io: Transport = {
      conns: () => this.ctx.getWebSockets().map((ws) => this.att(ws)).filter((a): a is Attachment => a !== null).map(({ id, seat }): Conn => ({ id, seat })),
      send: (id, msg) => this.sendTo(id, msg),
      bind: (id, seat) => {
        const ws = this.wsById(id);
        const a = ws && this.att(ws);
        if (ws && a) ws.serializeAttachment({ ...a, seat } satisfies Attachment);
      },
    };
    this.room = new Room(roomCode, data, io);
    return this.room;
  }

  async fetch(req: Request): Promise<Response> {
    const code = new URL(req.url).pathname.split("/")[3]!;
    await this.load(code);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), seat: null, code } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const a = this.att(ws);
    if (!a) return;
    const room = await this.load(a.code);
    if (typeof raw !== "string" || raw.length > MAX_IN_BYTES) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw) as ClientMsg;
    } catch {
      return;
    }
    room.handle(a.id, msg, Date.now());
    await this.save(room);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  async alarm(): Promise<void> {
    const room = await this.load();
    if (room.alarm(Date.now()) === "expire") {
      for (const ws of this.ctx.getWebSockets()) ws.close(1000, "expired");
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    await this.save(room);
  }

  // ------------------------------------------------------------ 補助

  private async dropped(ws: WebSocket): Promise<void> {
    const a = this.att(ws);
    if (!a) return;
    ws.serializeAttachment(null); // 以後は接続の一覧から外す
    const room = await this.load(a.code);
    room.closed(a.id, a.seat, Date.now());
    await this.save(room);
  }

  /** 部屋を保存して、次のアラームを合わせる */
  private async save(room: Room): Promise<void> {
    if (!room.data) return;
    await this.ctx.storage.put("room", room.data);
    const t = room.nextAlarm();
    if (t === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(t);
  }

  private att(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private wsById(id: string): WebSocket | undefined {
    return this.ctx.getWebSockets().find((ws) => this.att(ws)?.id === id);
  }

  private sendTo(id: string, msg: ServerMsg): void {
    const ws = this.wsById(id);
    if (!ws) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // 切れかけの接続。close のイベントで片付く
    }
  }
}
