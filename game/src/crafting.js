// The forge, in one place. Every recipe Tideforge has, what it costs, what it hands back, the line it
// says and the sound it makes live here, so the rules, the always-open forge panel, the hotbar and the
// checks cannot drift apart. `game.js` owns the inventory and the run; this module owns the trade.
//
// The seven recipes, and why each exists:
//
//   Z Sunstone x2      3 Cragstone + 1 Loam        the only block the tide cannot take
//   X Tide Charm       4 Loam + 2 Cloudwood        stops the clock for the stage's charm time
//   Q Anchor           2 Cragstone + 2 Loam        spares one whole column for one rise
//   C Sunstone Pick    1 Sunstone + 2 Cloudwood    tier 1: breaks 2.2x faster, Deepglass yields
//   V Stepstone x6     2 Cragstone + 1 Emberstone  the one cheap builder (Tidewall merged in)
//   G Deepglass Pick   2 Deepglass + 1 Sunstone    tier 2: breaks 3.7x faster, Coldfire yields
//   N Beacon Platform  2 Sunstone + 1 Coldfire     a flat pad that steadies the Beacon's shield
//
// The two picks are the star of the ladder, so their rows state the break-speed gain in plain
// words rather than only naming the ore they unlock.
//
// A tool is permanent and is never traded twice: `forge` refuses a second copy of a pick the run
// already carries, and says so. Everything else stacks in the inventory.

import { BLOCK_TYPES, CHARM_SECONDS, PLACEABLE } from './blocks.js';
import { COLDFIRE, DEEPGLASS, TOOL_TIERS, toolTierOf } from './ores.js';

const CRAG = 3;
const LOAM = 2;
const WOOD = 5;
const EMBER = 10;
const SUNSTONE = 7;
const ANCHOR = 9;
const STEPSTONE = 12;
const PLATFORM = 14;

/** The break-speed gain of a pick tier, as the forge panel says it: "2.2x". */
const speedGain = (tier) => `${(1 / TOOL_TIERS[tier].breakScale).toFixed(1)}x`;

/**
 * Every recipe, in the forge panel's order: the two oldest first, then the mining and building tools
 * in the order a run tends to want them. `sound` names the audio call; `say` is the toast on success
 * (the charm's seconds are filled in at forge time).
 */
export const RECIPES = [
  {
    id: 'sunstone',
    key: 'Z',
    name: 'Sunstone \u00d72',
    blurb: 'tide-proof block',
    cost: [[CRAG, 3], [LOAM, 1]],
    gives: { type: SUNSTONE, count: 2 },
    sound: 'forgeClang',
    say: 'Forged Sunstone \u00d72',
  },
  {
    id: 'charm',
    key: 'X',
    name: 'Tide Charm',
    blurb: 'holds the tide 20 s',
    cost: [[LOAM, 4], [WOOD, 2]],
    gives: { charm: 1 },
    sound: 'forgeClang',
    say: 'Forged a Tide Charm',
  },
  {
    id: 'anchor',
    key: 'Q',
    name: 'Anchor',
    blurb: 'holds one column for a rise',
    cost: [[CRAG, 2], [LOAM, 2]],
    gives: { type: ANCHOR, count: 1 },
    sound: 'forgeClang',
    say: 'Forged an Anchor',
  },
  {
    id: 'pick',
    key: 'C',
    name: 'Sunstone Pick',
    blurb: `breaks ${speedGain(1)} faster \u00b7 required for Deepglass`,
    cost: [[SUNSTONE, 1], [WOOD, 2]],
    gives: { toolTier: 1 },
    sound: 'pickForged',
    say: 'Forged the Sunstone Pick \u2014 mine faster, and Deepglass will yield',
  },
  {
    id: 'stepstone',
    key: 'V',
    name: 'Stepstone \u00d76',
    blurb: 'cheap build \u00b7 hardens to Sunstone',
    cost: [[CRAG, 2], [EMBER, 1]],
    gives: { type: STEPSTONE, count: 6 },
    sound: 'forgeClang',
    say: 'Forged Stepstone \u00d76',
  },
  {
    id: 'deepglass',
    key: 'G',
    name: 'Deepglass Pick',
    blurb: `breaks ${speedGain(2)} faster \u00b7 required for Coldfire`,
    cost: [[DEEPGLASS, 2], [SUNSTONE, 1]],
    gives: { toolTier: 2 },
    sound: 'deepglassPickForged',
    say: 'Forged the Deepglass Pick \u2014 the violet Coldfire core will yield',
  },
  {
    id: 'platform',
    key: 'N',
    name: 'Beacon Platform',
    blurb: 'counts triple for the Beacon shield',
    cost: [[SUNSTONE, 2], [COLDFIRE, 1]],
    gives: { type: PLATFORM, count: 2 },
    sound: 'platformForged',
    say: 'Forged a Beacon Platform \u2014 it counts triple for the Beacon shield',
  },
];

export function recipeFor(id) {
  return RECIPES.find((recipe) => recipe.id === id) ?? null;
}

