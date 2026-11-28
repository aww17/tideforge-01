// Tideforge's hand-in, in Node 22 and nothing but the standard library. The game itself is game/:
// static files, one vendored three.js build, no network at runtime. This program copies game/ and
// screenshots/ beside itself into the output directory, then writes dossier.json using the kit's
// vendored make.fun library, so the dossier on disk is the one the gate would rebuild.
//
//   node serve.ts                       play at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });

// Clear what this program owns before copying: a stale file would make the dossier on disk differ
// from the dossier the gate rebuilds from game/ and screenshots/.
const gameTarget = join(outputDir, 'game');
const shotsTarget = join(outputDir, 'screenshots');
for (const stale of [gameTarget, shotsTarget]) rmSync(stale, { recursive: true, force: true });
rmSync(join(outputDir, 'dossier.json'), { force: true });

cpSync(join(here, 'game'), gameTarget, { recursive: true });
mkdirSync(shotsTarget, { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), shotsTarget, { recursive: true });
}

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
console.log(`wrote ${join(outputDir, 'dossier.json')} (${dossier.byteLength} bytes)`);
