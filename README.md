# claude27 — 戦艦カードバトル

20×20 マップで最大 4 人が戦う、ターン制の戦艦戦略カードゲーム(Web)。

- 設計書: [docs/design.md](docs/design.md)

## 開発

```bash
npm install --include=dev   # NODE_ENV=production の環境では --include=dev が必要
npm run dev        # 3D マップ(Vite)
npm test           # vitest
npm run typecheck  # tsc -b
npm run build
```

構成: `packages/core`(ルール本体)/ `packages/ai` / `apps/web`(Vite + Three.js)
