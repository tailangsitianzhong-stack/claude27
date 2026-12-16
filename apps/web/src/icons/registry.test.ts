import { describe, expect, it } from "vitest";
import { CARD_DEFS, COMMANDER_DEFS, SHIP_CLASSES } from "@kantai/core";
import { DRAWN, GENERATED_KINDS, PENDING, hasIcon, icon, iconLabel, missingIds, spriteMarkup } from "./index";
import { THEME_KEY, kindOf, requiredIds } from "./registry";

describe("アイコンの ID", () => {
  const required = new Set(requiredIds());

  it("必要な ID に重複がない。艦・カード・指揮官・スキル・特性はデータから作られている", () => {
    expect(required.size).toBe(requiredIds().length);
    for (const id of Object.keys(SHIP_CLASSES)) expect(required.has(`ship:${id}`)).toBe(true);
    for (const c of CARD_DEFS) expect(required.has(`card:${c.id}`)).toBe(true);
    for (const c of COMMANDER_DEFS) {
      expect(required.has(`cmd:${c.id}`)).toBe(true);
      expect(required.has(`skill:${c.id}`)).toBe(true);
      expect(required.has(`theme:${THEME_KEY[c.theme]}`)).toBe(true); // 系統の絵が用意されている
    }
  });

  it("描き忘れがない: すべての ID は、描いてあるか、PENDING に載っている(P4 で PENDING は空)", () => {
    expect(missingIds()).toEqual([]);
    expect(PENDING.size).toBe(0);
  });

  it("DRAWN と PENDING は重ならず、どちらも必要な ID の中にだけある(打ち間違いの検出)", () => {
    for (const id of Object.keys(DRAWN)) {
      expect(required.has(id), `DRAWN に一覧にない ID: ${id}`).toBe(true);
      expect(PENDING.has(id), `描いたのに PENDING に残っている: ${id}`).toBe(false);
    }
    for (const id of PENDING) expect(required.has(id), `PENDING に一覧にない ID: ${id}`).toBe(true);
  });

  it("艦の絵は 3D モデルから起動時に作る(PENDING にも DRAWN にも載せない)", () => {
    expect(GENERATED_KINDS).toEqual(["ship"]);
    for (const id of Object.keys(SHIP_CLASSES)) {
      expect(PENDING.has(`ship:${id}`), id).toBe(false);
      expect(`ship:${id}` in DRAWN, id).toBe(false);
    }
  });

  it("全 ID に名前がある(ID のままになっていない)", () => {
    for (const id of required) expect(iconLabel(id), id).not.toBe(id);
  });
});

describe("アイコンの描画", () => {
  it("描いた絵は、安全な SVG(スクリプトや外部参照がない)で、色は決めたものだけ", () => {
    for (const [id, body] of Object.entries(DRAWN)) {
      expect(body, id).not.toMatch(/<script|on\w+=|href=|<image|<foreignObject|url\(/i);
      expect((body.match(/<(?!\/)/g) ?? []).length, id).toBeGreaterThan(0);
      for (const c of body.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(c, `${id} の色`).toMatch(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
    }
  });

  it("icon() は名前(aria-label・data-tip)と大きさを付ける。絵がない ID は「不明」の絵になる", () => {
    const g = icon("res:gold", { size: 24 });
    expect(g).toContain('aria-label="金"');
    expect(g).toContain('data-tip="金"');
    expect(g).toContain('width="24"');
    expect(g).toContain('href="#i-res-gold"');
    expect(icon("res:gold", { tip: false })).not.toContain("data-tip");
    // 絵がない ID(データにない艦。WebGL のない環境の艦も同じ扱い)
    expect(hasIcon("card:no_such_card")).toBe(false);
    expect(icon("card:no_such_card")).toContain('href="#i-ui-unknown"');
  });

  it("スプライトに、描いた絵がすべて <symbol> として入っている", () => {
    const sprite = spriteMarkup();
    for (const id of Object.keys(DRAWN)) expect(sprite).toContain(`id="i-${id.replace(":", "-")}"`);
    expect(kindOf("res:gold")).toBe("res");
  });
});
