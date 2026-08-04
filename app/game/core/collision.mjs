export const BODY_EPSILON = 0.01;

export function overlaps(a, b) {
  return a.x < b.x + b.w - BODY_EPSILON && a.x + a.w > b.x + BODY_EPSILON &&
    a.y < b.y + b.h - BODY_EPSILON && a.y + a.h > b.y + BODY_EPSILON;
}

export function isBlocking(collider, context = {}) {
  if (collider.kind === "Trigger") return false;
  if (collider.kind === "BossGate") return collider.closed !== false;
  if (collider.kind === "OneWay") {
    return context.axis === "y" && context.dy >= 0 &&
      context.previousBottom <= collider.y + 1 && !context.dropThrough;
  }
  return collider.kind === "Solid" || collider.kind === "Boundary";
}

export function overlapsBlocking(body, colliders, context = {}) {
  return colliders.some((collider) => isBlocking(collider, context) && overlaps(body, collider));
}

function moveAxis(body, amount, axis, colliders, options, trace) {
  if (!amount) return false;
  const steps = Math.max(1, Math.ceil(Math.abs(amount) / (options.maxSubstep ?? 4)));
  const delta = amount / steps;
  let hit = false;
  for (let i = 0; i < steps; i += 1) {
    const previousBottom = body.y + body.h;
    body[axis] += delta;
    trace?.push({ x: body.x, y: body.y });
    const context = { axis, dy: axis === "y" ? delta : 0, previousBottom, dropThrough: options.dropThrough };
    for (const collider of colliders) {
      if (!isBlocking(collider, context) || !overlaps(body, collider)) continue;
      if (axis === "x") body.x = delta > 0 ? collider.x - body.w : collider.x + collider.w;
      else body.y = delta > 0 ? collider.y - body.h : collider.y + collider.h;
      hit = true;
    }
    if (hit) break;
  }
  return hit;
}

export function solveMotion(body, dx, dy, colliders, options = {}) {
  const result = { x: body.x, y: body.y, hitX: false, hitY: false, grounded: false, recovered: false, trace: [] };
  const moving = { x: body.x, y: body.y, w: body.w, h: body.h };
  result.hitX = moveAxis(moving, dx, "x", colliders, options, result.trace);
  result.hitY = moveAxis(moving, dy, "y", colliders, options, result.trace);
  result.grounded = result.hitY && dy >= 0;

  const stillInside = overlapsBlocking(moving, colliders, { axis: "x", dy: 0, previousBottom: moving.y + moving.h });
  if (stillInside && options.safePoint) {
    moving.x = options.safePoint.x;
    moving.y = options.safePoint.y;
    result.recovered = true;
  }
  result.x = moving.x;
  result.y = moving.y;
  return result;
}

export function softSeparate(a, b, colliders, strength = 0.5) {
  if (!overlaps(a, b)) return false;
  const overlapX = Math.min(a.x + a.w - b.x, b.x + b.w - a.x);
  if (overlapX <= 0) return false;
  const direction = a.x + a.w / 2 < b.x + b.w / 2 ? -1 : 1;
  const push = Math.min(4, overlapX * strength);
  const candidate = { ...a, x: a.x + direction * push };
  if (!overlapsBlocking(candidate, colliders, { axis: "x", dy: 0, previousBottom: candidate.y + candidate.h })) a.x = candidate.x;
  return true;
}

export function legalGroundPoint(x, width, height, colliders, fallbackY) {
  const surfaces = colliders
    .filter((item) => item.kind !== "Trigger" && item.kind !== "Boundary" && item.kind !== "BossGate" && x + width > item.x && x < item.x + item.w)
    .map((item) => item.y)
    .filter((y) => y >= 0)
    .sort((a, b) => a - b);
  return { x, y: (surfaces[0] ?? fallbackY) - height };
}

export function projectileTerrainHit(projectile, colliders) {
  const body = { x: projectile.x - projectile.radius, y: projectile.y - projectile.radius, w: projectile.radius * 2, h: projectile.radius * 2 };
  return colliders.some((collider) => collider.kind !== "Trigger" && collider.kind !== "OneWay" && (collider.kind !== "BossGate" || collider.closed !== false) && overlaps(body, collider));
}

export function sweepProjectile(projectile, dx, dy, colliders, includeOneWay = false) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4));
  const sx = dx / steps;
  const sy = dy / steps;
  for (let i = 0; i < steps; i += 1) {
    const previousBottom = projectile.y + projectile.radius;
    projectile.x += sx;
    projectile.y += sy;
    const body = { x: projectile.x - projectile.radius, y: projectile.y - projectile.radius, w: projectile.radius * 2, h: projectile.radius * 2 };
    const hit = colliders.some((collider) => {
      if (collider.kind === "Trigger" || (collider.kind === "BossGate" && collider.closed === false)) return false;
      if (collider.kind === "OneWay") return includeOneWay && sy >= 0 && previousBottom <= collider.y + 1 && overlaps(body, collider);
      return overlaps(body, collider);
    });
    if (hit) return true;
  }
  return false;
}

export function recoverToSafe(body, safePoint, colliders) {
  const candidate = { x: safePoint.x, y: safePoint.y, w: body.w, h: body.h };
  if (overlapsBlocking(candidate, colliders, { axis: "x", dy: 0, previousBottom: candidate.y + candidate.h })) {
    return { x: body.x, y: body.y, recovered: false };
  }
  return { x: candidate.x, y: candidate.y, recovered: true };
}
