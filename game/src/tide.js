// The tide. It waits at sea level, climbs one layer every `state.interval` seconds, and drowns every
// block in that layer: living rock turns to Drowned Rock (dark, dead, still solid) so the island's
// drowned band grows visibly with the sea, while Sunstone alone holds its colour and its place.
// Sunshards are not spared: a shard still buried when the sea reaches its layer is lost for good,
// which is why the HUD's waterline is a deadline, not a decoration. Ten seconds before a rise the
// clock starts to pulse; the last five seconds turn the scene urgent and start the swell once. A Tide
// Charm holds the whole thing still.
//
// Two things break the even beat. Every third rise is a *raging tide*: announced five seconds out,
// it climbs two layers at once and throws one bonus Sunshard up onto the island's surface. And an
// Anchor sitting in a column at or below the rising layer spends itself to spare that whole column
// for that one rise, so a tower's footing can be kept for the wave that would have taken it.
//
// The Beacon surge is the climax: a 20-second, fast-climbing sea that ends the stage only if the
// Beacon is still shielded when it falls back. It lives here with the rest of the sea's clock, so a
// Tide Charm pauses the surge and the climb together.
//
// The beat is per stage: stage 1 gives 45 seconds a layer, and the game tightens it from there. The
// tide never decides that itself, it only reads `setBeat`, so a stage's clock and its rules change
// together.

import { AIR, ANCHOR, DROWNED, SUNSHARD, TIDEWALL, tideProof } from './blocks.js';

export const TIDE_INTERVAL = 45;
export const TIDE_NOTICE = 10;
export const TIDE_WARNING = 5;

/** Never let a stage's clock get silly: a 3-second rise would be unplayable and unreadable. */
export const TIDE_MIN_INTERVAL = 8;

/** Every third rise is a raging tide: two layers at once, and a bonus Sunshard surfaced. */
export const RAGING_EVERY = 3;

