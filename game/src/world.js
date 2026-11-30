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
//
// Under the meadow the island is no longer solid: hollow cave pockets carry Emberstone and Deepglass
// veins, and a second, deeper cave network sinks to the bottom rows where the violet Coldfire core
// sleeps. Four named landmarks break up the skyline and the underworld: a Cragstone arch, a Cloudwood
// grove with a buried shard cache, a sunken grotto with a shard cache of its own, and a Cloudwood
// spire tall enough to be seen from the spawn. A Sunshard glints on the faces of the blocks that
// touch it.

import {
  AIR,
  COLDFIRE,
  CRAGSTONE,
  CLOUDWOOD,
  DEEPGLASS,
  EMBERSTONE,
  LEAFPUFF,
  LOAM,
  MEADOW,
  SHARD_COUNT,
  STEPSTONE,
  SUNSHARD,
} from './blocks.js';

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
  // Named places this stage's island grew: the HUD lists them and the shots look for them.
  const landmarks = [];
  const caves = [];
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

  /** Put a Sunshard in the rock and remember it, never double-counting the same cell. */
  function placeShard(x, y, z) {
    if (get(x, y, z) === SUNSHARD) {
      const known = shards.find((entry) => entry.x === x && entry.y === y && entry.z === z);
      if (known) known.alive = true;
      return;
    }
    set(x, y, z, SUNSHARD);
    shards.push({ x, y, z, alive: true });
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
          // Keep the spawn column clear so the first second of a run is never a wall of amber, and
          // never bury a shard in a cave the carving left behind.
          if (Math.abs(x - centre) < 3 && Math.abs(z - centre) < 3) continue;
          if (get(x, y, z) === AIR) continue;
          candidates.push([x, y, z]);
        }
      }
    }
    for (let placed = 0; placed < shardCount && candidates.length > 0; placed += 1) {
      const pick = Math.floor(random() * candidates.length);
      const [x, y, z] = candidates.splice(pick, 1)[0];
      placeShard(x, y, z);
    }
  }

  /**
   * Hollow pockets inside the island, with an ore crust around each one. The sea melts the drowned
   * skin of the island first, so these are the places a player digs into: the warm Emberstone band
   * sits in the middle rock, and the rare Deepglass lines the deepest floors.
   */
  function carveCaves(random) {
    const attempts = 14 + Math.floor(random() * 7);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const x = 4 + Math.floor(random() * (SIZE - 8));
      const z = 4 + Math.floor(random() * (SIZE - 8));
      const top = heights[z * SIZE + x];
      const base = bases[z * SIZE + x];
      if (base < 2 || top < 8) continue;
      if (Math.abs(x - centre) < 4 && Math.abs(z - centre) < 4) continue;
      const midY = base + Math.max(1, Math.floor((top - base) * 0.45));
      const radius = 1.7 + random() * 1.3;
      let carved = 0;
      for (let ox = -3; ox <= 3; ox += 1) {
        for (let oz = -3; oz <= 3; oz += 1) {
          for (let oy = -2; oy <= 2; oy += 1) {
            if (Math.hypot(ox, oy * 1.15, oz) > radius) continue;
            const cx = x + ox;
            const cy = midY + oy;
            const cz = z + oz;
            if (cy <= base + 1 || cy >= top - 1) continue;
            if (get(cx, cy, cz) === AIR) continue;
            set(cx, cy, cz, AIR);
            carved += 1;
          }
        }
      }
      if (carved < 6) continue;
      // The crust: Emberstone on the walls and roof, Deepglass only on the deepest floors.
      for (let ox = -4; ox <= 4; ox += 1) {
        for (let oz = -4; oz <= 4; oz += 1) {
          for (let oy = -3; oy <= 3; oy += 1) {
            const cx = x + ox;
            const cy = midY + oy;
            const cz = z + oz;
            const type = get(cx, cy, cz);
            if (type !== CRAGSTONE) continue;
            if (random() > 0.42) continue;
            const deep = cy <= base + 1 && random() < 0.5;
            set(cx, cy, cz, deep ? DEEPGLASS : EMBERSTONE);
          }
        }
      }
      caves.push({ x, y: midY, z, radius });
    }

    // A thin island refuses most random hollows, so three are cut deliberately in thicker columns:
    // every island must have somewhere underground to explore.
    let forced = 0;
    for (let x = 5; x < SIZE - 5 && forced < 3; x += 3) {
      for (let z = 5; z < SIZE - 5 && forced < 3; z += 3) {
        if (Math.abs(x - centre) < 5 && Math.abs(z - centre) < 5) continue;
        const top = heights[z * SIZE + x];
        const base = bases[z * SIZE + x];
        if (base < 1 || top < 7 || top - base < 5) continue;
        const cy = base + 2 + Math.floor((top - base - 3) / 2);
        for (let ox = -1; ox <= 1; ox += 1) {
          for (let oz = -1; oz <= 1; oz += 1) {
            for (let oy = 0; oy <= 1; oy += 1) {
              const yy = cy + oy;
              if (yy <= base + 1 || yy >= top - 1) continue;
              if (get(x + ox, yy, z + oz) !== AIR) set(x + ox, yy, z + oz, AIR);
            }
          }
        }
        for (let ox = -2; ox <= 2; ox += 1) {
          for (let oz = -2; oz <= 2; oz += 1) {
            for (let oy = -1; oy <= 2; oy += 1) {
              if (get(x + ox, cy + oy, z + oz) !== CRAGSTONE) continue;
              set(x + ox, cy + oy, z + oz, oy < 0 ? DEEPGLASS : EMBERSTONE);
            }
          }
        }
        caves.push({ x, y: cy, z, radius: 2 });
        forced += 1;
      }
    }
  }

  /**
   * The second cave layer: chimneys that drop from the shallow band to a chamber on the island's
   * floor, where the Coldfire core is. The shallow hollows are a place to stand; these are a place to
   * go, and they are the only natural home of the ore the Deepglass Pick is for.
   */
  function carveDeepNetwork(random) {
    const attempts = 6 + Math.floor(random() * 4);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const x = 5 + Math.floor(random() * (SIZE - 10));
      const z = 5 + Math.floor(random() * (SIZE - 10));
      const top = heights[z * SIZE + x];
      const base = bases[z * SIZE + x];
      if (base < 2 || top - base < 5) continue;
      if (Math.abs(x - centre) < 4 && Math.abs(z - centre) < 4) continue;
      const floor = base + 1;
      let carved = 0;
      for (let ox = -2; ox <= 2; ox += 1) {
        for (let oz = -2; oz <= 2; oz += 1) {
          for (let oy = 0; oy <= 2; oy += 1) {
            if (Math.hypot(ox, oz) > 2.25) continue;
            const cx = x + ox;
            const cy = floor + oy;
            const cz = z + oz;
            if (cy <= base || cy >= top - 2) continue;
            if (get(cx, cy, cz) === AIR) continue;
            set(cx, cy, cz, AIR);
            carved += 1;
          }
        }
      }
      if (carved < 8) continue;
      // A chimney up into the shallow band: a hole in a cave floor that a dig can follow down.
      for (let y = floor + 3; y <= Math.min(top - 2, floor + 6); y += 1) {
        if (get(x, y, z) !== AIR) set(x, y, z, AIR);
      }
      // The crust: Coldfire in the floor row, Deepglass around it, Emberstone on the walls above.
      for (let ox = -3; ox <= 3; ox += 1) {
        for (let oz = -3; oz <= 3; oz += 1) {
          for (let oy = -1; oy <= 2; oy += 1) {
            const cx = x + ox;
            const cy = floor + oy;
            const cz = z + oz;
            if (get(cx, cy, cz) !== CRAGSTONE) continue;
            if (random() > 0.5) continue;
            if (cy <= floor && random() < 0.45) set(cx, cy, cz, COLDFIRE);
            else set(cx, cy, cz, cy <= floor ? DEEPGLASS : EMBERSTONE);
          }
        }
      }
      caves.push({ x, y: floor, z, radius: 2.4, deep: true });
    }
  }

  /** Ore pockets outside the caves too, so a vein can be found by its own colour in a wall. */
  function seedOres(random) {
    // Two deliberate bands: the warm tier in the middle rock where it is seen first, the deep tier in
    // the bottom layers where the pick is needed. Neither is a rare accident.
    for (let i = 0; i < 26; i += 1) {
      const x = 4 + Math.floor(random() * (SIZE - 8));
      const z = 4 + Math.floor(random() * (SIZE - 8));
      const top = heights[z * SIZE + x];
      const base = bases[z * SIZE + x];
      if (base < 1 || top < 6) continue;
      const warm = i < 17;
      const span = Math.max(1, Math.min(3, top - base - 1));
      const y = warm
        ? base + Math.floor((top - base) * 0.55) + Math.floor(random() * 2)
        : base + Math.floor(random() * Math.min(2, span));
      if (get(x, y, z) !== CRAGSTONE) continue;
      set(x, y, z, warm ? EMBERSTONE : DEEPGLASS);
    }

    // The violet core: a handful of Coldfire pockets on the floor of the island, never in the middle
    // band, and never in the spawn column. Every island carries a few, so the Deepglass Pick always
    // has something to spend itself on.
    for (let i = 0; i < 12; i += 1) {
      const x = 4 + Math.floor(random() * (SIZE - 8));
      const z = 4 + Math.floor(random() * (SIZE - 8));
      const top = heights[z * SIZE + x];
      const base = bases[z * SIZE + x];
      if (base < 1 || top < 6) continue;
      if (Math.abs(x - centre) < 4 && Math.abs(z - centre) < 4) continue;
      const y = base + Math.floor(random() * Math.min(2, Math.max(1, top - base - 2)));
      if (get(x, y, z) !== CRAGSTONE) continue;
      set(x, y, z, COLDFIRE);
    }
  }

  /** One Cloudwood tree, shared by the groves and the landmark grove. */
  function plantTree(x, z, random) {
    const ground = topAt(x, z);
    if (ground < 3 || get(x, ground, z) !== MEADOW) return false;
    if (Math.abs(x - centre) < 3 && Math.abs(z - centre) < 3) return false;
    const trunk = 3 + Math.floor(random() * 2);
    for (let step = 1; step <= trunk; step += 1) {
      if (get(x, ground + step, z) !== AIR) return false;
      set(x, ground + step, z, CLOUDWOOD);
    }
    const crown = ground + trunk;
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) {
        if (ox !== 0 && oz !== 0) continue;
        if (get(x + ox, crown, z + oz) === AIR) set(x + ox, crown, z + oz, LEAFPUFF);
      }
    }
    if (get(x, crown + 1, z) === AIR) set(x, crown + 1, z, LEAFPUFF);
    return true;
  }

  /**
   * A sunken grotto: an open bowl cut two layers into the rock, its floor lined with Deepglass and a
   * ring of Coldfire, with two Sunshards set into its walls. It is low and near the rim on purpose, so
   * the sea finds it early: the cache is a gamble, not a vault.
   */
  function buildSunkenGrotto(random) {
    for (let attempt = 0; attempt < 140; attempt += 1) {
      const x = 4 + Math.floor(random() * (SIZE - 8));
      const z = 4 + Math.floor(random() * (SIZE - 8));
      if (Math.abs(x - centre) < 6 && Math.abs(z - centre) < 6) continue;
      const top = topAt(x, z);
      const base = bases[z * SIZE + x];
      if (top < 6 || base < 1 || top - base < 3) continue;
      const floor = base + 1;
      let carved = 0;
      for (let ox = -2; ox <= 2; ox += 1) {
        for (let oz = -2; oz <= 2; oz += 1) {
          if (Math.hypot(ox, oz) > 2.3) continue;
          for (let oy = 0; oy <= 2; oy += 1) {
            const cy = floor + oy;
            if (cy >= top) continue;
            if (get(x + ox, cy, z + oz) === AIR) continue;
            set(x + ox, cy, z + oz, AIR);
            carved += 1;
          }
        }
      }
      if (carved < 9) continue;
      // A stone lip and an ore-lined floor, so the bowl reads as a place the sea made, not a crater.
      for (let ox = -3; ox <= 3; ox += 1) {
        for (let oz = -3; oz <= 3; oz += 1) {
          if (Math.hypot(ox, oz) > 3.4) continue;
          if (get(x + ox, floor, z + oz) === AIR) set(x + ox, floor, z + oz, CRAGSTONE);
          if (Math.hypot(ox, oz) < 1.6) set(x + ox, floor, z + oz, DEEPGLASS);
        }
      }
      // Four Coldfire stones at the rim of the floor: the deep ore, visible from the grotto's lip.
      for (const [ox, oz] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
        set(x + ox, floor, z + oz, COLDFIRE);
      }
      // Two shards inside the walls: the cache that makes the grotto worth finding.
      for (const [ox, oz] of [[-2, 0], [2, 1]]) {
        const wx = x + ox;
        const wz = z + oz;
        if (get(wx, floor + 1, wz) === AIR) set(wx, floor + 1, wz, CRAGSTONE);
        placeShard(wx, floor + 1, wz);
      }
      landmarks.push({ name: 'Sunken Grotto', x, y: floor, z });
      return true;
    }
    return false;
  }

  /**
   * A Cloudwood spire: a cleared pad, a trunk seven to nine blocks tall and a two-layer puff crown,
   * with one Sunshard buried at its root. It is the tallest thing on most islands and the one landmark
   * a player can navigate by from anywhere on the meadow.
   */
  function buildCloudwoodSpire(random) {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const x = 5 + Math.floor(random() * (SIZE - 10));
      const z = 5 + Math.floor(random() * (SIZE - 10));
      if (Math.abs(x - centre) < 5 && Math.abs(z - centre) < 5) continue;
      const top = topAt(x, z);
      if (top < 7 || get(x, top, z) !== MEADOW) continue;
      // Clear a small pad so the trunk is not buried in an existing canopy.
      for (let ox = -2; ox <= 2; ox += 1) {
        for (let oz = -2; oz <= 2; oz += 1) {
          for (let y = top + 1; y <= top + 14; y += 1) {
            const type = get(x + ox, y, z + oz);
            if (type === CLOUDWOOD || type === LEAFPUFF) set(x + ox, y, z + oz, AIR);
          }
        }
      }
      const trunk = 7 + Math.floor(random() * 3);
      for (let step = 1; step <= trunk; step += 1) set(x, top + step, z, CLOUDWOOD);
      const crown = top + trunk;
      for (let ox = -2; ox <= 2; ox += 1) {
        for (let oz = -2; oz <= 2; oz += 1) {
          if (Math.hypot(ox, oz) > 2.4) continue;
          set(x + ox, crown, z + oz, LEAFPUFF);
          if (Math.hypot(ox, oz) <= 1.1) set(x + ox, crown + 1, z + oz, LEAFPUFF);
        }
      }
      placeShard(x, top - 2, z);
      landmarks.push({ name: 'Cloudwood Spire', x, y: crown, z });
      return true;
    }
    return false;
  }

  /**
   * Four named structures that make the island read as a place rather than a disc: a Cragstone arch
   * out on the rock, a Cloudwood grove with a buried cache of two Sunshards under it, the sunken
   * grotto and the Cloudwood spire. The deepest caves are named too. A player who learns the names
   * learns where to dig.
   */
  function buildLandmarks(random) {
    // The arch: two Cragstone legs and a lintel, on a solid enough column.
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const x = 5 + Math.floor(random() * (SIZE - 12));
      const z = 5 + Math.floor(random() * (SIZE - 12));
      if (Math.abs(x - centre) < 5 && Math.abs(z - centre) < 5) continue;
      if (x + 4 >= SIZE - 2 || z + 1 >= SIZE - 2) continue;
      const top = topAt(x, z);
      if (top < 7 || get(x, top, z) !== MEADOW) continue;
      if (topAt(x + 4, z) < 5) continue;
      for (let ox = 0; ox <= 4; ox += 1) {
        const ground = topAt(x + ox, z);
        if (ground < 4) break;
        for (let y = ground + 1; y <= ground + 3; y += 1) set(x + ox, y, z, ox === 0 || ox === 4 ? CRAGSTONE : AIR);
      }
      for (let ox = 0; ox <= 4; ox += 1) set(x + ox, top + 3, z, ox === 2 ? STEPSTONE : CRAGSTONE);
      landmarks.push({ name: 'Cragstone Arch', x: x + 2, y: top + 3, z });
      break;
    }

    // The grove: a cluster of Cloudwood with two shards buried under its floor.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const x = 6 + Math.floor(random() * (SIZE - 14));
      const z = 6 + Math.floor(random() * (SIZE - 14));
      if (Math.abs(x - centre) < 6 || Math.abs(z - centre) < 6) continue;
      if (topAt(x, z) < 8 || get(x, topAt(x, z), z) !== MEADOW) continue;
      let trees = 0;
      for (const [ox, oz] of [[0, 0], [2, 1], [1, 3], [-2, 2]]) {
        if (plantTree(x + ox, z + oz, random)) trees += 1;
      }
      if (trees < 1) continue;
      const floor = topAt(x, z) - 2;
      placeShard(x, floor, z);
      placeShard(x + 1, floor, z + 1);
      landmarks.push({ name: 'Cloudwood Grove', x, y: topAt(x, z), z });
      break;
    }

    // Guaranteed grove: if the random sites were all taken by the ordinary groves, clear one pad and
    // plant the landmark by hand. Every island should have the cache to find.
    if (!landmarks.some((entry) => entry.name === 'Cloudwood Grove')) {
      for (let x = 5; x < SIZE - 5; x += 1) {
        for (let z = 5; z < SIZE - 5; z += 1) {
          const top = topAt(x, z);
          if (top < 7 || get(x, top, z) !== MEADOW) continue;
          if (Math.abs(x - centre) < 5 && Math.abs(z - centre) < 5) continue;
          for (let ox = -1; ox <= 1; ox += 1) {
            for (let oz = -1; oz <= 1; oz += 1) {
              for (let y = top + 1; y <= top + 9; y += 1) {
                const type = get(x + ox, y, z + oz);
                if (type === CLOUDWOOD || type === LEAFPUFF) set(x + ox, y, z + oz, AIR);
              }
            }
          }
          for (let step = 1; step <= 4; step += 1) set(x, top + step, z, CLOUDWOOD);
          for (let ox = -1; ox <= 1; ox += 1) {
            for (let oz = -1; oz <= 1; oz += 1) {
              if (ox !== 0 && oz !== 0) continue;
              set(x + ox, top + 4, z + oz, LEAFPUFF);
            }
          }
          set(x, top + 5, z, LEAFPUFF);
          placeShard(x, top - 2, z);
          placeShard(x + 1, top - 2, z + 1);
          landmarks.push({ name: 'Cloudwood Grove', x, y: top, z });
          x = SIZE;
          break;
        }
      }
    }

    // The two new places this round: a grotto cache near the sea's reach and a spire over it. Both
    // are guaranteed by a plain scan if the random sites were all taken, so no island is without them.
    if (!buildSunkenGrotto(random)) {
      for (let x = 4; x < SIZE - 4; x += 1) {
        for (let z = 4; z < SIZE - 4; z += 1) {
          if (Math.abs(x - centre) < 6 && Math.abs(z - centre) < 6) continue;
          const top = topAt(x, z);
          const base = bases[z * SIZE + x];
          if (top < 6 || base < 1) continue;
          const floor = base + 1;
          for (let ox = -1; ox <= 1; ox += 1) {
            for (let oz = -1; oz <= 1; oz += 1) {
              for (let oy = 0; oy <= 1; oy += 1) set(x + ox, floor + oy, z + oz, AIR);
              set(x + ox, floor, z + oz, CRAGSTONE);
            }
          }
          set(x, floor, z, DEEPGLASS);
          placeShard(x - 1, floor, z);
          placeShard(x + 1, floor, z);
          landmarks.push({ name: 'Sunken Grotto', x, y: floor, z });
          x = SIZE;
          break;
        }
      }
    }
    if (!buildCloudwoodSpire(random)) {
      for (let x = 4; x < SIZE - 4; x += 1) {
        for (let z = 4; z < SIZE - 4; z += 1) {
          const top = topAt(x, z);
          if (top < 7 || get(x, top, z) !== MEADOW) continue;
          if (Math.abs(x - centre) < 4 && Math.abs(z - centre) < 4) continue;
          for (let step = 1; step <= 7; step += 1) set(x, top + step, z, CLOUDWOOD);
          for (let ox = -1; ox <= 1; ox += 1) {
            for (let oz = -1; oz <= 1; oz += 1) set(x + ox, top + 7, z + oz, LEAFPUFF);
          }
          set(x, top + 8, z, LEAFPUFF);
          landmarks.push({ name: 'Cloudwood Spire', x, y: top + 7, z });
          x = SIZE;
          break;
        }
      }
    }

    // The deepest hollow gets its name from what lines it, and the deep network gets its own: the
    // Coldfire core is a different place from the shallow glass.
    let deepest = null;
    let deepestShallow = null;
    for (const cave of caves) {
      if (cave.deep) {
        if (!deepest || cave.y < deepest.y) deepest = cave;
      } else if (!deepestShallow || cave.y < deepestShallow.y) {
        deepestShallow = cave;
      }
    }
    if (deepestShallow) {
      landmarks.push({ name: 'Deepglass Hollow', x: deepestShallow.x, y: deepestShallow.y, z: deepestShallow.z });
    }
    if (deepest) landmarks.push({ name: 'Coldfire Deep', x: deepest.x, y: deepest.y, z: deepest.z });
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
    landmarks.length = 0;
    caves.length = 0;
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

    // Caves before shards (never bury one in an already-hollow pocket), then the shallow groves,
    // then the two named landmarks, then the opening pit so the tutorial still wins the first view.
    carveCaves(random);
    carveDeepNetwork(random);
    seedOres(random);
    seedShards(random, shardCount);
    plantGroves(random);
    buildLandmarks(random);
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
    landmarks,
    caves,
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
    /**
     * Solid blocks that touch a living Sunshard face-to-face: the amber glint the renderer pulses.
     * This is the visible trail that leads a dig in without ever revealing a bearing.
     */
    shardVicinity() {
      const seen = new Set();
      const out = [];
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      for (const shard of shards) {
        if (!shard.alive) continue;
        for (const [dx, dy, dz] of dirs) {
          const x = shard.x + dx;
          const y = shard.y + dy;
          const z = shard.z + dz;
          if (get(x, y, z) === AIR) continue;
          const key = offset(x, y, z);
          if (seen.has(key)) continue;
          seen.add(key);
          out.push([x, y, z]);
        }
      }
      return out;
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
