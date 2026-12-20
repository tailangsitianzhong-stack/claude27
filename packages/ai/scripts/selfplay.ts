/**
 * 自己対戦の一括実行と集計(M2-2)。
 *
 *   npm run selfplay -- --games 100 --players 2,3,4            # 実行して集計を表示
 *   npm run selfplay -- --games 100 --shard 0/4 --out a.jsonl  # 4 並列のうち 0 番(結果を JSON Lines に保存)
 *   npm run selfplay -- --report a.jsonl b.jsonl ...           # 保存した結果を集計だけ
 *   npm run selfplay -- --games 160 --players 2 --nations pairs # 国 × 国(M13。JP,US / random も可)
 *
 * seed は 1 から順に使う(players ごとに同じ seed 列)。結果は決定的。
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { type Grid, type NationId, NATION_IDS, RULES, SEAT_QUADRANTS, SHIP_CLASSES, getCommanderDef, getNationDef, getShipClass, MEDALS, REFITS, type RefitId } from "@kantai/core";
import { POLICY, type Policy } from "../src/policy";
import { type ClassStat, type GameResult, simulate } from "../src/sim";

/** 弱い AI(鉱山を強化せず、攻勢もしない)。--weak 1,2 で指定した席(プレイヤー番号)に使い、差がついたときに殲滅で終わるかを見る */
const WEAK_KINDS: Record<string, Policy> = {
  weak: { ...POLICY, upgradeMargin: 1e9, campaignShips: 1e9, campaignRound: 1e9 },
  /** カードを使わない AI(カードの仕組みそのものの強さを測る) */
  nocards: { ...POLICY, cardMinGain: 1e9 },
  /** 改装を使わない AI(M15。改装の仕組みの強さを測る) */
  norefit: { ...POLICY, refit: false },
};
/** --weak-kind ban:salvo,smoke のように、指定したカードだけ使わない AI */
function weakPolicy(kind: string): Policy {
  // cmd:ID = その指揮官を選ぶ(候補にあれば)。nocmd = 指揮官を選ばない
  if (kind.startsWith("cmd:")) return { ...POLICY, commander: kind.slice(4) };
  if (kind === "nocmd") return { ...POLICY, commander: "none" };
  // rpref:longgun = その改装を全船体の第一候補にする(付けられる船体だけ。M15 R5 の調整用)
  if (kind.startsWith("rpref:")) {
    const id = kind.slice(6) as RefitId;
    if (!REFITS[id]) throw new Error(`unknown refit ${id}`);
    const prefs = Object.fromEntries(Object.entries(POLICY.refitPrefs).map(([h, l]) => [h, [id, ...l.filter((x) => x !== id)]]));
    return { ...POLICY, refitPrefs: prefs };
  }
  if (kind.startsWith("ban:")) return { ...POLICY, bannedCards: kind.slice(4).split(",") };
  const p = WEAK_KINDS[kind];
  if (!p) throw new Error(`unknown --weak-kind ${kind}`);
  return p;
}

const argv = process.argv.slice(2);
const arg = (name: string, def?: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};

/**
 * ルールの試験的な変更(--variant a+b)。実行中のプロセスの中だけで数値を書き換える。
 * 調整案を比べるための道具で、採用した変更は data/ の数値へ反映する。
 */
