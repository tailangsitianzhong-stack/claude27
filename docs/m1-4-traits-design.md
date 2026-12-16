# M1-4 設計: 戦闘・移動と特性の組み込み

> **状態: 実装済み**(M1-4)。実装時に設計から変えた点は末尾の「付録: 実装との差分」を参照。

- 対象: M1-4(移動・攻撃・母港砲撃・撃沈・脱落)の実装者
- 前提: [design.md](design.md) §6〜§7、[core-architecture.md](core-architecture.md)
- この文書は**設計だけ**。コードは M1-4 で書く。

---

## 1. 方針: 「補正の発生源(ModifierSource)」と「1 本のダメージ計算」

### 1.1 決定

1. 特性は、**フック関数の登録表**(`traits/registry.ts`)で実装する。効果 DSL(design.md §12.5)はまだ作らない。
2. 戦闘の数値はすべて、1 つの純粋関数 `computeAttack()` を通す。**同じ関数**を、実際の攻撃・UI のダメージ予告・AI の評価の 3 か所で使う。予告と実際の結果が食い違うバグが、構造的に起きなくなる。
3. 補正の発生源は「特性」に限らない。後で増える指揮官(M4)・フィールドカード(M3)・戦術カードの一時効果(M3)も、同じ `ModifierSource` の形で差し込めるようにしておく。M1-4 では発生源は特性だけ。
4. 数値(+5、×1.3 など)は `data/traits.ts` に置き、コードに直書きしない。

### 1.2 DSL を後回しにする理由

- 名艦 12 隻の特性は、条件がばらばら。同じ行や列にいるか、最大射程ちょうどか、そのターンに 3 マス動いたか、毎ターン最初の攻撃か、など。今これを全部表せる DSL を作ると、DSL 自体が小さなプログラミング言語になる。
- カードの効果(M3)がまだ決まっていない。表すべき範囲が分からないうちに DSL を固めると、作り直しになる。
- フックの形を先に決めておけば、M3-1 の DSL は「DSL を読んでフックを作る変換器」として後から足せる。特性をフックのまま残しても、DSL に移しても、戦闘処理の側は変わらない。

design.md §12.5 の「特性も DSL で書く」は、M3-1 で再判断する(このファイルの §9)。

---

## 2. 用語と型

```ts
/** 攻撃する側・される側。母港も戦闘に参加する */
type Unit =
  | { kind: "ship"; ship: Ship }
  | { kind: "hq"; owner: PlayerId };

type AttackKind = "main" | "splash"; // splash = 大和の副次被害

/** 攻撃 1 回の状況(読み取り専用) */
interface AttackContext {
  state: GameState;
  attacker: Unit;
  target: Unit;
  kind: AttackKind;
  /** 攻撃側と目標のマンハッタン距離 */
  distance: number;
  /** 攻撃側の有効射程(補正後)。ウォースパイトの「最大射程ちょうど」の判定に使う */
  effectiveRange: number;
  /** 付いたタグ。例: "torpedo"(護衛が見る) */
  tags: Set<AttackTag>;
}
type AttackTag = "torpedo" | "ignoreArmor";

/** 補正を積み上げる入れ物(計算の途中だけ使う。state には保存しない) */
interface AttackMods {
  atkFlat: Modifier[];        // ATK への加算
  armFlat: Modifier[];        // 装甲への加算
  ignoreArmor: Modifier[];    // 1 つでもあれば装甲 0
  damageFactor: Modifier[];   // 最終ダメージへの倍率
}
interface Modifier { source: string; value: number } // source は UI 表示用の名前(「T字戦法」など)
```

### 2.1 ModifierSource(補正の発生源)

```ts
interface ModifierSource {
  /** UI に出す名前 */
  label: string;

  // --- 攻撃側として ---
  attackerMods?(ctx: AttackContext, mods: AttackMods): void;
  /** 攻撃が解決した後(撃沈判定の後)に起きること。大和の副次被害、金剛の戦歴 +1 など */
  afterAttack?(ctx: AttackContext, result: AttackResult, effects: AfterAttackEffects): void;

  // --- 防御側として ---
  defenderMods?(ctx: AttackContext, mods: AttackMods): void;
  /** 撃沈されるダメージを受けたとき。true を返すと HP 1 で残る(武蔵) */
  preventSinking?(state: GameState, ship: Ship): boolean;

  // --- 周囲の味方として(護衛) ---
  /** 自分の近くにいる味方が攻撃されたとき */
  allyDefenderMods?(ctx: AttackContext, self: Ship, mods: AttackMods): void;

  // --- 能力値・移動 ---
  statMods?(state: GameState, ship: Ship, stats: MutableStats): void; // MOV・RNG・火薬など
  moveCost?(state: GameState, ship: Ship, terrain: Terrain, base: number): number;
  canMoveAfterAction?: boolean; // アイオワ

  // --- 経済・その他 ---
  buildCostRate?(state: GameState, owner: PlayerId, def: ShipClassDef): number; // ドレッドノート
  eliminationLootRate?: number; // ミズーリ(この艦がとどめを刺したとき)
  // 指揮官まわり(長門)は M4 で追加: commanderAuraBonus / commanderCooldownReduction
}
```