export function toolRecipe(tier) {
  const wanted = toolTierOf(tier);
  return RECIPES.find((recipe) => recipe.gives.toolTier === wanted) ?? null;
}

/** Whether the inventory holds everything a recipe asks for. */
export function canAfford(recipe, inventory) {
  return recipe.cost.every(([type, count]) => (inventory[type] ?? 0) >= count);
}

/** The ingredients the inventory is short of, as "2 Deepglass + 1 Sunstone". */
export function missingFor(recipe, inventory) {
  return recipe.cost
    .filter(([type, count]) => (inventory[type] ?? 0) < count)
    .map(([type, count]) => `${count - (inventory[type] ?? 0)} ${BLOCK_TYPES[type].name}`)
    .join(' + ');
}

/** A recipe's cost as "3 Cragstone + 1 Loam". */
export function costLabel(recipe) {
  return recipe.cost
    .map(([type, count]) => `${count} ${BLOCK_TYPES[type].name}`)
    .join(' + ');
}

/** A recipe's cost with the player's own counts beside each ingredient: "3 Cragstone (5)". */
export function costWithCounts(recipe, inventory) {
  return recipe.cost
    .map(([type, count]) => `${count} ${BLOCK_TYPES[type].name} (${inventory[type] ?? 0})`)
    .join(' + ');
}

/** The row's blurb, with the current stage's charm time filled in. */
export function blurbFor(recipe, charmSeconds = CHARM_SECONDS) {
  if (recipe.id !== 'charm') return recipe.blurb;
  return `holds the tide ${charmSeconds} s`;
}

/** How many of the forge's rows are affordable right now, for the panel's header and the checks. */
export function forgeable(inventory, toolTier = 0) {
  return RECIPES.filter((recipe) => canAfford(recipe, inventory)
    && !(recipe.gives.toolTier && recipe.gives.toolTier <= toolTierForSafe(toolTier))).length;
}

function toolTierForSafe(tool) {
  return toolTierOf(tool);
}

/**
 * Run one forge trade. Everything the forge needs from the run comes in through `ctx`, so this
 * function never reaches into the game: it reads the inventory, spends it, and calls back with the
 * result. The callbacks are small on purpose:
 *
 *   say(text, tone)        a toast
 *   sound(name)            one of audio's forge/deny calls
 *   equipTool(tier)        the game equips the new pick (and repaints the tool chips)
 *   selectType(type)       the game selects the block just forged in the hotbar
 *   addCharm(count)        the game banks a Tide Charm
 *
 * Returns { ok, recipe, message } so the caller can decide what to refresh.
 */
export function forge(id, ctx) {
  const {
    inventory,
    toolTier = 0,
    charmSeconds = CHARM_SECONDS,
    say = () => {},
    sound = () => {},
    equipTool = () => {},
    selectType = () => {},
    addCharm = () => {},
  } = ctx;

  const recipe = recipeFor(id);
  if (!recipe) return { ok: false, message: `No such recipe: ${id}` };

  // A pick is a permanent tool, not a stack: a second copy would spend rare ore for nothing. The
  // refusal is a real message, because the player asked for something the run already owns.
  if (recipe.gives.toolTier) {
    const owned = toolTierOf(toolTier);
    if (owned >= recipe.gives.toolTier) {
      const name = TOOL_TIERS[recipe.gives.toolTier].name;
      say(`Already carrying the ${name}`, 'info');
      return { ok: false, message: `Already carrying the ${name}` };
    }
  }

  if (!canAfford(recipe, inventory)) {
    const short = missingFor(recipe, inventory) || costLabel(recipe);
    const message = `${recipe.name}: need ${short}`;
    say(message, 'danger');
    sound('deny');
    return { ok: false, message };
  }

  for (const [type, count] of recipe.cost) inventory[type] -= count;

  if (recipe.gives.toolTier) {
    equipTool(recipe.gives.toolTier);
    sound(recipe.sound);
    say(recipe.say, 'good');
    return { ok: true, recipe, message: recipe.say };
  }

  if (recipe.gives.type !== undefined) {
    const type = recipe.gives.type;
    inventory[type] = Math.min(999, (inventory[type] ?? 0) + recipe.gives.count);
    selectType(type);
    sound(recipe.sound);
    const slot = PLACEABLE.indexOf(type);
    const key = slot >= 0 ? String(slot + 1) : null;
    const message = key
      ? `${recipe.say} \u2014 ${key} to place it`
      : `${recipe.say} \u2014 scroll the hotbar to it`;
    say(message, 'good');
    return { ok: true, recipe, message };
  }

  addCharm(recipe.gives.charm ?? 1);
  sound(recipe.sound);
  const message = `${recipe.say} \u2014 T holds the tide ${charmSeconds} s`;
  say(message, 'good');
  return { ok: true, recipe, message };
}

/** The forge's one-line summary for the dossier and the console: what is affordable right now. */
export function summary(inventory, toolTier = 0) {
  const ready = forgeable(inventory, toolTier);
  return `${ready}/${RECIPES.length} recipes ready \u00b7 cost (your count)`;
}
