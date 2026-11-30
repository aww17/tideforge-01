// The fifteen materials Tideforge is made of. There are no textures: every block carries a top, side
// and bottom colour, painted into the mesh as vertex colours, so a block reads as lit from above
// without a single image file. Sunshard, Sunstone and the three ores carry their own emissive glow.
//
// Mining is a tier ladder now, not a single tool: every block has a hardness, a tool scales the break
// time down, and the two deep ores refuse a weaker tool outright (the gate itself lives in ores.js,
// so the ore table and the gate cannot disagree). Stepstone is the cheap platform a climb is built
// from; Tidewall is the cheap wall the sea cannot melt; a Beacon Platform is a Sunstone pad that
// counts extra toward the Beacon's shield.
//
// Three of them behave differently from the rest:
//   Sunstone  the only block the tide cannot take. Any block you place above the waterline hardens
//             into it, and the forge makes more out of Cragstone and Loam.
//   Anchor    a forged block that holds its whole column for one rise, then is spent.
//   Sunshard  a run's objective, never a building material. A stage wants a full set of them.
//
// The stage table lives at the bottom: the one place that says how much harder each stage is.

import {
  COLDFIRE,
  DEEPGLASS,
  EMBERSTONE,
  ORES,
  breakScaleFor,
  oreGrade,
  pickRequiredFor,
} from './ores.js';

export { COLDFIRE, DEEPGLASS, EMBERSTONE };

export const AIR = 0;
export const MEADOW = 1;
export const LOAM = 2;
export const CRAGSTONE = 3;
export const SUNSHARD = 4;
export const CLOUDWOOD = 5;
export const LEAFPUFF = 6;
export const SUNSTONE = 7;
export const DROWNED = 8;
export const ANCHOR = 9;
export const STEPSTONE = 12;
// The building round adds two blocks with different jobs: a cheap wall the tide ignores, and a
// Sunstone pad that steadies the Beacon. The ore ids sit in ores.js and are re-exported above.
export const TIDEWALL = 13;
export const PLATFORM = 14;

/**
 * Indexed by block id, so BLOCK_TYPES[type] is the definition and AIR has none. The ids are not a
 * dense run any more (the ore rows are owned by ores.js), so the table is filled by id instead of by
 * array position: a gap can never shift a block's name onto its neighbour.
 */
export const BLOCK_TYPES = [];
const PALETTE = [
  { id: MEADOW, name: 'Meadow', top: 0x8cc257, side: 0x5f9440, bottom: 0x6f4628, glow: 0 },
  { id: LOAM, name: 'Loam', top: 0x8a5a34, side: 0x74472a, bottom: 0x5e3920, glow: 0 },
  { id: CRAGSTONE, name: 'Cragstone', top: 0x9b9ea6, side: 0x808289, bottom: 0x6b6d74, glow: 0 },
  { id: SUNSHARD, name: 'Sunshard', top: 0xffc84f, side: 0xf0a024, bottom: 0xd4861a, glow: 0.85 },
  { id: CLOUDWOOD, name: 'Cloudwood', top: 0xece0c2, side: 0xd8c7a2, bottom: 0xbfae88, glow: 0 },
  { id: LEAFPUFF, name: 'Leafpuff', top: 0x4ec9a4, side: 0x35a98a, bottom: 0x268870, glow: 0.06 },
  { id: SUNSTONE, name: 'Sunstone', top: 0xf7d070, side: 0xeab13d, bottom: 0xc9902a, glow: 0.4 },
  { id: DROWNED, name: 'Drowned Rock', top: 0x24505e, side: 0x1b4050, bottom: 0x142f3d, glow: 0 },
  { id: ANCHOR, name: 'Anchor', top: 0x8fa2a9, side: 0x5d7078, bottom: 0x3d4d56, glow: 0.14 },
  { id: STEPSTONE, name: 'Stepstone', top: 0xcfc7b0, side: 0xb0a58b, bottom: 0x8b8069, glow: 0 },
  { id: TIDEWALL, name: 'Tidewall', top: 0x7fb8b0, side: 0x5b928d, bottom: 0x3f6f6c, glow: 0.08 },
  { id: PLATFORM, name: 'Beacon Platform', short: 'Platform', top: 0xffe39a, side: 0xf3c352, bottom: 0xc79530, glow: 0.55 },
];

for (const def of PALETTE) BLOCK_TYPES[def.id] = def;

// The ore rows come straight out of ores.js: one table drives the palette, the hardness, the gate
// and the forge, so a new ore is added in one place.
for (const ore of ORES) {
  BLOCK_TYPES[ore.id] = {
    id: ore.id,
    name: ore.name,
    top: ore.top,
    side: ore.side,
    bottom: ore.bottom,
    glow: ore.glow,
  };
}

/**
 * How long one block of each material takes bare-handed, in seconds. The equipped tool scales this
 * down (see `breakTime`), which is the tool progression made audible and visible. Coldfire sits last
 * because it is the deepest, hardest row in the game.
 */
