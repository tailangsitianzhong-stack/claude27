/**
 * 艦の戦力とコスト効率の試算(バランス調整用の道具。ルールの判定には使わない)。
 *
 * 考え方(design.md §6.4 の「戦力 ÷ 金換算」を、特性も含めて数式にしたもの):
 * - 攻撃力 = 参照の防御側(全艦種を等しく)に 1 発あたり与える平均ダメージ
 * - 耐久力 = HP ÷ 参照の攻撃側(全艦種を等しく)から 1 発あたり受ける平均ダメージ(= 沈むまでの被弾数)
 * - 戦闘力 = 10 × √(攻撃力 × 耐久力) … ランチェスターの二乗則での「1 隻の値打ち」
 *   (艦隊の強さは各艦の戦闘力の和の二乗に比例する。同じ費用なら効率の高い艦ほど強い)
 * - 射程・移動力は、射程 4・移動 6 を基準に 1 あたり ±8%・±4% で補正(M2-2 で全艦の移動 +2 に合わせて基準も +2)
 * - 火薬: 1 発ごとの火薬を金換算した値を、平均の撃ち合い回数(4 発)分だけ費用に足す
 * 条件つきの特性は「発動する割合」を仮定して期待値で数える(TRAIT_ODDS)。
 */
import { RULES, goldEquivalent } from "../data/rules";
import { SHIP_CLASSES, type ShipClassDef } from "../data/ships";
import { TRAIT_PARAMS as P } from "../data/traits";
import { baseDamage } from "../combat/compute";

/** 条件つき特性が発動する割合の仮定 */
export const TRAIT_ODDS = {
  /** 雷撃: 距離 1 まで寄れて撃つ割合 */
  torpedo: 0.35,
  /** T字戦法: 目標と同じ行・列から撃てる割合 */
  t_crossing: 0.5,
  /** 遠距離命中: ちょうど最大射程で撃てる割合 */
  long_range_hit: 0.5,
  /** 巡洋戦艦: 3 マス以上動いてから撃つ割合 */
  battlecruiser: 0.5,
  /** 薄い甲板: 距離 4 以上から撃たれる割合 */
  thin_deck: 0.4,
  /** 歴戦: 試合を通した平均の ATK 加算 */
  veteranAvgAtk: 1.5,
  /** 46cm 主砲: 目標に隣接する敵艦の平均数 */
  splashNeighbors: 0.3,
  /** 精密射撃: 距離 4 以上から撃つ割合(射程 5 なので撃ち合いの半分弱) */
  precision_fire: 0.4,
  /** 連合艦隊旗艦: オーラの範囲にいる味方艦の平均数 */
  flagshipAllies: 1.5,
} as const;

/** 撃ち合いで 1 隻が撃つ平均の回数(火薬の費用換算用) */
const SHOTS_PER_LIFE = 4;

export interface ShipPower {
  id: string;
  name: string;
  /** 1 発あたりの平均ダメージ(参照の防御側に対して) */
  dmgPerShot: number;
  /** 沈むまでの平均被弾数 */
  hitsToSink: number;
  /** 戦闘力(射程・移動の補正込み) */
  power: number;
  /** 金換算の費用(建造 + 火薬) */
  cost: number;
  /** 戦闘力 ÷ 費用 × 100 */
  efficiency: number;
}

