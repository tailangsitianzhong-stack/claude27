import { type Coord, type GameState, type PlayerId, effectDefId, getShipClass } from "@kantai/core";
import type { SfxName } from "./sfx";

/**
 * カードの演出の定義(docs/m14-card-effects.md §3・§4)。カード 1 枚 = 1 行。
 * 新しいカードを足したら、ここに 1 行足す。載っていないカードは共通の演出(GENERIC_FX)で動く。
 * 描画には触れない(どこに・どんな見た目を出すかだけ決める)。
 */

/** 演出を出す先 */
export type FxTarget =
  /** カードの対象の艦(CardPlayed.target) */
  | "target"
  /** 出した人の艦すべて */
  | "ownShips"
  /** 出した人以外の艦すべて(相手に効く天候) */
  | "otherShips"
  /** 出した人の艦のうち ATK 14 以上(大艦巨砲) */
  | "ownBigGuns"
  /** 出した人の艦のうち雷撃を持つもの(水雷戦) */
  | "ownTorpedo"
  /** 出した人の母港 */
  | "ownHq"
  /** 出した人の金鉱山 */
  | "ownGoldMines"
  /** 置いた機雷のマス(置いた本人にだけ届く TrapPlaced から) */
  | "trap"
  /** 盤面には出さない(帯だけ) */
  | "none";

/**
 * 見た目の型。C0 では共通の形(光の輪 + 粒)で色だけ変え、C1〜C3 で型ごとに作り込む。
 * glow = 光の輪と火花 / mist = 白い霧 / rain = 黒い雲と雨 / calm = 穏やかな光 / sparkle = 小さな光の粒 / smoke = 煙
 */
export type FxLook =
  | "glow" | "mist" | "rain" | "calm" | "sparkle" | "smoke" | "wake" | "coins" | "shield"
  // C1 戦術カード: repair = 緑の十字と鉄の粒 / volley = 砲口の一斉の閃光 / pierce = 金の矢のような光 / gust = 艦尾へ流れる青い風の線
  // supply = 樽が桟橋に落ちる / minedrop = 黒い玉が落ちて水柱 / ember = 砲口の小さな火(持続)
  | "repair" | "volley" | "pierce" | "gust" | "supply" | "minedrop" | "ember"
  // C3 フィールド: powder = 火薬の樽が母港の上に浮かぶ / goldglow = 金鉱山が順に金色に光り金貨が浮かぶ / pulse = 金鉱山の脈打つ光(持続)
  // current = 艦の下を青い流れが走る / torpwake = 白い航跡の輪が広がる / turret = 主砲塔が金色に光る
  | "powder" | "goldglow" | "pulse" | "current" | "torpwake" | "turret";

export interface CardFx {
  target: FxTarget;
  /** 主の色 */
  color: number;
  /** 発動(出した直後に 1 回)の見た目 */
  cast: FxLook;
  /** 持続(効いている間)の見た目。無ければ持続の演出なし */
  persist?: FxLook;
  /** 帯の色(天候は天候の色。省略は持ち主の色だけ) */
  tone?: "fog" | "storm" | "calm";
  /** 発動の効果音 */
  sound?: SfxName;
}

/** 表にないカードの演出 */
export const GENERIC_FX: CardFx = { target: "none", color: 0xffe08a, cast: "glow" };

export const CARD_FX: Readonly<Record<string, CardFx>> = {
  // ---- 戦術カード
  emergency_repair: { target: "target", color: 0x6ee7a0, cast: "repair", sound: "heal" },
  salvo: { target: "ownShips", color: 0xff7a4a, cast: "volley", persist: "ember", sound: "volley" },
  smoke: { target: "target", color: 0xe6ebf0, cast: "smoke", persist: "smoke", sound: "puff" },
  boost: { target: "target", color: 0x6cc8ff, cast: "gust", persist: "wake", sound: "gust" },
  armor_piercing: { target: "target", color: 0xffd24a, cast: "pierce", persist: "ember", sound: "pierce" },
  supply_convoy: { target: "ownHq", color: 0xd08a4a, cast: "supply", sound: "thud" },
  mine_laying: { target: "trap", color: 0x9fb3c8, cast: "minedrop", sound: "cast" },
  special_tax: { target: "ownHq", color: 0xffd24a, cast: "coins", persist: "sparkle", sound: "coin" },
  // ---- フィールドカード
  fog: { target: "otherShips", color: 0xdfe6ee, cast: "mist", persist: "mist", tone: "fog", sound: "mist" },
  storm: { target: "otherShips", color: 0x3a4a66, cast: "rain", persist: "rain", tone: "storm" },
  calm: { target: "ownShips", color: 0xffe9a8, cast: "calm", persist: "calm", tone: "calm", sound: "calm" },
  iron_shortage: { target: "none", color: 0xe0614a, cast: "glow", sound: "warn" },
  powder_boom: { target: "ownHq", color: 0xff9a3c, cast: "powder", sound: "thud" },
  golden_tide: { target: "ownGoldMines", color: 0xffd24a, cast: "goldglow", persist: "pulse", sound: "coin" },
  tidal_current: { target: "ownShips", color: 0x4aa8ff, cast: "current", persist: "current", sound: "gust" },
  ceasefire: { target: "ownHq", color: 0xf4f6fa, cast: "shield", persist: "shield", sound: "cast" },
  big_guns: { target: "ownBigGuns", color: 0xffb347, cast: "turret", persist: "ember", sound: "turret" },
  torpedo_warfare: { target: "ownTorpedo", color: 0xe8f6ff, cast: "torpwake", persist: "wake", sound: "splash" },
};

