// The walker: a first-person body that falls under gravity, walks and jumps inside the voxel grid,
// and casts a ray from the camera so that breaking and placing land on the block under the
// crosshair. The body is a simple axis-aligned box; collision moves it one axis at a time in small
// steps so it can never tunnel through a block.
//
// Two extras carry the twist: `playerFits` lets the build-up move check headroom before it stacks a
// block under the player's feet, and `pointDistance` measures to a buried block for the shard
// proximity hint. The hint is deliberately distance-only: the walker knows how far, never where.
//
// The tool ladder lives in ores.js, and this module reads it for the two things the body feels: the
// reach from the eye and the swing. A swing is a short state on the walker, advanced every frame and
// read by the renderer, so a mine is a motion rather than a number going down.

import { AIR, CLOUDWOOD } from './blocks.js';
import { reachFor, toolInfo, toolTierOf } from './ores.js';

export const PLAYER_HALF = 0.32;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;
// How far the crosshair reaches bare-handed. The picks' longer hafts buy more, so the tool changes
// how the player stands as well as how fast the block yields. The numbers come from ores.js.
export const REACH = 6.5;
export const PICK_REACH = 7.6;
export const DEEP_PICK_REACH = 8.8;

/** The crosshair's reach for an equipped tool tier (0 bare, 1 Sunstone, 2 Deepglass). */
export function toolReach(tool = 0) {
  return reachFor(tool);
}

/** How far one swing throws the tool, for the renderer's arc: the deeper pick swings wider. */
export function swingPower(tool = 0) {
  return toolTierOf(tool) >= 2 ? 1 : toolTierOf(tool) === 1 ? 0.8 : 0.62;
}

/** Begin a swing. The renderer reads `swing` (1 at the start, 0 at rest) and follows it down. */
export function startSwing(player, tool = 0) {
  player.swing = swingPower(tool);
  player.swingAge = 0;
  player.swings = (player.swings ?? 0) + 1;
  player.toolName = toolInfo(tool).name;
}

/** Advance the swing clock; a swing lasts about a fifth of a second, regardless of the block. */
export function advanceSwing(player, dt) {
  if (!player.swing) return;
  player.swingAge = (player.swingAge ?? 0) + dt;
  const phase = Math.min(1, player.swingAge / 0.22);
  player.swing = Math.max(0, (1 - phase)) * (player.swingPower ?? 1);
  if (phase >= 1) {
    player.swing = 0;
    player.swingAge = 0;
  }
}

const GRAVITY = 26;
const JUMP_SPEED = 8.2;
const WALK_SPEED = 4.8;
const SPRINT_SCALE = 1.45;
const ACCELERATION = 14;
const MOVE_STEP = 0.2;
// A jump still fires this long after the feet leave the ground, so a step off a ledge does not eat it.
const COYOTE = 0.09;

const SPAWN_PITCH = -0.12;

export function createPlayer(spawn) {
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw ?? Math.PI * 0.15,
    pitch: SPAWN_PITCH,
    onGround: false,
    coyote: 0,
    // The swing: 0 at rest, up to 1 just after a break starts. The renderer reads it; the rules do
    // not, which keeps the tool's feel out of its numbers.
    swing: 0,
    swingAge: 0,
    swingPower: 0.62,
    swings: 0,
    toolName: 'Bare Hands',
  };
}

export function respawn(player, spawn) {
  player.x = spawn.x;
  player.y = spawn.y;
  player.z = spawn.z;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.yaw = spawn.yaw ?? Math.PI * 0.15;
  player.pitch = SPAWN_PITCH;
  player.onGround = false;
  player.coyote = 0;
  player.swing = 0;
  player.swingAge = 0;
  player.toolName = 'Bare Hands';
}

/**
 * Wash a shielded walker up on the island instead of ending the run. The highest solid column wins
 * (tree trunks are skipped so the body does not land in a canopy), and `minY` keeps the body above
 * the waterline even if the sea has climbed over the last dry column. Returns the spot used.
 */
