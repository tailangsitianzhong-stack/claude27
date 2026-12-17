import { RULES } from "./data/rules";
import { type ShipClassDef, SHIP_CLASSES, isNamedShip } from "./data/ships";
import { nationShips } from "./data/nations";
import { buildCost, marketPrice } from "./handlers/economy";
import { fleetCount, getPlayer, shipsOf } from "./queries";
import type { GameState, PlayerId, ShipClassId } from "./types";

/** 造船所の 1 行: 建造できる艦種と、今それを作れるか(作れないなら理由) */
export interface BuildOption {
  classId: ShipClassId;
  def: ShipClassDef;
  /** 割引適用後の費用 */
  cost: { iron: number; gold: number };
  canBuild: boolean;
  /** canBuild が false のときの理由(UI 表示用)。handleBuild の検査と同じ順序・同じ条件 */
  reason: string | null;
  /** 作れない原因の種類。resources = 資源だけが足りない(市場で買えば作れる)、other = ドック・艦隊上限・名艦の重複 */
  blockedBy: "resources" | "other" | null;
}

/**
 * プレイヤーが建造できる艦種の一覧(自国の 4 枠の汎用艦 + 設計図を持つ名艦)。
 * 汎用艦(哨戒艇 → 旧式戦艦)→ 名艦(レア度の低い順)の並び。AI や UI が「今何を作れるか」を調べるのに使う。
 */
export function listBuildOptions(state: GameState, pid: PlayerId): BuildOption[] {
  const player = getPlayer(state, pid);
  const general = Object.values(nationShips(player.nation)).map((id) => SHIP_CLASSES[id]!);
  const defs = [...general, ...Object.values(SHIP_CLASSES).filter((d) => isNamedShip(d) && player.blueprints.includes(d.id))];
  return defs.map((def) => {
    const cost = buildCost(state, pid, def);
    let reason: string | null = null;
    let blockedBy: BuildOption["blockedBy"] = null;
    if (
      isNamedShip(def) &&
      (shipsOf(state, pid).some((s) => s.classId === def.id) || player.dock.queue.some((o) => o.classId === def.id))
    ) {
      reason = "同時に 1 隻まで(就役中・建造中)";
      blockedBy = "other";
    } else if (player.dock.queue.length >= player.dock.slots) {
      reason = "ドックに空きがありません";
      blockedBy = "other";
    } else if (fleetCount(state, pid) >= RULES.fleetCap) {
      reason = `艦隊上限 ${RULES.fleetCap} 隻`;
      blockedBy = "other";
    } else if (cost.gold > player.resources.gold || cost.iron > player.resources.iron) {
      reason = "資源が足りません";
      blockedBy = "resources";
    }
    return { classId: def.id, def, cost, canBuild: reason === null, reason, blockedBy };
  });
}

/** 市場の取引で最大いくつ買える・売れるか */
export function marketLimits(state: GameState, pid: PlayerId): { ironBuy: number; powderBuy: number; ironSell: number } {
  const r = getPlayer(state, pid).resources;
  return {
    ironBuy: Math.floor(r.gold / marketPrice(state, "iron", pid)),
    powderBuy: Math.floor(r.gold / marketPrice(state, "powder", pid)),
    ironSell: r.iron,
  };
}
