import { type AttackPreview, type GameState, type PlayerId, type Ship, effectiveStats, getCommanderDef, getShipClass, inCommanderAura, queries, refitProblem } from "@kantai/core";
import { shipBadges } from "./refit";
import type { Selection } from "./interaction";
import { icon, iconStat, iconValue } from "../icons";
import { TRAIT_TEXT, esc } from "./text";
import { chestOdds } from "./chestOdds";
import { PLAYER_SHAPES } from "../view3d/palette";

/** 選択中の艦・母港の情報と、ホバー中の目標への攻撃予告 */
export function renderUnitPanel(
  el: HTMLElement,
  state: GameState,
  pid: PlayerId,
  sel: Selection,
  preview: AttackPreview | null,
  hoverName: string | null,
  /** 自分の艦の名前(持ち主だけ。M15) */
  nameOf: (shipId: string) => string | null = () => null,
): void {
  if (sel?.kind === "tile") {
    // 未開封の宝箱のマス: 中身の確率表(自分の救済ボーナス込み)
    const chest = Object.values(state.chests).find((c) => !c.opened && c.pos.x === sel.tile.x && c.pos.y === sel.tile.y);
    if (chest) {
      const o = chestOdds(chest.tier, state.players[pid]?.pityBonus ?? 0);
      const rar = o.rarity.map((r) => `<span class="r-${r.rarity}">${r.rarity} ${r.pct}%</span>`).join(" ");
      el.style.display = "";
      el.innerHTML = `<div class="uh codds t${o.tier}"><b>宝箱 T${o.tier}</b> <span class="st">開けると中身が決まる</span></div>
        <div class="ub"><span>${icon("res:gold", { size: 16, tip: false })} 資源 <b>${o.resource}%</b></span><span>カード <b>${o.card}%</b></span><span>設計図 <b>${o.blueprint}%</b></span></div>
        <div class="pv hint">設計図の内訳: ${rar}${o.pity > 0 ? ` / 救済ボーナス +${o.pity}%(上限 ${o.pityCap}%、設計図が出ると 0 に戻る)` : ""}</div>`;
      return;
    }
  }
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
    if (ship.owner !== pid) {
      // 相手の艦を調べている: 名前・持ち主・能力・特性・射程(薄い橙のマスが射程)
      const owner = state.players[ship.owner];
      const traits = def.traits.map((t) => `<span class="t">${icon(`trait:${t}`, { size: 16 })}<b>${esc(TRAIT_TEXT[t].name)}</b></span>`).join(" ");
      const cmd = owner?.commander;
      const cdef = cmd && cmd.injuredTurns === 0 ? getCommanderDef(cmd.defId) : undefined;
      const flag = cdef && cmd!.shipId === ship.id ? `<span class="t flag">${icon(`cmd:${cdef.id}`, { size: 18 })}<b>旗艦</b> ${esc(cdef.name)}</span>` : "";
      el.innerHTML = `<div class="uh"><span class="usp">${icon(`ship:${def.id}`, { size: 52, tip: false })}</span><b>${esc(def.name)}</b> <span class="st">${PLAYER_SHAPES[ship.owner]} ${esc(owner?.name ?? "")}の艦</span></div>
        <div class="ub">${iconStat("stat:hp", ship.hp, def.hp, 18)}${atkArm(state, ship, def.atk, def.arm)}${iconStat("stat:rng", st.rng, undefined, 18)}${iconStat("stat:mov", st.mov, undefined, 18)}${iconStat("stat:powder", st.powder, undefined, 18)}</div>
        <div class="ut">${traits} ${flag}</div>${badgeRow(state, ship)}
        <div class="pv hint">射程 <b>${st.rng}</b> マス: 橙のマスまで撃てる(移動してから撃つので、実際はさらに MOV ${st.mov} マス先まで届く)</div>`;
      return;
    }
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
    const nick = nameOf(ship.id);
    const canRefit = refitProblem(state, pid, ship) === null;
    body = `<div class="uh"><span class="usp">${icon(`ship:${def.id}`, { size: 52, tip: false })}</span>${nick ? `<b class="nick">「${esc(nick)}」</b>` : ""}<b>${esc(def.name)}</b> <span class="st">${status}</span>
        <button class="ubtn" data-act="rename" data-ship="${ship.id}" aria-label="名前をつける">${icon("ui:rename", { size: 16, tip: false })}</button></div>
      <div class="ub">${iconStat("stat:hp", ship.hp, def.hp, 18)}${atkArm(state, ship, def.atk, def.arm)}${iconStat("stat:rng", st.rng, undefined, 18)}${iconStat("stat:mov", left, st.mov, 18)}${iconStat("stat:powder", st.powder, undefined, 18)}</div>
      <div class="ut">${traits} ${cmdTag}</div>${badgeRow(state, ship, true)}
      ${canRefit ? `<div class="urf"><button class="ubtn wide" data-act="open-refit" data-ship="${ship.id}">${icon("ui:refit", { size: 16, tip: false })}改装する</button><span>母港の隣にいるので改装できる(造船タブ)</span></div>` : ""}`;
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

/** ATK・ARM(勲章・改装で常に上がる分は +n で示す) */
function atkArm(state: GameState, ship: Ship, atk: number, arm: number): string {
  const b = shipBadges(state, ship);
  const v = (base: number, plus: number) => (plus > 0 ? `${base + plus}<em class="up">+${plus}</em>` : base);
  return `${iconStat("stat:atk", v(atk, b.atkBonus), undefined, 18)}${iconStat("stat:arm", v(arm, b.armBonus), undefined, 18)}`;
}

/** 勲章・古参・改装の行(相手の艦も、見えていれば公開。own = 自分の艦なら、次の勲章まで・未改装も出す) */
function badgeRow(state: GameState, ship: Ship, own = false): string {
  const b = shipBadges(state, ship);
  const parts: string[] = [];
  if (b.medal) parts.push(`<span class="t md">${icon(`medal:${b.medal.id}`, { size: 18 })}<b>${esc(b.medal.name)}</b> 撃沈 ${b.kills}${own && b.toNext !== null ? `(次まであと ${b.toNext})` : ""}</span>`);
  else if (own) parts.push(`<span class="t md dim">${icon("st:kills", { size: 16 })}撃沈 ${b.kills}(あと ${b.toNext} 隻で勲章)</span>`);
  if (b.veteran) parts.push(`<span class="t vt">${icon("st:veteran", { size: 16 })}<b>古参</b></span>`);
  if (b.refit) parts.push(`<span class="t rf">${icon(`refit:${b.refit.id}`, { size: 18 })}<b>${esc(b.refit.name)}</b> ${esc(b.refit.text)}</span>`);
  else if (own) parts.push(`<span class="t rf dim">${icon("ui:refit", { size: 16 })}未改装</span>`);
  return parts.length ? `<div class="ut um">${parts.join(" ")}</div>` : "";
}