### 2.2 発生源の集め方

```ts
/** その艦に効く補正の発生源を、決まった順で返す */
function sourcesFor(state: GameState, ship: Ship): ModifierSource[] {
  return [
    ...traitSources(ship),            // M1-4: 艦の特性(ShipClassDef.traits の順)
    // ...commanderSources(state, ship),   // M4
    // ...fieldSources(state, ship),       // M3(全天候艦はここで天候系を除外する)
    // ...temporaryEffectSources(state, ship), // M3(一斉射撃・煙幕・増速など)
  ];
}
```

- 母港は特性を持たない。M1-4 では、母港の `sourcesFor` は空。
- 加算はどの順で積んでも結果が同じになるが、UI の内訳表示を安定させるため、順序は固定する。

---

## 3. ダメージ計算の手順(順序が仕様)

`computeAttack(state, attacker, target, kind = "main") → AttackPreview`

| 段 | 処理 |
|---|---|
| 0 | 合法性: 射程内か、火薬は足りるか、行動済みでないか、目標は敵か。不正なら `{ legal: false, reason }` を返す(予告用。ハンドラは RuleError にする) |
| 1 | 基礎値: 攻撃側 `ATK`・`powder`、目標 `ARM`。艦なら ShipClassDef、母港なら `RULES.hq` |
| 2 | 攻撃側の補正: `sourcesFor(attacker)` の `attackerMods` |
| 3 | 目標側の補正: `sourcesFor(target)` の `defenderMods` |
| 4 | 周囲の味方の補正: 目標に 4 方向で隣接する、**目標の味方の艦**の `allyDefenderMods`(護衛) |
| 5 | `ATK' = ATK + Σ atkFlat`、`ARM' = ignoreArmor があれば 0、なければ max(0, ARM + Σ armFlat)` |
| 6 | `基本ダメージ = max(ATK' − ARM', ceil(ATK' / 3))`(design.md §7.2) |
| 7 | `最終ダメージ = max(1, floor(基本ダメージ × Π damageFactor))` |

戻り値:

```ts
interface AttackPreview {
  legal: boolean; reason?: string;
  damage: number;
  powderCost: number;
  breakdown: { atk: Modifier[]; arm: Modifier[]; ignoreArmor: Modifier[]; factor: Modifier[] };
  lethal: boolean;          // 予告用(不沈艦の発動は考慮した上で判定)
  splash: { target: Unit; damage: number }[]; // 大和の副次被害の予告
}
```

丸めの規則:
- 倍率をかけた後は**切り捨て**、ただし最低 1。
  - 例: 薄い甲板 13 × 1.3 = 16.9 → 16
  - 例: 護衛 13 × 0.5 = 6.5 → 6
- 倍率が複数あるときは、先に全部掛け合わせてから 1 回だけ丸める。

---

## 4. 攻撃の流れ(`Attack` / `HQFire` ハンドラ)

```
1. preview = computeAttack(...); legal でなければ fail
2. 火薬を消費(共有在庫)
3. 攻撃側を行動済みにする: ship.acted = true、traitState.attacksThisTurn += 1
   (母港なら hq.firedThisTurn = true)
4. emit ShotFired → applyDamage(target, preview.damage, by = 攻撃側)
5. afterAttack フック(攻撃側の発生源)を順に実行
   - 金剛: 戦歴 +1
   - 大和: 副次被害を予約(AfterAttackEffects.splash に積む)
6. 予約された副次被害を順に解決: computeAttack(..., kind = "splash") → applyDamage
7. 脱落・勝敗判定(applyDamage の中で母港が 0 になった場合)
```

