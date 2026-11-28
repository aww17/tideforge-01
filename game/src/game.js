// A run of Tideforge, start to finish. This module owns the walker, the tide, the inventory and the
// numbers the HUD reads, and it is the only place that decides when a run is won or lost. The
// screenshot scenes drive this same object, so a still is always a state the game can actually be in.

import { AIR, BLOCK_TYPES, PLACEABLE, SUNSHARD, hardenedType } from './blocks.js';
import {
  canOccupy,
  createPlayer,
  eyePosition,
  lookDirection,
  pickVoxel,
  respawn,
  stepPlayer,
} from './player.js';
import { TIDE_INTERVAL, createTide } from './tide.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

/** What a fresh run starts with, keyed by block id. Sunstone is earned, never given. */
const STARTING_BLOCKS = {
  1: 30,
  2: 24,
  3: 20,
  5: 14,
  6: 10,
  7: 0,
};

const SHARDS_TO_WIN = 6;

export function createGame({ world, render, audio, hud }) {
  const player = createPlayer(world.spawn);
  const tide = createTide(world, render, audio);
  const inventory = { ...STARTING_BLOCKS };
  let slot = 0;
  let target = null;

  const run = {
    mode: MODE_TITLE,
    shards: 0,
    elapsed: 0,
    height: world.spawn.y,
    heightReached: 0,
    tideHeight: 0,
    untilRise: TIDE_INTERVAL,
    warning: false,
    notice: false,
    timeLeft: 0,
    score: 0,
    endReason: '',
  };

  /** How long the island can survive in total: one tide per layer up to its peak. */
  const islandLifetime = () => (world.peak + 1) * TIDE_INTERVAL;

  function refreshNumbers() {
    run.tideHeight = tide.state.height;
    run.untilRise = tide.state.untilRise ?? TIDE_INTERVAL;
    run.warning = tide.state.warning;
    run.notice = tide.state.notice;
    run.height = player.y;
    run.heightReached = Math.max(run.heightReached, player.y);
    run.timeLeft = Math.max(0, islandLifetime() - run.elapsed);
    run.score = Math.floor(run.shards + run.timeLeft);
  }

  function reset(toPlay) {
    world.reset();
    respawn(player, world.spawn);
    tide.reset();
    render.clearEffects();
    render.markDirty();
    for (const key of Object.keys(inventory)) inventory[key] = 0;
    Object.assign(inventory, STARTING_BLOCKS);
    run.mode = toPlay ? MODE_PLAY : MODE_TITLE;
    run.shards = 0;
    run.elapsed = 0;
    run.heightReached = world.spawn.y;
    run.endReason = '';
    run.score = 0;
    slot = 0;
    target = null;
    refreshNumbers();
    hud.showGame(run.mode);
  }

  function start() {
    reset(true);
    audio.unlock();
  }

  function finish(mode, reason) {
    if (run.mode !== MODE_PLAY) return;
    run.mode = mode;
    run.endReason = reason;
    refreshNumbers();
    hud.showGame(mode);
    hud.showEnd(run);
    if (mode === MODE_WON) audio.winFanfare();
    else audio.loseDescent();
  }

  function breakBlock(hit) {
    const type = world.get(hit.x, hit.y, hit.z);
    if (type === AIR) return;

    world.set(hit.x, hit.y, hit.z, AIR);
    render.markDirty();
    const def = BLOCK_TYPES[type];
    render.spawnDebris(hit.x, hit.y, hit.z, def.side, 7, 3.4, 0.55);
    audio.breakPop();

    if (type === SUNSHARD) {
      run.shards = Math.min(SHARDS_TO_WIN, run.shards + 1);
      audio.shardChime();
    } else if (inventory[type] !== undefined) {
      inventory[type] = Math.min(999, inventory[type] + 1);
    }
  }

  function placeBlock(hit) {
    const type = PLACEABLE[slot];
    if (!type || (inventory[type] ?? 0) <= 0) return;

    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (y < 0 || y >= 48) return;
    if (!canOccupy(world, player, x, y, z)) return;

    const placed = hardenedType(type, y, tide.state.height);
    world.set(x, y, z, placed);
    inventory[type] -= 1;
    render.markDirty();
    render.spawnDebris(x, y - 0.35, z, BLOCK_TYPES[placed].side, 3, 1.2, 0.35);
    audio.placeThunk();
  }

  /** One frame of play; `controls` is whatever the input collected since the previous frame. */
  function update(dt, controls) {
    if (run.mode !== MODE_PLAY) {
      refreshNumbers();
      return;
    }

    player.yaw -= controls.look.x * 0.0024;
    player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - controls.look.y * 0.0024));
    if (controls.slot >= 0) slot = controls.slot;

    stepPlayer(world, player, dt, controls.move, controls.jump);
    run.elapsed += dt;
    tide.update(dt);

    const direction = lookDirection(player);
    target = pickVoxel(world, eyePosition(player), direction);
    render.setHighlight(target ? target.x : null, target ? target.y : 0, target ? target.z : 0);
    if (target && controls.break) breakBlock(target);
    if (target && controls.place) placeBlock(target);

    refreshNumbers();

    const beacon = render.beacon;
    const reach = Math.hypot(player.x - beacon.x, player.z - beacon.z);
    if (player.y + 1.8 > beacon.y - 0.5 && reach < 2.6) {
      finish(MODE_WON, 'You reached the Beacon.');
    } else if (player.y < 0.4) {
      audio.splash();
      finish(MODE_LOST, 'You fell into the sea. Build higher, faster.');
    }

    hud.paint({ run, inventory, slot });
  }

  function snapshot() {
    return { run, inventory, slot, player, tide: tide.state, world, render, audio };
  }

  return {
    run,
    player,
    tide,
    world,
    render,
    audio,
    inventory,
    start,
    reset,
    update,
    snapshot,
    get slot() {
      return slot;
    },
    setSlot(next) {
      slot = Math.max(0, Math.min(PLACEABLE.length - 1, next));
    },
    setShards(count) {
      run.shards = count;
    },
    /** Put the tide (and the clock) at a given layer: for screenshots only. */
    forceTide(height, elapsedSeconds) {
      tide.setHeight(height);
      if (typeof elapsedSeconds === 'number') tide.state.elapsed = elapsedSeconds;
      run.elapsed = tide.state.elapsed;
      const untilRise = TIDE_INTERVAL - (run.elapsed % TIDE_INTERVAL);
      tide.state.untilRise = untilRise;
      tide.state.notice = untilRise <= 10;
      tide.state.warning = untilRise <= 5;
      render.setTideHeight(height, tide.state.warning);
      refreshNumbers();
    },
    paint() {
      hud.paint({ run, inventory, slot });
    },
    showGame(mode) {
      hud.showGame(mode);
    },
    showEnd() {
      hud.showEnd(run);
    },
  };
}
