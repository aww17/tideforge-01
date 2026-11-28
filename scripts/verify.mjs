// Rule checks in the real browser: drives the game's own update loop and reads the world back.
// usage: node scripts/verify.mjs [url]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:8080/?seed=7';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = mkdtempSync(join(tmpdir(), 'tideforge-verify-'));
const port = 9700 + Math.floor(Math.random() * 200);
const child = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function target() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((item) => item.type === 'page');
      if (page) return page;
    } catch {
      // still starting
    }
    await sleep(150);
  }
  throw new Error('browser never started');
}

const page = await target();
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let nextId = 1;
const pending = new Map();
const problems = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
    else entry.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') {
    problems.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId;
  nextId += 1;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});

const CHECK = `(() => {
  const { game, world } = window.__tideforge;
  const out = [];
  const idle = { look: { x: 0, y: 0 }, move: { forward: 0, strafe: 0 }, jump: false, break: false, place: false, slot: -1 };
  const step = (n, extra = {}) => { for (let i = 0; i < n; i += 1) game.update(1 / 60, { ...idle, ...extra }); };
  const check = (name, ok, detail = '') => out.push({ name, ok: !!ok, detail: String(detail) });

  game.start();
  check('start enters play', game.run.mode === 'play', game.run.mode);

  // Standing: the walker settles on the island instead of sinking.
  const startY = game.player.y;
  step(90);
  check('walker stands on ground', game.player.onGround && Math.abs(game.player.y - startY) < 0.5, game.player.y.toFixed(2));

  // The tide rises exactly on the 45 s mark and eats the layer.
  step(Math.ceil(42 * 60));
  check('no rise before 45 s', game.tide.state.height === 0, game.tide.state.height);
  step(Math.ceil(2.2 * 60));
  check('rise at 45 s', game.tide.state.height === 1, game.tide.state.height);
  let naturalLeft = 0;
  world.layer(1, (x, y, z, type) => { if (type !== 7) naturalLeft += 1; });
  check('layer 1 melted', naturalLeft === 0, naturalLeft + ' left');

  // A placed Sunstone in a live layer survives the tide.
  world.set(3, 13, 3, 7);
  game.tide.meltLayer(13);
  check('Sunstone is tide-proof', world.get(3, 13, 3) === 7, world.get(3, 13, 3));

  // Break a Sunshard: it leaves the world and scores.
  const shard = world.shards[0];
  const before = game.run.shards;
  for (let y = shard.y + 1; y <= shard.y + 4; y += 1) world.set(shard.x, y, shard.z, 0);
  game.player.x = shard.x + 0.5;
  game.player.y = shard.y + 3;
  game.player.z = shard.z + 0.5;
  game.player.yaw = 0;
  game.player.pitch = -1.5;
  step(1, { break: true });
  check('breaking a Sunshard scores', game.run.shards === before + 1 && world.get(shard.x, shard.y, shard.z) === 0, game.run.shards);

  // Place above the waterline: it hardens into Sunstone and the stock drops.
  game.start();
  const ground = world.topAt(18, 18);
  game.player.y = ground + 4.5;
  game.player.x = 18.5;
  game.player.z = 18.5;
  game.player.yaw = 0;
  game.player.pitch = -0.9;
  step(30);
  const sunstoneBefore = (() => { let n = 0; world.eachSolid((x, y, z, t) => { if (t === 7) n += 1; }); return n; })();
  const meadowBefore = game.inventory[1];
  step(1, { place: true });
  const sunstoneAfter = (() => { let n = 0; world.eachSolid((x, y, z, t) => { if (t === 7) n += 1; }); return n; })();
  check('placing above the waterline makes Sunstone', sunstoneAfter > sunstoneBefore && game.inventory[1] === meadowBefore - 1, sunstoneAfter + ' vs ' + sunstoneBefore);

  // Falling into the sea loses, and restart gives a fresh island.
  game.player.y = -1;
  step(1);
  check('sea ends the run', game.run.mode === 'lost', game.run.mode);
  const endShown = !document.getElementById('end').classList.contains('hidden');
  check('lose screen shown', endShown, endShown);
  game.start();
  check('restart resets the run', game.run.mode === 'play' && game.run.shards === 0 && game.tide.state.height === 0 && game.run.elapsed === 0, game.run.mode);

  // Touching the Beacon wins.
  const beacon = game.render.beacon;
  game.player.x = beacon.x + 0.5;
  game.player.y = beacon.y - 1.6;
  game.player.z = beacon.z + 0.5;
  game.player.vy = 0;
  step(1);
  check('Beacon wins the run', game.run.mode === 'won', game.run.mode + ' score ' + game.run.score);

  // Restart keeps the same island from the seed.
  game.start();
  const signature = [];
  world.eachSolid((x, y, z, t) => { if (signature.length < 40) signature.push(x + ',' + y + ',' + z + ',' + t); });
  game.start();
  const again = [];
  world.eachSolid((x, y, z, t) => { if (again.length < 40) again.push(x + ',' + y + ',' + z + ',' + t); });
  check('restart rebuilds the same island', signature.join('|') === again.join('|'));

  return out;
})()`;

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 120; i += 1) {
    await sleep(150);
    const ready = await send('Runtime.evaluate', { expression: '!!window.__tideforge', returnByValue: true });
    if (ready.result?.value) break;
  }
  const result = await send('Runtime.evaluate', { expression: CHECK, returnByValue: true, awaitPromise: true });
  const rows = result.result?.value ?? [];
  let failed = 0;
  for (const row of rows) {
    console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.name}${row.detail ? `  (${row.detail})` : ''}`);
    if (!row.ok) failed += 1;
  }
  for (const problem of problems) console.log(`  page error: ${problem}`);
  console.log(failed === 0 ? `all ${rows.length} checks passed` : `${failed} of ${rows.length} checks failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  socket.close();
  child.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // best effort
  }
}
