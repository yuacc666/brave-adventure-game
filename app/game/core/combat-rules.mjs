export function eligibleAttacks(attacks, cooldowns, repeatId, repeatCount, majorLocked) {
  return attacks.filter((attack) => (cooldowns[attack.id] ?? 0) <= 0)
    .filter((attack) => attack.id !== repeatId || repeatCount < 2)
    .filter((attack) => !majorLocked || !attack.major);
}

export function nextAttackState(state, timer, dt, attack) {
  const remaining = timer - dt;
  if (remaining > 0) return { state, timer: remaining };
  if (state === "prepare") return { state: "active", timer: attack.active };
  if (state === "active") return { state: "recover", timer: attack.recover };
  if (state === "recover") return { state: "idle", timer: 0.4 };
  return { state, timer: 0 };
}

export function clearOwnedMechanisms(projectiles, hazards, owner) {
  return {
    projectiles: projectiles.filter((item) => item.owner !== owner),
    hazards: hazards.filter((item) => item.phase !== owner),
  };
}

export function mechanismBudget(hazards) {
  return {
    major: hazards.some((item) => item.major) ? 1 : 0,
    assist: hazards.some((item) => !item.major) ? 1 : 0,
  };
}

export function attackDealsDamage(state, alreadyHit, attackBoxOverlaps) {
  return state === "active" && !alreadyHit && attackBoxOverlaps;
}
