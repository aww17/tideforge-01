// The seven materials Tideforge is made of. There are no textures: each block carries a top, side
// and bottom colour, painted into the mesh as vertex colours, so a block reads as lit from above
// without a single image file. Sunshard and Sunstone add a little emissive glow of their own.

export const AIR = 0;
export const MEADOW = 1;
export const LOAM = 2;
export const CRAGSTONE = 3;
export const SUNSHARD = 4;
export const CLOUDWOOD = 5;
export const LEAFPUFF = 6;
export const SUNSTONE = 7;

/** Indexed by block id, so BLOCK_TYPES[type] is the definition and AIR has none. */
export const BLOCK_TYPES = [
  null,
  { id: MEADOW, name: 'Meadow', top: 0x8cc257, side: 0x5f9440, bottom: 0x6f4628, glow: 0 },
  { id: LOAM, name: 'Loam', top: 0x8a5a34, side: 0x74472a, bottom: 0x5e3920, glow: 0 },
  { id: CRAGSTONE, name: 'Cragstone', top: 0x9b9ea6, side: 0x808289, bottom: 0x6b6d74, glow: 0 },
  { id: SUNSHARD, name: 'Sunshard', top: 0xffc84f, side: 0xf0a024, bottom: 0xd4861a, glow: 0.7 },
  { id: CLOUDWOOD, name: 'Cloudwood', top: 0xece0c2, side: 0xd8c7a2, bottom: 0xbfae88, glow: 0 },
  { id: LEAFPUFF, name: 'Leafpuff', top: 0x4ec9a4, side: 0x35a98a, bottom: 0x268870, glow: 0.06 },
  { id: SUNSTONE, name: 'Sunstone', top: 0xf7d070, side: 0xeab13d, bottom: 0xc9902a, glow: 0.45 },
];

/** Slots 1-6 of the hotbar, in order: the six blocks a player may place. */
export const PLACEABLE = [MEADOW, LOAM, CRAGSTONE, CLOUDWOOD, LEAFPUFF, SUNSHARD];

export function blockName(type) {
  const def = BLOCK_TYPES[type];
  return def ? def.name : 'Air';
}

/**
 * What a block becomes when it is placed: above the current waterline it hardens into Sunstone,
 * which the tide cannot melt; at or below the waterline it stays what it was.
 */
export function hardenedType(type, y, tideHeight) {
  return y > tideHeight ? SUNSTONE : type;
}
