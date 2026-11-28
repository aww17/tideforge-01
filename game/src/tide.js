// The tide. It waits at sea level, climbs one layer every TIDE_INTERVAL seconds, and dissolves every
// natural block in the layer it passes. Sunstone (anything the player placed above the waterline)
// survives; that difference is the entire reason to build upward. Ten seconds before a rise the HUD
// starts to pulse; the last five seconds turn the scene urgent and start the swell sound once.

import { AIR, SUNSTONE } from './blocks.js';

export const TIDE_INTERVAL = 45;
export const TIDE_NOTICE = 10;
export const TIDE_WARNING = 5;

export function createTide(world, render, audio) {
  const state = {
    height: 0,
    elapsed: 0,
    warning: false,
    notice: false,
    swellPlayed: false,
    melted: 0,
    untilRise: TIDE_INTERVAL,
  };

  /** Clear one horizontal layer, sparing Sunstone. Returns how many blocks dissolved. */
  function meltLayer(layer) {
    const doomed = [];
    world.layer(layer, (x, y, z, type) => {
      if (type !== SUNSTONE) doomed.push([x, y, z]);
    });
    for (let i = 0; i < doomed.length; i += 1) {
      const [x, y, z] = doomed[i];
      world.set(x, y, z, AIR);
      // One ghost every other block is plenty to read as a whole layer turning to light.
      if (i % 2 === 0) render.spawnMelt(x, y, z);
    }
    state.melted += doomed.length;
    if (doomed.length > 0) render.markDirty();
    return doomed.length;
  }

  function rise() {
    state.height += 1;
    meltLayer(state.height);
    audio.tideRise();
  }

  function reset() {
    state.height = 0;
    state.elapsed = 0;
    state.warning = false;
    state.notice = false;
    state.swellPlayed = false;
    state.melted = 0;
    state.untilRise = TIDE_INTERVAL;
    render.setTideHeight(0, false);
  }

  /** Jump straight to a layer (the staged screenshot scenes use this; play never does). */
  function setHeight(height) {
    state.height = height;
    state.elapsed = height * TIDE_INTERVAL + 12;
    state.warning = false;
    state.notice = false;
    state.swellPlayed = false;
    state.untilRise = TIDE_INTERVAL - (state.elapsed % TIDE_INTERVAL);
    render.setTideHeight(height, false);
  }

  function update(dt) {
    state.elapsed += dt;

    const due = Math.floor(state.elapsed / TIDE_INTERVAL);
    while (state.height < due) rise();

    const untilRise = TIDE_INTERVAL - (state.elapsed % TIDE_INTERVAL);
    state.untilRise = untilRise;
    state.notice = untilRise <= TIDE_NOTICE;
    state.warning = untilRise <= TIDE_WARNING;
    if (state.warning && !state.swellPlayed) {
      audio.tideSwell(TIDE_WARNING);
      state.swellPlayed = true;
    } else if (!state.warning) {
      state.swellPlayed = false;
    }
    render.setTideHeight(state.height, state.warning);
  }

  return {
    state,
    update,
    reset,
    setHeight,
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
  };
}
