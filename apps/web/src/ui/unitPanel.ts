import { type AttackPreview, type GameState, type PlayerId, effectiveStats, getCommanderDef, getShipClass, inCommanderAura, queries } from "@kantai/core";
import type { Selection } from "./interaction";
import { icon, iconStat, iconValue } from "../icons";
import { TRAIT_TEXT, esc } from "./text";

/** 選択中の艦・母港の情報と、ホバー中の目標への攻撃予告 */
export function renderUnitPanel(
  el: HTMLElement,
  state: GameState,
  pid: PlayerId,
  sel: Selection,
  preview: AttackPreview | null,
  hoverName: string | null,
): void {
  if (!sel || sel.kind === "tile") {
    el.style.display = "none";
    return;
  }
  el.style.display = "";
  let body = "";
  if (sel.kind === "ship") {
    const ship = state.ships[sel.shipId];
    const def = ship && getShipClass(ship.classId);
    if (!ship || !def) {
      el.style.display = "none";
      return;
    }
    const st = effectiveStats(state, ship);
    const left = Math.max(0, st.mov - ship.moveUsed);
    const capturing = Object.values(state.mines).some((m) => m.capture?.shipId === ship.id);
    const status = capturing
      ? `${icon("ui:capture", { size: 14 })}占領中`
      : ship.traitState.explored
      ? `${icon("st:acted", { size: 14 })}探索済み`
      : ship.acted
        ? `${icon("st:acted", { size: 14 })}行動済み`
        : "行動できる";
    const traits = def.traits.map((t) => `<span class="t">${icon(`trait:${t}`, { size: 16 })}<b>${esc(TRAIT_TEXT[t].name)}</b></span>`).join(" ");
    // 指揮官: 旗艦か、オーラの中か
    const cmd = queries.getPlayer(state, ship.owner).commander;
    const cdef = cmd && cmd.injuredTurns === 0 ? getCommanderDef(cmd.defId) : undefined;
    const cmdTag = !cdef ? "" : cmd!.shipId === ship.id ? `<span class="t flag">${icon(`cmd:${cdef.id}`, { size: 18 })}<b>旗艦</b> ${esc(cdef.name)}</span>` : cmd!.shipId && inCommanderAura(state, ship) ? `<span class="t flag">${icon(`cmd:${cdef.id}`, { size: 18 })}${esc(cdef.name)}のオーラ内</span>` : "";
    body = `<div class="uh"><span class="usp">${icon(`ship:${def.id}`, { size: 52, tip: false })}</span><b>${esc(def.name)}</b> <span class="st">${status}</span></div>
      <div class="ub">${iconStat("stat:hp", ship.hp, def.hp, 18)}${iconStat("stat:atk", def.atk, undefined, 18)}${iconStat("stat:arm", def.arm, undefined, 18)}${iconStat("stat:rng", st.rng, undefined, 18)}${iconStat("stat:mov", left, st.mov, 18)}${iconStat("stat:powder", st.powder, undefined, 18)}</div>
      <div class="ut">${traits} ${cmdTag}</div>`;
  } else {
    const hp = queries.getPlayer(state, pid).hq;
    body = `<div class="uh">${icon("map:hq", { size: 18 })} <b>母港</b> <span class="st">${hp.firedThisTurn ? `${icon("st:acted", { size: 14 })}砲撃済み` : "砲撃できる"}</span></div>
      <div class="ub">${iconStat("stat:hp", hp.hp, undefined, 18)}${iconStat("stat:powder", 2, undefined, 18)}</div>`;
  }
  const pv = preview
    ? `<div class="pv">${hoverName ? `<b>${esc(hoverName)}</b> に ` : ""}<b>${preview.damage}</b> ダメージ${preview.lethal ? " <em>撃沈!</em>" : ""}
       <small>${iconValue("res:powder", preview.powderCost, { size: 14 })}${[...preview.breakdown.atk, ...preview.breakdown.ignoreArmor, ...preview.breakdown.factor]
         .map((m) => ` / ${esc(m.source)}`)
         .join("")}</small></div>`
    : `<div class="pv hint">青 = 移動、赤 = 攻撃、橙 = 宝箱を開ける、桃 = 占領できる鉱山</div>`;
  el.innerHTML = body + pv;
}
