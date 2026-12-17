/**
 * 試合前の準備(M11、docs/m11-prematch-privacy-cards-nations.md §4-1)。
 * 指揮官(M13 で国も)を、試合を作る前に選ぶ。候補は seed から決まる(試合の乱数とは別の流れなので、盤面・山札は変わらない)。
 * 選んだものは GameConfig.players[i].commander として createGame に渡す。
 */
import { COMMANDER_DEFS } from "./data/commanders";
import type { NationId } from "./data/ships";
import { NATION_IDS } from "./data/nations";
import { RULES } from "./data/rules";
import { seedRng, shuffle } from "./rng";
import type { CommanderDefId } from "./types";

/** 試合の乱数(seedRng(seed))と混ざらないよう、seed をずらしてから使う */
const PREMATCH_SALT = 0x2545f491;

/** 席ごとの指揮官の候補(RULES.commander.offers 人ずつ。人どうしの重複はあり) */
export function prematchOffers(seed: number, playerCount: number): CommanderDefId[][] {
  const holder = { rng: seedRng((seed + PREMATCH_SALT) >>> 0) };
  const ids = COMMANDER_DEFS.map((d) => d.id);
  return Array.from({ length: playerCount }, () => shuffle(holder, ids).slice(0, RULES.commander.offers));
}

/** 選ばなかった人(時間切れ)の分を、候補から選ぶ。rand は 0 以上 1 未満 */
export function randomOffer(offers: readonly CommanderDefId[], rand: () => number): CommanderDefId {
  return offers[Math.min(offers.length - 1, Math.floor(rand() * offers.length))]!;
}

/** 国を選ばなかった人(時間切れ・おまかせ)の国。rand は 0 以上 1 未満 */
export function randomNation(rand: () => number, nations: readonly NationId[] = NATION_IDS): NationId {
  return nations[Math.min(nations.length - 1, Math.floor(rand() * nations.length))]!;
}
