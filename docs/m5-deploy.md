# オンライン対戦を公開する手順(Cloudflare・無料)

画面と中継サーバを、Cloudflare の `workers.dev` の URL に 1 回のコマンドで公開します。
費用はかかりません(クレジットカードの登録も不要です)。所要時間は初回で 15〜20 分ほどです。

> Cloudflare の画面の文言は変わることがあります。違う場合は、近い名前のボタンを探してください。

## 0. 用意するもの

- 自分のパソコン(Windows / Mac / Linux)
- メールアドレス(Cloudflare のアカウント用)
- Node.js 20 以上(`node -v` で確認。入っていなければ https://nodejs.org/ の「LTS」を入れる)
- Git(`git --version` で確認)

## 1. Cloudflare のアカウントを作る(初回だけ)

1. https://dash.cloudflare.com/sign-up を開く。
2. メールアドレスとパスワードを入れて登録する。届いた確認メールのリンクを開く。
3. ログイン後の画面で、ドメインの追加を求められても **何もしなくてよい**(今回は自分のドメインは使わない)。
   「Skip」や、左メニューの「Workers & Pages」を選べば進める。
4. 左メニューの **Workers & Pages** を開く。
   初めてのときは `workers.dev` のサブドメイン(例: `taro` → `○○.taro.workers.dev`)を決める画面が出る。好きな英数字を入れて保存する。
   このサブドメインが、公開する URL の一部になる(あとで変えにくいので、人に見せてよい名前にする)。

## 2. ソースを手元に持ってくる

```bash
git clone https://github.com/tailangsitianzhong-stack/claude27.git
cd claude27
git checkout claude/brave-faraday-9pqxpv      # M5 が入っているブランチ
npm install --include=dev
```

- リポジトリが非公開(private)なら、clone のときに GitHub のログインを求められます。自分のアカウントでログインしてください。
- `npm install` は数分かかることがあります。最後に脆弱性の警告が出ても、そのまま進めて大丈夫です。
- すでに手元に clone してある場合は、`git fetch` のあと `git checkout claude/brave-faraday-9pqxpv && git pull` で最新にします。

## 3. 動くか手元で確かめる(任意だが、おすすめ)

ターミナルを 2 つ開きます。

ターミナル A(中継サーバ):

```bash
cd claude27/apps/server
npx wrangler dev --port 8787
```

`Ready on http://127.0.0.1:8787` と出れば起動しています。

ターミナル B(画面):

```bash
cd claude27
npm run dev
```

表示された URL(例: `http://localhost:5173`)をブラウザで 2 つ開き(2 つ目は別のウィンドウ、できればシークレットウィンドウ)、
「オンライン対戦へ」→ 片方で「部屋を作る」→ もう片方で部屋コードを入れて「入る」→ 部屋主が「試合開始」。
遊べたら、ターミナルで `Ctrl + C` を押して両方止めます。

## 4. Cloudflare にログインする

```bash
cd claude27/apps/server
npx wrangler login
```

- ブラウザが開き、Cloudflare の許可画面が出る。**「Allow」(許可)** を押す。
- ターミナルに `Successfully logged in` と出れば完了。
- 確認したいときは `npx wrangler whoami`。メールアドレスとアカウント名が出る。

ブラウザが開かない環境(サーバや、このような Claude のクラウド環境)では、`wrangler login` が使えません。その場合は次の「API トークン」を使います(§付録 A)。

## 5. 公開する

```bash
cd claude27
npm run deploy
```

中で行われること:

1. 画面をビルドする(`apps/web/dist` ができる)。
2. その中身を Worker の中に埋め込む(`apps/server/scripts/deploy.mjs`。公開が終わると元の空の状態に戻る)。
3. Worker と Durable Object を Cloudflare へ送る。

最後に次のような行が出れば成功です。

```
Deployed kantai-card-battle triggers
  https://kantai-card-battle.<あなたのサブドメイン>.workers.dev
```

この URL をブラウザで開くと、ゲームの開始画面が出ます。

> **公開済み(2026-12-16)**: https://kantai-card-battle.kantaibattle.workers.dev
> このセッションで、API トークン経由で公開し、サーバの通し確認(`node apps/server/scripts/check-online.mjs <URL>`)が全部 OK でした。

## 6. 公開したあとの確認

1. その URL を開く →「オンライン対戦へ」→ 名前を入れて「部屋を作る」。
2. 待合室に出た **部屋コード** か **リンク** を、友だちに送る(リンクは `…workers.dev/?room=ABCDE` の形)。
3. 友だちがリンクを開いて名前を入れ、「入る」を押す。
4. 席が足りなければ「CPU を足す」。「試合開始」を押すと始まる。
5. 途中でブラウザを再読み込みしても、同じ席に戻れることを確かめる。

## 7. 更新するとき

ソースを直したら、もう一度 `npm run deploy` するだけです(同じ URL のまま入れ替わります)。
遊んでいる最中の部屋は、入れ替わりのときに接続が一度切れますが、自動でつなぎ直して同じ席に戻ります。

## 8. 使用量を見る・上限

- ダッシュボードの **Workers & Pages** → `kantai-card-battle` → **Metrics** で、リクエスト数が見られます。
- 無料プランの目安(2026 年 12 月に確認した公式ページの抜粋による。実際の数値は公式で確認してください):
  - 1 日 10 万リクエスト(UTC の 0 時 = 日本時間 9 時にリセット)。
  - 受信した WebSocket の電文は 20 通で 1 リクエストと数える。送信は数えない。
  - ターン制なので、数人の友だち内の対戦なら、まず収まります。
- 上限を超えると、その日の残りは新しい操作が失敗します(翌日に戻る)。請求は発生しません。

## 9. 困ったとき

| 症状 | 原因と対処 |
|---|---|
| `wrangler login` でブラウザが開かない | 表示された URL を手で開く。それでもだめなら付録 A(API トークン) |
| `npm run deploy` で `You need to register a workers.dev subdomain` | §1 の手順 4(サブドメインの登録)が済んでいない。ダッシュボードの Workers & Pages で登録する |
| `Durable Objects are only available on the Workers Paid plan` のような表示 | 無料プランで使えるのは SQLite 版だけ。`apps/server/wrangler.jsonc` の `migrations` が `new_sqlite_classes` になっていることを確かめる(最初から、そうなっています) |
| 画面は出るが、部屋が作れない・「サーバにつながりません」 | ブラウザの開発者ツール(F12)→ Network で `/api/new` と `ws` の応答を見る。URL に `?server=` が付いていないか確認する |
| `Asset upload failed` / `401 Unauthorized`(画面のアップロードで失敗) | 古い版の手順の症状。今の `npm run deploy` は画面を Worker に埋め込むので出ません。`git pull` して最新にする |
| 部屋コードを入れても「見つかりません」 | 部屋が 3 日放置されて消えた、または入力違い。もう一度「部屋を作る」 |
| 友だちが「この部屋は試合中です」と出る | 試合が始まった部屋には新しく入れない。入れるのは、前から居た人が再接続するときだけ(同じブラウザで開く) |
| 他人にも使われないか心配 | 部屋コードは 5 文字(約 2,800 万通り)で、知らない人は入れません。コードを公開の場に貼らなければ大丈夫です |

## 付録 A: API トークンでログインする(ブラウザが開けないとき)

1. ダッシュボード右上のアイコン → **My Profile** → **API Tokens** → **Create Token**。
2. テンプレート **Edit Cloudflare Workers** の「Use template」を選ぶ。
3. 「Account Resources」は自分のアカウント、「Zone Resources」は「All zones」のままでよい。**Continue to summary** → **Create Token**。
4. 表示されたトークンをコピーする(**この画面を閉じると二度と見られません**)。
5. ターミナルで、トークンを環境変数に入れてから公開する。

   Mac / Linux:

   ```bash
   export CLOUDFLARE_API_TOKEN=コピーしたトークン
   npm run deploy
   ```

   Windows(PowerShell):

   ```powershell
   $env:CLOUDFLARE_API_TOKEN="コピーしたトークン"
   npm run deploy
   ```

トークンは **パスワードと同じ** です。チャットや Git に貼らないでください。

## 付録 B: 公開をやめる・消す

- ダッシュボード → Workers & Pages → `kantai-card-battle` → **Settings** → いちばん下の **Delete**。
  部屋のデータ(Durable Object)も一緒に消えます。

## 付録 C: 自分のドメインで公開したい場合

`workers.dev` ではなく `game.example.com` のような名前で公開するには、そのドメインを Cloudflare に追加(DNS を Cloudflare に移す)したうえで、
`apps/server/wrangler.jsonc` に `"routes": [{ "pattern": "game.example.com", "custom_domain": true }]` を足して `npm run deploy` します。
最初は `workers.dev` のままで十分です。