export const cardFx = (defId: string): CardFx => CARD_FX[defId] ?? GENERIC_FX;

/** 演出を出す 1 か所。key は持続の演出の同一性(同じ key なら作り直さない)に使う */
export interface FxUnit {
  key: string;
  ref: { ship: string } | { hq: PlayerId } | { mine: string } | { tile: true };
  tile: Coord;
}

const shipUnit = (id: string, pos: Coord): FxUnit => ({ key: `s:${id}`, ref: { ship: id }, tile: pos });

/**
 * 出す先を盤面(見えている範囲の state)から選ぶ。霧で見えない艦は state に無いので、自然に外れる。
 * shipId = カードの対象の艦、trapTile = 置いた機雷のマス。
 */
export function fxUnits(state: GameState, target: FxTarget, owner: PlayerId, opts: { shipId?: string; trapTile?: Coord } = {}): FxUnit[] {
  const ships = Object.values(state.ships);
  switch (target) {
    case "target": {
      const s = opts.shipId ? state.ships[opts.shipId] : undefined;
      return s ? [shipUnit(s.id, s.pos)] : [];
    }
    case "ownShips":
      return ships.filter((s) => s.owner === owner).map((s) => shipUnit(s.id, s.pos));
    case "otherShips":
      return ships.filter((s) => s.owner !== owner).map((s) => shipUnit(s.id, s.pos));
    case "ownBigGuns":
      return ships.filter((s) => s.owner === owner && (getShipClass(s.classId)?.atk ?? 0) >= 14).map((s) => shipUnit(s.id, s.pos));
    case "ownTorpedo":
      return ships.filter((s) => s.owner === owner && !!getShipClass(s.classId)?.traits.includes("torpedo")).map((s) => shipUnit(s.id, s.pos));
    case "ownHq": {
      const p = state.players[owner];
      return p && p.alive ? [{ key: `hq:${owner}`, ref: { hq: owner }, tile: p.hq.pos }] : [];
    }
    case "ownGoldMines":
      return Object.values(state.mines)
        .filter((m) => m.owner === owner && m.kind === "gold")
        .map((m) => ({ key: `m:${m.id}`, ref: { mine: m.id }, tile: m.pos }));
    case "trap":
      return opts.trapTile ? [{ key: `t:${opts.trapTile.x},${opts.trapTile.y}`, ref: { tile: true }, tile: opts.trapTile }] : [];
    case "none":
      return [];
  }
}

/** 持続の演出 1 つ(効果 × 出す先)。key が同じものは作り直さない */
export interface PersistItem {
  key: string;
  defId: string;
  look: FxLook;
  color: number;
  unit: FxUnit;
}

/** 一度に出す持続の演出の上限(スマホの負荷) */
export const PERSIST_CAP = 24;

/**
 * いま残っている効果から、出すべき持続の演出を作る(docs/m14-card-effects.md §3 の③)。
 * イベントではなく state から作るので、途中から入った人・再接続・霧が晴れたときも正しく出る。
 */
export function persistentItems(state: GameState): PersistItem[] {
  const out: PersistItem[] = [];
  const add = (defId: string, units: FxUnit[]) => {
    const fx = CARD_FX[defId];
    if (!fx?.persist) return;
    for (const u of units) out.push({ key: `${defId}|${u.key}`, defId, look: fx.persist, color: fx.color, unit: u });
  };
  if (state.field) {
    const fx = CARD_FX[state.field.defId];
    if (fx) add(state.field.defId, fxUnits(state, fx.target, state.field.owner));
  }
  for (const e of state.effects) {
    const defId = effectDefId(e);
    if (!CARD_FX[defId]?.persist) continue;
    const sc = e.scope;
    if ("ship" in sc) {
      const s = state.ships[sc.ship];
      if (s) add(defId, [shipUnit(s.id, s.pos)]);
    } else if ("ownShips" in sc) add(defId, fxUnits(state, "ownShips", sc.ownShips));
    else add(defId, fxUnits(state, "ownHq", sc.player));
  }
  // 同じ key は 1 つに(同じ効果を 2 回など)
  const seen = new Set<string>();
  return out.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true))).slice(0, PERSIST_CAP);
}
