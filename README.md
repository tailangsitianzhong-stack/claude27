# claude27 — 戦艦カードバトル

40×40 マップで最大 4 人が戦う、ターン制の戦艦戦略カードゲーム(Web)。3 人戦は六角マスの三角盤。

- 設計書: [docs/design.md](docs/design.md)
- core の実装の約束事: [docs/core-architecture.md](docs/core-architecture.md)
- M1-4 設計(戦闘・移動・特性): [docs/m1-4-traits-design.md](docs/m1-4-traits-design.md)
- M4-0 3 人戦の六角マス: [docs/m4-0-hex3p.md](docs/m4-0-hex3p.md)
- M5 オンライン対戦: [docs/m5-online.md](docs/m5-online.md)

## 開発

```bash
npm install --include=dev   # NODE_ENV=production の環境では --include=dev が必要
npm run dev        # 3D マップ(Vite)。URL に ?seed=数字 でマップを選べる(N キーで次のマップ)
npm test           # vitest
npm run typecheck  # tsc -b
npm run build
npm run selfplay -w @kantai/ai -- --games 50 --players 2,3,4   # AI どうしの自己対戦と集計(docs/m2-2-selfplay.md)
npm run selfplay -w @kantai/ai -- --games 200 --players 2 --weak 0 --weak-kind nocards   # P0 だけカードを使わない(docs/m3-3-card-balance.md)
```

構成: `packages/core`(ルール本体)/ `packages/ai` / `packages/net`(オンラインの部屋)/ `apps/web`(Vite + Three.js)/ `apps/server`(Cloudflare Workers + Durable Objects)

### 遊び方(ホットシート・CPU 対戦)

開始画面で席ごとの「人 / CPU」を切り替えられる。CPU の手番は自動で進む(`?aistep=ミリ秒` で間隔を変更、`?ai=1,2,3` で検証用に席を CPU にする)。

`npm run dev -w @kantai/web` で開き、開始画面で人数(2〜4)と名前を決める。手番ごとに画面を次の人へ渡し、「手番を開始」を押すと 120 秒の持ち時間が動く(時間切れで自動的に手番終了)。

- 自分の艦をクリック → 青緑のマスへ移動、赤のマス(敵艦・母港)を攻撃、橙のマス(宝箱)を探索。赤のマスにカーソルを乗せるとダメージの予告が出る。
- 自分の母港をクリック → 近くの敵艦を砲撃。
- 右の「造船」「市場」で、艦の建造・資源の売買。自分の鉱山をクリックすると強化できる。
- 母港が壊れた人は脱落。最後まで残った人の勝ち。40 ラウンドで決着しなければスコア判定。
- URL に `?seed=3` を付けると、開始画面と手番交代の画面を省いて、そのマップですぐ始まる(検証用。`&setup` を足すと通常どおり)。

### オンライン対戦

開始画面の「オンライン対戦へ」から部屋を作り、部屋コード(または `?room=コード` のリンク)を友だちに送る。空いた席は CPU にできる。

```bash
npm run dev:server                # 中継サーバ(wrangler dev、ポート 8787)
npm run dev                       # 画面(/api を 8787 へ中継)
npx wrangler login && npm run deploy   # 公開(Cloudflare の無料アカウント。docs/m5-online.md §5)
```

画面の通し確認は `apps/web/scripts/check-online.cjs`(Playwright、2 つのブラウザ)、サーバだけなら `node apps/server/scripts/check-online.mjs`。

### スマホでの操作

画面の幅が 820px 以下(または高さ 520px 以下)になると、スマホ向けの配置になる。
- 資源バーは上、操作バーは下(メニュー / 情報 / 左右の回転 / 解除 / ターン終了)。
- 造船・市場・手札・指揮官は「メニュー」で下から開く引き出し、手番・ログは「情報」で開く。
- 1 本指: タップで選択、ドラッグで画面の移動。2 本指: ピンチで拡大縮小、平行移動。
- 攻撃は 2 回タップ(1 回目で予告ダメージ、同じマスをもう一度で撃つ)。
- 確認は `apps/web/scripts/check-mobile.cjs`(Playwright、iPhone・横向き・Android の画面サイズ)。詳しくは [docs/m5-1-mobile.md](docs/m5-1-mobile.md)。

### アイコン

画面の文字を自作の絵(SVG)に置き換える作業中(計画: [docs/m5-2-icons-plan.md](docs/m5-2-icons-plan.md))。`/icons.html` で、全アイコンと、描いてあるかどうか、色覚の違いでの見え方を確認できる。確認は `apps/web/scripts/check-icons.cjs`。

### 3D 画面の操作

`Q` / `E` で 90° 回転、ホイールでズーム、右ドラッグまたは `WASD` で移動、クリックでマスを選択
(艦を選ぶと、移動できるマスがミント色、撃てる相手が赤でハイライトされる)。

3D 表示の検証(全マスの選択・回転・エラー確認)は `apps/web/scripts/check-view.cjs`(Playwright)。

ホットシート対戦の通し確認(開始画面・手番交代・移動・攻撃・時間切れ・勝敗)は `apps/web/scripts/check-game.cjs`(Playwright、URL は `?debug&setup`)。

HUD(資源バー・造船・市場・鉱山強化・ターン終了)の操作確認は `apps/web/scripts/check-ui.cjs`(Playwright)。

3 人戦(六角マスの三角盤)の表示・クリック・移動・回転の確認は `apps/web/scripts/check-hex.cjs`(Playwright、URL は `?debug&n=3`)。自己対戦で正方形の 3 人戦と比べるときは `--variant sq3`。

指揮官の画面(候補の表示・選択・乗せる・スキル・CPU の選択)の確認は `apps/web/scripts/check-commander.cjs`(Playwright、URL は `?debug`)。

3D モデル(艦 16 種・鉱山・宝箱・母港・島)の見た目は、URL に `?gallery` を付けると全部を並べたギャラリーで確認できる(`?gallery&debug` なら `__kantai.view.rig.focus(x, z, 距離, 方位角°)` で接写できる)。
モデルは手続き的に生成する低ポリで、外部のモデルファイルは使わない(`apps/web/src/view3d/models/`)。
