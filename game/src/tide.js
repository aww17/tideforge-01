// The tide. It waits at sea level, climbs one layer every `state.interval` seconds, and drowns every
// block in that layer: living rock turns to Drowned Rock (dark, dead, still solid) so the island's
// drowned band grows visibly with the sea, while Sunstone alone holds its colour and its place.
// Sunshards are not spared: a shard still buried when the sea reaches its layer is lost for good,
// which is why the HUD's waterline is a deadline, not a decoration. Ten seconds before a rise the
// clock starts to pulse; the last five seconds turn the scene urgent and start the swell once. A Tide
// Charm holds the whole thing still.
//
// The beat is per stage: stage 1 gives 45 seconds a layer, and the game tightens it from there. The
// tide never decides that itself, it only reads `setBeat`, so a stage's clock and its rules change
// together.

import { DROWNED, SUNSHARD, tideProof } from './blocks.js';

export const TIDE_INTERVAL = 45;
export const TIDE_NOTICE = 10;
export const TIDE_WARNING = 5;

/** Never let a stage's clock get silly: a 3-second rise would be unplayable and unreadable. */
export const TIDE_MIN_INTERVAL = 8;

export function createTide(world, render, audio, hooks = {}) {
  const state = {
    height: 0,
    elapsed: 0,
    warning: false,
    notice: false,
    held: 0,
    swellPlayed: false,
    melted: 0,
    drowned: 0,
    // The current stage's beat, in seconds per layer. The game sets it when a stage begins.
    interval: TIDE_INTERVAL,
    untilRise: TIDE_INTERVAL,
  };

  const shardAt = (x, y, z) => world.shards.find(
    (shard) => shard.alive && shard.x === x && shard.y === y && shard.z === z,
  );

  /**
   * Drown one horizontal layer. Rock the sea reaches turns into Drowned Rock instead of vanishing, so
   * the waterline is visible as a dark band climbing the island; Sunstone holds as it is; Sunshards
   * still in the layer are lost for good, which is what makes the clock a deadline.
   *
   * Returns how many blocks went under.
   */
  function meltLayer(layer) {
    const doomed = [];
    world.layer(layer, (x, y, z, type) => {
      if (tideProof(type)) return;
      doomed.push([x, y, z, type]);
    });

    let drowned = 0;
    for (let i = 0; i < doomed.length; i += 1) {
      const [x, y, z, type] = doomed[i];
      if (type === SUNSHARD) {
        const shard = shardAt(x, y, z);
        if (shard) shard.alive = false;
        state.drowned += 1;
        drowned += 1;
        world.set(x, y, z, DROWNED);
      } else {
        world.set(x, y, z, DROWNED);
      }
      // One ghost every other block is plenty to read as a whole layer going under.
      if (i % 2 === 0) render.spawnMelt(x, y, z);
    }

    state.melted += doomed.length;
    if (doomed.length > 0) render.markDirty();
    if (drowned > 0 && hooks.onShardLost) hooks.onShardLost(drowned, layer);
    return doomed.length;
  }

  function rise() {
    state.height += 1;
    const melted = meltLayer(state.height);
    render.riseSplash(state.height);
    audio.tideRise();
    if (hooks.onRise) hooks.onRise(state.height, melted);
  }

  /** A new stage gets a new beat; call it before the stage's first frame. */
  function setBeat(seconds) {
    const next = Number.isFinite(seconds) ? seconds : TIDE_INTERVAL;
    state.interval = Math.max(TIDE_MIN_INTERVAL, next);
    state.untilRise = state.interval - (state.elapsed % state.interval);
  }

  function reset(seconds = state.interval) {
    state.height = 0;
    state.elapsed = 0;
    state.warning = false;
    state.notice = false;
    state.held = 0;
    state.swellPlayed = false;
    state.melted = 0;
    state.drowned = 0;
    setBeat(seconds);
    state.untilRise = state.interval;
    render.setTideHeight(0, false, false);
    render.snapSea();
  }

  /** Jump straight to a layer (the staged screenshot scenes use this; play never does). */
  function setHeight(height) {
    state.height = height;
    state.elapsed = height * state.interval + 12;
    state.warning = false;
    state.notice = false;
    state.held = 0;
    state.swellPlayed = false;
    state.untilRise = state.interval - (state.elapsed % state.interval);
    render.setTideHeight(height, false, false);
    render.snapSea();
  }

  /** Hold the clock still for a while. A second charm only extends a hold that is running. */
  function hold(seconds) {
    state.held = Math.max(state.held, seconds);
    state.warning = false;
    state.notice = false;
    render.setTideHeight(state.height, false, true);
    audio.charmChant(seconds);
    if (hooks.onHold) hooks.onHold(seconds);
  }

  function update(dt) {
    if (state.held > 0) {
      // The sea holds its breath: no rise, no warning, and the clock does not move.
      state.held = Math.max(0, state.held - dt);
      state.warning = false;
      state.notice = false;
      state.untilRise = state.interval - (state.elapsed % state.interval);
      render.setTideHeight(state.height, false, state.held > 0);
      if (state.held === 0 && hooks.onHoldEnd) hooks.onHoldEnd();
      return;
    }

    state.elapsed += dt;

    const due = Math.floor(state.elapsed / state.interval);
    while (state.height < due) rise();

    const untilRise = state.interval - (state.elapsed % state.interval);
    state.untilRise = untilRise;
    state.notice = untilRise <= TIDE_NOTICE;
    state.warning = untilRise <= TIDE_WARNING;
    if (state.warning && !state.swellPlayed) {
      audio.tideSwell(TIDE_WARNING);
      state.swellPlayed = true;
    } else if (!state.warning) {
      state.swellPlayed = false;
    }
    render.setTideHeight(state.height, state.warning, false);
  }

  return {
    state,
    update,
    reset,
    setBeat,
    setHeight,
    hold,
    meltLayer,
    get height() {
      return state.height;
    },
    get warning() {
      return state.warning;
    },
    get notice() {
      return state.notice;
    },
    get held() {
      return state.held;
    },
    /** The layer the next rise will take: the HUD's preview reads this, not height + 1 by hand. */
    get nextLayer() {
      return state.height + 1;
    },
    get interval() {
      return state.interval;
    },
  };
}
