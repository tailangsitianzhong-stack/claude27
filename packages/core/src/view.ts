import type { GameState, PlayerId } from "./types";

/** 伏せたカード ID の代わりに入れる値 */
export const HIDDEN = "?";

/**
 * viewer に見せてよい情報だけを残した state を返す(null は観戦者)。
 *
 * 伏せるもの:
 * - rng と seed: 分かると宝箱の中身やドローを先読みできてしまう
 * - 他人の手札・山札の中身(枚数は残す)
 * - 他人の機雷
 *
 * 戻り値はルール処理には使わないこと(applyAction には本物の state を渡す)。
 */
export function viewFor(state: GameState, viewer: PlayerId | null): GameState {
  const v = structuredClone(state);
  v.rng = 0;
  v.config.seed = 0;

  const visibleCards = new Set<string>(state.discard);
  for (const p of v.players) {
    if (p.id === viewer) p.hand.forEach((id) => visibleCards.add(id));
    else p.hand = p.hand.map(() => HIDDEN);
  }
  v.deck = v.deck.map(() => HIDDEN);
  v.cards = Object.fromEntries(Object.entries(v.cards).filter(([id]) => visibleCards.has(id)));
  v.traps = Object.fromEntries(Object.entries(v.traps).filter(([, t]) => t.owner === viewer));
  return v;
}
