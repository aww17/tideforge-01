// The four deterministic stills behind ?shot=title|dig|tide|win&seed=7. Each scene starts from the
// real seeded island, applies real state (layers genuinely drowned, blocks genuinely placed, the
// Beacon genuinely lit) and only then places the camera, so a screenshot is always a frame the game
// itself could produce.
//
//   1-tide   the cover: stage 2's darker sea, a Sunstone tower with a Stepstone footing and a Beacon
//            Platform, the Deepglass Pick in hand
//   2-title  the title screen over the untouched island, its new features named on the card
//   3-dig    the mining loop: a quarry with all three ores and glinting Sunshards, the deep pick in
//            hand, the minimap and tracker on the HUD
//   4-win    the Beacon touched over a Beacon Platform, its surge resolved, the clear card showing
//            shards, tide, tower, structures, the tool and the score
//
// The names here are the query values; shots.json maps them to the four files in screenshots/.

import {
  ANCHOR,
  CLOUDWOOD,
  COLDFIRE,
  CRAGSTONE,
  DEEPGLASS,
  EMBERSTONE,
  LOAM,
  MEADOW,
  PLATFORM,
  STEPSTONE,
  SUNSHARD,
  SUNSTONE,
  stagePlan,
} from './blocks.js';
import { MODE_TITLE } from './game.js';
import { EYE_HEIGHT } from './player.js';

const IDLE = {
  look: { x: 0, y: 0 },
  move: { forward: 0, strafe: 0 },
  jump: false,
  break: false,
  place: false,
  raise: false,
  slot: -1,
  craft: null,
  charm: false,
};