let gridOverride: Grid | undefined;
let offerAll = false;
const VARIANTS: Record<string, () => void> = {
  /** 指揮官の候補を全員に 6 人全部配る(--weak-kind cmd:ID と組み合わせて、指揮官ごとの強さを測る) */
  offerall: () => void (offerAll = true),
  /** 3 人戦も正方形の盤で遊ぶ(M4-0 以前。六角の三角盤との比較用) */
  sq3: () => void (gridOverride = "square"),
  /** 2 人戦で隣どうしの象限に置く(既定は対角) */
  adj2p: () => void (SEAT_QUADRANTS[2] = [0, 1]),
  /** 4 人戦の象限の割り当てを 1 つずらす(有利不利が番号と象限のどちらに付くかを調べる) */
  shiftq: () => void (SEAT_QUADRANTS[4] = [1, 2, 3, 0]),
  /** M2-2 以前のルールに戻す(移動 −2・母港 HP 150・鉱山収入と強化費も旧値)。新旧の比較用 */
  v4: () => {
    Object.values(SHIP_CLASSES).forEach((d) => ((d as { mov: number }).mov -= 2));
    (RULES.hq as { hp: number }).hp = 150;
    Object.assign(RULES.mineIncome, {
      gold: [{ gold: 10 }, { gold: 15 }, { gold: 20 }],
      iron: [{ iron: 4 }, { iron: 6 }, { iron: 8 }],
      rich: [{ gold: 10, iron: 4 }],
    });
    Object.assign(RULES.mineUpgradeCost, { 2: 40, 3: 80 });
  },
  /** 全艦の移動力 +1 */
  mov1: () => Object.values(SHIP_CLASSES).forEach((d) => ((d as { mov: number }).mov += 1)),
  /** 全艦の移動力 +2 */
  mov2: () => Object.values(SHIP_CLASSES).forEach((d) => ((d as { mov: number }).mov += 2)),
  /** 母港の HP 150 → 100 */
  hq100: () => void ((RULES.hq as { hp: number }).hp = 100),
  /** 母港の装甲 4 → 2 */
  hqarm2: () => void ((RULES.hq as { arm: number }).arm = 2),
  /** 手番順の金ボーナスを倍に */
  seat2x: () => void ((RULES as { turnOrderGoldBonus: number[] }).turnOrderGoldBonus = [0, 20, 40, 60]),
  /** 鉱山の収入 ×0.7(切り上げ) */
  inc70: () => scaleIncome(0.7),
  /** 鉱山の収入 ×0.5(切り上げ) */
  inc50: () => scaleIncome(0.5),
  /** 鉱山の強化費を 2 倍(Lv2 80・Lv3 160) */
  up2x: () => void Object.assign(RULES.mineUpgradeCost, { 2: 80, 3: 160 }),
  /** 手番順の金ボーナスを 4 倍 */
  seat4x: () => void ((RULES as { turnOrderGoldBonus: number[] }).turnOrderGoldBonus = [0, 40, 80, 120]),
  /** 経済の調整案: 鉱山収入を約 0.7 倍、強化費 Lv2 50・Lv3 100 */
  econ: () => {
    Object.assign(RULES.mineIncome, {
      gold: [{ gold: 7 }, { gold: 11 }, { gold: 15 }],
      iron: [{ iron: 3 }, { iron: 5 }, { iron: 7 }],
      rich: [{ gold: 7, iron: 3 }],
    });
    Object.assign(RULES.mineUpgradeCost, { 2: 50, 3: 100 });
  },
  /** 勲章の撃沈数を 1/3/5 に(金を出やすく。M15 R5) */
  medal135: () => void ((MEDALS[2] as { kills: number }).kills = 5),
  /** 勲章の撃沈数を 1/2/4 に */
  medal124: () => {
    (MEDALS[1] as { kills: number }).kills = 2;
    (MEDALS[2] as { kills: number }).kills = 4;
  },
  /** 長砲身の基本額 14 → 18 */
  lg18: () => void ((REFITS.longgun as { base: number }).base = 18),
  /** 長砲身の基本額 14 → 22 */
  lg22: () => void ((REFITS.longgun as { base: number }).base = 22),
  /** 長砲身を無くす(どの船体にも付けられない) */
  nolg: () => void ((REFITS.longgun as { hulls?: readonly string[] }).hulls = []),
  /** 長砲身は戦艦に付けられない */
  lgnobb: () => void ((REFITS.longgun as { hulls?: readonly string[] }).hulls = ["patrol", "destroyer", "cruiser"]),
  /** インドの空母ヴィクラント ARM 1 → 2(M15 R5 の調整案) */
  inarm2: () => void ((SHIP_CLASSES.in_battleship as { arm: number }).arm = 2),
  /** 改装を全部 1.5 倍の値段に */
  rcost15: () => Object.values(REFITS).forEach((r) => ((r as { base: number }).base = Math.ceil(r.base * 1.5))),
  /** 保有上限 6 → 8 */
  fleet8: () => void ((RULES as { fleetCap: number }).fleetCap = 8),
};
function scaleIncome(k: number) {
  for (const levels of Object.values(RULES.mineIncome))
    for (const lv of levels as Record<string, number>[]) for (const r of Object.keys(lv)) lv[r] = Math.ceil(lv[r]! * k);
}
for (const v of (arg("variant", "") ?? "").split("+").filter(Boolean)) {
  if (!VARIANTS[v]) throw new Error(`unknown variant ${v}: ${Object.keys(VARIANTS).join(", ")}`);
  VARIANTS[v]!();
}

