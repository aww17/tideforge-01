// The floating island: a deterministic 36x36 voxel slab that hangs over the glowing sea, generated
// from a seed alone. It stores blocks in one flat Uint8Array and answers the few questions the rest
// of the game asks: what is at a cell, what is the highest solid cell in a column, and where the
// six Sunshards sit.

import { AIR, CRAGSTONE, CLOUDWOOD, LEAFPUFF, LOAM, MEADOW, SUNSHARD } from './blocks.js';

export const SIZE = 36;
export const MAX_Y = 48;
export const SEA_LEVEL = 0;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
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

function smooth(t) {
  return t * t * (3 - 2 * t);
}

/** Smooth value noise in [-1, 1], seeded: the island's shape never drifts between loads. */
function noise2(seed, x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = smooth(x - x0);
  const fz = smooth(z - z0);
  const a = hash2(seed, x0, z0);
  const b = hash2(seed, x0 + 1, z0);
  const c = hash2(seed, x0, z0 + 1);
  const d = hash2(seed, x0 + 1, z0 + 1);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return (top + (bottom - top) * fz) * 2 - 1;
}

export function createWorld(seed) {
  const cells = new Uint8Array(SIZE * SIZE * MAX_Y);
  const cliffSeed = (seed ^ 0x51ed270b) >>> 0;
  const shapeSeed = (seed ^ 0x2545f491) >>> 0;
  const centre = (SIZE - 1) / 2;
  const heights = new Int16Array(SIZE * SIZE);
  const bases = new Int16Array(SIZE * SIZE);
  const shards = [];
  const spawn = { x: centre + 0.5, y: 10, z: centre + 0.5 };

  const index = (x, y, z) => (y * SIZE + z) * SIZE + x;

  function get(x, y, z) {
    x |= 0;
    y |= 0;
    z |= 0;
    if (x < 0 || z < 0 || y < 0 || x >= SIZE || z >= SIZE || y >= MAX_Y) return AIR;
    return cells[index(x, y, z)];
  }

  function set(x, y, z, type) {
    x |= 0;
    y |= 0;
    z |= 0;
    if (x < 0 || z < 0 || y < 0 || x >= SIZE || z >= SIZE || y >= MAX_Y) return;
    cells[index(x, y, z)] = type;
  }

  function topAt(x, z) {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return -1;
    for (let y = MAX_Y - 1; y >= 0; y -= 1) if (get(x, y, z) !== AIR) return y;
    return -1;
  }

  function generate() {
    // A fresh generator each time: restarting must rebuild exactly the same island.
    const random = mulberry32(seed ^ 0x9e3779b9);
    cells.fill(AIR);
    shards.length = 0;
    let peak = 0;
    for (let x = 0; x < SIZE; x += 1) {
      for (let z = 0; z < SIZE; z += 1) {
        const dx = (x + 0.5 - centre) / (SIZE * 0.5);
        const dz = (z + 0.5 - centre) / (SIZE * 0.5);
        const radius = Math.sqrt(dx * dx + dz * dz);
        const angle = Math.atan2(dz, dx);
        // The rim wanders: a wobbling edge keeps the island from reading as a disc.
        const rim = 0.9 + 0.09 * noise2(shapeSeed, Math.cos(angle) * 2.1 + 4, Math.sin(angle) * 2.1 + 4);
        if (radius > rim) {
          heights[z * SIZE + x] = -1;
          bases[z * SIZE + x] = -1;
          continue;
        }
        const drop = Math.min(1, radius / rim);
        const lift = noise2(cliffSeed, x * 0.16, z * 0.16) * 1.5 + noise2(cliffSeed, x * 0.35 + 9, z * 0.35 + 9) * 0.7;
        const crown = 8.4 - 4.4 * Math.pow(drop, 1.5) + lift;
        const top = Math.max(4, Math.round(crown));
        const thickness = 2 + Math.round(7.2 * Math.pow(1 - drop, 1.35));
        const base = Math.max(1, top - thickness + 1);
        heights[z * SIZE + x] = top;
        bases[z * SIZE + x] = base;
        for (let y = base; y <= top; y += 1) {
          let type = CRAGSTONE;
          if (y === top) type = MEADOW;
          else if (y >= top - 1) type = LOAM;
          else if (y === base) type = CRAGSTONE;
          set(x, y, z, type);
        }
        peak = Math.max(peak, top);
      }
    }

    // Six Sunshards, set low in the rock (mostly the bottom three layers) and never at the very rim.
    const solidLow = [];
    for (let x = 2; x < SIZE - 2; x += 1) {
      for (let z = 2; z < SIZE - 2; z += 1) {
        const base = bases[z * SIZE + x];
        const top = heights[z * SIZE + x];
        if (base < 0) continue;
        for (let y = base; y <= Math.min(base + 2, top - 1); y += 1) solidLow.push([x, y, z]);
      }
    }
    for (let i = 0; i < 6 && solidLow.length > 0; i += 1) {
      const pick = Math.floor(random() * solidLow.length);
      const [x, y, z] = solidLow.splice(pick, 1)[0];
      set(x, y, z, SUNSHARD);
      shards.push({ x, y, z });
    }

    // Cloudwood groves: pale trunks carrying teal Leafpuff canopies.
    const groves = 6 + Math.floor(random() * 3);
    for (let i = 0; i < groves; i += 1) {
      const x = 5 + Math.floor(random() * (SIZE - 10));
      const z = 5 + Math.floor(random() * (SIZE - 10));
      const ground = topAt(x, z);
      if (ground < 3 || get(x, ground, z) !== MEADOW) continue;
      if (Math.abs(x - centre) < 3 && Math.abs(z - centre) < 3) continue;
      const trunk = 3 + Math.floor(random() * 2);
      for (let t = 1; t <= trunk; t += 1) set(x, ground + t, z, CLOUDWOOD);
      const canopy = ground + trunk;
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) {
          if (Math.abs(ox) + Math.abs(oz) > 1 && (ox !== 0 && oz !== 0)) continue;
          if (get(x + ox, canopy, z + oz) === AIR) set(x + ox, canopy, z + oz, LEAFPUFF);
        }
      }
      set(x, canopy + 1, z, LEAFPUFF);
    }

    // Spawn on the crown, as high as the middle of the island goes.
    const spawnTop = topAt(Math.floor(centre), Math.floor(centre));
    spawn.y = spawnTop + 1.2;
    spawn.x = centre + 0.5;
    spawn.z = centre + 0.5;
    return { peak, shards: shards.slice() };
  }

  const info = generate();

  return {
    size: SIZE,
    seed,
    spawn,
    shards: info.shards,
    peak: info.peak,
    get,
    set,
    topAt,
    solid(x, y, z) {
      return get(x, y, z) !== AIR;
    },
    reset() {
      const again = generate();
      spawn.y = topAt(Math.floor(centre), Math.floor(centre)) + 1.2;
      return again;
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
