import { type AttackPreview, type GameState, type PlayerId, effectiveStats, getCommanderDef, getShipClass, inCommanderAura, queries } from "@kantai/core";
import type { Selection } from "./interaction";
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
    const status = ship.traitState.explored
      ? "探索済み"
      : ship.acted
        ? "行動済み"
        : "行動できる";
    const traits = def.traits.map((t) => `<span class="t"><b>${esc(TRAIT_TEXT[t].name)}</b></span>`).join(" ");
    // 指揮官: 旗艦か、オーラの中か
    const cmd = queries.getPlayer(state, ship.owner).commander;
    const cdef = cmd && cmd.injuredTurns === 0 ? getCommanderDef(cmd.defId) : undefined;
    const cmdTag = !cdef ? "" : cmd!.shipId === ship.id ? `<span class="t flag"><b>旗艦</b> ${esc(cdef.name)}</span>` : cmd!.shipId && inCommanderAura(state, ship) ? `<span class="t flag">${esc(cdef.name)}のオーラ内</span>` : "";
    body = `<div class="uh"><b>${esc(def.name)}</b> <span class="st">${status}</span></div>
      <div class="ub"><span>HP <b>${ship.hp}</b>/${def.hp}</span><span>ATK <b>${def.atk}</b></span><span>ARM <b>${def.arm}</b></span>
      <span>射程 <b>${st.rng}</b></span><span>移動 <b>${left}</b>/${st.mov}</span><span>火薬 <b>${st.powder}</b></span></div>
      <div class="ut">${traits} ${cmdTag}</div>`;
  } else {
    const hp = queries.getPlayer(state, pid).hq;
    body = `<div class="uh"><b>母港</b> <span class="st">${hp.firedThisTurn ? "砲撃済み" : "砲撃できる"}</span></div>
      <div class="ub"><span>HP <b>${hp.hp}</b></span><span>火薬 <b>2</b></span></div>`;
  }
  const pv = preview
    ? `<div class="pv">${hoverName ? `<b>${esc(hoverName)}</b> に ` : ""}<b>${preview.damage}</b> ダメージ${preview.lethal ? " <em>撃沈!</em>" : ""}
       <small>火薬 ${preview.powderCost}${[...preview.breakdown.atk, ...preview.breakdown.ignoreArmor, ...preview.breakdown.factor]
         .map((m) => ` / ${esc(m.source)}`)
         .join("")}</small></div>`
    : `<div class="pv hint">青 = 移動、赤 = 攻撃、橙 = 宝箱を開ける</div>`;
  el.innerHTML = body + pv;
}
