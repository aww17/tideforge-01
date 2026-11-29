// The island: one 36x36 slab of voxels drifting over the sea, rebuilt deterministically from a seed.
// Everything lives in a single flat Uint8Array, and the rest of the game only ever asks this module
// a few things: what a cell holds, where the highest solid cell of a column is, which Sunshards are
// still alive, and how to walk the solid cells (or one horizontal layer at a time).
//
// A stage's Sunshards are buried in the bottom three layers of the rock, which is exactly where the
// tide goes first: every shard has a deadline, set by the layer it sleeps in.
//
// Every stage rebuilds the island from a different seed derived from the run's base seed, so stage 2
// is a new place rather than last stage's crater. A restart still returns to stage 1's island.

import { AIR, CRAGSTONE, CLOUDWOOD, LEAFPUFF, LOAM, MEADOW, SHARD_COUNT, SUNSHARD } from './blocks.js';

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
  const baseSeed = seed >>> 0;
  let worldSeed = baseSeed;
  const cells = new Uint8Array(SIZE * SIZE * MAX_Y);
  const centre = (SIZE - 1) / 2;
  const heights = new Int16Array(SIZE * SIZE);
  const bases = new Int16Array(SIZE * SIZE);
  const shards = [];
  const spawn = { x: centre + 0.5, y: 10, z: centre + 0.5, yaw: Math.PI * 0.15 };
  let peak = 0;
  let pit = { x: Math.floor(centre), z: Math.floor(centre), top: 0, depth: 0 };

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

  /** Scatter Sunshards through the lowest three layers of the rock, away from the rim. */
  function seedShards(random, shardCount = SHARD_COUNT) {
    const candidates = [];
    for (let x = 2; x < SIZE - 2; x += 1) {
      for (let z = 2; z < SIZE - 2; z += 1) {
        const base = bases[z * SIZE + x];
        const top = heights[z * SIZE + x];
        if (base < 0) continue;
        const last = Math.min(base + 2, top - 1);
        for (let y = base; y <= last; y += 1) {
          // Keep the spawn column clear so the first second of a run is never a wall of amber.
          if (Math.abs(x - centre) < 3 && Math.abs(z - centre) < 3) continue;
          candidates.push([x, y, z]);
        }
      }
    }
    for (let placed = 0; placed < shardCount && candidates.length > 0; placed += 1) {
      const pick = Math.floor(random() * candidates.length);
      const [x, y, z] = candidates.splice(pick, 1)[0];
      set(x, y, z, SUNSHARD);
      shards.push({ x, y, z, alive: true });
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

  /**
   * The opening: a shallow pit a few steps from spawn with two Sunshards set in its wall, so the
   * first thing a new player does is mine, and the first thing they see is what the tide will take.
   */
  function carveStartPit() {
    // Walk out from spawn until a column with a decent crown is found: the island's rim is only a
    // few layers thick, and a tutorial pit needs rock under it.
    let found = null;
    for (let reach = 4; reach <= 11 && !found; reach += 1) {
      for (let sx = -1; sx <= 1 && !found; sx += 1) {
        for (let sz = -1; sz <= 1 && !found; sz += 1) {
          const px = Math.floor(centre) + reach * sx + (sx === 0 ? reach - 2 : 0);
          const pz = Math.floor(centre) + reach * sz + (sz === 0 ? 2 - reach : 0);
          const top = topAt(px, pz);
          if (top < 8 || get(px, top, pz) !== MEADOW) continue;
          if (Math.abs(px - centre) < 5 && Math.abs(pz - centre) < 5) continue;
          found = { px, pz, top };
        }
      }
    }
    if (!found) return;
    const { px, pz, top } = found;
    const floor = top - 2;
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) {
        for (let y = floor + 1; y <= top; y += 1) set(px + ox, y, pz + oz, AIR);
        set(px + ox, floor, pz + oz, CRAGSTONE);
        // Clear trunks and canopies above the pit so it reads as a hole in the meadow.
        for (let y = top + 1; y <= top + 6; y += 1) {
          const type = get(px + ox, y, pz + oz);
          if (type === CLOUDWOOD || type === LEAFPUFF) set(px + ox, y, pz + oz, AIR);
        }
      }
    }
    // Two shards in the pit's walls, one block under the old surface.
    const pockets = [[px - 2, floor + 1, pz], [px, floor + 1, pz + 2]];
    for (const [x, y, z] of pockets) {
      set(x, y, z, SUNSHARD);
      shards.push({ x, y, z, alive: true });
    }
    // Clear the trunks and canopies around the pit too: the opening view should be the hole, not bark.
    for (let ox = -4; ox <= 4; ox += 1) {
      for (let oz = -4; oz <= 4; oz += 1) {
        for (let y = top + 1; y <= top + 8; y += 1) {
          const type = get(px + ox, y, pz + oz);
          if (type === CLOUDWOOD || type === LEAFPUFF) set(px + ox, y, pz + oz, AIR);
        }
      }
    }
    pit = { x: px, z: pz, top, depth: 2 };
  }

  /**
   * The seed a stage draws its island from. Stage 1 is the run's own seed, so a restart lands on the
   * island the player learned; every later stage is a new one, deterministically derived from it.
   */
  function stageSeed(stage) {
    const level = Math.max(1, Math.floor(stage));
    if (level <= 1) return baseSeed;
    return (baseSeed + Math.imul(level, 0x9e3779b1)) >>> 0;
  }

  /** Rebuild the whole island from the current seed. Every call produces exactly the same world. */
  function generate(shardCount = SHARD_COUNT) {
    // The cliff and rim noise are keyed off the current seed too, not the run's first one: a new
    // stage has to be a new coastline, not the same island with different shards in it.
    const cliffSeed = (worldSeed ^ 0x51ed270b) >>> 0;
    const rimSeed = (worldSeed ^ 0x2545f491) >>> 0;
    const random = mulberry32(worldSeed ^ 0x9e3779b9);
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

    seedShards(random, shardCount);
    plantGroves(random);
    carveStartPit();

    spawn.x = centre + 0.5;
    spawn.z = centre + 0.5;
    spawn.y = topAt(Math.floor(centre), Math.floor(centre)) + 1.2;
    // Face the spawn pit on the first frame: the opening move is already in front of the player.
    spawn.yaw = Math.atan2(-(pit.x + 0.5 - spawn.x), -(pit.z + 0.5 - spawn.z)) + 0.5;
    return { peak, shards };
  }

  generate();

  return {
    size: SIZE,
    baseSeed,
    get seed() {
      return worldSeed;
    },
    spawn,
    // The live list: reset() refills this same array, so a shard marked drowned stays drowned.
    shards,
    peak,
    get,
    set,
    topAt,
    get pit() {
      return pit;
    },
    solid(x, y, z) {
      return get(x, y, z) !== AIR;
    },
    /** Sunshards still waiting in the rock. */
    aliveShards() {
      return shards.filter((shard) => shard.alive).length;
    },
    /** Living Sunshards sitting in one horizontal layer: the next-layer preview reads this. */
    shardsInLayer(y) {
      return shards.filter((shard) => shard.alive && shard.y === y).length;
    },
    stageSeed,
    /**
     * Rebuild the island. `seed` picks a new one (a new stage); `shards` sets how many are buried,
     * so a later stage can afford to bury more than an early one.
     */
    reset(options = {}) {
      if (Number.isFinite(options.seed)) worldSeed = options.seed >>> 0;
      const info = generate(Number.isFinite(options.shards) ? options.shards : SHARD_COUNT);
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