/** The Beacon surge: 20 seconds of fast climbing after the last Sunshard is delivered. */
export const SURGE_SECONDS = 20;
export const SURGE_LAYERS = 10;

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
    // Tidewall is the cheap block the sea simply cannot melt: counting the walls a rise passed over
    // is what lets the HUD say the new wall did its job.
    wallsHeld: 0,
    wallsHeldTotal: 0,
    // The size of the last layer the sea took: the HUD's tide readout and the swell share this.
    lastMelted: 0,
    // The current stage's beat, in seconds per layer. The game sets it when a stage begins.
    interval: TIDE_INTERVAL,
    untilRise: TIDE_INTERVAL,
    // --- raging tide -----------------------------------------------------------------------
    rises: 0,
    ragingSoon: false,
    raging: false,
    bonusShards: 0,
    anchorsSpent: 0,
    // --- the Beacon's final surge -----------------------------------------------------------
    surge: {
      active: false,
      left: 0,
      duration: SURGE_SECONDS,
      layers: SURGE_LAYERS,
      risen: 0,
      pending: 0,
      rate: SURGE_LAYERS / SURGE_SECONDS,
    },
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
    // Anchors are spent first: one anchor at or below the rising layer holds its whole column for
    // this one rise, then it is gone. The highest anchor in a column is the one that answers.
    const held = new Map();
    world.eachSolid((x, y, z, type) => {
      if (type !== ANCHOR || y > layer) return;
      const key = `${x},${z}`;
      const current = held.get(key);
      if (!current || y > current.y) held.set(key, { x, y, z });
    });
    for (const anchor of held.values()) {
      world.set(anchor.x, anchor.y, anchor.z, AIR);
      render.spawnDebris(anchor.x, anchor.y, anchor.z, 0x8fa2a9, 4, 2.2, 0.5);
    }
    if (held.size > 0) render.markDirty();

    const doomed = [];
    let wallsHeld = 0;
    world.layer(layer, (x, y, z, type) => {
      if (held.has(`${x},${z}`)) return;
      if (tideProof(type)) {
        if (type === TIDEWALL) wallsHeld += 1;
        return;
      }
      doomed.push([x, y, z, type]);
    });
    state.wallsHeld = wallsHeld;
    state.wallsHeldTotal += wallsHeld;
    if (wallsHeld > 0 && hooks.onWallHold) hooks.onWallHold(wallsHeld, layer);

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
    state.lastMelted = doomed.length;
    if (doomed.length > 0) render.markDirty();
    if (drowned > 0) {
      // A drowned Sunshard is a loss the sea should be felt making: a splash of amber debris and a
      // shake, so the toast and the swell agree about what just happened.
      render.addShake(0.12 + drowned * 0.05);
      if (hooks.onShardLost) hooks.onShardLost(drowned, layer);
    }
    if (held.size > 0) {
      state.anchorsSpent += held.size;
      if (hooks.onAnchorHold) hooks.onAnchorHold(held.size, layer);
    }
    return doomed.length;
  }

  function rise(raging = false) {
    state.height += 1;
    state.rises += 1;
    const melted = meltLayer(state.height);
    render.riseSplash(state.height);
    audio.tideRise();
    if (hooks.onRise) hooks.onRise(state.height, melted, !!raging);
  }

  /**
   * A raging tide leaves one Sunshard lying on the island's surface: the sea's windfall, and the one
   * shard that is not a dig away. It is a real shard in the real list, so it can be drowned later.
   */
  function exposeBonusShard() {
    const size = world.size;
    for (let attempt = 0; attempt < 220; attempt += 1) {
      const x = 2 + ((attempt * 37 + state.height * 13 + state.rises * 7) % (size - 4));
      const z = 2 + ((attempt * 53 + state.height * 7 + state.rises * 11) % (size - 4));
      const top = world.topAt(x, z);
      if (top < state.height + 1) continue;
      if (world.get(x, top + 1, z) !== AIR) continue;
      const y = top + 1;
      world.set(x, y, z, SUNSHARD);
      world.shards.push({ x, y, z, alive: true, bonus: true });
      state.bonusShards += 1;
      render.markDirty();
      render.spawnDebris(x, y, z, 0xffc84f, 8, 2.6, 0.7);
      if (hooks.onBonusShard) hooks.onBonusShard({ x, y, z });
      return { x, y, z };
    }
    return null;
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
    state.wallsHeld = 0;
    state.wallsHeldTotal = 0;
    state.lastMelted = 0;
    state.rises = 0;
    state.ragingSoon = false;
    state.raging = false;
    state.bonusShards = 0;
    state.anchorsSpent = 0;
    state.surge.active = false;
    state.surge.left = 0;
    state.surge.risen = 0;
    state.surge.pending = 0;
    setBeat(seconds);
    state.untilRise = state.interval;
    render.setTideHeight(0, false, false);
    render.snapSea();
  }

  /**
   * The Beacon's final surge: the sea answers the lit Beacon with twenty seconds of fast climbing.
   * A Tide Charm holds it (the held branch below pauses the timer and the climb together).
   */
  function beginSurge(duration = SURGE_SECONDS, layers = SURGE_LAYERS) {
    state.surge.active = true;
    state.surge.left = Math.max(1, duration);
    state.surge.duration = state.surge.left;
    state.surge.layers = Math.max(1, layers);
    state.surge.risen = 0;
    state.surge.pending = 0;
    state.surge.rate = state.surge.layers / state.surge.left;
    state.warning = false;
    state.notice = false;
    state.swellPlayed = true;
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

    // The Beacon's surge owns the clock: it climbs on its own fast rate and the stage beat waits.
    if (state.surge.active) {
      state.surge.left = Math.max(0, state.surge.left - dt);
      state.surge.pending += dt * state.surge.rate;
      while (state.surge.pending >= 1 && state.surge.risen < state.surge.layers) {
        state.surge.pending -= 1;
        state.surge.risen += 1;
        rise(false);
      }
      state.untilRise = state.surge.left;
      state.notice = state.surge.left <= TIDE_NOTICE;
      state.warning = state.surge.left <= TIDE_WARNING;
      render.setTideHeight(state.height, state.warning, false);
      if (state.surge.left <= 0) {
        state.surge.active = false;
        state.warning = false;
        state.notice = false;
        state.untilRise = state.interval;
        if (hooks.onSurgeEnd) hooks.onSurgeEnd();
      }
      return;
    }

    state.elapsed += dt;

    const due = Math.floor(state.elapsed / state.interval);
    while (state.height < due) {
      const next = state.rises + 1;
      if (next % RAGING_EVERY === 0) {
        // A raging tide: two layers at once, announced, with one shard left on the surface.
        state.ragingSoon = false;
        state.raging = true;
        rise(true);
        rise(true);
        exposeBonusShard();
        state.raging = false;
        if (hooks.onRaging) hooks.onRaging(state.height);
      } else {
        rise(false);
      }
    }

    const untilRise = state.interval - (state.elapsed % state.interval);
    state.untilRise = untilRise;
    state.notice = untilRise <= TIDE_NOTICE;
    state.warning = untilRise <= TIDE_WARNING;
    const nextRise = state.rises + 1;
    const nextIsRaging = nextRise % RAGING_EVERY === 0;
    if (!nextIsRaging) {
      state.ragingSoon = false;
    } else if (untilRise <= TIDE_WARNING && !state.ragingSoon) {
      // Five seconds out, the sea tells you it is coming twice as fast.
      state.ragingSoon = true;
      audio.ragingWarn();
      if (hooks.onRagingSoon) hooks.onRagingSoon(untilRise);
    }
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
    beginSurge,
    meltLayer,
    exposeBonusShard,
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
    /** True in the five seconds before a raging (double) rise. */
    get ragingSoon() {
      return state.ragingSoon;
    },
    get surging() {
      return state.surge.active;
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
