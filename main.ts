// Tideforge's hand-in (Node 22, standard library only). The game is game/: static files, one vendored
// three.js build and no network at runtime. This program copies game/ and screenshots/ beside it into
// the output directory, then writes dossier.json with the kit's vendored make.fun library so the
// judge reads the same summary the gate rebuilds.
//
//   node serve.ts                      play it at http://localhost:8080
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });

// Start from a clean slate: a stale file left in the output directory would make the dossier the
// gate rebuilds differ from the one written here.
const gameTarget = join(outputDir, 'game');
const shotTarget = join(outputDir, 'screenshots');
rmSync(gameTarget, { recursive: true, force: true });
rmSync(shotTarget, { recursive: true, force: true });
rmSync(join(outputDir, 'dossier.json'), { force: true });

cpSync(join(here, 'game'), gameTarget, { recursive: true });
mkdirSync(shotTarget, { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), shotTarget, { recursive: true });
}

// The scorer's own caps: the text budget shapes the bytes; the rest refuse an entry the gate would
// refuse (more than four screenshots or one over 256 KiB, more than 993 files in game/ or 48 MiB).
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`wrote ${join(outputDir, 'dossier.json')} (${dossier.byteLength} bytes)`);
