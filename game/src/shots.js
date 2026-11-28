// The four deterministic screenshot scenes behind ?shot=title|play|shard|beacon&seed=7. Each builds
// on the real world and the real rules (tiers already melted, blocks really placed) and only then
// points the camera, so every still is a frame the game itself can produce.

import { CLOUDWOOD, CRAGSTONE, LEAFPUFF, LOAM, MEADOW, SUNSHARD, SUNSTONE } from './blocks.js';
import { MODE_TITLE } from './game.js';
import { EYE_HEIGHT } from './player.js';

export function aimCamera(camera, player) {
  camera.rotation.order = 'YXZ';
  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

function place(world, x, y, z, type) {
  world.set(x, y, z, type);
}

/** Melt the first `layers` layers for real, then clear the ghost cubes so the still is settled. */
function meltLayers(game, layers) {
  for (let y = 1; y <= layers; y += 1) game.tide.meltLayer(y);
  game.render.markDirty();
  game.render.clearEffects();
}

function column(world, x, z, from, to, type) {
  for (let y = from; y <= to; y += 1) place(world, x, y, z, type);
}

function yawTo(fromX, fromZ, toX, toZ) {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/** The walkable ground in a column: tree crowns and trunks do not count as floor. */
function groundAt(world, x, z) {
  let y = world.topAt(x, z);
  while (y > 0) {
    const type = world.get(x, y, z);
    if (type !== CLOUDWOOD && type !== LEAFPUFF) break;
    y -= 1;
  }
  return y;
}

function standOn(world, player, x, z) {
  player.x = x;
  player.z = z;
  player.y = groundAt(world, Math.floor(x), Math.floor(z)) + 1.02;
}

export function stageShot(name, game) {
  const { world, player, render } = game;
  game.reset(true);
  render.clearEffects();

  if (name !== 'play' && name !== 'shard' && name !== 'beacon') {
    game.showGame(MODE_TITLE);
    const camera = render.camera;
    camera.rotation.order = 'YXZ';
    camera.position.set(44, 17, 49);
    camera.lookAt(world.size * 0.5 - 9, 9, world.size * 0.5 + 2);
    return;
  }

  if (name === 'play') {
    meltLayers(game, 5);
    const cx = 18;
    const cz = 12;
    const base = world.topAt(cx, cz);
    // A stepped Sunstone tower with a Meadow deck and a Leafpuff crown: what a real five minutes of
    // building looks like, on top of whatever the tide has left.
    // Footing, a broad second course, a slender shaft, then a Meadow deck with a Leafpuff crown.
    for (let y = base + 1; y <= base + 4; y += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) place(world, cx + ox, y, cz + oz, SUNSTONE);
      }
    }
    column(world, cx, cz, base + 5, base + 8, SUNSTONE);
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) place(world, cx + ox, base + 9, cz + oz, MEADOW);
    }
    place(world, cx, base + 10, cz, LEAFPUFF);
    // A second, unfinished pillar so the island reads as a worksite.
    const p2 = cz + 4;
    column(world, cx + 6, p2, groundAt(world, cx + 6, p2) + 1, groundAt(world, cx + 6, p2) + 2, SUNSTONE);

    // Stand on a scaffold pillar a good way back, so the tower and the sea sit in one clear frame.
    const px = cx - 6;
    const pz = cz + 13;
    const pad = groundAt(world, px, pz);
    column(world, px, pz, pad + 1, pad + 3, SUNSTONE);
    player.x = px + 0.5;
    player.z = pz + 0.5;
    player.y = pad + 4.02;
    player.yaw = yawTo(px + 0.5, pz + 0.5, cx + 1.5, cz + 0.5);
    player.pitch = 0.15;
    game.forceTide(5, 5 * 45 + 12);
    game.setShards(3);
    render.markDirty();
    aimCamera(render.camera, player);
    game.paint();
    return;
  }

  if (name === 'shard') {
    // A hand-dug pit on the flat crown: four layers down, one Sunshard left at the bottom, the
    // tide's sheet already seeping across the floor.
    const sx = 18;
    const sz = 11;
    const surface = groundAt(world, sx, sz);
    for (let ox = -2; ox <= 2; ox += 1) {
      for (let oz = -2; oz <= 2; oz += 1) {
        for (let y = surface - 1; y <= surface; y += 1) place(world, sx + ox, y, sz + oz, 0);
        place(world, sx + ox, surface - 2, sz + oz, LOAM);
      }
    }
    // Clear any trunk or canopy above the pit, then cut a couple of steps: the hole reads hand-made.
    for (let ox = -2; ox <= 2; ox += 1) {
      for (let oz = -2; oz <= 2; oz += 1) {
        for (let y = surface + 1; y <= surface + 6; y += 1) {
          const type = world.get(sx + ox, y, sz + oz);
          if (type === CLOUDWOOD || type === LEAFPUFF) place(world, sx + ox, y, sz + oz, 0);
        }
      }
    }
    place(world, sx + 2, surface - 1, sz + 2, CRAGSTONE);
    place(world, sx, surface - 1, sz, SUNSHARD);
    place(world, sx - 2, surface - 1, sz - 1, SUNSHARD);
    place(world, sx + 1, surface - 1, sz - 2, CRAGSTONE);

    const glow = new THREE.PointLight(0xffb042, 0.35, 9, 2);
    glow.position.set(sx + 0.5, surface - 0.9, sz + 0.5);
    render.scene.add(glow);

    const px = sx + 3.5;
    const pz = sz + 3.5;
    standOn(world, player, px, pz);
    player.yaw = yawTo(px, pz, sx + 0.4, sz + 0.4);
    player.pitch = -0.5;
    const tideHeight = Math.max(0, surface - 1);
    game.forceTide(tideHeight, (tideHeight + 1) * 45 - 4.2);
    game.setShards(2);
    render.markDirty();
    aimCamera(render.camera, player);
    game.paint();
    return;
  }

  // beacon: four layers gone, a Sunstone spire and a bridge across to the crystal.
  meltLayers(game, 4);
  const cx = 18;
  const cz = 18;
  const base = groundAt(world, cx, cz);
  for (let ox = -1; ox <= 1; ox += 1) {
    for (let oz = -1; oz <= 1; oz += 1) {
      for (let y = base + 1; y <= base + 2; y += 1) place(world, cx + ox, y, cz + oz, SUNSTONE);
    }
  }
  column(world, cx, cz, base + 3, 26, SUNSTONE);
  // A landing at the top of the spire, and a short gold bridge out toward the crystal.
  for (let ox = 1; ox <= 8; ox += 1) {
    for (let oz = -1; oz <= 1; oz += 1) place(world, cx + ox, 26, cz + oz, SUNSTONE);
  }
  for (let oz = 1; oz <= 2; oz += 1) place(world, cx + 4, 27, cz + oz, MEADOW);
  player.x = cx + 8.5;
  player.z = cz + 0.5;
  player.y = 27.02;
  player.yaw = yawTo(player.x, player.z, cx + 0.5, cz + 0.5);
  player.pitch = 0.2;
  game.forceTide(4, 4 * 45 + 20);
  game.setShards(6);
  render.markDirty();
  aimCamera(render.camera, player);
  game.paint();
}
