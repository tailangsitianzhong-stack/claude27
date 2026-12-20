/**
 * ダメージの適用と、撃沈・脱落の処理(docs/m1-4-traits-design.md §4, §6)。draft を直接書き換える。
 */
import type { Ctx } from "../context";
import { RULES, goldEquivalent } from "../data/rules";
import { getShipClass } from "../data/ships";
import { TS } from "../data/traits";
import { medalRank, shipKills } from "../data/medals";
import type { DamageBreakdown } from "../events";
import { alivePlayers, getPlayer } from "../queries";
import { finishGame } from "../turn";
import type { GameState, PlayerId, Ship } from "../types";
import type { AttackKind, Unit } from "../traits/types";
import { playerSources, sourcesFor } from "../traits/sources";
import { onShipSunk } from "../commander";
import { gain } from "../handlers/economy";
import { consumeUses, onPlayerEliminated, onShipGone } from "../effects/lifecycle";
import type { AttackPreview } from "./compute";
import { shipUnit, unitOwner, unitRef, unitSources } from "./units";
import { reveal } from "../fog";

/** とどめを刺した側。艦が分かれば略奪率などの特性を見る */
export interface Killer {
  player: PlayerId;
  ship?: Ship;
}

// ---------------------------------------------------------------- ダメージ

/**
 * ダメージを与える。艦の HP が 0 になる場合は不沈艦などを確認して、撃沈か生存かを決める。
 * 母港の HP が 0 になっても、脱落は resolveEliminations が後でまとめて処理する
 * (副次被害など、同じ攻撃の残りを先に解決するため)。
 */
export function applyDamage(
  state: GameState,
  ctx: Ctx,
  target: Unit,
  amount: number,
  killer: Killer,
  kind: AttackKind | "trap",
  breakdown?: DamageBreakdown,
): void {
  const to = unitRef(target);
  const extra = breakdown ? { breakdown } : {};

  if (target.kind === "hq") {
    const hq = getPlayer(state, target.owner).hq;
    hq.hp = Math.max(0, hq.hp - amount);
    ctx.emit({ type: "DamageDealt", to, amount, hpAfter: hq.hp, kind, ...extra });
    return;
  }

  const ship = target.ship;
  if (amount >= ship.hp) {
    const saver = unitSources(state, target).find((s) => s.preventSinking?.available(state, ship));
    if (saver?.preventSinking) {
      const dealt = ship.hp - 1;
      saver.preventSinking.consume(ship);
      ship.hp = 1;
      ctx.emit({ type: "DamageDealt", to, amount: dealt, hpAfter: 1, kind, ...extra });
      ctx.emit({ type: "ShipSurvived", shipId: ship.id });
      return;
    }
    ctx.emit({ type: "DamageDealt", to, amount: ship.hp, hpAfter: 0, kind, ...extra });
    sinkShip(state, ctx, ship, killer.player, killer.ship);
    // 勲章: 艦の主砲・雷撃でとどめを刺した敵艦だけ数える(副次被害・機雷・母港砲・脱落は数えない)
    if (kind === "main" && killer.ship && killer.player !== ship.owner) creditKill(state, ctx, killer.ship.id);
    return;
  }
  ship.hp -= amount;
  ctx.emit({ type: "DamageDealt", to, amount, hpAfter: ship.hp, kind, ...extra });
}

/**
 * 艦を沈める。沈めた側(by)が分かれば、その撃沈数(スコア用の金換算)に加え、撃沈の報酬(海賊上がり)を払う。
 * 旗艦なら指揮官は負傷し、沈めた艦(byShip)が旗艦かオーラ内なら沈めた側の指揮官の撃沈数が増える。
 */
export function sinkShip(state: GameState, ctx: Ctx, ship: Ship, by: PlayerId | null, byShip?: Ship): void {
  delete state.ships[ship.id];
  ctx.emit({ type: "ShipSunk", shipId: ship.id, by });
  onShipGone(state, ctx, ship.id);
  onShipSunk(state, ctx, ship, by, byShip);
  const def = getShipClass(ship.classId);
  if (by !== null && def) getPlayer(state, by).stats.sunkValue += goldEquivalent(def.cost);
  if (by !== null && by !== ship.owner) {
    const bounty = playerSources(state, by).reduce((s, src) => s + (src.sinkGold ?? 0), 0);
    if (bounty > 0) gain(state, by, { gold: bounty }, ctx, "bounty");
  }
}

/** 艦の撃沈数を 1 増やし、勲章の段階が上がれば知らせる(docs/m15-medals-refit.md §2) */
export function creditKill(state: GameState, ctx: Ctx, shipId: string): void {
  const s = state.ships[shipId];
  if (!s) return;
  const before = medalRank(shipKills(s));
  s.kills = shipKills(s) + 1;
  const after = medalRank(s.kills);
  if (after > before) ctx.emit({ type: "ShipDecorated", shipId: s.id, player: s.owner, rank: after as 1 | 2 | 3, kills: s.kills });
}

// ---------------------------------------------------------------- 攻撃の解決

