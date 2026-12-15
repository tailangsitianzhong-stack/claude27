# claude27 — 戦艦カードバトル

40×40 マップで最大 4 人が戦う、ターン制の戦艦戦略カードゲーム(Web)。

- 設計書: [docs/design.md](docs/design.md)
- core の実装の約束事: [docs/core-architecture.md](docs/core-architecture.md)
- M1-4 設計(戦闘・移動・特性): [docs/m1-4-traits-design.md](docs/m1-4-traits-design.md)

## 開発

```bash
npm install --include=dev   # NODE_ENV=production の環境では --include=dev が必要
npm run dev        # 3D マップ(Vite)。URL に ?seed=数字 でマップを選べる(N キーで次のマップ)
npm test           # vitest
npm run typecheck  # tsc -b
npm run build
```

構成: `packages/core`(ルール本体)/ `packages/ai` / `apps/web`(Vite + Three.js)

### 3D 画面の操作

`Q` / `E` で 90° 回転、ホイールでズーム、右ドラッグまたは `WASD` で移動、クリックでマスを選択
(艦を選ぶと、移動できるマスがミント色、撃てる相手が赤でハイライトされる)。

3D 表示の検証(全マスの選択・回転・エラー確認)は `apps/web/scripts/check-view.cjs`(Playwright)。

HUD(資源バー・造船・市場・鉱山強化・ターン終了)の操作確認は `apps/web/scripts/check-ui.cjs`(Playwright)。

3D モデル(艦 16 種・鉱山・宝箱・母港・島)の見た目は、URL に `?gallery` を付けると全部を並べたギャラリーで確認できる(`?gallery&debug` なら `__kantai.view.rig.focus(x, z, 距離, 方位角°)` で接写できる)。
モデルは手続き的に生成する低ポリで、外部のモデルファイルは使わない(`apps/web/src/view3d/models/`)。