/** Point the camera through the player's eyes. */
export function aimCamera(camera, player) {
  camera.rotation.order = 'YXZ';
  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

const put = (world, x, y, z, type) => world.set(x, y, z, type);

/** Place a live Sunshard for a still, so the amber glints radiate from it like a real dig. */
function shotShard(world, x, y, z) {
  put(world, x, y, z, SUNSHARD);
  const known = world.shards.find((entry) => entry.x === x && entry.y === y && entry.z === z);
  if (known) known.alive = true;
  else world.shards.push({ x, y, z, alive: true });
}

/** Melt the first `layers` layers for real, then clear the ghost cubes so the still is settled. */
function meltLayers(game, layers) {
  for (let y = 1; y <= layers; y += 1) game.tide.meltLayer(y);
  game.render.markDirty();
  game.render.clearEffects();
}

function pillar(world, x, z, from, to, type) {
  for (let y = from; y <= to; y += 1) put(world, x, y, z, type);
}

function slab(world, cx, cz, y, radius, type) {
  for (let ox = -radius; ox <= radius; ox += 1) {
    for (let oz = -radius; oz <= radius; oz += 1) put(world, cx + ox, y, cz + oz, type);
  }
}

function yawTo(fromX, fromZ, toX, toZ) {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/** Walkable ground in a column: tree trunks and canopies do not count as floor. */
function groundAt(world, x, z) {
  let y = world.topAt(x, z);
  while (y > 0) {
    if (world.get(x, y, z) !== CLOUDWOOD) break;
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

  if (name === 'title') {
    // Title: a three-quarter view of the untouched island, with the Beacon waiting overhead. The
    // island sits right of centre so the card's text has its own half of the frame.
    game.run.mode = MODE_TITLE;
    game.showGame(MODE_TITLE);
    game.forceTide(0, 6);
    const camera = render.camera;
    camera.rotation.order = 'YXZ';
    camera.position.set(38, 16, 48);
    camera.lookAt(world.size * 0.5 + 9, 6.5, world.size * 0.5 - 1);
    game.paint();
    return;
  }

  if (name === 'dig') {
    // The opening: stage 1's spawn pit dug out into a quarry, shards glowing in its floor, seven
    // seconds on the clock. This is the mine half of the loop, with the tower it pays for at the lip
    // and the ten-second proximity pulse reading out one of the shards in the hole.
    const pit = world.pit;
    const sx = pit.x;
    const sz = pit.z;
    const surface = groundAt(world, sx, sz);
    const floor = surface - 4;

    // Clear the grove around the quarry so the shot is the hole, not a canopy in front of it.
    for (let ox = -16; ox <= 16; ox += 1) {
      for (let oz = -16; oz <= 16; oz += 1) {
        for (let y = surface - 4; y <= surface + 18; y += 1) {
          const type = world.get(sx + ox, y, sz + oz);
          if (type === CLOUDWOOD || type === MEADOW) put(world, sx + ox, y, sz + oz, 0);
        }
      }
    }

    for (let ox = -3; ox <= 3; ox += 1) {
      for (let oz = -3; oz <= 3; oz += 1) {
        const corner = Math.abs(ox) === 3 && Math.abs(oz) === 3;
        if (corner) continue;
        for (let y = floor + 1; y <= surface + 5; y += 1) put(world, sx + ox, y, sz + oz, 0);
        put(world, sx + ox, floor, sz + oz, CRAGSTONE);
      }
    }
    // A step of loam left standing in one corner, so the quarry reads as dug, not cut.
    for (let ox = 1; ox <= 3; ox += 1) {
      for (let oz = 1; oz <= 3; oz += 1) put(world, sx + ox, floor + 1, sz + oz, LOAM);
    }
    // Four live shards, so the amber glints actually radiate from the rock beside them.
    shotShard(world, sx - 2, floor, sz - 2);
    shotShard(world, sx, floor, sz - 3);
    shotShard(world, sx - 3, floor + 1, sz + 1);
    shotShard(world, sx + 2, floor, sz - 1);

    // The ore bands the pick is for: Emberstone in the quarry walls, Deepglass in the deep corner.
    for (let ox = -3; ox <= 3; ox += 1) {
      put(world, sx + ox, floor + 1, sz - 4, ox % 2 === 0 ? EMBERSTONE : CRAGSTONE);
      put(world, sx + ox, floor + 2, sz - 4, ox === 0 ? DEEPGLASS : EMBERSTONE);
    }
    put(world, sx - 4, floor, sz + 1, DEEPGLASS);
    put(world, sx - 4, floor + 1, sz + 1, EMBERSTONE);
    put(world, sx + 4, floor, sz - 2, DEEPGLASS);
    // The violet core: the ore the Deepglass Pick is for, on the quarry's lowest step.
    put(world, sx + 3, floor, sz + 3, COLDFIRE);
    put(world, sx - 2, floor, sz + 3, COLDFIRE);

    // The start of the tower the shards paid for: cheap Stepstone first, Sunstone cap above.
    pillar(world, sx - 6, sz - 6, surface + 1, surface + 5, STEPSTONE);
    pillar(world, sx - 6, sz - 6, surface + 6, surface + 8, SUNSTONE);
    slab(world, sx - 6, sz - 6, surface + 9, 1, MEADOW);
    put(world, sx - 6, surface + 10, sz - 6, MEADOW);
    put(world, sx - 7, surface + 9, sz - 6, SUNSTONE);

    // A Stepstone footing and a Beacon Platform on the lip: the cheap builder and the Beacon pad,
    // readable even from across the quarry.
    for (let ox = 0; ox <= 3; ox += 1) put(world, sx - 8 + ox, surface + 1, sz - 8, STEPSTONE);
    for (let oz = 0; oz <= 3; oz += 1) put(world, sx - 8, surface + 1, sz - 8 + oz, STEPSTONE);
    put(world, sx - 6, surface + 2, sz - 6, PLATFORM);
    put(world, sx - 5, surface + 2, sz - 6, PLATFORM);

    // Torchlight in the pit, so the shards read as treasure underground.
    const glow = new THREE.PointLight(0xffb347, 1.2, 14, 2);
    glow.position.set(sx + 0.5, floor + 1.6, sz + 0.5);
    render.scene.add(glow);

    // Stand on the Sunstone the quarry paid for, above every canopy, looking down into the hole.
    const deckX = sx + 5;
    const deckZ = sz + 5;
    pillar(world, deckX, deckZ, surface + 1, surface + 5, STEPSTONE);
    pillar(world, deckX, deckZ, surface + 6, surface + 7, SUNSTONE);
    const px = deckX + 0.5;
    const pz = deckZ + 0.5;
    player.x = px;
    player.z = pz;
    player.y = surface + 8.04;
    player.yaw = yawTo(px, pz, sx + 0.5, sz + 0.5);
    player.pitch = -0.66;

    const tideHeight = Math.max(0, surface - 6);
    const plan = stagePlan(1);
    // Seven seconds out: the amber ten-second pulse is lit, the red five-second warning is not.
    game.forceTide(tideHeight, (tideHeight + 1) * plan.interval - 7);
    game.setShards(1);
    // The pick is forged and visibly in hand, and the inventory carries ore + Stepstone so the forge
    // panel's "cost (your count)" rows show real numbers rather than zeros.
    game.run.platforms = 2;
    game.run.stepsBuilt = 5;
    game.setToolTier(2);
    game.inventory[EMBERSTONE] = 5;
    game.inventory[DEEPGLASS] = 2;
    game.inventory[COLDFIRE] = 1;
    game.inventory[STEPSTONE] = 14;
    game.hint();
    // A stored Shield, so the still proves the HUD icon and the faint ring exist in play.
    game.run.shields = 1;
    game.render.setShield(player.x, player.y, player.z, true);
    // The first tutorial prompt, as stage 1 opens it: the still shows what a new player is told.
    game.toast('Sunshards in the rock — dig before the tide', 'good');
    render.markDirty();
    aimCamera(render.camera, player);
    game.paint();
    return;
  }

  if (name === 'win') {
    // Stage clear: touch the Beacon with a full set on a Sunstone bridge, and the game hands over to
    // the next stage on its own. The card carries the stage, the next stage's numbers and the score.
    meltLayers(game, 5);
    const cx = 18;
    const cz = 18;
    const base = groundAt(world, cx, cz);
    slab(world, cx, cz, base + 1, 1, SUNSTONE);
    slab(world, cx, cz, base + 2, 1, SUNSTONE);
    pillar(world, cx, cz, base + 3, 27, SUNSTONE);
    for (let ox = 1; ox <= 9; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) put(world, cx + ox, 27, cz + oz, SUNSTONE);
    }
    for (let oz = 1; oz <= 2; oz += 1) put(world, cx + 5, 28, cz + oz, MEADOW);

    player.x = cx + 2.2;
    player.z = cz + 0.5;
    player.y = 28.02;
    player.yaw = yawTo(player.x, player.z, cx + 0.3, cz + 0.5);
    player.pitch = 0.02;

    // Sunstone under the crystal: the shield the surge reads, and what makes a perfect stage still.
    // Three of the nine pads are Beacon Platforms, which count triple: the new block is the reason
    // this Beacon holds with room to spare.
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) put(world, cx + ox, 27, cz + oz, SUNSTONE);
    }
    put(world, cx, 27, cz, PLATFORM);
    put(world, cx + 1, 27, cz, PLATFORM);
    put(world, cx, 27, cz + 1, PLATFORM);
    game.run.platforms = 3;
    game.run.stepsBuilt = 6;

    const firstStage = stagePlan(1);
    game.forceTide(5, 5 * firstStage.interval + 6);
    game.setShards(firstStage.shardGoal);
    game.setCharms(1);
    game.setToolTier(2);
    // The still is a perfect stage: no shard lost on the way to this Beacon.
    game.run.drowned = 0;
    render.markDirty();
    // One real frame at the crystal lights the Beacon and starts the surge; resolving it is the
    // stage clear the card shows (the same path the game takes when the twenty seconds run out).
    game.update(0, IDLE);
    game.resolveSurge();
    game.paint();

    // Then stand back along the bridge for the still: the lit Beacon sits in the left of the frame,
    // clear of the end card, with the bridge and the sea below it.
    const camera = render.camera;
    camera.rotation.order = 'YXZ';
    camera.position.set(cx + 14, 31.4, cz + 2.5);
    camera.lookAt(cx + 2, 25.5, cz + 10.5);
    game.paint();
    return;
  }

  // The cover: stage 2, a new island and a 35-second beat. The sea has climbed five layers, so the
  // whole lower half of the island is painted deep water and its rim is gone. A Sunstone tower and a
  // half-built bridge stand above it: the whole argument of the game in one frame.
  game.setStage(2);
  meltLayers(game, 5);
  // The melt hooks fire real drowned-shard toasts; a cover still should not keep a stale one on top
  // of a shard count it no longer agrees with.
  game.hud.clearToast();
  const tx = 22;
  const tz = 14;
  const base = groundAt(world, tx, tz) + 1;

  slab(world, tx, tz, base, 1, SUNSTONE);
  pillar(world, tx, tz, base + 1, base + 3, STEPSTONE);
  pillar(world, tx, tz, base + 4, base + 6, SUNSTONE);
  // An exposed ore seam on the drowned rim: the two new tiers read even in the cover still.
  put(world, tx - 3, base + 1, tz - 1, EMBERSTONE);
  put(world, tx - 3, base + 2, tz - 1, EMBERSTONE);
  put(world, tx - 2, base + 1, tz - 1, DEEPGLASS);
  put(world, tx + 2, base + 4, tz + 2, EMBERSTONE);
  slab(world, tx, tz, base + 7, 1, MEADOW);
  put(world, tx, base + 7, tz, CLOUDWOOD);
  put(world, tx, base + 8, tz, MEADOW);
  put(world, tx + 1, base + 8, tz, MEADOW);
  put(world, tx - 1, base + 8, tz, MEADOW);

  // A half-built bridge heading for the Beacon, its last blocks still Meadow and Loam.
  for (let ox = 2; ox <= 7; ox += 1) put(world, tx + ox, base + 7, tz, ox <= 4 ? SUNSTONE : MEADOW);
  put(world, tx + 7, base + 8, tz, LOAM);
  put(world, tx + 6, base + 7, tz + 1, SUNSTONE);

  // A second, thinner Sunstone shaft out on the drowned rim: what holds when the rock does not.
  const sx2 = 11;
  const sz2 = 25;
  pillar(world, sx2, sz2, 1, 9, SUNSTONE);
  put(world, sx2, 10, sz2, MEADOW);
  // And an Anchor at the tower's footing: the round's new block, armed at the waterline.
  put(world, tx, base, tz, ANCHOR);
  put(world, tx + 1, base, tz, ANCHOR);
  // The builder's structures on the drowned flank: a Stepstone footing the next rise will pass
  // over, and a Beacon Platform pad beside the tower.
  for (let ox = -1; ox <= 1; ox += 1) put(world, tx + ox, base, tz + 1, STEPSTONE);
  for (let oz = 2; oz <= 4; oz += 1) put(world, tx - 1, base, tz + oz, STEPSTONE);
  put(world, tx - 1, base + 1, tz + 2, PLATFORM);
  put(world, tx - 1, base + 1, tz + 3, PLATFORM);

  player.x = tx + 3.5;
  player.z = tz + 0.5;
  player.y = base + 8.06;
  player.yaw = yawTo(player.x, player.z, tx - 2, tz - 6);
  player.pitch = 0.0;

  const secondStage = stagePlan(2);
  // Four seconds out on stage 2's 35-second beat: the urgent red clock is lit for the cover.
  game.forceTide(5, 5 * secondStage.interval + 31);
  game.run.platforms = 2;
  game.run.stepsBuilt = 4;
  game.setShards(4);
  game.setCharms(1);
  game.setToolTier(2);
  game.inventory[EMBERSTONE] = 3;
  game.inventory[DEEPGLASS] = 2;
  game.inventory[COLDFIRE] = 1;
  game.run.shields = 1;
  render.setShield(player.x, player.y, player.z, true);
  game.hint();
  render.markDirty();

  // A three-quarter view close enough that the waterline reads as a hard colour line across the
  // rock, and high enough that the drowned rim and the open sea are in the same frame.
  // Low and close to the water, so the drowned flank of the island reads as the sea's high-water
  // mark rather than as a shadow.
  const camera = render.camera;
  camera.rotation.order = 'YXZ';
  camera.position.set(33.5, 9.6, 39);
  camera.lookAt(17, 10.5, 17);
  game.paint();
}
