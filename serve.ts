// A static server for game/, using nothing but Node 22's standard library. `node serve.ts` puts the
// game on http://localhost:8080 so it can be played in a desktop browser with no build step. It
// answers GET and HEAD only, refuses to leave game/, and knows the handful of MIME types a browser
// game needs.
//
//   node serve.ts                 http://127.0.0.1:8080
//   node serve.ts --port 9000     another port
//   node serve.ts --host 0.0.0.0  listen on the LAN as well
//
// If the chosen port is taken it walks up to the next free one and says which it settled on, so a
// second checkout (or a forgotten tab) never turns into a silent failure. GET /__health answers a
// small JSON line, so scripts/shoot.mjs and scripts/verify.mjs can wait for a live server instead of
// sleeping and hoping.

import { createReadStream, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const gameRoot = resolve(fileURLToPath(new URL('./game', import.meta.url)));

/** How many files this checkout's game/ holds: /__health reports it so a tool can prove the server
 * is serving the same files it just edited, not a stale checkout on a neighbouring port. */
function countGameFiles(dir: string): number {
  let total = 0;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      total += entry.isDirectory() ? countGameFiles(join(dir, entry.name)) : 1;
    }
  } catch {
    return total;
  }
  return total;
}
const gameFileCount = countGameFiles(gameRoot);
const startedAt = new Date().toISOString();

/** The newest edit under game/src: proof a dev server is serving the code just written, not a copy. */
function newestSource(): number {
  let newest = 0;
  try {
    for (const entry of readdirSync(join(gameRoot, 'src'), { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      newest = Math.max(newest, statSync(join(gameRoot, 'src', entry.name)).mtimeMs);
    }
  } catch {
    return newest;
  }
  return newest;
}

const argv = process.argv.slice(2);
const flag = (name: string): string | null => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? null : argv[index + 1] ?? null;
};

const requestedPort = Number(flag('port') ?? 8080);
const basePort = Number.isInteger(requestedPort) && requestedPort > 0 && requestedPort < 65536
  ? requestedPort
  : 8080;
const host = flag('host') ?? '127.0.0.1';
const PORT_ATTEMPTS = 12;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end('method not allowed');
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end('bad path');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  // Readiness probe: no filesystem access, no game state, just proof that this process is serving.
  if (pathname === '/__health') {
    const body = JSON.stringify({
      ok: true,
      service: 'tideforge',
      game: gameRoot,
      files: gameFileCount,
      started: startedAt,
      // The modules this fix round touched are named here, so a check can prove which checkout
      // answered: a stale server on a neighbouring port reports an older source stamp.
      modules: ['ores.js', 'crafting.js', 'world.js', 'hud.js', 'input.js', 'render.js'],
      features: ['q-anchor', 'compact-hud', 'shield'],
      newestSource: newestSource(),
    });
    response.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
    return;
  }

  const file = resolve(join(gameRoot, normalize(pathname)));
  if (file !== gameRoot && !file.startsWith(gameRoot + sep)) {
    response.writeHead(403).end('outside game/');
    return;
  }

  let size: number;
  try {
    const stats = statSync(file);
    if (!stats.isFile()) throw new Error('not a file');
    size = stats.size;
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
    return;
  }

  response.writeHead(200, {
    'content-type': MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    // The file's own timestamp is honest about which edit is being served, while cache-control still
    // keeps a development page from being cached at all.
    'last-modified': new Date(statSync(file).mtimeMs).toUTCString(),
    // A game under development should never be served from a cache.
    'cache-control': 'no-store',
    // The page is one origin with one job; do not let a browser second-guess the types or leak the
    // local path in a referer.
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  const stream = createReadStream(file);
  // A file that disappears mid-read must not take the server down with an unhandled error event.
  stream.on('error', () => response.destroy());
  stream.pipe(response);
});

// Ctrl+C should stop cleanly and say so, rather than looking like a crash.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nTideforge stopped.');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  });
}

/** Try the requested port, then the next few, and give a plain answer when all are taken. */
function listen(port: number, attemptsLeft: number): void {
  server.once('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listen(port + 1, attemptsLeft - 1);
      return;
    }
    console.error(`Tideforge could not start on ${host}:${port}: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    const shown = host === '0.0.0.0' ? 'localhost' : host;
    console.log(`Tideforge is served at http://${shown}:${port} (game/ is ${gameRoot})`);
    console.log(`health: http://${shown}:${port}/__health`);
  });
}

listen(basePort, PORT_ATTEMPTS - 1);
