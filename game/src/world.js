// The island: one 36x36 slab of voxels drifting over the sea, rebuilt deterministically from a seed.
// Everything lives in a single flat Uint8Array, and the rest of the game only ever asks this module
// four things: what a cell holds, where the highest solid cell of a column is, which six cells hide
// Sunshards, and how to walk the solid cells (or one horizontal layer at a time).

import { AIR, CRAGSTONE, CLOUDWOOD, LEAFPUFF, LOAM, MEADOW, SUNSHARD } from './blocks.js';

export const SIZE = 36;
export const MAX_Y = 48;
export const SEA_LEVEL = 0;

/** A small seeded PRNG (mulberry32): the same seed always draws the same island. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(seed, x, z) {
  let h = seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * (3 - 2 * t);

/** Smooth value noise in [-1, 1]; used for the rim wobble and the cliff heights. */
function noise2(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = fade(x - x0);
  const fz = fade(z - z0);
  const a = hash2(seed, x0, z0);
  const b = hash2(seed, x0 + 1, z0);
  const c = hash2(seed, x0, z0 + 1);
  const d = hash2(seed, x0 + 1, z0 + 1);
  const north = a + (b - a) * fx;
  const south = c + (d - c) * fx;
  return (north + (south - north) * fz) * 2 - 1;
}

