// The seven materials Tideforge is made of. There are no textures: each block carries a top, side
// and bottom colour, painted into the mesh as vertex colours, so a block reads as lit from above
// without a single image file. Sunshard and Sunstone add a little emissive glow of their own.
//
// Two of them behave differently from the rest:
//   Sunstone  the only block the tide cannot take. Any block you place above the waterline
//             hardens into it, and the forge makes more out of Cragstone and Loam.
//   Sunshard  a run's objective, never a building material. Six of them light the Beacon.

export const AIR = 0;
export const MEADOW = 1;
export const LOAM = 2;
export const CRAGSTONE = 3;
export const SUNSHARD = 4;
export const CLOUDWOOD = 5;
export const LEAFPUFF = 6;
export const SUNSTONE = 7;
export const DROWNED = 8;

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
];

/**
 * Slots 1-6 of the hotbar. Sunstone is the last one and it starts empty: it is forged, not mined,
 * and it is the only block that holds when the sea reaches it from below.
 */
export const PLACEABLE = [MEADOW, LOAM, CRAGSTONE, CLOUDWOOD, LEAFPUFF, SUNSTONE];

/** Sunshards a run must carry to the Beacon. */
export const SHARD_GOAL = 6;

/** Sunshards buried in the island at the start of a run. Spares, so a loss of a few is survivable. */
export const SHARD_COUNT = 10;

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
    blurb: 'holds the tide 20 s',
    cost: [[LOAM, 4], [CLOUDWOOD, 2]],
    gives: { charm: 1 },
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
 * will take it.
 */
export function hardenedType(type, y, tideHeight) {
  return y > tideHeight ? SUNSTONE : type;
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
