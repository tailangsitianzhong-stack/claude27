/**
 * まだ絵がない ID(段階ごとに減らす。docs/m5-2-icons-plan.md §5)。
 * 描いたら DRAWN(drawn.ts)に足して、ここから外す。データ(艦・カードなど)が増えて、
 * ここにも DRAWN にも無い ID ができると、テストが落ちる(描き忘れの検出)。
 */
export const PENDING: ReadonlySet<string> = new Set([
  // 指揮官の系統(P4)
  "theme:attack", "theme:economy", "theme:mobility", "theme:defense",
  "theme:intel", "theme:raid",
  // 指揮官の絵(P4。人は描かず、帽子・肩章などの象徴で表す)
  "cmd:gunnery", "cmd:supply", "cmd:assault", "cmd:defense",
  "cmd:intel", "cmd:pirate",
  // スキル(P4)
  "skill:gunnery", "skill:supply", "skill:assault", "skill:defense",
  "skill:intel", "skill:pirate",
  // 特性の紋章(P4)
  "trait:nimble", "trait:torpedo", "trait:escort", "trait:t_crossing",
  "trait:dreadnought_origin", "trait:veteran", "trait:long_range_hit", "trait:battlecruiser",
  "trait:thin_deck", "trait:combined_fleet_flagship", "trait:precision_fire", "trait:all_weather",
  "trait:unsinkable", "trait:surrender_signing", "trait:main_gun_46cm", "trait:fast_battleship",
]);

