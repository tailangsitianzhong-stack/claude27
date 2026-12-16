/**
 * カードを出せるか・どこに出せるかの判定(UI・AI・legal 用。state を書き換えない)。
 * handlers/cards.ts の検査と同じ条件をここに集める。
 */
import { CARD_DEFS, TRAP_PLACE_RANGE, getCardDef } from "./data/cards";
import { getShipClass } from "./data/ships";
import type { CardDef, CardTarget } from "./effects/dsl";
import { distance, inBounds } from "./geometry";
import { fogOn, visibleShipAt } from "./fog";
import { getPlayer, mineAt, shipAt, shipsOf, terrainAt } from "./queries";
import type { CardInstanceId, Coord, GameState, PlayerId, Resources } from "./types";

export { CARD_DEFS, getCardDef };

/** 対象が正しくなければ理由(日本語)を返す */
export function checkCardTarget(state: GameState, pid: PlayerId, def: CardDef, target: CardTarget | undefined): string | null {
  switch (def.target) {
    case "none":
      return target === undefined ? null : "このカードは対象を取りません";
    case "ownShip": {
      if (!target || !("shipId" in target)) return "対象の自艦を選んでください";
      const ship = typeof target.shipId === "string" ? state.ships[target.shipId] : undefined;
      if (!ship || ship.owner !== pid) return "自分の艦を選んでください";
      if (def.onPlay?.some((i) => "heal" in i) && ship.hp >= (getShipClass(ship.classId)?.hp ?? 0)) return "その艦は HP が満タンです";
      return null;
    }
    case "seaTile": {
      if (!target || !("tile" in target)) return "海のマスを選んでください";
      const c = target.tile;
      if (!c || !Number.isInteger(c.x) || !Number.isInteger(c.y) || !inBounds(state.map, c)) return "マスの座標が不正です";
      const t = terrainAt(state, c);
      if (t !== "sea" && t !== "shoal") return "海か浅瀬のマスを選んでください";
      // 霧の中の見えない敵艦は、いないものとして扱う(置けるかどうかで居場所が分かってはいけない)
      if (fogOn(state) ? visibleShipAt(state, c, pid) : shipAt(state, c)) return "艦のいるマスには置けません";
      if (mineAt(state, c)) return "鉱山のマスには置けません";
      // 自分の機雷とだけ比べる(他人の機雷は見えないので、置けるかどうかで分かってはいけない)
      if (Object.values(state.traps).some((tr) => tr.owner === pid && tr.pos.x === c.x && tr.pos.y === c.y)) {
        return "そのマスにはもう機雷があります";
      }
      if (!shipsOf(state, pid).some((s) => distance(state.map, s.pos, c) <= TRAP_PLACE_RANGE)) {
        return `自艦から距離 ${TRAP_PLACE_RANGE} 以内のマスを選んでください`;
      }
      return null;
    }
  }
}

export function canAfford(r: Resources, cost: Partial<Resources>): boolean {
  return (cost.gold ?? 0) <= r.gold && (cost.iron ?? 0) <= r.iron && (cost.powder ?? 0) <= r.powder;
}

/** そのカードの正しい対象をすべて返す(対象を取らないカードは [undefined])。座標順で決定論的 */
export function cardTargets(state: GameState, pid: PlayerId, def: CardDef): (CardTarget | undefined)[] {
  if (def.target === "none") return [undefined];
  if (def.target === "ownShip") {
    return shipsOf(state, pid)
      .map((s) => ({ shipId: s.id }))
      .filter((t) => checkCardTarget(state, pid, def, t) === null);
  }
  const seen = new Set<number>();
  const out: { tile: Coord }[] = [];
  for (const s of shipsOf(state, pid)) {
    for (let dy = -TRAP_PLACE_RANGE; dy <= TRAP_PLACE_RANGE; dy++) {
      for (let dx = -TRAP_PLACE_RANGE; dx <= TRAP_PLACE_RANGE; dx++) {
        const c = { x: s.pos.x + dx, y: s.pos.y + dy };
        if (distance(state.map, s.pos, c) > TRAP_PLACE_RANGE) continue;
        if (!inBounds(state.map, c)) continue;
        const k = c.y * state.map.size + c.x;
        if (seen.has(k)) continue;
        seen.add(k);
        if (checkCardTarget(state, pid, def, { tile: c }) === null) out.push({ tile: c });
      }
    }
  }
  return out.sort((a, b) => a.tile.y - b.tile.y || a.tile.x - b.tile.x);
}

/** 手札の 1 枚が今出せるか。出せなければ理由 */
export function cardPlayability(state: GameState, pid: PlayerId, cardId: CardInstanceId): { def: CardDef; reason: string | null } | null {
  const inst = state.cards[cardId];
  const def = inst && getCardDef(inst.defId);
  if (!def) return null;
  const player = getPlayer(state, pid);
  if (!player.hand.includes(cardId)) return { def, reason: "手札にありません" };
  if (!canAfford(player.resources, def.cost)) return { def, reason: "資源が足りません" };
  if (cardTargets(state, pid, def).length === 0) return { def, reason: "対象がありません" };
  return { def, reason: null };
}