const HARDNESS = {
  [MEADOW]: 0.13,
  [LOAM]: 0.14,
  [CRAGSTONE]: 0.2,
  [SUNSHARD]: 0.16,
  [CLOUDWOOD]: 0.15,
  [LEAFPUFF]: 0.1,
  [SUNSTONE]: 0.26,
  [ANCHOR]: 0.22,
  [STEPSTONE]: 0.16,
  [TIDEWALL]: 0.18,
  [PLATFORM]: 0.3,
};
for (const ore of ORES) HARDNESS[ore.id] = ore.hardness;

/** Seconds one block takes with the equipped tool tier (0 bare hands, 1 Sunstone, 2 Deepglass). */
export function breakTime(type, tool = 0) {
  const base = HARDNESS[type] ?? 0.2;
  return Math.max(0.05, base * breakScaleFor(tool));
}

/** Whether a block is gated behind a pick of some tier. Kept for the older callers. */
export function needsPick(type) {
  return pickRequiredFor(type) > 0;
}

/** The tool tier a block demands before it will break: 0, 1 or 2. */
export function requiredToolTier(type) {
  return pickRequiredFor(type);
}

/** The mining grade of a block, used for the crack pitch, debris and the HUD line. */
export function oreTier(type) {
  return oreGrade(type);
}

/**
 * The hotbar, in order. The first ten are on the number row (0 selects the tenth); the last three
 * are reachable with the wheel. Tidewall and the Beacon Platform join the ore tiers here, so what
 * the forge makes is immediately placeable.
 */
export const PLACEABLE = [
  MEADOW, LOAM, CRAGSTONE, CLOUDWOOD, LEAFPUFF,
  STEPSTONE, TIDEWALL, EMBERSTONE, DEEPGLASS, COLDFIRE,
  SUNSTONE, PLATFORM, ANCHOR,
];

/** The three blocks that count as a "structure" on the HUD: a platform, a wall, a wall of steps. */
export const STRUCTURE_TYPES = new Set([STEPSTONE, TIDEWALL, PLATFORM, SUNSTONE]);

/** Stage 1's numbers. From stage 2 on, `stagePlan` is the source of truth. */
export const SHARD_GOAL = 6;

/** Sunshards buried in the island at the start of a run. Spares, so a loss of a few is survivable. */
export const SHARD_COUNT = 10;

/**
 * The difficulty ladder. Winning a stage does not end the run: it starts the next one, and this
 * table is what makes the next one harder. Each stage is a fresh island, so every number here is
 * per stage:
 *
 *   stage        1     2     3     4     5     ...
 *   tide (s)    45    35    28    25    22  (-3 each, never below 15)
 *   shards       6     7     8     9    10  (+1 each)
 *   charm (s)   20    15    12    11    10  (-1 each, never below 8)
 *   buried      10    11    12    13    14  (+1 each)
 *
 * Keeping it in one pure function means the HUD, the tide, the world and the checks all read the
 * same numbers, so no stage can drift out of step with its own rules.
 */
export function stagePlan(stage = 1) {
  const level = Math.max(1, Math.floor(stage));
  const base = Math.min(level, 3);
  const extra = Math.max(0, level - 3);
  return {
    stage: level,
    interval: base === 1 ? 45 : base === 2 ? 35 : Math.max(15, 28 - 3 * extra),
    shardGoal: base === 1 ? 6 : base === 2 ? 7 : 8 + extra,
    charmSeconds: base === 1 ? 20 : base === 2 ? 15 : Math.max(8, 12 - extra),
    shardCount: base === 1 ? 10 : base === 2 ? 11 : 12 + extra,
  };
}

export const CHARM_SECONDS = 20;

export function blockName(type) {
  const def = BLOCK_TYPES[type];
  return def ? def.name : 'Air';
}

/**
 * True for the blocks the tide leaves alone: Sunstone holds, Drowned Rock is already lost, Tidewall
 * is forged to shrug the sea off, and a Beacon Platform is Sunstone on a pad.
 */
export function tideProof(type) {
  return type === SUNSTONE || type === DROWNED || type === TIDEWALL || type === PLATFORM;
}

/**
 * What a block becomes when it is placed: above the current waterline it hardens into Sunstone,
 * which the tide cannot melt; at or below the waterline it stays what it was, and the next rise
 * will take it. Tidewall, Beacon Platform and Anchor are exceptions: all three are already
 * tide-proof, so hardening them would only trade their job for a block that merely survives.
 */
export function hardenedType(type, y, tideHeight) {
  if (type === ANCHOR || type === TIDEWALL || type === PLATFORM) return type;
  return y > tideHeight ? SUNSTONE : type;
}

/**
 * The hot/warm/cold band for a shard distance. Kept beside the stage table so the HUD's wording and
 * the game's hint pulse cannot disagree about what "close" means, and so no caller is tempted to
 * turn a distance into a direction.
 */
export function hintBand(blocks) {
  if (blocks <= 6) return 'hot';
  if (blocks <= 16) return 'warm';
  return 'cold';
}

/** One line describing a stage's rules, for the HUD and the hand-over card. */
export function stageRules(plan) {
  return `${plan.interval} s tide \u00b7 ${plan.shardGoal} Sunshards \u00b7 ${plan.charmSeconds} s charm`;
}
