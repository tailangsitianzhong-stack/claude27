import { defineConfig } from "vite";

// 開発中は /api(部屋コード・WebSocket)を wrangler dev(apps/server)へ中継する(docs/m5-online.md)
export default defineConfig({
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true, changeOrigin: true } } },
});
