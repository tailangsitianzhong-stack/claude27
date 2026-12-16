# M5: オンライン対戦(Cloudflare Workers + Durable Objects)

部屋コードで集まって、2〜4 人(空いた席は CPU)で対戦する。サーバが盤面を持ち、ルールを動かす(権威サーバ)。

## 1. 構成

```
ブラウザ(apps/web) ──WebSocket──▶ Worker(apps/server)──▶ 部屋 = Durable Object 1 つ
                                                              └ Room(packages/net)が core の applyAction を動かす
```

| 場所 | 役目 |
|---|---|
| `packages/net/src/protocol.ts` | 電文の形(ブラウザ ⇄ 部屋)、部屋コード、定数 |
| `packages/net/src/room.ts` | 部屋の中身: 待合室・開始・行動の検証・持ち時間・CPU・切断と再接続。**Workers に依存しない**(時刻と通信は外から渡す)ので、vitest で試せる |
| `apps/server/src/index.ts` | Worker(`/api/new`・`/api/rooms/:code/ws`・画面の配信)と Durable Object(WebSocket・保存・アラームのつなぎ)。画面は `npm run deploy` のとき `assets.generated.ts` に埋め込む(Cloudflare の静的アセットのアップロードを使わず、API トークンだけで公開できる) |
| `apps/web/src/net/online.ts` | ブラウザ側の接続(自動再接続・合言葉の保存) |
| `apps/web/src/main.ts` | 画面: 入口・待合室・試合(届いた手を 1 手ずつ見せる) |

- **なぜ権威サーバか**: ルール(`packages/core`)は純粋な TS なので、そのままサーバで動く。
  - 不正な手はサーバで弾ける。
  - 手札・指揮官の候補・機雷の位置は `viewFor` で伏せた見え方だけを送るので、本当に見えない。
  - 持ち時間はサーバが測る。
- **無料枠**: Durable Objects は 2025 年 4 月から無料プラン(SQLite 版)で使える。
  - 1 日 10 万リクエスト。受信した WebSocket の電文は 20 通で 1 リクエスト、送信は数えない。アラーム 1 回は 1 リクエスト。
  - Hibernation API で受けるので、だれも操作していないあいだは部屋が眠り、時間を使わない。
  - CPU の手番は 1 回のアラームでまとめて打つ(1 手ごとにアラームを使わない)。

## 2. 流れ

1. **部屋を作る**: 開始画面の「オンライン対戦へ」→ 名前 →「部屋を作る」。
   `GET /api/new` で部屋コード(5 文字)をもらい、`hello { create: true }` で入る。最初の人が部屋主。
2. **入る**: 部屋コードを打つか、共有リンク `?room=コード` を開く。
3. **待合室**: 部屋主は CPU の席を足し引きでき、seed を決めて「試合開始」(2〜4 席)。
   待合室で接続が切れた人の席は消え、後ろの席が詰まる。部屋主が抜けたら次の人が部屋主。
4. **試合**:
   - 開始時に全員へ `sync`(盤面全体の見え方)。
   - 行動は `act { id, action }`。サーバは「自分の席の行動か・自分の手番か」を見てから `applyAction` に渡す。
   - 結果は全員へ `steps` で届く。`events` は `eventVisibleTo` で選び、`state` は `viewFor` で伏せ、map は除く(map は試合中に変わらない)。送った人には `reply` が付く。
   - ブラウザは、手元の見え方で検証できる行動を先に検証して、理由をすぐ出す(山札など伏せた情報が要る行動はサーバに任せる)。
5. **終了**: 結果画面。部屋主は「同じ部屋でもう一度」で待合室に戻る(切断したままの人は外れる)。

## 3. 持ち時間・CPU・切断

| 場面 | 動き |
|---|---|
| 人の手番 | サーバが締め切りを持つ(120 秒)。過ぎたらアラームで `EndTurn { reason: "timeout" }` |
| CPU の手番 | アラームで 1 手番をまとめて打ち、全部の手を 1 つの `steps { ai: true }` で送る。ブラウザは 450 ms(`AI_STEP_MS`)ずつ間を置いて見せる。サーバはその分だけ次の人の持ち時間を後ろへずらす |
| 3 回続けて時間切れ | その人の手番は CPU が代わりに打つ(design.md §6)。本人が画面を触ると `back` を送り、自分の操作に戻る |
| 手番中に切断 | 20 秒(`OFFLINE_GRACE_MS`)は待つ(再読み込みで手番を取られないように)。過ぎたら CPU が代打 |
| 再接続 | `welcome` で受け取った合言葉(token)を部屋コードごとに localStorage に覚える。切れたら自動でつなぎ直し、同じ席に戻って `sync` を受け取る |
| 全員が切断 | 時計を止める。戻ってきたら残り時間から再開 |
| 放置 | だれも接続しないまま 3 日たった部屋は消える(ストレージを空にする) |

## 4. 開発と確認

```bash
cd apps/server && npx wrangler dev --port 8787   # 中継サーバ(ローカルの workerd で Durable Object も動く)
npm run dev -w @kantai/web                       # 画面。/api を 8787 へ中継する(apps/web/vite.config.ts)
```

- 単体テスト: `packages/net/src/room.test.ts`(待合室・伏せ方・拒否・時間切れ・CPU・代打・再接続・停止と再開・最後まで)。
- サーバの通し確認: `node apps/server/scripts/check-online.mjs`(wrangler dev に Node の WebSocket でつなぐ)。
- 画面の通し確認: `NODE_PATH=$(npm root -g) node apps/web/scripts/check-online.cjs <出力先>`(Playwright で 2 つのブラウザ)。
- 重さの目安: `cd packages/net && npx vite-node scripts/measure.ts`。
  手元(Node)で、CPU の 1 手番は中央値 26〜48 ms、最大 180 ms ほど。
  電文は `sync` が 17〜27 KB、CPU の 1 手番の `steps` が最大 190 KB ほど。

## 5. 公開(デプロイ)

詳しい手順(アカウント作成から確認・トラブル対処まで)は [m5-deploy.md](m5-deploy.md)。要点だけ:

Cloudflare のアカウント(無料)が要る。公開はアカウントの持ち主の操作になる。

```bash
npx wrangler login        # 初回だけ。ブラウザで Cloudflare にログインする
npm run deploy            # 画面をビルドして(apps/web/dist)、Worker と一緒に公開する
```

- 公開先は `https://kantai-card-battle.<アカウントのサブドメイン>.workers.dev`。画面と中継サーバが同じ場所なので、設定は要らない。
- 名前は `apps/server/wrangler.jsonc` の `name` で変えられる。
- 画面だけ別の場所に置く場合は、URL に `?server=https://…workers.dev` を付けると、その中継サーバを使う。

## 6. 今後(M6 以降)

- 霧(戦場の霧): `viewFor` で見えない艦も伏せる。サーバは既に見え方を分けて送っているので、`viewFor` を直すだけで済む。
- 観戦: 席のない接続(`seat: null`)に、だれの手札も見えない見え方を送る。
- 智将の「相手の手札を見る」(M4-1 で保留)。
- 無料プランで CPU 時間の上限に当たるようなら、CPU の手番を数手ずつに分けてアラームを重ねる(`runAi` の手数で区切る)。