`applyDamage(state, ctx, target, amount, by: { player: PlayerId; ship?: Ship })`:
1. 艦が受けて HP が 0 以下になるとき、目標の `preventSinking` を順に確認する。true を返したものがあれば、HP を 1 にして終わる(`ShipSurvived` イベント)。
2. それでも沈むときは、艦を削除する。
   - 撃沈した側の `stats.sunkValue += 金換算`
   - `ShipSunk` イベントを出す
   - 占領中の情報は、艦がいなくなるので次の判定で自然に消える(`turn.ts` の resolveCaptures が処理済み)
   - 指揮官の負傷処理は M4
3. 母港の HP が 0 になったら `eliminatePlayer(victim, by)`(§6)。

---

## 5. 特性ごとの実装表

数値は `data/traits.ts` の `TRAIT_PARAMS` に置く。

| 特性 | 使うフック | 条件と効果 | 状態 |
|---|---|---|---|
| 身軽 (nimble) | (探索ハンドラ側で実装済み) | 探索しても `acted` を立てない | `traitState.explored` |
| 雷撃 (torpedo) | attackerMods | `distance === 1` なら ATK+6、ignoreArmor、タグ `torpedo` を付ける。**目標が母港でも有効** | – |
| 護衛 (escort) | allyDefenderMods | 隣接する味方が、タグ `torpedo` 付きの攻撃を受けたら damageFactor ×0.5。護衛艦が 2 隻いても ×0.5 は 1 回だけ(source が同じなら重複させない) | – |
| T字戦法 (t_crossing) | attackerMods | 攻撃側と目標の x または y が同じなら ATK+5 | – |
| 弩級の祖 (dreadnought_origin) | buildCostRate | 汎用艦なら ×0.8。今の `buildCost()` の直書きをこのフックに移す | – |
| 歴戦 (veteran) | attackerMods / afterAttack | **攻撃前**の戦歴が 3 以上なら ATK+2、6 以上ならさらに +2。攻撃後に戦歴 +1(4 回目の攻撃から +2 になる) | `traitState.battleRecord` |
| 遠距離命中 (long_range_hit) | attackerMods | `distance === effectiveRange` なら ATK+5 | – |
| 巡洋戦艦 (battlecruiser) | attackerMods | 攻撃時点で `ship.moveUsed >= 3` なら ATK+3 | – |
| 薄い甲板 (thin_deck) | defenderMods | `distance >= 4` なら damageFactor ×1.3 | – |
| 連合艦隊旗艦 | allyAttackerMods | **M1-7 で変更**: 距離 2 以内の味方艦の ATK+2。指揮官まわりは M4 | – |
| 精密射撃 (precision_fire) | attackerMods | **M1-7 で変更**: 距離 4 以上なら ignoreArmor(旧: `attacksThisTurn === 0`) | – |
| 全天候艦 (all_weather) | moveCost | 浅瀬のコストを 1 にする。天候の免除は M3 の fieldSources 側で判定する | – |
| 不沈艦 (unsinkable) | preventSinking | 未使用なら true を返して使用済みにする | `traitState.unsinkableUsed` |
| 降伏調印 (surrender_signing) | attackerMods / eliminationLootRate | 目標が母港なら ATK+3。この艦のとどめで母港を破壊したら、略奪率を 1.0 にする | – |
| 46cm 主砲 (main_gun_46cm) | splashFactor(宣言)| 目標の位置に 4 方向で隣接する**攻撃側以外のプレイヤーの艦(敵艦)**それぞれに、`kind="splash"`、ATK = floor(ATK' × 0.5) で追加攻撃する。目標が母港でも、隣接する艦には当たる | – |
| 高速戦艦 (fast_battleship) | canMoveAfterAction | 攻撃後も残りの移動力で移動できる | – |

### 5.1 副次被害(splash)の扱い

大和の 46cm 主砲で起きる追加ダメージのこと。
- 火薬は消費しない。`attacksThisTurn` も、戦歴も増えない。
- 攻撃側の補正(T字戦法など)は**かけ直さない**。主攻撃の ATK' の半分をそのまま使う。`kind === "splash"` のときは、`attackerMods` を呼ばない。
- 目標側の補正(薄い甲板、不沈艦)は効く。距離は、大和からその艦までの距離で測る。
- 護衛は、雷撃ではないので効かない。
- 副次被害で沈めた艦も、大和の撃沈数に数える。
- 副次被害からさらに副次被害は起きない(連鎖しない)。

### 5.2 精密射撃のメモ(バランス) — M1-7 で解決済み(docs/m1-7-balance.md §4)

各艦の攻撃は通常 1 ターンに 1 回なので、「毎ターン最初の攻撃は装甲無視」は事実上「常に装甲無視」になる。差が出るのは、M4 の突撃提督(再行動)と組み合わせたときだけ。M2-2 の自己対戦でビスマルクの勝率寄与を見て、強すぎれば「装甲半減」などに弱める。

---

## 6. 脱落 `eliminatePlayer(victim, by)`

design.md §3.5 の手順:
1. `alive = false`
2. 脱落者の艦をすべて削除する(`ShipSunk { by: null }`)。撃沈数には数えない。
3. 脱落者の鉱山を中立にし、占領中の情報も消す。強化レベルは残す。
4. 略奪: 率は既定 `RULES.eliminationLootRate`(0.5)。とどめの艦が `eliminationLootRate` を持てば、その値にする。各資源 floor(資源 × 率) を、とどめを刺したプレイヤーへ移す。
5. 設計図をすべて、とどめを刺したプレイヤーへ移す。とどめが無い場合(将来のイベント等)は、試合のプールに戻す。
6. 母港マスの地形は `"hq"` のまま残し、残骸として扱う(通行不可)。
7. ドックの建造待ちと手札は捨てる。手札は捨て札へ。
8. `PlayerEliminated` を出す。生存者が 1 人なら `finishGame(winner, "elimination")`。

手番中のプレイヤー自身が脱落することは、M1-4 の範囲では起きない。攻撃できるのは手番プレイヤーだけで、自分の母港は攻撃できないため。

---

## 7. 移動 `MoveShip { path }`

- `path` は、**現在地を含まない**次のマスからの列。各段は 4 方向に 1 マスずつ。
- 拒否する条件:
  - `acted`(`canMoveAfterAction` が無い場合)、または `traitState.explored` が立っている
  - 範囲外、航行できない地形、敵艦がいるマスを通る
  - 最後のマスに味方艦がいる(味方艦は通過だけできる)
  - 移動コストの合計が残りの移動力 `MOV' − moveUsed` を超える
- 1 ターンに何回に分けて動いてもよい(合計が MOV' まで)。UI で 1 マスずつ動かせる。巡洋戦艦の条件(5 マス以上。M2-2 で全艦の移動 +2 に合わせて 3 から変更)は、合計 `moveUsed` で見る。
- 移動コストの計算: 地形の基本値(海 1、浅瀬 2)に、`sourcesFor(ship)` の `moveCost` を順に適用する。
- `MOV'` = `def.mov` に `statMods` をかけたもの。M1-4 では特性による MOV 補正はないが、入口だけ用意する。
- マスごとに処理するループにしておく。M3 の機雷(途中で止まる)を差し込めるようにするため。
- イベントは `ShipMoved { path }`。

---

## 8. 予告・合法手の API(UI・AI 用)

```ts
reachableTiles(state, shipId): { pos: Coord; cost: number; path: Coord[] }[] // ダイクストラ。決定論のため neighbors4 の順で処理
attackableTargets(state, attacker: Unit): { target: Unit; preview: AttackPreview }[]
computeAttack(state, attacker, target): AttackPreview
```

- `reachableTiles` の経路は、そのまま `MoveShip` の path に渡せる形にする。
- これらを `queries` から公開する。M2-1 の `getLegalActions` は、これらを組み合わせて作る。

---

## 9. M3-1(効果 DSL)への引き継ぎ

- DSL は、上の `ModifierSource` を作る**変換器**にする。DSL の 1 項目が、`attackerMods` や `statMods` などのどれか 1 つに対応する。
- カードの一時効果は `state.effects: { id, defId, target, expires }[]` に保存する。`temporaryEffectSources()` で `ModifierSource` に戻す。
- フィールドカードには `tags: ["weather"]` を付け、全天候艦は `fieldSources` の段階で除外する。
- 特性を DSL に移すかどうかは、M3-1 の時点で決める。移さなくても戦闘処理は変わらない。

---

## 10. テスト計画

1. **設計値の再現**: design.md §6.4 の「撃沈までの発数」の表を、`computeAttack` で計算して完全一致させる(特性を除いた素の値で)。
2. **特性ごと**: 「効く」と「効かない」(条件の境界)を 1 件ずつ。主な境界は次のとおり。
   - 雷撃の距離 1 / 2
   - 遠距離命中の距離 = 射程 / 射程 − 1
   - 巡洋戦艦の移動 2 / 3
   - 薄い甲板の距離 3 / 4
   - 歴戦の 3 回目 / 4 回目の攻撃
   - 精密射撃の 1 回目 / 2 回目の攻撃
   - 不沈艦の 1 回目 / 2 回目の撃沈
3. **組み合わせ**:
   - 雷撃 + 護衛 + 薄い甲板(倍率の掛け合わせと丸め)
   - 大和の副次被害 + 不沈艦
   - 副次被害でのとどめ
   - ミズーリのとどめによる 100% 略奪
4. **予告と実際の一致**: ランダムな局面で、`computeAttack` の予告ダメージと、`applyAction(Attack)` 後の HP 差が常に一致することを確かめる(性質テスト)。
5. **移動**: 浅瀬のコスト、味方の通過、敵による遮断、最後のマスの占有、分割移動、行動後の移動禁止、アイオワの例外、哨戒艇の探索後の移動禁止。
6. **脱落と勝利**: 略奪の端数、設計図の移動、鉱山の中立化、手番送りで脱落者を飛ばすこと、最後の 1 人の勝利。
7. **リプレイ**: 移動・探索・攻撃を含む記録が再現されること(M1-2b でやり残した分)。

---

## 11. ファイル構成(M1-4 で追加)

```
packages/core/src/
  combat/
    compute.ts      computeAttack(純粋関数)
    apply.ts        applyDamage、eliminatePlayer
    units.ts        Unit の基礎値の取り出し
  traits/
    types.ts        ModifierSource・AttackContext・AttackMods
    registry.ts     TraitId → ModifierSource
    sources.ts      sourcesFor()
  data/traits.ts    TRAIT_PARAMS(数値)
  handlers/
    move.ts
    attack.ts       Attack と HQFire
  movement.ts       reachableTiles・移動コスト
```

`events.ts` への追加: `ShipSurvived`、`DamageDealt` への `kind` と `breakdown`。


---

## 付録: 実装との差分

実装(M1-4)で、設計から次の点を変えた。理由とともに記す。

| 項目 | 設計 | 実装 | 理由 |
|---|---|---|---|
| 副次被害の対象 | 「攻撃側以外の艦」 | **敵艦のみ**(攻撃側プレイヤーの艦は当たらない) | design.md の元の仕様「敵艦にも」に合わせた。味方への誤射は入れない |
| 副次被害を起こす宣言 | `afterAttack` フック | `ModifierSource.splashFactor`(宣言的な数値) | ダメージ予告(`computeAttack`)でも副次被害の量を出す必要があり、フックだと state を書き換えずに予告できないため |
| 不沈艦のフック | `preventSinking(state, ship): boolean` | `preventSinking: { available(state, ship), consume(ship) }` | 予告で「沈むか」を判定するのに、状態を書き換えない `available` が必要なため |
| `afterAttack` の引数 | `(ctx, result, effects)` | `(state, ship)` | 使うのは金剛の戦歴 +1 だけで、これで足りるため。副次被害では呼ばない |
| 脱落の判定 | `applyDamage` の中で即時 | `resolveEliminations` で攻撃の最後にまとめて | 副次被害など、同じ攻撃の残りを解決してから判定するため。イベントの順序が「ダメージ → 副次被害 → 脱落 → 勝敗」になる |
| `computeAttack` の合法性 | 不正なら予告を返さない | **ダメージは常に計算**し、撃てるかは `legal` / `illegal` で別に返す | §6.4 の発数表の再現や、AI の評価に、射程外でも素のダメージが欲しいため |
| 倍率の丸め | 切り捨て、最低 1 | 切り捨て、最低 1(浮動小数点の誤差を 1e-9 で吸収) | 13×1.3 のような計算で 16.999… にならないように |
| `ShipMoved` | `{ shipId, path }` | `{ shipId, from, path }` | 3D の移動アニメーションが始点を必要とするため |
| `DamageDealt` | `{ to, amount, hpAfter }` | `kind`(main / splash)と `breakdown`(補正の内訳)を追加 | UI のダメージ内訳表示のため |

### 追加で決めたこと

- 脱落者の資源は、略奪されなかった分も含めて 0 にする(とどめがいないときは、設計図だけプールに戻る)。
- 脱落者の艦は `ShipSunk { by: null }` で沈み、撃沈数には数えない。
- ダメージ予告の `lethal` は、不沈艦が使える間は false(撃沈ではなく HP 1 で残るため)。
- 副次被害で沈めた艦は、大和側の撃沈数(`sunkValue`)に数える。
- `attacksThisTurn` は攻撃の**解決後**に増やす(精密射撃の判定が「1 回目」を見られるように)。
- 戦歴(金剛)は通常の攻撃でだけ増える。母港への攻撃でも増える。
