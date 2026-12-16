# core(ルール本体)の設計と約束事

`packages/core` はゲームルールのすべてを持つ純粋な TypeScript ライブラリ。DOM・Three.js・ネットワークに依存しない。仕様は [design.md](design.md)、ここでは実装の約束事をまとめる。

## 全体の流れ

```
createGame(config) ─→ { state, events }       state は 1 番手の開始フェーズ処理済み
applyAction(state, action) ─→ { ok: true, state, events } | { ok: false, error }
viewFor(state, playerId) ─→ 表示用 state(隠し情報を伏せたもの)
replay(record) ─→ 記録から state を再現
```

- `applyAction` は元の state を**変更しない**。内部で `structuredClone` した draft をハンドラが書き換え、成功したら draft を返す。
- UI は `events` を順に再生(3D 演出)してから、返ってきた `state` に同期する。ルールの真実は常に state。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `types.ts` | GameState と関連型。JSON にそのまま保存できる形だけを使う |
| `actions.ts` / `events.ts` | アクション(入力)とイベント(出来事)の型 |
| `engine.ts` | `applyAction` と、アクション種別 → ハンドラの登録表 |
| `turn.ts` | 開始フェーズ・終了フェーズ・手番とラウンドの送り・終了判定 |
| `handlers/*.ts` | アクションごとの処理 |
| `setup.ts` | `createGame` |
| `queries.ts` | state を読むだけのヘルパー(UI・AI からも使う) |
| `rng.ts` | 決定論的な乱数 |
| `geometry.ts` | 座標・距離・回転 |
| `map/` | マップ生成器(`generate.ts`)。入出力の型は `types.ts` |
| `data/` | 数値・艦船定義。バランス調整はここだけ触る |
| `view.ts` / `replay.ts` | 隠し情報の除去、記録と再生 |

## 決定論のルール(必ず守る)

1. 乱数は `rng.ts` の関数に state(または `{ rng }`)を渡して使う。`Math.random`・`Date`・`crypto` は禁止。
2. ID は `newId(state, prefix)` で採番する。
3. オブジェクトを走査するときに順序が結果に影響するなら、ID などで並びを固定する(`Object.values` の順は挿入順なので、生成順が決定論的なら問題ない)。
4. 結果が変わる変更(数値・ルール・マップ生成・乱数の消費順)をしたら `version.ts` の `RULES_VERSION` を上げる。古いリプレイは再生できなくなる(そのことは `replay` がエラーで知らせる)。

## アクションを追加・実装する手順

1. `actions.ts` に型を追加する(すでに全アクションの型はある)。
2. `handlers/` に `handleXxx(state, action, ctx)` を書く。
   - 検証は `ensure(条件, コード, 日本語メッセージ)`。失敗すると RuleError が投げられ、draft ごと破棄される。
   - 起きたことは `ctx.emit({...})` で通知する。必要なら `events.ts` に型を足す。
3. `engine.ts` の `HANDLERS` で `notYet(...)` を差し替える。
4. テストを書く。最低限「成功時の状態」「拒否されるケース」「元の state が不変」。

手番プレイヤーの確認とゲーム終了の確認は `applyAction` が共通で行うので、ハンドラでは不要。

## 隠し情報

`viewFor` が伏せるもの: 乱数状態と seed(宝箱やドローを先読みできるため)、他人の手札と山札の中身、他人の機雷。オンライン化(M5)ではサーバーが本物の state を持ち、クライアントには `viewFor` の結果だけを送る。イベントも `eventVisibleTo(event, viewer)` で絞ってから送る(機雷を置いた場所 `TrapPlaced` は持ち主だけ)。

## 戦闘・移動・特性(M1-4 で実装済み)

設計と差分は [m1-4-traits-design.md](m1-4-traits-design.md)。

- 盤面は回転対称(正方形は 90°、3 人戦の六角の三角盤は 120°。[m4-0-hex3p.md](m4-0-hex3p.md))。距離・隣接・回転は必ず `geometry.ts` の `distance` / `neighbors` / `neighborsOf` / `toSeat` / `fromSeat` / `sameLine` を通し、`manhattan` や `neighbors4` を直接使わない。
- 「最初に見つかったマスを選ぶ」処理(出撃マス、移動の同点の経路など)は、席から見た順(`neighborsOf(map, c, 席)`、`fromSeat` した座標)で探し、絶対座標の順に依存させない(どの席でも同じ結果にするため。`packages/ai/src/sim.test.ts` で、正方形 4 人戦・六角 3 人戦とも、席の割り当てをずらしても結果が同じことを確かめている)。
- ダメージ計算は `combat/compute.ts` の `computeAttack` に一本化。実際の攻撃・UI の予告・AI の評価はすべてこれを通す。
- 特性は `traits/registry.ts`。多くは効果 DSL(`effects/dsl.ts`)で書き、`effects/compile.ts` の `compileMods` で `ModifierSource`(フック)に変換する。数値は `data/traits.ts`。
- 発生源は `traits/sources.ts` で集める: 艦は `sourcesFor`(特性 → フィールド → その艦の効果)、プレイヤー単位(建造費・市場・収入)は `playerSources`。
- 移動は `movement.ts`(`reachableTiles` の経路はそのまま `MoveShip` に使える)。
- 艦の `acted` が立つと移動できない(アイオワを除く)。探索した哨戒艇は `traitState.explored` で移動不可、攻撃は可。
- 脱落・略奪・勝利は `combat/apply.ts`。

## カード(M3-1 で実装済み)

設計は [m3-1-effects-dsl.md](m3-1-effects-dsl.md)。

- 定義は `data/cards.ts` の `CARD_DEFS`(18 種。効果は DSL)。出せるか・対象の一覧は `cards.ts`(`cardTargets`・`cardPlayability`。UI・AI・`getLegalActions` 共通)。
- 使用は `handlers/cards.ts`(`handlePlayCard`。売却 `handleSellCard` も同じファイル)。残る効果は `state.effects`、寿命は `effects/lifecycle.ts`(手番の始め・終わり、攻撃・収入での回数消費、撃沈・脱落)。
- 山札は `setup.ts` で組み、`turn.ts` の `drawCard` が尽きたら捨て札を混ぜ直す。
- 機雷は `state.traps`。踏む処理は `handlers/move.ts`(経路の検証は機雷を見ない)。

## 未実装(担当マイルストーン)

| 内容 | 担当 |
|---|---|
| カード(山札構築・使用・フィールド) | M3-1 済(画面と AI のカード使用は M3-2) |
| 指揮官 | M4 |
| `getLegalActions`(AI 用の合法手列挙。`reachableTiles` と `attackableTargets` が部品) | M2-1 済(`legal.ts`。市場の数量は 1/5/10/最大のみ列挙) |
| 自己対戦シミュレータ(`packages/ai/src/sim.ts`、`scripts/selfplay.ts`) | M2-2 済 |
