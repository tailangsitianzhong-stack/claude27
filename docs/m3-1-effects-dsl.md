# M3-1 設計: 効果 DSL(カード・特性・指揮官で共通)

> **状態: 実装済み**(M3-1)。カードの画面(手札・対象選択)と AI のカード使用は M3-2 で実装済み(§8)。

- 対象: M3(カード)・M4(指揮官)の実装者
- 前提: [design.md](design.md) §9・§12.5、[m1-4-traits-design.md](m1-4-traits-design.md)(ModifierSource)

---

## 1. 決定

1. **効果はデータ(DSL)で書く**。DSL は JSON にできる値だけで書き、関数を含めない。state に保存でき、リプレイ・通信にそのまま乗る。
2. DSL は `compileMods(label, mods) → ModifierSource` で、M1-4 の **ModifierSource(フック)に変換**する。戦闘・移動・経済の処理は ModifierSource しか見ない。DSL を足しても、処理の側は変わらない。
3. **特性も DSL に移す**(16 種のうち 13 種)。DSL で書けないものだけを名前付きフックで残す。
   - フックのまま: 歴戦(金剛。攻撃回数を数える状態を持つ)、不沈艦(武蔵。1 回だけ沈まない)、身軽(哨戒艇。探索ハンドラ側の規則)。
   - 数値は今までどおり `data/traits.ts` の `TRAIT_PARAMS` に置き、DSL はそれを参照する(戦力試算 `balance/power.ts` と共有)。
4. カードの効果は **「すぐ起きること(onPlay)」と「残る効果(effect)」** の 2 つに分ける。残る効果は `state.effects` に保存し、持続(duration)が切れたら消す。
5. フィールドカードは今までどおり `state.field`(場に 1 枚)。中身はカード定義の DSL を引く。
6. 盤面の回転対称を崩す効果は作らない。design.md の「潮流(東向きの移動コスト −1)」は絶対方向に依存するので、**「全艦の MOV +1」に変更**した。

## 2. DSL

### 2.1 補正(Mod)

1 つの Mod が ModifierSource のフック 1 つに対応する。`when` は条件の配列(すべて満たすとき有効)。

| `on` | いつ効くか | 書ける値 | ModifierSource |
|---|---|---|---|
| `attack` | この効果を持つ艦が攻撃するとき(通常の攻撃だけ) | `atk` `ignoreArmor` `factor` `addTag` | `attackerMods` |
| `defend` | この効果を持つ艦が攻撃されるとき(副次被害も含む) | `arm` `factor` | `defenderMods` |
| `allyAttack` | 半径 `radius` 以内の味方艦(自分を除く)が攻撃するとき | `atk` | `allyAttackerMods` |
| `allyDefend` | 半径 `radius` 以内の味方艦(自分を除く)が攻撃されるとき | `arm` `factor` | `allyDefenderMods` |
| `stats` | 能力値を求めるとき | `mov` `rng` `powder`(加算) | `statMods` |
| `moveCost` | 地形 `terrain` に入るコスト | `set` `max` `add` | `moveCost` |
| `splash` | 通常の攻撃の後、目標の隣の敵艦へ副次被害 | `factor` | `splashFactor` |
| `untargetable` | 攻撃・母港砲の対象にできない(副次被害は受ける) | – | `untargetable` |
| `moveAfterAction` | 行動した後も移動できる | – | `canMoveAfterAction` |
| `ignoreFieldTags` | 指定したタグのフィールドの効果を受けない | `tags` | `ignoreFieldTags` |
| `market` | 市場で `item` を買う値段 | `price` | `marketPrice` |
| `income` | 収入。`mineKind` を付けると、その種類の鉱山 1 つごと | `gold` `iron` `rate` | `income` |
| `buildCost` | 建造費の倍率(`generalOnly`: 汎用艦だけ) | `rate` | `buildCostRate` |
| `lootRate` | この艦がとどめを刺したときの略奪率 | `rate` | `eliminationLootRate` |
| `rule` | 試合全体の規則 | `noHqAttack` | `forbidsHqAttack` |