/**
 * --nations: 席ごとの国(M13)。JP,US = 席 0 は日本・席 1 は米国 / random = 試合ごとに seed から重みなしで選ぶ /
 * pairs = 2 人戦で全ての組み合わせ(同じ国どうしを含む)を試合ごとに順に回す。省略は国なし
 */
function nationsFor(seed: number, n: number): (NationId | undefined)[] | undefined {
  const spec = arg("nations");
  if (!spec) return undefined;
  if (spec === "random") {
    // seed から決まる簡単な乱数(試合の乱数とは別)
    let x = (Math.imul(seed, 2654435761) ^ 0x9e3779b9) >>> 0;
    const next = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), x / 2 ** 32);
    return Array.from({ length: n }, () => NATION_IDS[Math.floor(next() * NATION_IDS.length)]!);
  }
  if (spec === "pairs") {
    const k = NATION_IDS.length;
    const i = ((seed % (k * k)) + k * k) % (k * k);
    return Array.from({ length: n }, (_, s) => NATION_IDS[s === 0 ? Math.floor(i / k) : s === 1 ? i % k : (i + s) % k]!);
  }
  const xs = spec.split(",") as NationId[];
  for (const x of xs) if (!NATION_IDS.includes(x)) throw new Error(`unknown nation ${x}`);
  return Array.from({ length: n }, (_, s) => xs[s % xs.length]);
}

if (argv.includes("--report")) {
  const files = argv.slice(argv.indexOf("--report") + 1).filter((f) => !f.startsWith("--"));
  const results = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GameResult));
  console.log(report(results));
} else {
  const games = Number(arg("games", "50"));
  const counts = arg("players", "2,3,4")!.split(",").map(Number);
  const [shard, shards] = (arg("shard", "0/1")!.split("/").map(Number) as [number, number]);
  const seed0 = Number(arg("seed0", "1"));
  const out = arg("out");
  if (out) writeFileSync(out, "");
  const results: GameResult[] = [];
  for (const n of counts) {
    for (let g = 0; g < games; g++) {
      if (g % shards !== shard) continue;
      const weak = (arg("weak", "") ?? "").split(",").filter(Boolean).map(Number);
      const wp = weakPolicy(arg("weak-kind", "weak")!);
      // --base-kind: --weak に入っていない席の方針(例: nocmd = 指揮官なし)
      const bp = arg("base-kind") ? weakPolicy(arg("base-kind")!) : undefined;
      const r = simulate(seed0 + g, n, {
        policies: Array.from({ length: n }, (_, i) => (weak.includes(i) ? wp : bp)),
        grid: gridOverride,
        offerAllCommanders: offerAll,
        nations: nationsFor(seed0 + g, n),
      });
      results.push(r);
      if (out) appendFileSync(out, JSON.stringify(r) + "\n");
    }
  }
  if (!out) console.log(report(results));
  else console.error(`${results.length} games -> ${out}`);
}

// ------------------------------------------------------------------ 集計

