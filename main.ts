// Tideforge's hand-in, in Node 22 and nothing but the standard library. The game itself is game/:
// static files, one vendored three.js build, no network at runtime. This program copies game/ and
// screenshots/ beside itself into the output directory, then writes dossier.json using the kit's
// vendored make.fun library, so the dossier on disk is the one the gate would rebuild.
//
//   node serve.ts                       play at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const gameSource = join(here, 'game');

mkdirSync(outputDir, { recursive: true });

// Preflight the page before anything is copied: a missing index.html, or one over the gate's 1 MiB
// cap, is a refusal the builder would otherwise report far less clearly.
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

// Preflight the images too: an entry hands in three or four renders.
const sourceShots = join(here, 'screenshots');
const shotNames = existsSync(sourceShots)
  ? readdirSync(sourceShots).filter((name) => /\.(?:png|jpe?g)$/i.test(name)).sort()
  : [];
if (shotNames.length < 3 || shotNames.length > 4) {
  throw new Error(`screenshots/: ${shotNames.length} images, but an entry hands in 3 or 4`);
}
for (const name of shotNames) {
  const bytes = statSync(join(sourceShots, name)).size;
  if (bytes > 262144) throw new Error(`screenshots/${name} is ${bytes} bytes, over the 256 KiB cap`);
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
console.log(`hand-in: game/ and ${shotNames.length} screenshots (${shotNames.join(', ')})`);
console.log(`cover: ${shotNames[0]}`);
for (const name of shotNames) {
  console.log(`  ${relative(outputDir, join(shotsTarget, name))}: ${statSync(join(shotsTarget, name)).size} bytes`);
}