能力値は最後に下限をかける(MOV 0 以上、RNG 1 以上、火薬 1 以上)。霧の「RNG −1(最低 1)」はこの下限で表す。

母港は特性・効果を持たない(フィールドの影響も受けない)。停戦交渉は「母港を攻撃する側」の発生源(`playerSources`)で判定する。

### 2.2 条件(Cond)

攻撃の状況(AttackContext)に対する述語。

| 条件 | 意味 |
|---|---|
| `{ distance: { eq?, min?, max? } }` | 攻撃側と目標の距離。`eq: "range"` は「ちょうど有効射程」 |
| `{ sameLine: true }` | 攻撃側と目標が同じ行か列 |
| `{ movedAtLeast: n }` | 攻撃側がそのターンに n 以上動いた |
| `{ target: "hq" \| "ship" }` | 目標の種類 |
| `{ attackerAtkAtLeast: n }` | 攻撃側の素の ATK が n 以上 |
| `{ tag: "torpedo" }` | 攻撃に付いた印(雷撃が付ける。護衛・水雷戦が見る) |

条件はこの表のとおり閉じた集合にする。新しい条件が必要になったら、ここと `effects/compile.ts` の両方に足す(DSL を小さなプログラミング言語にしない)。

### 2.3 例

```ts
// 雷撃(駆逐艦)
{ on: "attack", when: [{ distance: { eq: 1 } }], atk: 6, ignoreArmor: true, addTag: "torpedo" }
// 護衛(巡洋艦)
{ on: "allyDefend", radius: 1, when: [{ tag: "torpedo" }], factor: 0.5 }
// 大艦巨砲(フィールド)
{ on: "attack", when: [{ attackerAtkAtLeast: 20 }], atk: 4 }
// 黄金の潮(フィールド)
{ on: "income", mineKind: "gold", gold: 5 }
```

## 3. カード

```ts
interface CardDef {
  id; name; kind: "tactic" | "field";
  cost: Partial<Resources>;
  target: "none" | "ownShip" | "seaTile";   // seaTile: 自艦から距離 3 以内の空いた海・浅瀬(鉱山のマスは不可)
  onPlay?: Instant[];                        // { heal } | { gain } | { placeTrap: { damage } }
  effect?: { scope: "target" | "ownShips" | "self"; duration: Duration; mods: Mod[] };
  field?: { mods: Mod[]; tags?: ["weather"] };
  copies: number;                            // 山札に入る枚数
  text: string;                              // UI の説明文
}
```

### 3.1 持続(Duration)

| 種類 | 消えるとき | 使うカード |
|---|---|---|
| `thisTurn` | 出した人の手番の終わり | 一斉射撃、増速 |
| `untilOwnerTurnStart` | 出した人の次の手番の始め | 煙幕 |
| `uses` | `consumedBy`(`attack` / `income`)が n 回起きたら | 徹甲弾(その艦の攻撃 1 回)、臨時徴税(次の収入 1 回) |

フィールドは `state.field.remainingOwnerTurns`(出した人の手番 3 回分。出した手番を 1 回目と数える)。

### 3.2 範囲(scope)

`state.effects` の各効果は、誰に効くかを持つ: `{ ship: id }`(その艦)、`{ ownShips: player }`(その人の全艦。後から就役した艦にも効く)、`{ player: id }`(その人の経済)。フィールドは全艦・全員に効く。

### 3.3 一覧(design.md §9.2・§9.4 の 18 種。数値は M3-3 で調整した値)