/** 攻撃側 a が防御側 d に与える 1 発の期待ダメージ(特性の発動割合込み) */
export function expectedDamage(a: ShipClassDef, d: ShipClassDef): number {
  type Case = { p: number; atk: number; ignoreArmor: boolean };
  let cases: Case[] = [{ p: 1, atk: a.atk, ignoreArmor: false }];
  const split = (p: number, f: (c: Case) => Case) =>
    (cases = cases.flatMap((c) => [{ ...f(c), p: c.p * p }, { ...c, p: c.p * (1 - p) }]));
  const has = (s: ShipClassDef, t: string) => (s.traits as string[]).includes(t);

  if (has(a, "torpedo")) {
    const extra = has(a, "oxygen_torpedo") ? P.oxygen_torpedo.atkBonus : 0;
    split(TRAIT_ODDS.torpedo, (c) => ({ ...c, atk: c.atk + P.torpedo.atkBonus + extra, ignoreArmor: true }));
  }
  if (has(a, "t_crossing")) split(TRAIT_ODDS.t_crossing, (c) => ({ ...c, atk: c.atk + P.t_crossing.atkBonus }));
  if (has(a, "long_range_hit")) split(TRAIT_ODDS.long_range_hit, (c) => ({ ...c, atk: c.atk + P.long_range_hit.atkBonus }));
  if (has(a, "battlecruiser")) split(TRAIT_ODDS.battlecruiser, (c) => ({ ...c, atk: c.atk + P.battlecruiser.atkBonus }));
  if (has(a, "precision_fire")) split(TRAIT_ODDS.precision_fire, (c) => ({ ...c, ignoreArmor: true }));
  if (has(a, "veteran")) cases = cases.map((c) => ({ ...c, atk: c.atk + TRAIT_ODDS.veteranAvgAtk }));

  let dmg = 0;
  for (const c of cases) {
    let x = Math.max(1, c.ignoreArmor ? c.atk : baseDamage(c.atk, d.arm));
    dmg += c.p * x;
  }
  if (has(d, "thin_deck")) dmg *= 1 + TRAIT_ODDS.thin_deck * (P.thin_deck.factor - 1);
  if (has(a, "main_gun_46cm")) {
    // 隣の敵艦への副次被害(ATK の 50%、装甲あり)
    dmg += TRAIT_ODDS.splashNeighbors * Math.max(1, baseDamage(a.atk * P.main_gun_46cm.splashFactor, d.arm));
  }
  return dmg;
}

/**
 * 戦う相手の母集団: 国なしの汎用 4 種 + 名艦(M12 までの 16 艦)。
 * 国の汎用艦(M13)を入れると、同じ枠が 4 か国ぶん重なって母集団が小型艦に偏るので入れない。
 */
export const POWER_REFERENCE: readonly ShipClassDef[] = Object.values(SHIP_CLASSES).filter((d) => d.rarity !== "G" || !d.nation);

export function shipPower(def: ShipClassDef, reference: readonly ShipClassDef[] = POWER_REFERENCE): ShipPower {
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  let dmgPerShot = avg(reference.map((d) => expectedDamage(def, d)));
  if ((def.traits as string[]).includes("combined_fleet_flagship")) {
    // 周りの味方の ATK+2 を、自分の火力の上乗せとして数える(味方の代表は旧式戦艦)
    const ally = SHIP_CLASSES.old_battleship!;
    const buffed = { ...ally, atk: ally.atk + P.combined_fleet_flagship.atkBonus };
    const gain = avg(reference.map((d) => expectedDamage(buffed, d) - expectedDamage(ally, d)));
    dmgPerShot += TRAIT_ODDS.flagshipAllies * gain;
  }
  const taken = avg(reference.map((a) => expectedDamage(a, def)));
  let hitsToSink = def.hp / taken;
  if ((def.traits as string[]).includes("unsinkable")) hitsToSink += 1; // 不沈艦はおよそ 1 発分長く残る
  let power = 10 * Math.sqrt(dmgPerShot * hitsToSink);
  power *= 1 + 0.08 * (def.rng - 4);
  power *= 1 + 0.04 * (def.mov - 6);
  const powderGold = def.powder * RULES.market.powderPrice * SHOTS_PER_LIFE;
  const cost = goldEquivalent(def.cost) + powderGold;
  return {
    id: def.id,
    name: def.name,
    dmgPerShot: round(dmgPerShot),
    hitsToSink: round(hitsToSink),
    power: round(power),
    cost,
    efficiency: round((power / cost) * 100),
  };
}

const round = (x: number) => Math.round(x * 100) / 100;

/** 全艦の試算表 */
export function powerTable(): ShipPower[] {
  return Object.values(SHIP_CLASSES).map((d) => shipPower(d));
}
