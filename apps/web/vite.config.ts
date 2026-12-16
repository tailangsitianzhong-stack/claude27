import { resolve } from "node:path";
import { defineConfig } from "vite";

// 開発中は /api(部屋コード・WebSocket)を wrangler dev(apps/server)へ中継する(docs/m5-online.md)
// ビルドでは、ゲーム(index.html)とアイコン一覧(icons.html)の 2 ページを出す
export default defineConfig({
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true, changeOrigin: true } } },
  build: { rollupOptions: { input: { main: resolve(__dirname, "index.html"), icons: resolve(__dirname, "icons.html") } } },
});
