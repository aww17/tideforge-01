// The four deterministic stills behind ?shot=title|play|shard|beacon&seed=7. Each scene starts from
// the real seeded island, applies real state (layers genuinely melted, blocks genuinely placed) and
// only then places the camera, so a screenshot is always a frame the game itself could produce.

import { CLOUDWOOD, CRAGSTONE, LEAFPUFF, LOAM, MEADOW, SUNSHARD, SUNSTONE } from './blocks.js';
import { MODE_TITLE } from './game.js';
import { EYE_HEIGHT } from './player.js';

/** Point the camera through the player's eyes. */
export function aimCamera(camera, player) {
  camera.rotation.order = 'YXZ';
  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

const put = (world, x, y, z, type) => world.set(x, y, z, type);

/** Melt the first `layers` layers for real, then clear the ghost cubes so the still is settled. */
function meltLayers(game, layers) {
  for (let y = 1; y <= layers; y += 1) game.tide.meltLayer(y);
  game.render.markDirty();
  game.render.clearEffects();
}

function pillar(world, x, z, from, to, type) {
  for (let y = from; y <= to; y += 1) put(world, x, y, z, type);
}

function yawTo(fromX, fromZ, toX, toZ) {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/** Walkable ground in a column: tree trunks and canopies do not count as floor. */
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
    // Title: a three-quarter view of the untouched island.
    game.showGame(MODE_TITLE);
    const camera = render.camera;
    camera.rotation.order = 'YXZ';
    camera.position.set(40, 15, 46);
    camera.lookAt(world.size * 0.5 - 1, 7, world.size * 0.5 - 3);
    return;
  }

  if (name === 'play') {
    meltLayers(game, 5);
    const cx = 18;
    const cz = 12;
    const base = world.topAt(cx, cz);

    // A stepped worksite: a broad Sunstone footing, a slender shaft, a Meadow deck and a Leafpuff
    // crown, plus a half-built second pillar nearby.
    for (let y = base + 1; y <= base + 4; y += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) put(world, cx + ox, y, cz + oz, SUNSTONE);
      }
    }
    pillar(world, cx, cz, base + 5, base + 8, SUNSTONE);
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) put(world, cx + ox, base + 9, cz + oz, MEADOW);
    }
    put(world, cx, base + 10, cz, LEAFPUFF);

    const secondZ = cz + 4;
    const secondGround = groundAt(world, cx + 6, secondZ);
    pillar(world, cx + 6, secondZ, secondGround + 1, secondGround + 2, SUNSTONE);

    // Stand on a scaffold five blocks up and a good way back, so tower and sea share the frame.
    const px = cx - 8;
    const pz = cz + 15;
    const pad = groundAt(world, px, pz);
    pillar(world, px, pz, pad + 1, pad + 5, SUNSTONE);
    player.x = px + 0.5;
    player.z = pz + 0.5;
    player.y = pad + 6.02;
    player.yaw = yawTo(px + 0.5, pz + 0.5, cx + 1.5, cz + 0.5);
    player.pitch = 0.06;

    game.forceTide(5, 5 * 45 + 12);
    game.setShards(3);
    render.markDirty();
    aimCamera(render.camera, player);
    game.paint();
    return;
  }

  if (name === 'shard') {
    // A hand-dug pit four layers into the crown, with Sunshards still at the bottom and the tide's
    // sheet already seeping across the floor.
    const sx = 18;
    const sz = 11;
    const surface = groundAt(world, sx, sz);

    for (let ox = -2; ox <= 2; ox += 1) {
      for (let oz = -2; oz <= 2; oz += 1) {
        for (let y = surface - 1; y <= surface; y += 1) put(world, sx + ox, y, sz + oz, 0);
        put(world, sx + ox, surface - 2, sz + oz, LOAM);
      }
    }

    // Clear trunk or canopy over the pit, then set a few loose shards in the walls and floor.
    for (let ox = -2; ox <= 2; ox += 1) {
      for (let oz = -2; oz <= 2; oz += 1) {
        for (let y = surface + 1; y <= surface + 6; y += 1) {
          const type = world.get(sx + ox, y, sz + oz);
          if (type === CLOUDWOOD || type === LEAFPUFF) put(world, sx + ox, y, sz + oz, 0);
        }
      }
    }
    put(world, sx + 2, surface - 1, sz + 2, CRAGSTONE);
    put(world, sx, surface - 1, sz, SUNSHARD);
    put(world, sx - 2, surface - 1, sz - 1, SUNSHARD);
    put(world, sx + 1, surface - 1, sz - 2, CRAGSTONE);

    const glow = new THREE.PointLight(0xffb042, 0.35, 9, 2);
    glow.position.set(sx + 0.5, surface - 0.9, sz + 0.5);
    render.scene.add(glow);

    const px = sx + 4.2;
    const pz = sz + 4.2;
    standOn(world, player, px, pz);
    player.yaw = yawTo(px, pz, sx + 0.5, sz + 0.5);
    player.pitch = -0.58;

    const tideHeight = Math.max(0, surface - 1);
    // Eight seconds out: the amber ten-second pulse is lit, but the red five-second warning is not.
    game.forceTide(tideHeight, (tideHeight + 1) * 45 - 8);
    game.setShards(2);
    render.markDirty();
    aimCamera(render.camera, player);
    game.paint();
    return;
  }

  // Beacon: four layers gone, a Sunstone spire and a gold bridge out toward the crystal.
  meltLayers(game, 4);
  const cx = 18;
  const cz = 18;
  const base = groundAt(world, cx, cz);

  for (let ox = -1; ox <= 1; ox += 1) {
    for (let oz = -1; oz <= 1; oz += 1) {
      for (let y = base + 1; y <= base + 2; y += 1) put(world, cx + ox, y, cz + oz, SUNSTONE);
    }
  }
  pillar(world, cx, cz, base + 3, 26, SUNSTONE);

  for (let ox = 1; ox <= 12; ox += 1) {
    for (let oz = -1; oz <= 1; oz += 1) put(world, cx + ox, 26, cz + oz, SUNSTONE);
  }
  for (let oz = 1; oz <= 2; oz += 1) put(world, cx + 4, 27, cz + oz, MEADOW);

  player.x = cx + 12.5;
  player.z = cz + 0.5;
  player.y = 27.02;
  player.yaw = yawTo(player.x, player.z, cx + 0.5, cz + 0.5);
  player.pitch = -0.02;

  game.forceTide(4, 4 * 45 + 20);
  game.setShards(6);
  render.markDirty();
  aimCamera(render.camera, player);
  game.paint();
}