export function createWorld(seed) {
  const cells = new Uint8Array(SIZE * SIZE * MAX_Y);
  const cliffSeed = (seed ^ 0x51ed270b) >>> 0;
  const rimSeed = (seed ^ 0x2545f491) >>> 0;
  const centre = (SIZE - 1) / 2;
  const heights = new Int16Array(SIZE * SIZE);
  const bases = new Int16Array(SIZE * SIZE);
  const shards = [];
  const spawn = { x: centre + 0.5, y: 10, z: centre + 0.5 };
  let peak = 0;

  const offset = (x, y, z) => (y * SIZE + z) * SIZE + x;
  const inBounds = (x, y, z) => x >= 0 && z >= 0 && y >= 0 && x < SIZE && z < SIZE && y < MAX_Y;

  function get(x, y, z) {
    x |= 0;
    y |= 0;
    z |= 0;
    return inBounds(x, y, z) ? cells[offset(x, y, z)] : AIR;
  }

  function set(x, y, z, type) {
    x |= 0;
    y |= 0;
    z |= 0;
    if (inBounds(x, y, z)) cells[offset(x, y, z)] = type;
  }

  function topAt(x, z) {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return -1;
    for (let y = MAX_Y - 1; y >= 0; y -= 1) if (get(x, y, z) !== AIR) return y;
    return -1;
  }

  /** Carve one column of rock from `base` to `top`, grass on top and loam just under it. */
  function fillColumn(x, z, top, base) {
    for (let y = base; y <= top; y += 1) {
      let type = CRAGSTONE;
      if (y === top) type = MEADOW;
      else if (y >= top - 1) type = LOAM;
      set(x, y, z, type);
    }
  }

  /** Scatter six Sunshards through the lowest three layers of the rock, away from the rim. */
  function seedShards(random) {
    const candidates = [];
    for (let x = 2; x < SIZE - 2; x += 1) {
      for (let z = 2; z < SIZE - 2; z += 1) {
        const base = bases[z * SIZE + x];
        const top = heights[z * SIZE + x];
        if (base < 0) continue;
        const last = Math.min(base + 2, top - 1);
        for (let y = base; y <= last; y += 1) candidates.push([x, y, z]);
      }
    }
    for (let placed = 0; placed < 6 && candidates.length > 0; placed += 1) {
      const pick = Math.floor(random() * candidates.length);
      const [x, y, z] = candidates.splice(pick, 1)[0];
      set(x, y, z, SUNSHARD);
      shards.push({ x, y, z });
    }
  }

  /** A handful of Cloudwood groves with teal Leafpuff canopies. */
  function plantGroves(random) {
    const count = 6 + Math.floor(random() * 3);
    for (let grove = 0; grove < count; grove += 1) {
      const x = 5 + Math.floor(random() * (SIZE - 10));
      const z = 5 + Math.floor(random() * (SIZE - 10));
      const ground = topAt(x, z);
      if (ground < 3 || get(x, ground, z) !== MEADOW) continue;
      // Keep the spawn point clear: the player starts in the middle.
      if (Math.abs(x - centre) < 3 && Math.abs(z - centre) < 3) continue;
      const trunk = 3 + Math.floor(random() * 2);
      for (let step = 1; step <= trunk; step += 1) set(x, ground + step, z, CLOUDWOOD);
      const crown = ground + trunk;
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) {
          const corner = ox !== 0 && oz !== 0;
          if (corner) continue;
          if (get(x + ox, crown, z + oz) === AIR) set(x + ox, crown, z + oz, LEAFPUFF);
        }
      }
      set(x, crown + 1, z, LEAFPUFF);
    }
  }

  /** Rebuild the whole island from the seed. Every call produces exactly the same world. */
  function generate() {
    const random = mulberry32(seed ^ 0x9e3779b9);
    cells.fill(AIR);
    shards.length = 0;
    peak = 0;

    for (let x = 0; x < SIZE; x += 1) {
      for (let z = 0; z < SIZE; z += 1) {
        const dx = (x + 0.5 - centre) / (SIZE * 0.5);
        const dz = (z + 0.5 - centre) / (SIZE * 0.5);
        const radius = Math.hypot(dx, dz);
        const angle = Math.atan2(dz, dx);
        // The rim is a circle that wobbles: an organic outline instead of a perfect disc.
        const rim = 0.9 + 0.09 * noise2(rimSeed, Math.cos(angle) * 2.1 + 4, Math.sin(angle) * 2.1 + 4);
        if (radius > rim) {
          heights[z * SIZE + x] = -1;
          bases[z * SIZE + x] = -1;
          continue;
        }

        const shoreward = Math.min(1, radius / rim);
        const rough = noise2(cliffSeed, x * 0.16, z * 0.16) * 1.5
          + noise2(cliffSeed, x * 0.35 + 9, z * 0.35 + 9) * 0.7;
        const crown = 8.4 - 4.4 * Math.pow(shoreward, 1.5) + rough;
        const top = Math.max(4, Math.round(crown));
        // Thicker in the middle, tapering to a few layers at the rim: a floating wedge.
        const thickness = 2 + Math.round(7.2 * Math.pow(1 - shoreward, 1.35));
        const base = Math.max(1, top - thickness + 1);

        heights[z * SIZE + x] = top;
        bases[z * SIZE + x] = base;
        fillColumn(x, z, top, base);
        peak = Math.max(peak, top);
      }
    }

    seedShards(random);
    plantGroves(random);

    spawn.x = centre + 0.5;
    spawn.z = centre + 0.5;
    spawn.y = topAt(Math.floor(centre), Math.floor(centre)) + 1.2;
    return { peak, shards: shards.slice() };
  }

  const first = generate();

  return {
    size: SIZE,
    seed,
    spawn,
    shards: first.shards,
    peak,
    get,
    set,
    topAt,
    solid(x, y, z) {
      return get(x, y, z) !== AIR;
    },
    reset() {
      const info = generate();
      spawn.y = topAt(Math.floor(centre), Math.floor(centre)) + 1.2;
      return info;
    },
    eachSolid(visit) {
      for (let y = 0; y < MAX_Y; y += 1) {
        for (let z = 0; z < SIZE; z += 1) {
          const row = (y * SIZE + z) * SIZE;
          for (let x = 0; x < SIZE; x += 1) {
            const type = cells[row + x];
            if (type !== AIR) visit(x, y, z, type);
          }
        }
      }
    },
    layer(y, visit) {
      if (y < 0 || y >= MAX_Y) return;
      for (let z = 0; z < SIZE; z += 1) {
        const row = (y * SIZE + z) * SIZE;
        for (let x = 0; x < SIZE; x += 1) {
          const type = cells[row + x];
          if (type !== AIR) visit(x, y, z, type);
        }
      }
    },
  };
}
