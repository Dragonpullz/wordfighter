/** Word Fighter visual theme — dungeon fighter style, vibrant warm palette. */

export const W = 1280;
export const H = 720;
export const MID_X = W / 2;
export const MID_Y = H / 2;

// Color palette — warm golds, fiery oranges, electric blues on dark stone
export const COL = {
  bg:           0x0a0e17,
  panelDark:    0x12182a,
  panelBorder:  0x2a3450,
  stone:        0x1a2035,
  stoneLight:   0x252e48,

  gold:         0xffb829,
  goldBright:   0xffd666,
  orange:       0xff6b2b,
  fire:         0xff4411,

  blue:         0x3b9eff,
  blueLight:    0x6ec5ff,
  blueDeep:     0x1a4a8a,

  red:          0xe83b3b,
  redGlow:      0xff5555,

  white:        0xeaf5ff,
  textPrimary:  0xeaf5ff,
  textMuted:    0x6b7a99,
  textWarn:     0xff5555,

  playerBlue:   0x3b9eff,
  playerRed:    0xe83b3b,
} as const;

export const HEX = {
  bg:          "#0a0e17",
  gold:        "#ffb829",
  goldBright:  "#ffd666",
  orange:      "#ff6b2b",
  fire:        "#ff4411",
  blue:        "#3b9eff",
  blueLight:   "#6ec5ff",
  red:         "#e83b3b",
  white:       "#eaf5ff",
  textPrimary: "#eaf5ff",
  textMuted:   "#6b7a99",
  textWarn:    "#ff5555",
  panelDark:   "#12182a",
} as const;

export const FONT = {
  title:   "Impact, 'Anton', sans-serif",
  heading: "'Trebuchet MS', 'Arial Black', sans-serif",
  body:    "'Segoe UI', 'Helvetica Neue', sans-serif",
  mono:    "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
} as const;
