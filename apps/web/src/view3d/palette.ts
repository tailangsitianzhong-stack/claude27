/** 色の定義(プレイヤー色は旗の形でも区別する: design.md §12.6) */
export const PLAYER_COLORS = [0x3b82f6, 0xef4444, 0xeab308, 0x22c55e] as const;
export const PLAYER_SHAPES = ["○", "△", "□", "◇"] as const;

export const TERRAIN_COLORS = {
  sea: 0x1f6fa8,
  shoal: 0x59b3c9,
  island: 0xd9c48a,
  hq: 0x3f4a5a,
} as const;

export const MINE_COLORS = { gold: 0xf5c518, iron: 0x9aa4b2, rich: 0xc77dff } as const;
export const CHEST_COLORS = { 1: 0xb08968, 2: 0x4cc9f0, 3: 0xff6b6b } as const;

export const HIGHLIGHT_COLORS = {
  hover: 0xffffff,
  select: 0xfff176,
  move: 0x5ff0c0, // 海の青に紛れない色
  attack: 0xff5252,
  explore: 0xffa94d,
  capture: 0xff6fb5, // 占領できる鉱山
  card: 0xd08bff, // カードの対象にできるマス
  trap: 0xc2410c, // 自分の機雷(持ち主にだけ見える)
  threat: 0xff6a3d, // 調べている敵艦の射程が届くマス
  aura: 0xffb300, // 指揮官のオーラが届くマス
  fog: 0x03101e, // 戦場の霧: 見えないマスを暗く覆う
} as const;
export type HighlightLayerName = keyof typeof HIGHLIGHT_COLORS;
