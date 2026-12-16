import type { ActionOf } from "../actions";
import { rollChest } from "../chest";
import { playerSources } from "../traits/sources";
import { type Ctx, ensure, newId } from "../context";
import { PITY } from "../data/chests";
import { getShipClass } from "../data/ships";
import { distance } from "../geometry";
import { getPlayer } from "../queries";
import type { GameState } from "../types";
import { gain } from "./economy";

/** 哨戒艇「身軽」: 探索しても行動を使い切らない(同じターンに攻撃できる)ことを示す印 */
export const EXPLORED_FLAG = "explored";

/**
 * 探索(design.md §7.5): 宝箱のある島マスに 4 方向で隣接する自艦が、行動として宝箱を開ける。
 * 宝箱は 1 回で空になる。中身は開けた瞬間に抽選する。
 */
export function handleExplore(state: GameState, a: ActionOf<"Explore">, ctx: Ctx): void {
  const ship = state.ships[a.shipId];
  ensure(ship && ship.owner === a.player, "INVALID_ACTION", "自分の艦を指定してください");
  const chest = state.chests[a.chestId];
  ensure(chest, "INVALID_ACTION", "宝箱が見つかりません");
  ensure(!chest.opened, "INVALID_ACTION", "その宝箱はすでに開けられています");
  ensure(distance(state.map, ship.pos, chest.pos) === 1, "INVALID_ACTION", "宝箱に隣接していません");
  ensure(!ship.acted && !ship.traitState[EXPLORED_FLAG], "INVALID_ACTION", "この艦はすでに行動しました");

  const nimble = getShipClass(ship.classId)?.traits.includes("nimble") ?? false;
  if (nimble) ship.traitState[EXPLORED_FLAG] = 1;
  else ship.acted = true;

  const player = getPlayer(state, a.player);
  chest.opened = true;
  // 救済ボーナス + 指揮官(智将)などの設計図ボーナス
  const bonus = playerSources(state, a.player).reduce((s, src) => s + (src.chestBlueprintBonus ?? 0), player.pityBonus);
  const outcome = rollChest(state, chest.tier, bonus, state.blueprintPool);

  ctx.emit({ type: "ChestOpened", chestId: chest.id, player: a.player, tier: chest.tier, result: outcome.kind });

  switch (outcome.kind) {
    case "resources":
      gain(state, a.player, outcome.resources, ctx, "chest");
      break;
    case "card": {
      // 宝箱から得たカードは手札の上限を超えてもよい(上限が効くのはドロー時だけ)
      const id = newId(state, "k");
      state.cards[id] = { id, defId: outcome.defId };
      player.hand.push(id);
      ctx.emit({ type: "CardDrawn", player: a.player });
      break;
    }
    case "blueprint":
      state.blueprintPool = state.blueprintPool.filter((id) => id !== outcome.classId);
      player.blueprints.push(outcome.classId);
      ctx.emit({ type: "BlueprintAcquired", player: a.player, classId: outcome.classId });
      break;
  }

  player.pityBonus = outcome.kind === "blueprint" ? 0 : Math.min(PITY.cap, player.pityBonus + PITY.step);
}
