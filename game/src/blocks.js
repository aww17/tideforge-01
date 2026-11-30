// The twelve materials Tideforge is made of. There are no textures: each block carries a top, side
// and bottom colour, painted into the mesh as vertex colours, so a block reads as lit from above
// without a single image file. Sunshard and Sunstone add a little emissive glow of their own, and
// the two mining tiers this round adds glow with them: Emberstone warm, Deepglass cold.
//
// Mining is now a tier ladder: every block carries a hardness, the Sunstone Pick multiplies it down,
// and Deepglass refuses a bare hand outright. Stepstone is the cheap platform block a tower is
// actually built out of.
//
// Three of them behave differently from the rest:
//   Sunstone  the only block the tide cannot take. Any block you place above the waterline
//             hardens into it, and the forge makes more out of Cragstone and Loam.
//   Anchor    a forged block that holds its whole column for one rise, then is spent. It is the
//             one thing a player can spend to stop the sea taking a tower's footing.
//   Sunshard  a run's objective, never a building material. A stage wants a full set of them.

// It also owns the stage table below: the one place that says how much harder each stage is.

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
// The deeper-mining tiers this round adds: a warm mid-layer ore, a rare low-layer glass, and the
// cheap platform block every tower is actually built out of.
export const EMBERSTONE = 10;
export const DEEPGLASS = 11;
export const STEPSTONE = 12;

/** Indexed by block id, so BLOCK_TYPES[type] is the definition and AIR has none. */
export const BLOCK_TYPES = [
  null,
  { id: MEADOW, name: 'Meadow', top: 0x8cc257, side: 0x5f9440, bottom: 0x6f4628, glow: 0 },
  { id: LOAM, name: 'Loam', top: 0x8a5a34, side: 0x74472a, bottom: 0x5e3920, glow: 0 },
  { id: CRAGSTONE, name: 'Cragstone', top: 0x9b9ea6, side: 0x808289, bottom: 0x6b6d74, glow: 0 },
  { id: SUNSHARD, name: 'Sunshard', top: 0xffc84f, side: 0xf0a024, bottom: 0xd4861a, glow: 0.85 },
  { id: CLOUDWOOD, name: 'Cloudwood', top: 0xece0c2, side: 0xd8c7a2, bottom: 0xbfae88, glow: 0 },
  { id: LEAFPUFF, name: 'Leafpuff', top: 0x4ec9a4, side: 0x35a98a, bottom: 0x268870, glow: 0.06 },
  { id: SUNSTONE, name: 'Sunstone', top: 0xf7d070, side: 0xeab13d, bottom: 0xc9902a, glow: 0.4 },
  { id: DROWNED, name: 'Drowned Rock', top: 0x24505e, side: 0x1b4050, bottom: 0x142f3d, glow: 0 },
  { id: ANCHOR, name: 'Anchor', top: 0x8fa2a9, side: 0x5d7078, bottom: 0x3d4d56, glow: 0.14 },
  { id: EMBERSTONE, name: 'Emberstone', top: 0xd8733f, side: 0xb4552e, bottom: 0x8a3d20, glow: 0.32 },
  { id: DEEPGLASS, name: 'Deepglass', top: 0x8fe0f0, side: 0x47a9cd, bottom: 0x236f92, glow: 0.5 },
  { id: STEPSTONE, name: 'Stepstone', top: 0xcfc7b0, side: 0xb0a58b, bottom: 0x8b8069, glow: 0 },
];

/**
 * How long one block of each material takes in the hand, in seconds. The Sunstone Pick scales this
 * down (see `breakTime`), which is the tool progression made audible and visible: a pick swings
 * faster and rings higher. Deepglass sits last because it cannot be broken by hand at all.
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
  [EMBERSTONE]: 0.26,
  [DEEPGLASS]: 0.34,
  [STEPSTONE]: 0.16,
};

/** What the Sunstone Pick multiplies a break time by: noticeably faster, never instant. */
export const PICK_SPEED = 0.45;

