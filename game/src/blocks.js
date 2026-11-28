// Every block Tideforge knows, with its own name and a flat procedural palette (no textures).
// A block's top face reads brighter than its sides, its underside darker, so the low-poly shapes
// stay legible without any art files. Sunshard and Sunstone glow on their own.

export const AIR = 0;
export const MEADOW = 1;
export const LOAM = 2;
export const CRAGSTONE = 3;
export const SUNSHARD = 4;
export const CLOUDWOOD = 5;
export const LEAFPUFF = 6;
export const SUNSTONE = 7;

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

// The six blocks the hotbar offers, in slot order (1-6).
export const PLACEABLE = [MEADOW, LOAM, CRAGSTONE, CLOUDWOOD, LEAFPUFF, SUNSHARD];

export function blockName(type) {
  return type > 0 && BLOCK_TYPES[type] ? BLOCK_TYPES[type].name : 'Air';
}

/** A placed block above the waterline hardens into tide-proof Sunstone. */
export function hardenedType(type, y, tideHeight) {
  return y > tideHeight ? SUNSTONE : type;
}
