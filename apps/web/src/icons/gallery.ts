/** アイコン一覧ページ(/icons.html): 全 ID を 20 / 32 / 64px で並べ、描いてあるか・色覚の違いでの見え方を確かめる */
import "./icons.css";
import { DRAWN, hasIcon, icon, iconLabel, installSprite, installTooltips, kindOf, requiredIds } from "./all";

const GROUPS: Record<string, string> = {
  res: "資源", stat: "能力値", st: "状態・指標", ui: "操作", map: "盤面の物", theme: "指揮官の系統",
  ship: "艦", card: "カード", cmd: "指揮官", skill: "スキル", trait: "特性", nation: "国の紋",
};

installSprite();
installTooltips();
const ids = requiredIds();
const done = ids.filter(hasIcon).length;
const by = new Map<string, string[]>();
for (const id of ids) (by.get(kindOf(id)) ?? by.set(kindOf(id), []).get(kindOf(id))!).push(id);
const extra = Object.keys(DRAWN).filter((id) => !ids.includes(id));

const app = document.getElementById("app")!;
app.innerHTML = `<h1>アイコン一覧</h1>
  <div class="sum">描いてある ${done} / ${ids.length}(未 ${ids.length - done})${extra.length ? ` ・ 一覧にない絵: ${extra.join(", ")}` : ""}</div>
  <div class="tools">見え方:
    <button data-f="" class="on">通常</button><button data-f="f-gray">白黒</button><button data-f="f-prot">赤が弱い</button><button data-f="f-deut">緑が弱い</button></div>
  <div id="stage">${[...by].map(([k, list]) => `<h2>${GROUPS[k] ?? k}(${list.filter(hasIcon).length} / ${list.length})</h2><div class="grid">${list.map((id) => `
    <div class="cell ${hasIcon(id) ? "" : "todo"}"><div class="sizes">${icon(id, { size: 20 })}${icon(id, { size: 32 })}${icon(id, { size: 64 })}</div>
    <div><b>${iconLabel(id)}</b><small>${id}${hasIcon(id) ? "" : "(未)"}</small></div></div>`).join("")}</div>`).join("")}</div>`;

const stage = document.getElementById("stage")!;
for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-f]"))) {
  b.addEventListener("click", () => {
    for (const o of Array.from(document.querySelectorAll("[data-f]"))) o.classList.toggle("on", o === b);
    stage.style.filter = b.dataset.f ? `url(#${b.dataset.f})` : "";
  });
}