/** Seconds one block takes, with or without the pick. */
export function breakTime(type, hasPick = false) {
  const base = HARDNESS[type] ?? 0.2;
  return Math.max(0.05, base * (hasPick ? PICK_SPEED : 1));
}

/** Deepglass is the pick's gate: the lowest, richest layer will not yield to a bare hand. */
export function needsPick(type) {
  return type === DEEPGLASS;
}

/**
 * The mining tier of a block, used for the crack pitch, the debris burst and the HUD line: 1 is
 * ordinary rock and soil, 2 is the warm Emberstone band, 3 is the rare Deepglass and a Sunshard.
 */
export function oreTier(type) {
  if (type === DEEPGLASS || type === SUNSHARD) return 3;
  if (type === EMBERSTONE) return 2;
  return 1;
}

/**
 * Slots 1-7 of the hotbar. Sunstone and Anchor start empty: both are forged, not mined. Sunstone is
 * the block the tide cannot take, and the Anchor holds a whole column for a single rise.
 */
export const PLACEABLE = [
  MEADOW, LOAM, CRAGSTONE, CLOUDWOOD, LEAFPUFF,
  STEPSTONE, EMBERSTONE, DEEPGLASS, SUNSTONE, ANCHOR,
];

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

/**
 * The forge. Each recipe costs blocks you mined and hands back either a tide-proof block or a Tide
 * Charm, which holds the clock still for `heldSeconds`. Both are one keypress during play.
 */
export const RECIPES = [
  {
    id: 'sunstone',
    key: 'Z',
    name: 'Sunstone ×2',
    blurb: 'tide-proof block',
    cost: [[CRAGSTONE, 3], [LOAM, 1]],
    gives: { type: SUNSTONE, count: 2 },
  },
  {
    id: 'charm',
    key: 'X',
    name: 'Tide Charm',
    // The HUD rewrites the seconds for the current stage; this is stage 1's wording.
    blurb: 'holds the tide 20 s',
    cost: [[LOAM, 4], [CLOUDWOOD, 2]],
    gives: { charm: 1 },
  },
  {
    id: 'anchor',
    key: 'A',
    name: 'Anchor',
    blurb: 'holds one column for a rise',
    cost: [[CRAGSTONE, 2], [LOAM, 2]],
    gives: { type: ANCHOR, count: 1 },
  },
  {
    id: 'pick',
    key: 'C',
    name: 'Sunstone Pick',
    blurb: 'mines faster · required for Deepglass',
    cost: [[SUNSTONE, 1], [CLOUDWOOD, 2]],
    gives: { tool: 'pick' },
  },
  {
    id: 'stepstone',
    key: 'V',
    name: 'Stepstone ×6',
    blurb: 'cheap platform block',
    cost: [[CRAGSTONE, 2]],
    gives: { type: STEPSTONE, count: 6 },
  },
];

export const CHARM_SECONDS = 20;

export function blockName(type) {
  const def = BLOCK_TYPES[type];
  return def ? def.name : 'Air';
}

/** True for the blocks the tide leaves alone: Sunstone holds, and drowned rock is already lost. */
export function tideProof(type) {
  return type === SUNSTONE || type === DROWNED;
}

/**
 * What a block becomes when it is placed: above the current waterline it hardens into Sunstone,
 * which the tide cannot melt; at or below the waterline it stays what it was, and the next rise
 * will take it. An Anchor is the exception: it stays an Anchor so its column can be spared, because
 * hardening it would trade the one block that can stop a rise for a block that merely survives it.
 */
export function hardenedType(type, y, tideHeight) {
  if (type === ANCHOR) return ANCHOR;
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

/** Whether the inventory holds everything a recipe asks for. */
export function canAfford(recipe, inventory) {
  return recipe.cost.every(([type, count]) => (inventory[type] ?? 0) >= count);
}

/** A recipe's cost as "3 Cragstone + 1 Loam", for the forge panel and the HUD. */
export function costLabel(recipe) {
  return recipe.cost
    .map(([type, count]) => `${count} ${BLOCK_TYPES[type].name}`)
    .join(' + ');
}
