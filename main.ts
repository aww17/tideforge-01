// Tideforge's hand-in, in Node 22 and nothing but the standard library. The game itself is game/:
// static files, one vendored three.js build, no network at runtime. This program copies game/ and
// screenshots/ beside itself into the output directory, then writes dossier.json using the kit's
// vendored make.fun library, so the dossier on disk is the one the gate would rebuild.
//
// The final round's entry is still Tideforge, but its voxel sandbox is deeper: two mining tiers
// (Emberstone, Deepglass) with a craftable Sunstone Pick, a cheaper Stepstone platform block, caves
// and two named landmarks under the island, amber glints beside buried Sunshards, and a HUD whose
// forge is always open with cost-and-count rows. The dossier text is built from game/ itself, so this
// preamble documents what the source now contains rather than adding metadata the gate cannot read.
//
//   node serve.ts                       play at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const gameSource = join(here, 'game');

mkdirSync(outputDir, { recursive: true });

// Preflight the page and the entry's own metadata before anything is copied: a missing index.html,
// or one over the gate's 1 MiB cap, is a refusal the builder would otherwise report far less clearly.
// The stage table and the shot list are checked too, because this hand-in now documents stages and
// hands in stills whose names shots.json promises.
const indexPath = join(gameSource, 'index.html');
if (!existsSync(indexPath)) throw new Error('game/index.html is missing: there is nothing to hand in');
const indexBytes = statSync(indexPath).size;
if (indexBytes > 1048576) throw new Error(`game/index.html is ${indexBytes} bytes, over the 1 MiB cap`);

// The gate's references row: the page may load only files inside game/ or data: URIs. Catch an
// accidental network reference here, where the filename is obvious, rather than at the gate.
const page = readFileSync(indexPath, 'utf8');
const referencePattern = /(?:src|href)\s*=\s*"([^"]+)"/g;
for (const match of page.matchAll(referencePattern)) {
  const reference = match[1];
  if (reference.startsWith('data:') || reference.startsWith('#')) continue;
  if (/^[a-z]+:/i.test(reference) || reference.startsWith('//')) {
    throw new Error(`game/index.html loads ${reference}: every reference must be a file under game/`);
  }
  // A relative reference has to resolve inside game/, or the page will 404 at the gate.
  const relative = reference.replace(/^\.\//, '').split(/[?#]/)[0];
  const resolved = resolve(gameSource, relative);
  if (!resolved.startsWith(resolve(gameSource) + sep) || !existsSync(resolved)) {
    throw new Error(`game/index.html references ${reference}, which is not a file under game/`);
  }
}

// Count the game's files the way the gate does, and refuse here rather than at the gate.
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}
const gameFiles = walk(gameSource);
let gameBytes = 0;
for (const file of gameFiles) gameBytes += statSync(file).size;
if (gameFiles.length > 993) throw new Error(`game/ has ${gameFiles.length} entries, over the gate's 993`);
if (gameBytes > 50331648) throw new Error(`game/ is ${gameBytes} bytes, over the gate's 48 MiB`);

