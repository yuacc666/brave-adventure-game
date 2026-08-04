export const SAVE_KEY_V2 = "hero-adventure-save-v2";
export const LEGACY_SAVE_KEY = "hero-adventure-save-v1";

function cleanPlayer(player = {}) {
  const rest = { ...player };
  delete rest.moduleIndex;
  return {
    level: Number(rest.level) || 1,
    xp: Number(rest.xp) || 0,
    maxHp: Number(rest.maxHp) || 120,
    maxMp: Number(rest.maxMp) || 80,
    attack: Number(rest.attack) || 18,
    defense: Number(rest.defense) || 8,
    crit: Number(rest.crit) || 5,
    gearScore: Number(rest.gearScore) || 0,
    inventory: Array.isArray(rest.inventory) ? rest.inventory : [],
  };
}

export function migrateSave(input) {
  if (!input || typeof input !== "object") return null;
  return {
    version: 2,
    timestamp: Number(input.timestamp) || Date.now(),
    mode: input.mode === "coop" ? "coop" : "single",
    difficulty: ["easy", "normal", "hard"].includes(input.difficulty) ? input.difficulty : "normal",
    cleared: Boolean(input.cleared),
    checkpoint: Math.max(120, Number(input.checkpoint) || 120),
    player1: cleanPlayer(input.player1),
    player2: input.player2 ? cleanPlayer(input.player2) : undefined,
  };
}
