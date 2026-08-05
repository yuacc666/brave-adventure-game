export const HERO_ATLAS = {
  columns: 4,
  rows: 3,
  frames: {
    idle:0, runA:1, runB:2, jump:3,
    lightPrepare:4, lightHit:5, heavyPrepare:6, heavyHit:7,
    thrust:8, spin:9, pickup:10, dodge:11,
  },
  drawWidth: 154,
  drawHeight: 138,
} as const;

export const ENEMY_ATLAS = {
  columns:3,
  rows:4,
  frames:{
    slime:[0,1], wolf:[2,3], beetle:[6,7], elite:[8,9], boss:[10,11],
  },
  size:{
    slime:[108,96], wolf:[150,112], beetle:[145,120], elite:[176,190], boss:[326,350],
  },
} as const;

export const SPORE_ATLAS = { columns:2, rows:2, frames:{idle:0,prepare:1,active:2,hurt:3}, size:[132,144] } as const;