// The game's difficulty ladder must still be in the source the dossier is built from: stages are the
// core of this round's entry, so a missing table is a refusal, not a surprise on the leaderboard.
const blocksSource = readFileSync(join(gameSource, 'src', 'blocks.js'), 'utf8');
if (!/export function stagePlan\(/.test(blocksSource)) {
  throw new Error('game/src/blocks.js has no stagePlan(): the stage ladder is missing');
}
// The round's mining ladder must be present too: the two ore tiers, the pick recipe and the break
// speeds are what the dossier's source outline now documents, so their absence is a refusal here.
for (const symbol of ['EMBERSTONE', 'DEEPGLASS', 'STEPSTONE', 'export function breakTime', "id: 'pick'"]) {
  if (!blocksSource.includes(symbol)) {
    throw new Error(`game/src/blocks.js is missing ${symbol}: the mining/crafting ladder is incomplete`);
  }
}
const worldSource = readFileSync(join(gameSource, 'src', 'world.js'), 'utf8');
if (!/shardVicinity/.test(worldSource) || !/buildLandmarks/.test(worldSource)) {
  throw new Error('game/src/world.js is missing caves, landmarks or the shard glints');
}

// shots.json is the contract for what was captured; every scene it names must actually be on disk.
const shotPlan = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
if (!Array.isArray(shotPlan) || shotPlan.length !== 4) {
  throw new Error(`shots.json lists ${Array.isArray(shotPlan) ? shotPlan.length : 0} scenes, but an entry hands in four`);
}

// Preflight the images too: an entry hands in three or four renders.
const sourceShots = join(here, 'screenshots');
const shotNames = existsSync(sourceShots)
  ? readdirSync(sourceShots).filter((name) => /\.(?:png|jpe?g)$/i.test(name)).sort()
  : [];
if (shotNames.length < 3 || shotNames.length > 4) {
  throw new Error(`screenshots/: ${shotNames.length} images, but an entry hands in 3 or 4`);
}
for (const scene of shotPlan) {
  if (!shotNames.includes(scene.name)) {
    throw new Error(`shots.json names ${scene.name}, but screenshots/${scene.name} does not exist`);
  }
}
for (const name of shotNames) {
  const bytes = statSync(join(sourceShots, name)).size;
  if (bytes > 262144) throw new Error(`screenshots/${name} is ${bytes} bytes, over the 256 KiB cap`);
  // A blank or broken frame is small; a real still of this game is not.
  if (bytes < 20000) throw new Error(`screenshots/${name} is only ${bytes} bytes: that is not a painted frame`);
}

/** The pixel size of a JPEG or PNG, read from its header, or null for anything else. */
function imageSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes.toString('ascii', 1, 4) === 'PNG') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1] as number;
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = bytes.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

// The stills must match the code they illustrate: each must be newer than the newest game source,
// and its long side must fit the 1280 capture while its short side stays readable at 480 or more.
let newestSource = 0;
for (const file of gameFiles) {
  if (/\.(?:html|js|json)$/i.test(file)) newestSource = Math.max(newestSource, statSync(file).mtimeMs);
}
for (const name of shotNames) {
  const file = join(sourceShots, name);
  if (statSync(file).mtimeMs < newestSource - 2000) {
    throw new Error(`screenshots/${name} is older than the newest game source: re-shoot it with node scripts/shoot.mjs`);
  }
  const dimensions = imageSize(readFileSync(file));
  if (!dimensions) throw new Error(`screenshots/${name} is not a readable JPEG or PNG`);
  const long = Math.max(dimensions.width, dimensions.height);
  const short = Math.min(dimensions.width, dimensions.height);
  if (long > 1280 || short < 480) {
    throw new Error(`screenshots/${name} is ${dimensions.width}x${dimensions.height}: long side must be <=1280 and short side >=480`);
  }
}

// Clear what this program owns before copying: a stale file would make the dossier on disk differ
// from the dossier the gate rebuilds from game/ and screenshots/.
const gameTarget = join(outputDir, 'game');
const shotsTarget = join(outputDir, 'screenshots');
for (const stale of [gameTarget, shotsTarget]) rmSync(stale, { recursive: true, force: true });
rmSync(join(outputDir, 'dossier.json'), { force: true });

cpSync(gameSource, gameTarget, { recursive: true });
mkdirSync(shotsTarget, { recursive: true });
cpSync(sourceShots, shotsTarget, { recursive: true });

// The scorer's caps, passed through unchanged: text_max_bytes shapes the dossier's bytes, and the
// rest refuse an entry the gate would refuse (over four screenshots, an image over 256 KiB, more
// than 993 game entries or 48 MiB of game).
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

writeFileSync(join(outputDir, 'dossier.json'), dossier);

// A short manifest of what was handed in, in the order the dossier treats the images.
console.log(`wrote ${join(outputDir, 'dossier.json')} (${dossier.byteLength} bytes)`);
console.log(`game/: ${gameFiles.length} files, ${(gameBytes / 1024).toFixed(0)} KiB, index.html ${indexBytes} bytes`);
console.log(`stages: ${shotPlan.map((scene) => `${scene.name} → stage ${scene.stage}`).join(', ')}`);
console.log('mining: Emberstone tier 2, Deepglass tier 3, Sunstone Pick (C) · building: Stepstone platform block (V)');
console.log(`hand-in: game/ and ${shotNames.length} screenshots (${shotNames.join(', ')})`);
console.log(`cover: ${shotNames[0]}`);
for (const name of shotNames) {
  const file = join(shotsTarget, name);
  const size = imageSize(readFileSync(file));
  console.log(`  ${relative(outputDir, file)}: ${statSync(file).size} bytes${size ? `, ${size.width}x${size.height}` : ''}`);
}