/**
 * 合法性の確認が済んだ攻撃を解決する。
 * 火薬の消費 → 行動済み → 発砲 → ダメージ → 攻撃後フック → 副次被害 → 脱落判定
 */
export function resolveAttack(
  state: GameState,
  ctx: Ctx,
  attacker: Unit,
  target: Unit,
  preview: AttackPreview,
): void {
  const owner = unitOwner(attacker);
  const player = getPlayer(state, owner);
  player.resources.powder -= preview.powderCost;
  ctx.emit({ type: "ResourcesChanged", player: owner, delta: { powder: -preview.powderCost }, reason: "fire" });

  if (attacker.kind === "ship") attacker.ship.acted = true;
  else player.hq.firedThisTurn = true;

  const killer: Killer = attacker.kind === "ship" ? { player: owner, ship: attacker.ship } : { player: owner };
  ctx.emit({ type: "ShotFired", from: unitRef(attacker), to: unitRef(target) });
  // 霧(docs/m6-fog.md §4): 撃った艦は、撃たれた側(副次被害を含む)に見つかる
  if (attacker.kind === "ship") {
    for (const t of [target, ...preview.splash.map((x) => x.target)]) reveal(state, attacker.ship, unitOwner(t));
  }
  applyDamage(state, ctx, target, preview.damage, killer, "main", preview.breakdown);

  if (attacker.kind === "ship") {
    const ship = attacker.ship;
    for (const s of sourcesFor(state, ship)) s.afterAttack?.(state, ship);
    ship.traitState[TS.attacksThisTurn] = (ship.traitState[TS.attacksThisTurn] ?? 0) + 1;
    // 回数つきの効果(徹甲弾)を 1 回使う。艦が沈んでいれば効果はもう消えている
    consumeUses(state, ctx, "attack", (e) => "ship" in e.scope && e.scope.ship === ship.id);
  }

  // 副次被害。主目標の処理で消えた艦(脱落など)は飛ばす
  for (const s of preview.splash) {
    if (s.target.kind !== "ship" || state.ships[s.target.ship.id] !== s.target.ship) continue;
    applyDamage(state, ctx, s.target, s.damage, killer, "splash");
  }

  resolveEliminations(state, ctx, killer);
}

// ---------------------------------------------------------------- 脱落

/** 母港の HP が 0 のプレイヤーを脱落させ、生存者が 1 人になったら勝敗を決める */
export function resolveEliminations(state: GameState, ctx: Ctx, killer: Killer | null): void {
  for (const p of state.players) {
    if (p.alive && p.hq.hp <= 0) eliminatePlayer(state, ctx, p.id, killer);
  }
  const alive = alivePlayers(state);
  if (alive.length === 1 && state.status === "playing") finishGame(state, ctx, alive[0]!, "elimination");
}

/** design.md §3.5 */
export function eliminatePlayer(state: GameState, ctx: Ctx, victimId: PlayerId, killer: Killer | null): void {
  const victim = getPlayer(state, victimId);
  victim.alive = false;

  // 艦はすべて沈没(撃沈数には数えない)
  for (const ship of Object.values(state.ships)) {
    if (ship.owner === victimId) sinkShip(state, ctx, ship, null);
  }
  // 鉱山は中立に(強化レベルは残す)。占領中の艦もいなくなる
  for (const mine of Object.values(state.mines)) {
    if (mine.owner === victimId) mine.owner = null;
    if (mine.capture?.by === victimId) mine.capture = null;
  }

  // 略奪: 既定 50%。とどめの艦が略奪率の特性を持てばその値(ミズーリは 100%)
  const lootedBy = killer && killer.player !== victimId ? killer.player : null;
  if (lootedBy !== null) {
    const rate = Math.max(
      RULES.eliminationLootRate,
      ...(killer?.ship ? sourcesFor(state, killer.ship).map((s) => s.eliminationLootRate ?? 0) : []),
    );
    const taker = getPlayer(state, lootedBy);
    const gained = {
      gold: Math.floor(victim.resources.gold * rate),
      iron: Math.floor(victim.resources.iron * rate),
      powder: Math.floor(victim.resources.powder * rate),
    };
    taker.resources.gold += gained.gold;
    taker.resources.iron += gained.iron;
    taker.resources.powder += gained.powder;
    ctx.emit({ type: "ResourcesChanged", player: lootedBy, delta: gained, reason: "loot" });
    for (const classId of victim.blueprints) {
      if (!taker.blueprints.includes(classId)) taker.blueprints.push(classId);
      ctx.emit({ type: "BlueprintAcquired", player: lootedBy, classId });
    }
  } else {
    state.blueprintPool.push(...victim.blueprints.filter((id) => !state.blueprintPool.includes(id)));
  }
  victim.blueprints = [];
  victim.resources = { gold: 0, iron: 0, powder: 0 };
  victim.dock.queue = [];
  state.discard.push(...victim.hand);
  victim.hand = [];
  victim.hq.hp = 0;
  onPlayerEliminated(state, ctx, victimId);

  ctx.emit({ type: "PlayerEliminated", player: victimId, by: lootedBy });
}

export { shipUnit };
