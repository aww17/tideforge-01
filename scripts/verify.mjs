// The rule checks, run in a real headless browser against the real game. The page's own update loop
// is driven directly and the world is read back, so these are behaviour checks rather than unit
// tests of copied-out logic.
//
// usage: node scripts/verify.mjs [url]

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const targetUrl = process.argv[2] ?? 'http://localhost:8080/?seed=7';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = mkdtempSync(join(tmpdir(), 'tideforge-verify-'));
const debugPort = 9700 + Math.floor(Math.random() * 200);

const browser = spawn(EDGE, [
  '--headless=new',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--window-size=1280,800',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function firstPage() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      const page = list.find((entry) => entry.type === 'page');
      if (page) return page;
    } catch {
      // the browser is still coming up
    }
    await sleep(150);
  }
  throw new Error('browser never started');
}

const page = await firstPage();
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const pageErrors = [];
const consoleErrors = [];

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const details = message.params.exceptionDetails;
    pageErrors.push(details.exception?.description ?? details.text);
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
  }
});

function send(method, params = {}) {
  const id = nextId;
  nextId += 1;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

// Runs inside the page. Everything below uses game.update with synthetic controls, so it exercises
// the shipped rules without needing a keyboard or a mouse.
const CHECKS = `(() => {
  const { game, world, render } = window.__tideforge;
  const { CRAGSTONE, LOAM, CLOUDWOOD, SUNSHARD, SUNSTONE } = {
    CRAGSTONE: 3, LOAM: 2, CLOUDWOOD: 5, SUNSHARD: 4, SUNSTONE: 7,
  };
  const results = [];
  const idle = {
    look: { x: 0, y: 0 }, move: { forward: 0, strafe: 0 }, jump: false,
    break: false, place: false, raise: false, slot: -1, craft: null, charm: false,
  };
  const step = (frames, extra = {}) => {
    for (let i = 0; i < frames; i += 1) game.update(1 / 60, { ...idle, ...extra });
  };
  const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail: String(detail) });
  const countType = (type) => {
    let total = 0;
    world.eachSolid((x, y, z, found) => { if (found === type) total += 1; });
    return total;
  };

  game.audio.toggleMute();          // keep the checks silent; the rules do not read mute
  game.start();
  check('start enters play', game.run.mode === 'play', game.run.mode);
  check('island holds ten or more Sunshards', world.aliveShards() >= 10, world.aliveShards());

  // The walker settles onto the island instead of sinking through it.
  const startY = game.player.y;
  step(90);
  check('walker stands on ground', game.player.onGround && Math.abs(game.player.y - startY) < 0.5, game.player.y.toFixed(2));

  // The tide is silent until the 45 s mark, then rises exactly one layer and eats it.
  step(Math.ceil(42 * 60));
  check('no rise before 45 s', game.tide.state.height === 0, game.tide.state.height);
  check('sea sits at the clock', Math.abs(render.tideTarget - 0) < 0.01, render.tideTarget);
  step(Math.ceil(2.2 * 60));
  check('rise at 45 s', game.tide.state.height === 1, game.tide.state.height);
  check('sea climbs with the tide', Math.abs(render.tideTarget - 1) < 0.01, render.tideTarget);
  let naturalLeft = 0;
  world.layer(1, (x, y, z, type) => { if (type !== SUNSTONE && type !== 8) naturalLeft += 1; });
  check('layer 1 is drowned rock', naturalLeft === 0, naturalLeft + ' left');
  let drownedRock = 0;
  world.layer(1, (x, y, z, type) => { if (type === 8) drownedRock += 1; });
  check('the drowned layer stays as terrain', drownedRock > 30, drownedRock + ' blocks');

  // Sunstone is tide-proof: a placed Sunstone survives the layer melting around it.
  world.set(3, 13, 3, SUNSTONE);
  game.tide.meltLayer(13);
  check('Sunstone is tide-proof', world.get(3, 13, 3) === SUNSTONE, world.get(3, 13, 3));

  // A Sunshard still in a layer the tide takes is drowned, and the run knows it.
  world.set(5, 14, 5, SUNSHARD);
  world.shards.push({ x: 5, y: 14, z: 5, alive: true });
  const aliveBefore = world.aliveShards();
  game.tide.meltLayer(14);
  check('tide drowns a buried Sunshard', world.get(5, 14, 5) !== SUNSHARD && world.aliveShards() === aliveBefore - 1, world.aliveShards());

  // Breaking a Sunshard removes it and scores a point.
  const shard = world.shards.find((entry) => entry.alive);
  const shardsBefore = game.run.shards;
  for (let y = shard.y + 1; y <= shard.y + 4; y += 1) world.set(shard.x, y, shard.z, 0);
  game.player.x = shard.x + 0.5;
  game.player.y = shard.y + 3;
  game.player.z = shard.z + 0.5;
  game.player.yaw = 0;
  game.player.pitch = -1.5;
  step(1, { break: true });
  check('breaking a Sunshard scores', game.run.shards === shardsBefore + 1 && world.get(shard.x, shard.y, shard.z) === 0, game.run.shards);

  // Placing above the waterline hardens into Sunstone and spends one block from the hotbar.
  game.start();
  game.player.y = world.topAt(18, 18) + 4.5;
  game.player.x = 18.5;
  game.player.z = 18.5;
  game.player.yaw = 0;
  game.player.pitch = -0.9;
  step(30);
  const sunstoneBefore = countType(SUNSTONE);
  const meadowBefore = game.inventory[1];
  step(1, { place: true });
  const sunstoneAfter = countType(SUNSTONE);
  check('placing above the waterline makes Sunstone', sunstoneAfter > sunstoneBefore && game.inventory[1] === meadowBefore - 1, sunstoneAfter + ' vs ' + sunstoneBefore);

  // The forge: Z turns mined Cragstone and Loam into a tide-proof block.
  game.start();
  const crag = game.inventory[CRAGSTONE];
  const loam = game.inventory[LOAM];
  step(1, { craft: 'sunstone' });
  check('forge makes Sunstone from Cragstone and Loam',
    game.inventory[SUNSTONE] === 2 && game.inventory[CRAGSTONE] === crag - 3 && game.inventory[LOAM] === loam - 1,
    game.inventory[SUNSTONE] + ' sunstone');

  // The charm: X forges one, T spends it and the whole clock stops.
  const loamTwo = game.inventory[LOAM];
  const wood = game.inventory[CLOUDWOOD];
  step(1, { craft: 'charm' });
  check('forge makes a Tide Charm', game.run.charms === 1 && game.inventory[LOAM] === loamTwo - 4 && game.inventory[CLOUDWOOD] === wood - 2, game.run.charms);
  const clockBefore = game.tide.state.elapsed;
  step(1, { charm: true });
  step(Math.ceil(2 * 60));
  check('the Tide Charm holds the clock still',
    game.run.charms === 0 && game.tide.state.held > 0 && Math.abs(game.tide.state.elapsed - clockBefore) < 1e-6,
    'held ' + game.tide.state.held.toFixed(1));

  // Build up: F stacks the selected block under the player and lifts them one block.
  game.start();
  game.player.x = 18.5;
  game.player.z = 18.5;
  game.player.y = world.topAt(18, 18) + 1.02;
  game.player.vy = 0;
  step(20);
  const yBefore = game.player.y;
  const blocksBefore = game.inventory[1];
  step(1, { raise: true });
  check('F builds a block under the player', game.player.y > yBefore + 0.6 && game.inventory[1] === blocksBefore - 1,
    game.player.y.toFixed(2) + ' vs ' + yBefore.toFixed(2));

  // The Beacon stays cold until six Sunshards are in hand, then wins the run.
  game.start();
  const beacon = render.beacon;
  game.player.x = beacon.x + 0.5;
  game.player.y = beacon.y - 1.6;
  game.player.z = beacon.z + 0.5;
  game.player.vy = 0;
  game.setShards(3);
  step(1);
  check('a cold Beacon does not win', game.run.mode === 'play', game.run.mode);
  game.setShards(6);
  step(1);
  check('six shards light the Beacon', game.run.mode === 'won', game.run.mode + ' score ' + game.run.score);
  check('win screen shown', !document.getElementById('end').classList.contains('hidden'));
  check('win screen shows the restart', !!document.getElementById('restart'));

  // The sea ends the run, and a restart gives a fresh island.
  game.start();
  step(Math.ceil(50 * 60));
  check('the sea has risen by 50 s', game.tide.state.height === 1, game.tide.state.height);
  game.player.y = game.tide.state.height - 2;
  step(1);
  check('submerged ends the run', game.run.mode === 'lost', game.run.mode);
  check('lose screen shown', !document.getElementById('end').classList.contains('hidden'));
  game.start();
  check('restart resets the run',
    game.run.mode === 'play' && game.run.shards === 0 && game.tide.state.height === 0 && game.run.elapsed === 0,
    game.run.mode);

  // Losing every remaining shard ends the run instead of leaving a dead end.
  game.start();
  for (const entry of world.shards) entry.alive = false;
  game.setShards(0);
  step(1);
  check('too few shards left ends the run', game.run.mode === 'lost', game.run.mode + ' ' + game.run.endReason);

  // A restart rebuilds the identical island from the seed.
  game.start();
  const firstSignature = [];
  world.eachSolid((x, y, z, type) => { if (firstSignature.length < 40) firstSignature.push(x + ',' + y + ',' + z + ',' + type); });
  game.start();
  const secondSignature = [];
  world.eachSolid((x, y, z, type) => { if (secondSignature.length < 40) secondSignature.push(x + ',' + y + ',' + z + ',' + type); });
  check('restart rebuilds the same island', firstSignature.join('|') === secondSignature.join('|'));

  return results;
})()`;

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: targetUrl });

  let ready = false;
  for (let attempt = 0; attempt < 140 && !ready; attempt += 1) {
    await sleep(150);
    const probe = await send('Runtime.evaluate', { expression: '!!window.__tideforge', returnByValue: true });
    ready = probe.result?.value === true;
  }

  const evaluated = await send('Runtime.evaluate', {
    expression: CHECKS,
    returnByValue: true,
    awaitPromise: true,
  });
  if (evaluated.exceptionDetails) {
    const details = evaluated.exceptionDetails;
    console.log(`CHECK FAILED TO RUN: ${details.exception?.description ?? details.text}`);
    process.exitCode = 1;
  }
  const results = evaluated.result?.value ?? [];

  let failures = 0;
  for (const row of results) {
    console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.name}${row.detail ? `  (${row.detail})` : ''}`);
    if (!row.ok) failures += 1;
  }
  for (const problem of pageErrors) console.log(`  page error: ${problem}`);
  for (const problem of consoleErrors) console.log(`  console error: ${problem}`);
  if (pageErrors.length + consoleErrors.length > 0) failures += 1;
  console.log(failures === 0
    ? `all ${results.length} checks passed, no page or console errors`
    : `${failures} failure(s) across ${results.length} checks`);
  if (failures > 0) process.exitCode = 1;
} finally {
  socket.close();
  browser.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // best effort
  }
}
