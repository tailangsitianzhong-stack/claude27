/**
 * 戦場の霧(M6、docs/m6-fog.md)。任意ルール: config.fog が true のときだけ働く。
 *
 * - 視界は「自分の艦・母港・鉱山」から一定の距離(geometry の distance。六角マスでも同じ)。
 * - 視界の外の敵艦は見えない(viewFor が state から消す)。母港・鉱山・宝箱は霧があっても全員に見える。
 * - 発砲した艦と、進路をふさいで見つかった艦は、その持ち主の次の手番の始めまで相手に見え続ける(REVEAL)。
 * - 脱落した人と、試合が終わった後は全部見える。
 */
import type { HullType } from "./data/ships";
import { getShipClass } from "./data/ships";
import { shipRefit } from "./data/refits";
import { idx, inBounds } from "./geometry";
import type { Coord, GameState, PlayerId, Ship } from "./types";

/** 艦種(船体の形)ごとの視界 */
export const SHIP_VISION: Readonly<Record<HullType, number>> = { patrol: 6, destroyer: 5, cruiser: 5, battleship: 4 };
export const HQ_VISION = 5;
export const MINE_VISION = 2;
/** 天候「霧」の間は、出した人以外の艦の視界 −1(全天候艦は影響を受けない) */
export const FOG_CARD_PENALTY = 1;

/** この艦は、この人にだけ「発見された」(持ち主の次の手番の始めに消える)。traitState の鍵 */
export const revealKey = (pid: PlayerId) => `revealedTo${pid}`;
const REVEAL_PREFIX = "revealedTo";

export const fogOn = (state: GameState): boolean => state.config.fog === true;

/** 霧(M12 から出した人以外の艦だけ)の視界への罰 */
function weatherPenalty(state: GameState, owner: PlayerId): number {
  return state.field?.defId === "fog" && state.field.owner !== owner ? FOG_CARD_PENALTY : 0;
}

/** 艦の視界(マス数) */
export function shipVision(state: GameState, ship: Ship): number {
  const def = getShipClass(ship.classId);
  const base = def ? SHIP_VISION[def.model.hull] : SHIP_VISION.cruiser;
  const allWeather = def?.traits.includes("all_weather") ?? false;
  const refit = shipRefit(ship)?.vision ?? 0;
  return Math.max(1, base + refit - (allWeather ? 0 : weatherPenalty(state, ship.owner)));
}

/** 霧の影響を受けず全部見える人か(霧なし・観戦・脱落・試合後) */
export function seesAll(state: GameState, viewer: PlayerId | null): boolean {
  if (!fogOn(state) || viewer === null || state.status === "finished") return true;
  const p = state.players[viewer];
  return !p || !p.alive;
}

/** 視界の発生源(中心と半径) */
export function visionSources(state: GameState, pid: PlayerId): { pos: Coord; r: number }[] {
  const out: { pos: Coord; r: number }[] = [];
  const pen = weatherPenalty(state, pid);
  const p = state.players[pid];
  if (p && p.alive) out.push({ pos: p.hq.pos, r: Math.max(1, HQ_VISION - pen) });
  for (const s of Object.values(state.ships)) if (s.owner === pid) out.push({ pos: s.pos, r: shipVision(state, s) });
  for (const m of Object.values(state.mines)) if (m.owner === pid) out.push({ pos: m.pos, r: Math.max(1, MINE_VISION - pen) });
  return out;
}

/**
 * pid に見えているマス(idx の集合)。盤の外は含まない。
 * 距離は geometry と同じ定義(四角マス = マンハッタン、六角マス = 六角距離)。
 */
export function visibleTiles(state: GameState, pid: PlayerId): Set<number> {
  const out = new Set<number>();
  const { size, grid } = state.map;
  for (const { pos, r } of visionSources(state, pid)) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        // 四角: |dx|+|dy|。六角(軸座標 x,y): max(|dx|,|dy|,|dx+dy|)
        const d = grid === "hex" ? Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy)) : Math.abs(dx) + Math.abs(dy);
        if (d > r) continue;
        const c = { x: pos.x + dx, y: pos.y + dy };
        if (inBounds({ size }, c)) out.add(idx({ size }, c));
      }
    }
  }
  return out;
}

/** 発見の印(発砲・進路をふさいだ)が付いているか */
export function isRevealedTo(ship: Ship, pid: PlayerId): boolean {
  return !!ship.traitState[revealKey(pid)];
}

/** 霧の中で、この艦が viewer に見えるか。tiles を渡すと計算を使い回す */
export function shipVisibleTo(state: GameState, ship: Ship, viewer: PlayerId | null, tiles?: Set<number>): boolean {
  if (seesAll(state, viewer) || ship.owner === viewer) return true;
  if (isRevealedTo(ship, viewer!)) return true;
  return (tiles ?? visibleTiles(state, viewer!)).has(idx(state.map, ship.pos));
}

/** viewer から見た、そのマスの艦(見えない敵艦はいないものとする) */
export function visibleShipAt(state: GameState, c: Coord, viewer: PlayerId): Ship | undefined {
  return visibleShipLookup(state, viewer)(c);
}

/** visibleShipAt を何度も引くとき用。見えている艦の位置表を 1 回だけ作る */
export function visibleShipLookup(state: GameState, viewer: PlayerId): (c: Coord) => Ship | undefined {
  const tiles = seesAll(state, viewer) ? undefined : visibleTiles(state, viewer);
  const at = new Map<number, Ship>();
  for (const s of Object.values(state.ships)) {
    if (tiles && !shipVisibleTo(state, s, viewer, tiles)) continue;
    at.set(idx(state.map, s.pos), s);
  }
  return (c) => (inBounds(state.map, c) ? at.get(idx(state.map, c)) : undefined);
}

/** 艦を pid に発見させる(持ち主の次の手番の始めまで) */
export function reveal(state: GameState, ship: Ship, pid: PlayerId): void {
  if (!fogOn(state) || ship.owner === pid) return;
  ship.traitState[revealKey(pid)] = 1;
}

/** 手番の始め: その人の艦に付いた発見の印を消す */
export function clearReveals(ship: Ship): void {
  for (const k of Object.keys(ship.traitState)) if (k.startsWith(REVEAL_PREFIX)) delete ship.traitState[k];
}

/**
 * viewer に見えない敵艦だけを除いた浅いコピー(CPU の判断用。CPU も霧に従う)。
 * 手札などは伏せない(viewFor と違い、そのまま applyAction で先読みに使える)。
 */
export function withoutHiddenShips(state: GameState, viewer: PlayerId): GameState {
  if (seesAll(state, viewer)) return state;
  const tiles = visibleTiles(state, viewer);
  const ships: GameState["ships"] = {};
  for (const [id, s] of Object.entries(state.ships)) if (shipVisibleTo(state, s, viewer, tiles)) ships[id] = s;
  return { ...state, ships };
}
