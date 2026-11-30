// Every ore Tideforge buries, in one table. The island is rock, soil and three kinds of ore, and the
// difference between them is a promise: a colour in the wall, a number on the hardness scale, and a
// tool tier you must have forged before the block will give. Keeping the promise here means the
// mesher, the miner, the forge and the HUD all read the same row instead of each inventing one.
//
// The ladder, from the meadow down:
//
//   Emberstone  tier 2  warm orange  mid rock              any tool, bare hands are enough
//   Deepglass   tier 3  cold cyan    bottom rock floors    needs the Sunstone Pick
//   Coldfire    tier 4  violet       the core, lowest rows needs the Deepglass Pick
//
// Each row also carries the forge it feeds. An ore that is only scenery is a missed chance: these
// three feed the cheap Stepstone, both picks and the Beacon Platform, so every ore has one job.

export const EMBERSTONE = 10;
export const DEEPGLASS = 11;
export const COLDFIRE = 15;

/**
 * The three tools, indexed by the tier the rest of the game stores in `toolTier`. Tier 0 is what you
 * have before the first forge: no haft, no reach bonus, and the slowest break in the game. The reach
 * and break scales are what a player actually feels, so they live beside the ores that require them.
 */
export const TOOL_TIERS = [
  {
    tier: 0,
    name: 'Bare Hands',
    key: null,
    reach: 6.5,
    breakScale: 1,
    blurb: 'slow, short, and Deepglass will not yield',
  },
  {
    tier: 1,
    name: 'Sunstone Pick',
    key: 'C',
    reach: 7.6,
    breakScale: 0.45,
    blurb: 'faster mining, one extra block of reach, Deepglass yields',
  },
  {
    tier: 2,
    name: 'Deepglass Pick',
    key: 'G',
    reach: 8.8,
    breakScale: 0.27,
    blurb: 'the fastest swing, the longest reach, and the only way through Coldfire',
  },
];

/** The three ores, with everything a caller might need to paint, grade or gate them. */
export const ORES = [
  {
    id: EMBERSTONE,
    name: 'Emberstone',
    tier: 2,
    tierName: 'warm band',
    band: 'mid',
    // Where in a column's thickness it is seeded, as a fraction from the base (0) to the crown (1).
    depthMin: 0.42,
    depthMax: 0.78,
    requiresPickTier: 0,
    hardness: 0.26,
    glow: 0.32,
    top: 0xd8733f,
    side: 0xb4552e,
    bottom: 0x8a3d20,
    blurb: 'the warm band in the middle rock; feeds Stepstone',
    forgeUses: ['stepstone'],
  },
  {
    id: DEEPGLASS,
    name: 'Deepglass',
    tier: 3,
    tierName: 'deep floor',
    band: 'floor',
    depthMin: 0,
    depthMax: 0.22,
    requiresPickTier: 1,
    hardness: 0.34,
    glow: 0.5,
    top: 0x8fe0f0,
    side: 0x47a9cd,
    bottom: 0x236f92,
    blurb: 'the cold glass lining the deepest floors; feeds both picks',
    forgeUses: ['pick', 'deepglass'],
  },
  {
    id: COLDFIRE,
    name: 'Coldfire',
    tier: 4,
    tierName: 'violet core',
    band: 'core',
    depthMin: 0,
    depthMax: 0.08,
    requiresPickTier: 2,
    hardness: 0.44,
    glow: 0.62,
    top: 0xe8b6ff,
    side: 0xb077e0,
    bottom: 0x7a4aa8,
    blurb: 'the violet core only a Deepglass Pick can read',
    forgeUses: ['platform'],
  },
];

/** The row for a block type, or null when the block is not an ore. */
export function oreDef(type) {
  return ORES.find((ore) => ore.id === type) ?? null;
}

export function isOre(type) {
  return oreDef(type) !== null;
}