function report(results: GameResult[]): string {
  const lines: string[] = [];
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(0)}%` : "-");
  const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "-");
  const quant = (xs: number[], q: number) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : NaN;
  };

  lines.push(`## 試合全体(${results.length} 試合)`);
  lines.push("");
  lines.push("| 人数 | 試合 | 平均ラウンド | 殲滅で決着 | 脱落者/試合 | 初弾 R | 初撃沈 R | 母港初被弾 R(未発生) | 母港ダメージ/試合 | 行動/手番 | AI 失敗 | ms/試合 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const n of [...new Set(results.map((r) => r.players))].sort()) {
    const rs = results.filter((r) => r.players === n);
    const hqHit = rs.filter((r) => r.firstHqHitRound !== null);
    lines.push(
      `| ${n} | ${rs.length} | ${f1(mean(rs.map((r) => r.rounds)))} | ${pct(rs.filter((r) => r.reason === "elimination").length, rs.length)}` +
        ` | ${f1(mean(rs.map((r) => r.perPlayer.filter((p) => !p.alive).length)))}` +
        ` | ${f1(mean(rs.filter((r) => r.firstShotRound !== null).map((r) => r.firstShotRound!)))}` +
        ` | ${f1(mean(rs.filter((r) => r.firstSinkRound !== null).map((r) => r.firstSinkRound!)))}` +
        ` | ${f1(mean(hqHit.map((r) => r.firstHqHitRound!)))}(${rs.length - hqHit.length})` +
        ` | ${f1(mean(rs.map((r) => r.perPlayer.reduce((s, p) => s + p.hqDamageDealt, 0))))}` +
        ` | ${f1(mean(rs.map((r) => r.actions / (r.rounds * n))))}` +
        ` | ${rs.reduce((s, r) => s + r.aiErrors, 0)} | ${f1(mean(rs.map((r) => r.ms)))} |`,
    );
  }

  lines.push("");
  lines.push("## 手番順(先手 = 0)の勝率");
  lines.push("");
  lines.push("| 人数 | " + [0, 1, 2, 3].map((s) => `席 ${s}`).join(" | ") + " | 期待値 |");
  lines.push("|---|---|---|---|---|---|");
  for (const n of [...new Set(results.map((r) => r.players))].sort()) {
    const rs = results.filter((r) => r.players === n);
    const cells = [0, 1, 2, 3].map((s) => (s < n ? pct(rs.filter((r) => r.winnerSeat === s).length, rs.length) : ""));
    lines.push(`| ${n} | ${cells.join(" | ")} | ${pct(1, n)} |`);
  }

  lines.push("");
  lines.push("## プレイヤー番号ごとの勝率(--weak の比較用)");
  lines.push("");
  for (const n of [...new Set(results.map((r) => r.players))].sort()) {
    const rs = results.filter((r) => r.players === n);
    lines.push(`- ${n} 人: ` + Array.from({ length: n }, (_, i) => `P${i} ${pct(rs.filter((r) => r.winner === i).length, rs.length)}`).join(" / "));
  }
  lines.push("");
  lines.push("## 勝者と敗者の比較(1 人あたり平均)");
  lines.push("");
  lines.push("| | スコア | 母港 HP | 鉱山 | 鉱山Lv | 艦隊価値 | 撃沈額 | 損失額 | 母港へ与ダメ | 宝箱 | 設計図 | 収入(金) | 建造数 | 残金 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  const all = results.flatMap((r) => r.perPlayer.map((p) => ({ p, win: r.winner === p.id })));
  for (const [label, ps] of [["勝者", all.filter((x) => x.win)], ["敗者", all.filter((x) => !x.win)]] as const) {
    const m = (fn: (p: (typeof all)[number]["p"]) => number) => f1(mean(ps.map((x) => fn(x.p))));
    lines.push(
      `| ${label} | ${m((p) => p.score)} | ${m((p) => p.hqHp)} | ${m((p) => p.mines)} | ${m((p) => p.mineLevels)} | ${m((p) => p.fleetValue)}` +
        ` | ${m((p) => p.sunkValue)} | ${m((p) => p.lostValue)} | ${m((p) => p.hqDamageDealt)} | ${m((p) => p.chests)} | ${m((p) => p.blueprints)}` +
        ` | ${m((p) => p.goldIncome)} | ${m((p) => Object.values(p.built).reduce((a, b) => a + (b ?? 0), 0))} | ${m((p) => p.endGold ?? NaN)} |`,
    );
  }

  // カードの使用(1 人 1 試合あたりの枚数)と、使った人の勝率
  const cardIds = [...new Set(all.flatMap((x) => [...Object.keys(x.p.cards ?? {}), ...Object.keys(x.p.cardsSeen ?? {})]))].sort();
  if (cardIds.length > 0) {
    lines.push("");
    lines.push("## カードの使用(1 人 1 試合あたり)");
    lines.push("");
    lines.push("| カード | 引いた | 使った | 使用率 | 使った人の勝率 | 使わなかった人の勝率 |");
    lines.push("|---|---|---|---|---|---|");
    for (const id of cardIds) {
      const used = all.filter((x) => (x.p.cards?.[id] ?? 0) > 0);
      const unused = all.filter((x) => (x.p.cards?.[id] ?? 0) === 0);
      const rate = (xs: typeof all) => (xs.length ? pct(xs.filter((x) => x.win).length, xs.length) : "-");
      const seen = mean(all.map((x) => x.p.cardsSeen?.[id] ?? 0));
      const usedN = mean(all.map((x) => x.p.cards?.[id] ?? 0));
      lines.push(`| ${id} | ${f1(seen)} | ${f1(usedN)} | ${seen > 0 ? pct(usedN, seen) : "-"} | ${rate(used)} | ${rate(unused)} |`);
    }
    const sumOf = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
    lines.push(`| (合計) | ${f1(mean(all.map((x) => sumOf(x.p.cardsSeen))))} | ${f1(mean(all.map((x) => sumOf(x.p.cards))))} | | | |`);
  }

  // 指揮官ごと(選んだ人の数・勝率・スキルの回数)
  const cmdIds = [...new Set(all.map((x) => x.p.commander).filter((x): x is string => !!x))].sort();
  if (cmdIds.length > 0) {
    lines.push("");
    lines.push("## 指揮官(選んだ人 1 人あたり)");
    lines.push("");
    lines.push("| 指揮官 | 選んだ数 | 勝率 | スキル使用 | 最終 Lv | スコア |");
    lines.push("|---|---|---|---|---|---|");
    const none = all.filter((x) => !x.p.commander);
    for (const id of [...cmdIds, null]) {
      const xs = id === null ? none : all.filter((x) => x.p.commander === id);
      if (xs.length === 0) continue;
      lines.push(
        `| ${id === null ? "(なし)" : (getCommanderDef(id)?.name ?? id)} | ${xs.length} | ${pct(xs.filter((x) => x.win).length, xs.length)}` +
          ` | ${f1(mean(xs.map((x) => x.p.skillUses)))} | ${f1(mean(xs.map((x) => x.p.commanderLevel)))} | ${f1(mean(xs.map((x) => x.p.score)))} |`,
      );
    }
  }

  // 国ごと(M13)。2 人戦は国 × 国の勝率表(行の国の勝率)
  const natIds = [...new Set(all.map((x) => x.p.nation).filter((x): x is string => !!x))].sort();
  if (natIds.length > 0) {
    lines.push("");
    lines.push("## 国(1 人あたり)");
    lines.push("");
    lines.push("| 国 | 人数 | 勝率 | スコア | 撃沈額 | 損失額 | 鉱山 | 収入(金) | 建造数 |");
    lines.push("|---|---|---|---|---|---|---|---|---|");
    for (const id of natIds) {
      const xs = all.filter((x) => x.p.nation === id);
      lines.push(
        `| ${getNationDef(id)?.name ?? id} | ${xs.length} | ${pct(xs.filter((x) => x.win).length, xs.length)} | ${f1(mean(xs.map((x) => x.p.score)))}` +
          ` | ${f1(mean(xs.map((x) => x.p.sunkValue)))} | ${f1(mean(xs.map((x) => x.p.lostValue)))} | ${f1(mean(xs.map((x) => x.p.mines)))}` +
          ` | ${f1(mean(xs.map((x) => x.p.goldIncome)))} | ${f1(mean(xs.map((x) => Object.values(x.p.built).reduce((a, b) => a + (b ?? 0), 0))))} |`,
      );
    }
    const two = results.filter((r) => r.players === 2 && r.perPlayer.every((p) => p.nation));
    if (two.length > 0) {
      lines.push("");
      lines.push("### 2 人戦の国 × 国(行の国の勝率・試合数)");
      lines.push("");
      lines.push(`| | ${natIds.map((id) => getNationDef(id)?.name ?? id).join(" | ")} |`);
      lines.push(`|---|${natIds.map(() => "---").join("|")}|`);
      for (const a of natIds) {
        const cells = natIds.map((b) => {
          let w = 0, g = 0;
          for (const r of two) {
            for (const p of r.perPlayer) {
              const q = r.perPlayer.find((x) => x.id !== p.id)!;
              if (p.nation !== a || q.nation !== b) continue;
              g++;
              if (r.winner === p.id) w++;
            }
          }
          return g ? `${pct(w, g)} (${g})` : "-";
        });
        lines.push(`| ${getNationDef(a)?.name ?? a} | ${cells.join(" | ")} |`);
      }
    }
  }

  lines.push("");
  lines.push("## 艦種別");
  lines.push("");
  lines.push("| 艦種 | 就役 | 勝者の建造比 | 撃沈された率 | 平均寿命 R | 発射/隻 | ダメ/発 | ダメ/費用100 | 撃沈額/費用 | 母港ダメ比 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|");
  const agg: Record<string, ClassStat> = {};
  for (const r of results) {
    for (const [id, c] of Object.entries(r.classes)) {
      const a = (agg[id] ??= { launched: 0, sunk: 0, shots: 0, damage: 0, hqDamage: 0, kills: 0, killValue: 0, roundsAlive: 0, cost: 0 });
      for (const k of Object.keys(a) as (keyof ClassStat)[]) a[k] += c![k];
    }
  }
  const builtBy = (id: string, win: boolean) => all.filter((x) => x.win === win).reduce((s, x) => s + ((x.p.built as Record<string, number>)[id] ?? 0), 0);
  const winners = all.filter((x) => x.win).length;
  const losers = all.length - winners;
  for (const [id, c] of Object.entries(agg).sort((a, b) => b[1].cost / b[1].launched - a[1].cost / a[1].launched)) {
    const w = builtBy(id, true) / Math.max(1, winners);
    const l = builtBy(id, false) / Math.max(1, losers);
    lines.push(
      `| ${getShipClass(id)?.name ?? id} | ${c.launched} | ${l > 0 ? (w / l).toFixed(2) : "-"} | ${pct(c.sunk, c.launched)} | ${f1(c.roundsAlive / c.launched)}` +
        ` | ${f1(c.shots / c.launched)} | ${f1(c.damage / Math.max(1, c.shots))} | ${f1((c.damage / c.cost) * 100)} | ${(c.killValue / c.cost).toFixed(2)} | ${pct(c.hqDamage, c.damage)} |`,
    );
  }

  lines.push("");
  lines.push("## 1 人あたりの収入(金換算/ラウンド)と、試合終了時の残金");
  lines.push("");
  const marks = [1, 5, 10, 15, 20, 30, 40];
  lines.push(`| 人数 | ${marks.map((m) => `R${m}`).join(" | ")} | 残金(平均) |`);
  lines.push(`|---|${marks.map(() => "---").join("|")}|---|`);
  for (const n of [...new Set(results.map((r) => r.players))].sort()) {
    const rs = results.filter((r) => r.players === n && r.incomeByRound);
    if (rs.length === 0) continue;
    const cells = marks.map((m) => f1(mean(rs.filter((r) => r.incomeByRound.length > m).map((r) => r.incomeByRound[m]!))));
    lines.push(`| ${n} | ${cells.join(" | ")} | ${f1(mean(rs.flatMap((r) => r.perPlayer.filter((p) => p.alive).map((p) => p.endGold))))} |`);
  }

  const rounds = results.map((r) => r.rounds);
  lines.push("");
  lines.push(`ラウンド数の分布: 10% ${quant(rounds, 0.1)} / 50% ${quant(rounds, 0.5)} / 90% ${quant(rounds, 0.9)}`);
  return lines.join("\n");
}