| カード | 種類 | コスト | 対象 | DSL |
|---|---|---|---|---|
| 緊急修理 | 戦術 | 金 25 | 自艦 | onPlay `heal 15` |
| 一斉射撃 | 戦術 | 火薬 4 | – | ownShips・thisTurn・`attack atk+4` |
| 煙幕 | 戦術 | 金 20 | 自艦 | target・untilOwnerTurnStart・`untargetable` |
| 増速 | 戦術 | 金 10 | 自艦 | target・thisTurn・`stats mov+3` |
| 徹甲弾 | 戦術 | 火薬 3 | 自艦 | target・uses 1(attack)・`attack ignoreArmor` |
| 補給船団 | 戦術 | 金 20 | – | onPlay `gain 火薬 15` |
| 機雷敷設 | 戦術 | 鉄 5 | 海マス | onPlay `placeTrap 15` |
| 臨時徴税 | 戦術 | – | – | onPlay `gain 金 25`、self・uses 1(income)・`income rate 0.5` |
| 霧 | フィールド(天候) | 金 5 | – | `stats rng−1` |
| 嵐 | フィールド(天候) | 金 10 | – | `stats mov−1`、`moveCost shoal set 3` |
| 凪 | フィールド(天候) | 金 5 | – | `moveCost shoal set 1` |
| 鉄不足 | フィールド | 金 15 | – | `market iron 5` |
| 火薬景気 | フィールド | 金 10 | – | `market powder 1` |
| 黄金の潮 | フィールド | 金 20 | – | `income mineKind gold +8` |
| 潮流 | フィールド | 金 10 | – | `stats mov+1`(変更。§1-6) |
| 停戦交渉 | フィールド | 金 20 | – | `rule noHqAttack` |
| 大艦巨砲 | フィールド | 金 20 | – | `attack (ATK 20 以上) atk+5` |
| 水雷戦 | フィールド | 金 15 | – | `attack (雷撃) atk+6`(+6 → +12) |

- 全天候艦(ヴァンガード)は `ignoreFieldTags: ["weather"]` で、天候フィールド(霧・嵐・凪)の効果を受けない。凪の恩恵も受けないが、もともと浅瀬のコストが 1 なので失うものはない。
- 煙幕の艦も、大和の副次被害は受ける(対象に「選ばれない」だけ)。

### 3.4 機雷

- 置ける場所: 自艦から距離 3 以内の、艦・鉱山・自分の機雷のない海か浅瀬。他人の機雷があるかどうかは置けるかに影響しない(見えないものが分かってしまわないように)。同じマスに持ち主の違う機雷が重なることがある。
- ダメージは置いたときのカードの値を機雷に持たせる(`Trap.damage`)。
- 所有者以外の艦が入ると、15 ダメージ(装甲無視)を受けて機雷は消える。その艦はそのマスで止まり、そのターンはもう動けない。沈めたら所有者の撃沈に数える。
- 所有者だけに見える(`viewFor`)。置いたときのイベント `TrapPlaced` も持ち主だけに見せる(`eventVisibleTo`。`CardPlayed` には場所を入れない)。経路の検証も到達可能マスの計算も機雷を見ない(見えないものを避けられないように)。出撃マスには機雷のあるマスを選ばない。
- 機雷で止まった艦は `traitState.trapStopped` が立ち、次の自分の手番まで動けない。移動量(`moveUsed`)は機雷のマスまでの分だけ数える。
- 持ち主が脱落すると、その人の機雷は消える。

### 3.5 山札

- 山札は全員共通。各カードを `copies` 枚(戦術 3 枚・フィールド 2 枚 → 計 44 枚)入れて、開始時に混ぜる。
- 初期手札 3 枚、手番の始めに 1 枚引く。手札の上限は 5 枚(超えたら引いたカードは捨て札)。
- 山札が尽きたら、捨て札を混ぜて新しい山札にする。
- 使ったカードは捨て札へ。宝箱から出るカードは山札とは別に作る(全 18 種から均等)。

### 3.6 PlayCard

```ts
{ type: "PlayCard"; player; cardId; target?: { shipId } | { tile: Coord } }
```

手順: 手札にあるか → 対象が正しいか → コストを払う → onPlay → 残る効果を `state.effects` へ(フィールドは `state.field` を上書き)→ 手札から捨て札へ。イベント: `CardPlayed`、`FieldChanged`、`EffectAdded`、`EffectExpired`、`TrapPlaced`、`TrapTriggered`、`DeckReshuffled`。

