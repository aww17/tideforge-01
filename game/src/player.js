// The walker: first-person movement with a blocky AABB, gravity, jumping and collision against the
// voxel grid, plus the ray the crosshair casts so breaking and placing land where you aim.

import { AIR } from './blocks.js';

export const PLAYER_HALF = 0.32;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;
const GRAVITY = 26;
const JUMP_SPEED = 8.2;
const WALK_SPEED = 4.8;
const ACCEL = 14;
const STEP = 0.2;

export function createPlayer(spawn) {
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI * 0.15,
    pitch: -0.12,
    onGround: false,
  };
}

export function respawn(player, spawn) {
  player.x = spawn.x;
  player.y = spawn.y;
  player.z = spawn.z;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.yaw = Math.PI * 0.15;
  player.pitch = -0.12;
  player.onGround = false;
}

function boxHits(world, x, y, z) {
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

/** True where a block may be placed: no block there and no room taken by the walker. */
export function canOccupy(world, player, x, y, z) {
  if (world.get(x, y, z) !== AIR) return false;
  const overlapsX = x + 1 > player.x - PLAYER_HALF && x < player.x + PLAYER_HALF;
  const overlapsZ = z + 1 > player.z - PLAYER_HALF && z < player.z + PLAYER_HALF;
  const overlapsY = y + 1 > player.y && y < player.y + PLAYER_HEIGHT;
  return !(overlapsX && overlapsY && overlapsZ);
}

function moveAxis(world, player, axis, amount) {
  let remaining = amount;
  while (Math.abs(remaining) > 1e-6) {
    const step = Math.max(-STEP, Math.min(STEP, remaining));
    remaining -= step;
    player[axis] += step;
    if (!boxHits(world, player.x, player.y, player.z)) continue;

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
 * Advance the walker one frame. `move` is {forward, strafe} in -1..1, `jump` a held key.
 * Returns nothing; the caller reads player.x/y/z and player.onGround.
 */
export function stepPlayer(world, player, dt, move, jump) {
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  let wishX = -sin * move.forward + cos * move.strafe;
  let wishZ = -cos * move.forward - sin * move.strafe;
  const length = Math.hypot(wishX, wishZ);
  if (length > 1) {
    wishX /= length;
    wishZ /= length;
  }
  const targetX = wishX * WALK_SPEED;
  const targetZ = wishZ * WALK_SPEED;
  const blend = Math.min(1, ACCEL * dt);
  player.vx += (targetX - player.vx) * blend;
  player.vz += (targetZ - player.vz) * blend;

  player.vy -= GRAVITY * dt;
  if (jump && player.onGround) {
    player.vy = JUMP_SPEED;
    player.onGround = false;
  }

  player.onGround = false;
  moveAxis(world, player, 'y', player.vy * dt);
  moveAxis(world, player, 'x', player.vx * dt);
  moveAxis(world, player, 'z', player.vz * dt);

  if (player.y < -12) player.y = -12;
}

/** Walk forward `distance` along the yaw, ignoring collision: used to frame screenshot scenes. */
export function eyePosition(player) {
  return { x: player.x, y: player.y + EYE_HEIGHT, z: player.z };
}

export function lookDirection(player) {
  const cosPitch = Math.cos(player.pitch);
  return {
    x: -Math.sin(player.yaw) * cosPitch,
    y: Math.sin(player.pitch),
    z: -Math.cos(player.yaw) * cosPitch,
  };
}

/**
 * Voxel DDA: the first solid cell along a ray, with the face it was entered through.
 * Returns null when the ray reaches `maxDistance` through air.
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
  let maxX = direction.x === 0 ? Infinity : ((stepX > 0 ? x + 1 - origin.x : origin.x - x) / Math.abs(direction.x));
  let maxY = direction.y === 0 ? Infinity : ((stepY > 0 ? y + 1 - origin.y : origin.y - y) / Math.abs(direction.y));
  let maxZ = direction.z === 0 ? Infinity : ((stepZ > 0 ? z + 1 - origin.z : origin.z - z) / Math.abs(direction.z));

  if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: 1, nz: 0 };

  while (maxX < maxDistance || maxY < maxDistance || maxZ < maxDistance) {
    if (maxX < maxY && maxX < maxZ) {
      if (maxX > maxDistance) break;
      x += stepX;
      maxX += deltaX;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: -stepX, ny: 0, nz: 0 };
    } else if (maxY < maxZ) {
      if (maxY > maxDistance) break;
      y += stepY;
      maxY += deltaY;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: -stepY, nz: 0 };
    } else {
      if (maxZ > maxDistance) break;
      z += stepZ;
      maxZ += deltaZ;
      if (world.get(x, y, z) !== AIR) return { x, y, z, nx: 0, ny: 0, nz: -stepZ };
    }
  }
  return null;
}