/** GRADE for the crack pitch, the debris burst and the HUD line: 1 ordinary rock, 2/3/4 the ores. */
export function oreGrade(type) {
  const ore = oreDef(type);
  return ore ? ore.tier : 1;
}

/** The tool a block demands before it will break: 0 bare hands, 1 Sunstone, 2 Deepglass. */
export function pickRequiredFor(type) {
  const ore = oreDef(type);
  return ore ? ore.requiresPickTier : 0;
}

/**
 * Normalise whatever a caller has into a 0..2 tool tier. The boolean form is kept because the
 * earlier rounds passed `hasPick` around, and a boolean true is exactly one tier of pick.
 */
export function toolTierOf(tool) {
  if (tool === true) return 1;
  if (tool === false || tool == null) return 0;
  if (typeof tool === 'object') return toolTierOf(tool.tier);
  const value = Math.floor(Number(tool));
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(TOOL_TIERS.length - 1, value));
}

export function toolInfo(tool) {
  return TOOL_TIERS[toolTierOf(tool)];
}

export function toolName(tool) {
  return toolInfo(tool).name;
}

/** Reach from the eye to the crosshair's block, in blocks, for the equipped tier. */
export function reachFor(tool) {
  return toolInfo(tool).reach;
}

/** What a break time is multiplied by for the equipped tier. */
export function breakScaleFor(tool) {
  return toolInfo(tool).breakScale;
}

/** How many times faster the equipped pick breaks a block than bare hands. */
export function breakSpeedGain(tool) {
  return 1 / breakScaleFor(tool);
}

/** The same gain, worded for a chip or a recipe row: "2.2x". */
export function breakSpeedLabel(tool) {
  return `${breakSpeedGain(tool).toFixed(1)}x`;
}

/** Whether the equipped tool cuts this block at all. */
export function canMineWith(type, tool) {
  return toolTierOf(tool) >= pickRequiredFor(type);
}

/**
 * The line a refused break says. It names the block, the tool it wants and the forge key that makes
 * it, so a refusal is a next step instead of a wall.
 */
export function oreGateHint(type, tool) {
  const required = pickRequiredFor(type);
  if (toolTierOf(tool) >= required) return '';
  const name = oreDef(type)?.name ?? 'This rock';
  const wanted = TOOL_TIERS[required];
  return `${name} needs a ${wanted.name} — press ${wanted.key} in the forge`;
}

/** "Deepglass · tier 3 · Sunstone Pick" for a tooltip or the capture metadata. */
export function oreHint(type) {
  const ore = oreDef(type);
  if (!ore) return '';
  const wanted = ore.requiresPickTier === 0
    ? 'any tool'
    : TOOL_TIERS[ore.requiresPickTier].name;
  return `${ore.name} \u00b7 tier ${ore.tier} \u00b7 ${wanted}`;
}

/** The recipes this ore is an ingredient of, by id; the HUD and the dossier read it. */
export function oreForgeUses(type) {
  return oreDef(type)?.forgeUses ?? [];
}

/** True when the ore only appears in the bottom rows of a column. */
export function isDeepOre(type) {
  const ore = oreDef(type);
  return !!ore && ore.requiresPickTier > 0;
}

/** The deepest ore a tool tier can reach: the HUD's "next tool" line uses this. */
export function deepestOreFor(tool) {
  const tier = toolTierOf(tool);
  let best = null;
  for (const ore of ORES) {
    if (ore.requiresPickTier > tier) continue;
    if (!best || ore.tier > best.tier) best = ore;
  }
  return best;
}

/** The next ore a tool tier cannot cut yet, or null when everything yields. */
export function nextOreGate(tool) {
  const tier = toolTierOf(tool);
  let next = null;
  for (const ore of ORES) {
    if (ore.requiresPickTier <= tier) continue;
    if (!next || ore.requiresPickTier < next.requiresPickTier) next = ore;
  }
  return next;
}
