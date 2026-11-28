// The luminous tide: it starts at sea level, rises one layer every 45 seconds and dissolves every
// natural block in the layer it passes. Placed blocks already hardened into Sunstone survive, which
// is the whole reason to build upward. Five seconds before each rise the scene starts its warning.

import { AIR, SUNSTONE } from './blocks.js';

export const TIDE_INTERVAL = 45;
export const TIDE_WARNING = 5;

export function createTide(world, render, audio) {
  const state = {
    height: 0,
    elapsed: 0,
    warning: false,
    swellPlayed: false,
    melted: 0,
  };

  function meltLayer(layer) {
    const doomed = [];
    world.layer(layer, (x, y, z, type) => {
      if (type !== SUNSTONE) doomed.push([x, y, z]);
    });
    for (let i = 0; i < doomed.length; i += 1) {
      const [x, y, z] = doomed[i];
      world.set(x, y, z, AIR);
      // A sample of melt ghosts is enough to read as a whole layer turning to light.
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
    state.swellPlayed = false;
    state.melted = 0;
    render.setTideHeight(0, false);
  }

  /** Jump the tide to a given layer: used by the screenshot scenes, never by play. */
  function setHeight(height) {
    state.height = height;
    state.elapsed = height * TIDE_INTERVAL + 12;
    state.warning = false;
    state.swellPlayed = false;
    render.setTideHeight(height, false);
  }

  function update(dt) {
    state.elapsed += dt;
    const due = Math.floor(state.elapsed / TIDE_INTERVAL);
    while (state.height < due) rise();

    const untilRise = TIDE_INTERVAL - (state.elapsed % TIDE_INTERVAL);
    state.warning = untilRise <= TIDE_WARNING;
    if (state.warning && !state.swellPlayed) {
      audio.tideSwell(TIDE_WARNING);
      state.swellPlayed = true;
    } else if (!state.warning) {
      state.swellPlayed = false;
    }
    state.untilRise = untilRise;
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
  };
}
