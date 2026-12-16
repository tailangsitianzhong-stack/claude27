// 部屋の処理の重さ(CPU の 1 手番の時間・電文の大きさ)を測る。npx vite-node scripts/measure.ts
import { Room, type Transport } from "../src";
import type { ServerMsg } from "../src/protocol";

for (const n of [2, 3, 4]) {
  let bytes = 0, maxMsg = 0, syncBytes = 0;
  const conns = [{ id: "a", seat: null as number | null }];
  const io: Transport = {
    conns: () => conns.map((c) => ({ ...c })),
    send: (_id, m: ServerMsg) => { const len = JSON.stringify(m).length; bytes += len; maxMsg = Math.max(maxMsg, len); if (m.t === "sync") syncBytes = len; },
    bind: (id, seat) => { conns.find((c) => c.id === id)!.seat = seat; },
  };
  let now = 0;
  const room = new Room("ABCDE", null, io, { turnTimeMs: 120000, newToken: () => "t" });
  room.handle("a", { t: "hello", name: "A", create: true }, now);
  for (let i = 1; i < n; i++) room.handle("a", { t: "cpu", add: true }, now);
  room.handle("a", { t: "start", seed: 42 }, now);
  const times: number[] = [];
  while (room.data!.phase === "playing") {
    now = room.nextAlarm()!;
    const ai = room.data!.aiAt !== null;
    const t = performance.now();
    room.alarm(now);
    if (ai) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`${n} 人: CPU 手番 ${times.length} 回, 中央 ${times[times.length >> 1]!.toFixed(1)}ms, 最大 ${times.at(-1)!.toFixed(1)}ms, sync ${(syncBytes / 1024).toFixed(0)}KB, 最大電文 ${(maxMsg / 1024).toFixed(0)}KB, 合計 ${(bytes / 1048576).toFixed(1)}MB`);
}
