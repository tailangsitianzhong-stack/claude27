/**
 * まだ絵がない ID(段階ごとに減らす。docs/m5-2-icons-plan.md §5)。
 * 描いたら DRAWN(drawn.ts)に足して、ここから外す。データ(艦・カードなど)が増えて、
 * ここにも DRAWN にも無い ID ができると、テストが落ちる(描き忘れの検出)。
 */
export const PENDING: ReadonlySet<string> = new Set([
  // 状態・指標(P1)
  "st:round", "st:time", "st:fleet", "st:level",
  "st:kills", "st:cooldown", "st:acted", "st:injured",
  "st:offline", "st:cpu",
  // 操作(P1)
  "ui:menu", "ui:info", "ui:rotl", "ui:rotr",
  "ui:clear", "ui:endturn", "ui:build", "ui:market",
  "ui:hand", "ui:commander", "ui:sell",
  // 盤面の物(P1)
  "map:mine-gold", "map:mine-iron", "map:mine-rich", "map:chest",
  "map:trap", "map:hq",
  // 指揮官の系統(P4)
  "theme:attack", "theme:economy", "theme:mobility", "theme:defense",
  "theme:intel", "theme:raid",
  // 艦(P2。3D モデルから生成)
  "ship:patrol", "ship:destroyer", "ship:cruiser", "ship:old_battleship",
  "ship:mikasa", "ship:dreadnought", "ship:kongo", "ship:warspite",
  "ship:hood", "ship:nagato", "ship:bismarck", "ship:vanguard",
  "ship:musashi", "ship:missouri", "ship:yamato", "ship:iowa",
  // カード(P3)
  "card:emergency_repair", "card:salvo", "card:smoke", "card:boost",
  "card:armor_piercing", "card:supply_convoy", "card:mine_laying", "card:special_tax",
  "card:fog", "card:storm", "card:calm", "card:iron_shortage",
  "card:powder_boom", "card:golden_tide", "card:tidal_current", "card:ceasefire",
  "card:big_guns", "card:torpedo_warfare",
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

