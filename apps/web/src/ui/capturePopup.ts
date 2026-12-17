import { type GameState, getShipClass } from "@kantai/core";
import { icon } from "../icons";
import { PLAYER_SHAPES } from "../view3d/palette";
import type { CaptureOffer } from "./interaction";
import { esc } from "./text";

const KIND_NAMES = { gold: "金鉱山", iron: "鉄鉱山", rich: "大鉱脈" } as const;

/** 持ち主の表示(中立 / 形 + 名前) */
function ownerText(state: GameState, id: number | null): string {
  return id === null ? "中立" : `${PLAYER_SHAPES[id]} ${esc(state.players[id]!.name)}`;
}

/**
 * 鉱山の占領ポップアップの中身。鉱山の種類・レベル・持ち主、占領する艦の選択(2 隻以上のとき)、
 * 「占領する」ボタン、閉じるボタン。ボタンは data-act で、クリックの解釈は呼び出し側が持つ。
 */
export function captureHtml(state: GameState, offer: CaptureOffer, shipId: string): string {
  const m = offer.mine;
  const chosen = offer.ships.find((s) => s.id === shipId) ?? offer.ships[0]!;
  const def = getShipClass(chosen.classId);
  const chip = (s: (typeof offer.ships)[number]) => {
    const d = getShipClass(s.classId);
    return `<button class="cp-ship${s.id === chosen.id ? " on" : ""}" data-act="cp-pick" data-ship="${s.id}" aria-label="${esc(d?.name ?? "")}">${icon(`ship:${s.classId}`, { size: 38, tip: false })}<small>${icon("stat:hp", { size: 12, tip: false })}${s.hp}</small></button>`;
  };
  const ships =
    offer.ships.length > 1
      ? `<div class="cp-ships">${offer.ships.map(chip).join("")}</div>`
      : `<div class="cp-one">${icon(`ship:${chosen.classId}`, { size: 30, tip: false })} ${esc(def?.name ?? "")} ${icon("stat:hp", { size: 14, tip: false })}${chosen.hp}</div>`;
  return `<div class="cp-head">${icon(`map:mine-${m.kind}`, { size: 26, tip: false })}<span><b>${KIND_NAMES[m.kind]} Lv${m.level}</b><small>${ownerText(state, m.owner)}</small></span>
      <button class="cp-x" data-act="cp-close" aria-label="閉じる">${icon("ui:clear", { size: 22, tip: false })}</button></div>
    ${ships}
    <button class="cp-go" data-act="cp-go" data-ship="${chosen.id}" data-mine="${m.id}">${icon("ui:capture", { size: 24, tip: false })}占領する</button>
    <small class="cp-note">次の手番の始めまで艦が隣にいれば、自分のものになります</small>`;
}

/**
 * ポップアップを置く位置(画面の座標)。鉱山のマスの上に出し、入らなければ下に出す。
 * 画面の端と、下のタッチバーで見切れないように寄せる。
 */
export function placePopup(
  anchor: { x: number; y: number },
  size: { w: number; h: number },
  view: { w: number; h: number; bottomInset: number },
): { left: number; top: number } {
  const M = 8;
  const left = Math.min(Math.max(anchor.x - size.w / 2, M), Math.max(M, view.w - size.w - M));
  const above = anchor.y - size.h - 30;
  const maxTop = view.h - view.bottomInset - size.h;
  const top = above >= M ? above : anchor.y + 30;
  return { left, top: Math.max(M, Math.min(top, maxTop)) };
}