- 緊急修理は HP が満タンの艦には出せない(`getLegalActions` に無駄な手が並ばないように)。
- 判定は `cards.ts` の `checkCardTarget` に集め、ハンドラ・`cardTargets`・`getLegalActions` が同じものを使う。
- `getLegalActions` は、同じ種類のカードが手札に複数あっても 1 枚分だけ列挙する。機雷は置けるマスをすべて列挙する。

## 4. 発生源の集め方(`traits/sources.ts`)

```
艦の発生源 = 特性 → フィールド(無視するタグを除く)→ その艦に効く効果(ship / ownShips)
プレイヤーの発生源 = 自艦の特性 → フィールド → その人に効く効果(player)
```

- 加算は順序によらないが、内訳表示を安定させるために順序は固定。
- 雷撃のタグは特性の段で付くので、フィールド(水雷戦)の条件 `tag` で見える。

## 5. 寿命の管理

| とき | すること |
|---|---|
| 手番の始め | 出した人の `untilOwnerTurnStart` を消す。フィールドの残り回数を減らす(既存) |
| 収入を受け取ったとき | その人の `uses(income)` を 1 減らす |
| 攻撃が解決したとき | 攻撃した艦の `uses(attack)` を 1 減らす |
| 手番の終わり | 出した人の `thisTurn` を消す |
| 脱落 | その人が出した効果を消す。その人が出したフィールドも消す(残り回数が減らなくなるため) |
| 艦が沈んだとき | その艦に付いた効果を消す |

## 6. M4(指揮官)への引き継ぎ

- パッシブ(オーラ)は `allyAttack` / `allyDefend` / `stats` の DSL で書ける。旗艦に付けた効果(scope `ship`)にし、`radius` で範囲を表す。「オーラ内の味方の MOV +1」のような能力値のオーラは、今の DSL にはない(`stats` は自分だけ)。M4 で `allyStats`(radius)を足す。
- アクティブスキルは「カードと同じ onPlay + effect」で書き、クールダウンだけ指揮官側で持つ。
- **M4-1 での実装**([m4-1-commanders.md](m4-1-commanders.md)): `allyStats` は足さず、指揮官の定義に `aura: Mod[]` を持たせた。
  `sourcesFor` が「旗艦から距離 2 以内の艦」にだけ、その Mod を発生源として足す。
  こうすると `stats` / `defend` などの既存の Mod がそのままオーラになる。

## 7. 実装メモ(M3-1)

- `RULES_VERSION` 6(山札を組むので乱数の消費順が変わる)。
- 自己対戦(AI はまだカードを使わない、各 100 試合): 2 人 殲滅 85%・3 人 44%・4 人 18%。M2-2 と同じ範囲。1 試合の時間は 4 人で約 8% 増えた(発生源の収集が増えたため)。
- 護衛などの「味方からの支援」は、目標に隣接する艦だけでなく、全味方艦に聞いて発生源の側で半径を判定するようにした(`allyDefend` の `radius`)。

## 8. 画面と AI(M3-2)

**画面**(`apps/web/src/ui/cards.ts`・`hud.ts`・`main.ts`)
- 右パネルの「手札」タブに、手番プレイヤーの手札を並べる(コスト・説明・使える/使えない理由)。出せるかの判定は `cardPlayability`(core)をそのまま使う。
- 対象を取らない札(補給船団・一斉射撃・フィールドなど)は「使う」ですぐ出る。自艦・海のマスを対象にする札は選択待ちになり、対象にできるマスが紫に光る。盤面をクリックで出す。**自艦を選んでいれば、緊急修理などはその艦に直接出る**。Esc または同じ札をもう一度押すと取り消し。
- 情報パネルに、場のフィールド(出した人・残り手番)と効いている効果を出す。自分の機雷は、手番中の持ち主にだけ暗い橙のマスで見える(ホバーにも出る)。ログに他人の機雷の設置は出さない。
- 手札は常に手番プレイヤーのものだけを出す(ホットシートでは手番交代の画面で隠れる)。

**AI**(`packages/ai/src/cards.ts`)は design.md §10 を参照。自己対戦の集計(`selfplay --report`)に、カードごとの使用枚数と勝率の表を足した。