export function respawnOnIslandTop(world, player, minY = 0) {
  let best = null;
  for (let x = 0; x < world.size; x += 1) {
    for (let z = 0; z < world.size; z += 1) {
      const top = world.topAt(x, z);
      if (top < 0) continue;
      if (world.get(x, top, z) === CLOUDWOOD) continue;
      if (!best || top > best.top) best = { x, z, top };
    }
  }
  if (!best) {
    respawn(player, world.spawn);
    return { x: world.spawn.x, y: world.spawn.y, z: world.spawn.z };
  }
  const spot = {
    x: best.x + 0.5,
    y: Math.max(best.top + 1.02, minY),
    z: best.z + 0.5,
    yaw: player.yaw,
  };
  respawn(player, spot);
  return { x: spot.x, y: spot.y, z: spot.z };
}

/** Whether the player's box, placed at (x, y, z), overlaps any solid cell. */
function boxOverlaps(world, x, y, z) {
  const minX = Math.floor(x - PLAYER_HALF);
  const maxX = Math.floor(x + PLAYER_HALF);
  const minY = Math.floor(y + 0.001);
  const maxY = Math.floor(y + PLAYER_HEIGHT - 0.001);
  const minZ = Math.floor(z - PLAYER_HALF);
  const maxZ = Math.floor(z + PLAYER_HALF);
  for (let by = minY; by <= maxY; by += 1) {
    for (let bz = minZ; bz <= maxZ; bz += 1) {
      for (let bx = minX; bx <= maxX; bx += 1) {
        if (world.get(bx, by, bz) !== AIR) return true;
      }
    }
  }
  return false;
}

/** True when the player's box would fit at (x, y, z) with nothing in the way. */
export function playerFits(world, x, y, z) {
  return !boxOverlaps(world, x, y, z);
}

/** True when a block may be placed at (x, y, z): the cell is empty and the player is not in it. */
export function canOccupy(world, player, x, y, z) {
  if (world.get(x, y, z) !== AIR) return false;
  const hitsX = x + 1 > player.x - PLAYER_HALF && x < player.x + PLAYER_HALF;
  const hitsY = y + 1 > player.y && y < player.y + PLAYER_HEIGHT;
  const hitsZ = z + 1 > player.z - PLAYER_HALF && z < player.z + PLAYER_HALF;
  return !(hitsX && hitsY && hitsZ);
}

/**
 * Move along one axis and stop at the first solid cell. The caller is responsible for the order of
 * axes, which makes vertical landing unstick the walker before it slides along walls.
 */
function slideAxis(world, player, axis, amount) {
  let left = amount;
  while (Math.abs(left) > 1e-6) {
    const step = Math.max(-MOVE_STEP, Math.min(MOVE_STEP, left));
    left -= step;
    player[axis] += step;
    if (!boxOverlaps(world, player.x, player.y, player.z)) continue;

    if (axis === 'x') {
      const edge = step > 0
        ? Math.floor(player.x + PLAYER_HALF) - PLAYER_HALF - 1e-4
        : Math.floor(player.x - PLAYER_HALF) + 1 + PLAYER_HALF + 1e-4;
      player.x = edge;
      player.vx = 0;
    } else if (axis === 'z') {
      const edge = step > 0
        ? Math.floor(player.z + PLAYER_HALF) - PLAYER_HALF - 1e-4
        : Math.floor(player.z - PLAYER_HALF) + 1 + PLAYER_HALF + 1e-4;
      player.z = edge;
      player.vz = 0;
    } else if (step > 0) {
      player.y = Math.floor(player.y + PLAYER_HEIGHT) - PLAYER_HEIGHT - 1e-4;
      player.vy = 0;
    } else {
      player.y = Math.floor(player.y) + 1 + 1e-4;
      player.vy = 0;
      player.onGround = true;
    }
    return;
  }
}

/**
 * One frame of walking. `move` is {forward, strafe} each in -1..1, `jump` whether the key is held.
 * The player object is updated in place.
 */
