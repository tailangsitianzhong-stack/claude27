/**
 * 艦の名前(M15。ルールには関係しない、持ち主だけが見る愛称)。端末ごとに localStorage に覚える。
 * 試合ごと(seed)・持ち主ごとに分ける。古い試合の名前は、新しい方から MAX_GAMES 試合分だけ残す。
 */
export const NAMES_KEY = "kantai.shipNames";
export const NAME_MAX = 12;
const MAX_GAMES = 8;

type Store = Pick<Storage, "getItem" | "setItem">;
/** gameKey → (shipId → 名前)。並びは古い順 */
type Saved = Record<string, Record<string, string>>;

export const gameKey = (seed: number, owner: number): string => `${seed}:${owner}`;

function load(storage: Store | null): Saved {
  try {
    const raw = storage?.getItem(NAMES_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === "object" ? (v as Saved) : {};
  } catch {
    return {};
  }
}

/** 名前を整える(制御文字を除き、前後の空白を取り、長さを切る)。空なら null */
export function cleanName(s: string): string | null {
  const t = [...s.replace(/[\u0000-\u001f\u007f]/g, "").trim()].slice(0, NAME_MAX).join("");
  return t ? t : null;
}

export function shipNameOf(storage: Store | null, game: string, shipId: string): string | null {
  return load(storage)[game]?.[shipId] ?? null;
}

/** 名前を付ける(null で消す) */
export function setShipName(storage: Store | null, game: string, shipId: string, name: string | null): void {
  const all = load(storage);
  const names = { ...(all[game] ?? {}) };
  if (name) names[shipId] = name;
  else delete names[shipId];
  delete all[game]; // 付け直した試合を新しい側へ
  all[game] = names;
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_GAMES))) delete all[k];
  try {
    storage?.setItem(NAMES_KEY, JSON.stringify(all));
  } catch {
    // 保存先が使えない(プライベートブラウズなど)
  }
}
