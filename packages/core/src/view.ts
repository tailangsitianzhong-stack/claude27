import { seesAll, shipVisibleTo, visibleTiles } from "./fog";
import { idx } from "./geometry";
import type { GameEvent } from "./events";
import type { Coord, GameState, PlayerId, ShipId } from "./types";

/** 伏せたカード ID の代わりに入れる値 */
export const HIDDEN = "?";

/**
 * viewer に見せてよい情報だけを残した state を返す(null は観戦者)。
 *
 * 伏せるもの:
 * - rng と seed: 分かると宝箱の中身やドローを先読みできてしまう
 * - 他人の手札・山札の中身(枚数は残す)
 * - 他人の機雷
 * - 他人の資源・建造中の艦の種類(枚数ではなく中身。試合が終わったら全部見せる)
 * - 他人の指揮官の候補(選んだ指揮官は見える)
 * - 戦場の霧があるとき: 視界の外の敵艦(docs/m6-fog.md)
 * 見せるもの: 残る効果(state.effects)・フィールドは全員に見える。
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
    else {
      p.hand = p.hand.map(() => HIDDEN);
      p.commanderOffers = p.commanderOffers.map(() => HIDDEN);
      if (state.status !== "finished") {
        p.resources = { gold: 0, iron: 0, powder: 0 };
        p.dock = { ...p.dock, queue: p.dock.queue.map((o) => ({ classId: HIDDEN, remaining: o.remaining, paid: { iron: 0, gold: 0 } })) };
      }
    }
  }
  v.deck = v.deck.map(() => HIDDEN);
  v.cards = Object.fromEntries(Object.entries(v.cards).filter(([id]) => visibleCards.has(id)));
  v.traps = Object.fromEntries(Object.entries(v.traps).filter(([, t]) => t.owner === viewer));
  // 戦場の霧(docs/m6-fog.md §5): 見えない敵艦を消す
  if (!seesAll(state, viewer)) {
    const tiles = visibleTiles(state, viewer!);
    v.ships = Object.fromEntries(Object.entries(v.ships).filter(([id]) => shipVisibleTo(state, state.ships[id]!, viewer, tiles)));
  }
  return v;
}

/** イベントが触れている艦の ID */
function shipRefs(e: GameEvent): ShipId[] {
  const ref = (u: ShipId | { hq: PlayerId }) => (typeof u === "string" ? [u] : []);
  switch (e.type) {
    case "ShipMoved":
    case "ShipRepaired":
    case "ShipSurvived":
    case "ShipSunk":
    case "ShipDecorated":
    case "ShipRefitted":
    case "ShipLaunched":
    case "CaptureStarted":
    case "TrapTriggered":
      return [e.shipId];
    case "CommanderAssigned":
      return e.from ? [e.shipId, e.from] : [e.shipId];
    case "ShotFired":
      return [...ref(e.from), ...ref(e.to)];
    case "DamageDealt":
      return ref(e.to);
    case "CardPlayed":
      return e.target ? [e.target.shipId] : [];
    case "EnemySpotted":
      return [e.shipId, e.spotted];
    case "EffectAdded":
      return "ship" in e.scope ? [e.scope.ship] : [];
    default:
      return [];
  }
}

/** 持ち主にだけ見せる出来事(資源の増減・建造の開始と取り消し)。他人の懐具合・造船の中身は分からないようにする */
function privateToOwner(e: GameEvent, viewer: PlayerId | null): boolean {
  return (e.type === "ResourcesChanged" || e.type === "BuildStarted" || e.type === "BuildCancelled") && e.player !== viewer;
}

/**
 * 宝箱の中身を、開けた本人以外には伏せる(docs/m10-chest-roulette.md §5-1)。
 * 種類(result)・資源の増減・カードを引いたことを落とす。設計図は試合に 1 枚ずつしかないので、入手(BlueprintAcquired)は全員に見せる。
 */
export function redactChest(events: GameEvent[], viewer: PlayerId | null): GameEvent[] {
  const openers = new Set(events.flatMap((e) => (e.type === "ChestOpened" && e.player !== viewer ? [e.player] : [])));
  if (openers.size === 0) return events;
  const out: GameEvent[] = [];
  for (const e of events) {
    if (e.type === "ChestOpened" && e.player !== viewer) {
      const { result: _result, ...rest } = e;
      out.push(rest);
    } else if (e.type === "ResourcesChanged" && e.reason === "chest" && openers.has(e.player)) continue;
    else if (e.type === "CardDrawn" && openers.has(e.player)) continue;
    else out.push(e);
  }
  return out;
}

/**
 * 1 手で起きたイベントのうち viewer に見せるもの(オンラインで配る分)。
 * before / after はその 1 手の前後の(伏せる前の)state。
 * 霧があるとき、見えない敵艦に触れるイベントは落とし、移動は見えていたマスの区間だけに縮める(docs/m6-fog.md §5)。
 */
export function eventsFor(before: GameState, after: GameState, events: GameEvent[], viewer: PlayerId | null): GameEvent[] {
  const base = redactChest(events.filter((e) => eventVisibleTo(e, viewer) && !privateToOwner(e, viewer)), viewer);
  if (seesAll(after, viewer) || viewer === null) return base;
  const tb = visibleTiles(before, viewer);
  const ta = visibleTiles(after, viewer);
  const seenTile = (c: Coord) => tb.has(idx(after.map, c)) || ta.has(idx(after.map, c));
  const known = (id: ShipId): boolean => {
    const b = before.ships[id];
    const a = after.ships[id];
    if ((a ?? b)?.owner === viewer) return true;
    return (!!b && shipVisibleTo(before, b, viewer, tb)) || (!!a && shipVisibleTo(after, a, viewer, ta));
  };
  const out: GameEvent[] = [];
  for (const e of base) {
    if (e.type === "ShipMoved" && !known(e.shipId)) continue;
    if (e.type === "ShipMoved" && (after.ships[e.shipId] ?? before.ships[e.shipId])?.owner !== viewer) {
      // 見えていたマスの区間だけを見せる(霧から出てきた・霧に消えた)
      const full = [e.from, ...e.path];
      const first = full.findIndex(seenTile);
      let last = -1;
      for (let i = full.length - 1; i >= 0; i--) if (seenTile(full[i]!)) { last = i; break; }
      if (first < 0 || last <= first) continue;
      out.push({ ...e, from: full[first]!, path: full.slice(first + 1, last + 1) });
      continue;
    }
    if (e.type === "TrapTriggered" && e.owner === viewer) { out.push(e); continue; } // 自分の機雷が働いたことは分かる
    if (e.type === "EnemySpotted" && (e.player === viewer || before.ships[e.spotted]?.owner === viewer)) { out.push(e); continue; }
    if (shipRefs(e).every(known)) out.push(e);
  }
  return out;
}

/**
 * その出来事を viewer に見せてよいか(オンライン対戦 M5 で、イベントを配る前に使う)。
 * 機雷を置いた場所は持ち主にだけ見せる。爆発(TrapTriggered)は全員に見える。
 */
export function eventVisibleTo(e: GameEvent, viewer: PlayerId | null): boolean {
  if (e.type === "TrapPlaced") return e.player === viewer;
  return true;
}