export function stepPlayer(world, player, dt, move, jump, sprint = false) {
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  let wishX = -sin * move.forward + cos * move.strafe;
  let wishZ = -cos * move.forward - sin * move.strafe;
  const length = Math.hypot(wishX, wishZ);
  if (length > 1) {
    wishX /= length;
    wishZ /= length;
  }

  const speed = WALK_SPEED * (sprint ? SPRINT_SCALE : 1);
  const blend = Math.min(1, ACCELERATION * dt);
  player.vx += (wishX * speed - player.vx) * blend;
  player.vz += (wishZ * speed - player.vz) * blend;

  player.vy -= GRAVITY * dt;
  player.coyote = player.onGround ? COYOTE : Math.max(0, (player.coyote ?? 0) - dt);
  if (jump && (player.onGround || player.coyote > 0)) {
    player.vy = JUMP_SPEED;
    player.onGround = false;
    player.coyote = 0;
  }

  player.onGround = false;
  slideAxis(world, player, 'y', player.vy * dt);
  slideAxis(world, player, 'x', player.vx * dt);
  slideAxis(world, player, 'z', player.vz * dt);

  // A final floor keeps a falling walker from drifting forever below the sea.
  if (player.y < -12) player.y = -12;
  player.vy = Math.max(-60, Math.min(60, player.vy));
}

/** The camera's position: the walker's eyes. */
export function eyePosition(player) {
  return { x: player.x, y: player.y + EYE_HEIGHT, z: player.z };
}

/**
 * Straight-line distance from the middle of the walker's body to a point in the voxel grid. Used by
 * the shard proximity hint, which reports the number and nothing about the bearing.
 */
export function pointDistance(player, point) {
  const dx = point.x - player.x;
  const dy = point.y - (player.y + PLAYER_HEIGHT * 0.5);
  const dz = point.z - player.z;
  return Math.hypot(dx, dy, dz);
}

/**
 * The distance to the nearest living Sunshard, or Infinity when none are left. This is the only thing
 * the hint pulse is allowed to learn from the shard list: a scalar, with the bearing thrown away.
 */
export function nearestShardDistance(player, shards) {
  let nearest = Infinity;
  for (const shard of shards) {
    if (!shard.alive) continue;
    const distance = pointDistance(player, {
      x: shard.x + 0.5,
      y: shard.y + 0.5,
      z: shard.z + 0.5,
    });
    if (distance < nearest) nearest = distance;
  }
  return nearest;
}

/** The unit vector the walker is looking along. */
export function lookDirection(player) {
  const cosPitch = Math.cos(player.pitch);
  return {
    x: -Math.sin(player.yaw) * cosPitch,
    y: Math.sin(player.pitch),
    z: -Math.cos(player.yaw) * cosPitch,
  };
}

/**
 * Voxel DDA: march the ray from `origin` along `direction` and return the first solid cell, with the
 * normal of the face the ray entered through. Null when the ray crosses `maxDistance` in air.
 */
export function pickVoxel(world, origin, direction, maxDistance = 6.5) {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);

  const stepX = direction.x > 0 ? 1 : -1;
  const stepY = direction.y > 0 ? 1 : -1;
  const stepZ = direction.z > 0 ? 1 : -1;
  const deltaX = direction.x === 0 ? Infinity : Math.abs(1 / direction.x);
  const deltaY = direction.y === 0 ? Infinity : Math.abs(1 / direction.y);
  const deltaZ = direction.z === 0 ? Infinity : Math.abs(1 / direction.z);
  let nextX = direction.x === 0
    ? Infinity
    : (stepX > 0 ? x + 1 - origin.x : origin.x - x) / Math.abs(direction.x);
  let nextY = direction.y === 0
    ? Infinity
    : (stepY > 0 ? y + 1 - origin.y : origin.y - y) / Math.abs(direction.y);
  let nextZ = direction.z === 0
    ? Infinity
    : (stepZ > 0 ? z + 1 - origin.z : origin.z - z) / Math.abs(direction.z);

  if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: 1, nz: 0 };

  while (nextX < maxDistance || nextY < maxDistance || nextZ < maxDistance) {
    if (nextX < nextY && nextX < nextZ) {
      if (nextX > maxDistance) break;
      x += stepX;
      nextX += deltaX;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: -stepX, ny: 0, nz: 0 };
    } else if (nextY < nextZ) {
      if (nextY > maxDistance) break;
      y += stepY;
      nextY += deltaY;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: -stepY, nz: 0 };
    } else {
      if (nextZ > maxDistance) break;
      z += stepZ;
      nextZ += deltaZ;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: 0, nz: -stepZ };
    }
  }
  return null;
}
