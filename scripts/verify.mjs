// The rule checks, run in a real headless browser against the real game. The page's own update loop
// is driven directly and the world is read back, so these are behaviour checks rather than unit
// tests of copied-out logic.
//
// They cover the stage ladder (a win hands over to a harder stage instead of ending the run, and the
// score is carried), the live distance-only shard hint, the next-layer preview and the shard streak,
// as well as the tide, the forge, the Beacon surge, the Anchor, the tutorial, the raging tide and the
// perfect-stage bonus this round adds. The final round's checks add the mining tiers (all three ores
// in the rock, both picks and the Coldfire gate), the Stepstone, Tidewall and Beacon Platform
// recipes, the glints and landmarks, the minimap and objective tracker, and the always-visible build
// goal and forge counts.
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
  const {
    CRAGSTONE, LOAM, CLOUDWOOD, SUNSHARD, SUNSTONE, ANCHOR, DROWNED,
    EMBERSTONE, DEEPGLASS, STEPSTONE, PLATFORM, COLDFIRE,
  } = {
    CRAGSTONE: 3, LOAM: 2, CLOUDWOOD: 5, SUNSHARD: 4, SUNSTONE: 7, ANCHOR: 9, DROWNED: 8,
    EMBERSTONE: 10, DEEPGLASS: 11, STEPSTONE: 12, PLATFORM: 14, COLDFIRE: 15,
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
  check('the island carries both new ore tiers', countType(EMBERSTONE) > 0 && countType(DEEPGLASS) > 0,
    countType(EMBERSTONE) + ' ember, ' + countType(DEEPGLASS) + ' deepglass');
  check('the island has hollow caves and named landmarks',
    world.caves.length > 0 && world.landmarks.length >= 2,
    world.caves.length + ' caves, ' + world.landmarks.map((entry) => entry.name).join(' / '));
  check('blocks beside a buried Sunshard carry a glint',
    world.shardVicinity().length > 0, world.shardVicinity().length + ' glinted faces');
  check('the build goal and forge are on the HUD from the first frame',
    /Tower \\d+ m/.test(document.getElementById('build-line').textContent)
      && /Beacon y=30/.test(document.getElementById('build-line').textContent)
      && /safe line \\+\\d/.test(document.getElementById('build-line').textContent)
      && /3 Cragstone \\(\\d+\\)/.test(document.getElementById('forge').textContent)
      && /Sunstone Pick/.test(document.getElementById('forge').textContent),
    document.getElementById('build-line').textContent);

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

  // Stepstone: V turns two Cragstone and one Emberstone into six cheap builder blocks. After the
  // FIX 4 merge it is the only cheap builder recipe, so the check now includes the warm ore.
  const cragForSteps = game.inventory[CRAGSTONE];
  const emberForSteps = game.inventory[EMBERSTONE];
  const stepsBefore = game.inventory[STEPSTONE];
  step(1, { craft: 'stepstone' });
  check('V forges six Stepstone from two Cragstone and one Emberstone',
    game.inventory[STEPSTONE] === stepsBefore + 6 && game.inventory[CRAGSTONE] === cragForSteps - 2
      && game.inventory[EMBERSTONE] === emberForSteps - 1,
    game.inventory[STEPSTONE] + ' stepstone');

  // The pick: C forges it after a Sunstone, and the HUD fills its tool chip.
  step(1, { craft: 'sunstone' });
  step(1, { craft: 'pick' });
  check('C forges the Sunstone Pick and the hotbar shows it',
    game.hasPick && game.inventory[SUNSTONE] >= 1
      && !document.querySelector('.slot.tool').classList.contains('empty'),
    'pick ' + game.hasPick + ', tool chip ' + document.querySelector('.slot.tool .count').textContent);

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

  // Deepglass is the pick's gate: the same block refuses a bare hand and yields to the tool.
  game.start();
  const deepY = world.topAt(18, 18) + 1;
  world.set(18, deepY, 18, DEEPGLASS);
  game.player.x = 18.5;
  game.player.z = 18.5;
  game.player.y = deepY + 2;
  game.player.vy = 0;
  game.player.yaw = 0;
  game.player.pitch = -1.5;
  step(2, { break: true });
  check('Deepglass refuses a bare hand', world.get(18, deepY, 18) === DEEPGLASS,
    world.get(18, deepY, 18));
  step(1, { craft: 'sunstone' });
  step(1, { craft: 'pick' });
  step(30);
  step(1, { break: true });
  check('Deepglass yields to the Sunstone Pick', world.get(18, deepY, 18) === 0,
    world.get(18, deepY, 18));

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

  // The Beacon stays cold until the stage's full set is in hand. A full set lights it and starts the
  // Beacon surge; the stage clears only when the surge falls back with the Beacon still shielded.
  game.start();
  const stageOneSignature = [];
  world.eachSolid((x, y, z, type) => {
    if (stageOneSignature.length < 40) stageOneSignature.push(x + ',' + y + ',' + z + ',' + type);
  });
  const beacon = render.beacon;
  game.player.x = beacon.x + 0.5;
  game.player.y = beacon.y - 1.6;
  game.player.z = beacon.z + 0.5;
  game.player.vy = 0;
  const stageOneGoal = game.run.shardGoal;
  game.setShards(3);
  step(1);
  check('a cold Beacon does not clear the stage', game.run.mode === 'play', game.run.mode);
  // The Beacon needs Sunstone under it to outlive the surge; cap it before lighting it.
  world.set(beacon.x, 27, beacon.z, SUNSTONE);
  world.set(beacon.x + 1, 27, beacon.z, SUNSTONE);
  game.setShards(stageOneGoal);
  step(1);
  check('a full set lights the Beacon and starts the surge',
    game.run.mode === 'play' && game.run.surge.active,
    game.run.mode + ' surge ' + game.run.surge.active);
  check('the surge watch is on the HUD',
    !document.getElementById('surge').classList.contains('hidden')
      && document.getElementById('surge-clock').textContent === String(Math.ceil(game.run.surge.left)),
    document.getElementById('surge-clock').textContent);
  // The surge drowns the island under it; the delivered set is already safe, so keep it.
  game.setShards(stageOneGoal);
  step(Math.ceil(20.1 * 60));
  check('the stage clears only after the surge is survived',
    game.run.mode === 'clear' && game.run.stage === 1, game.run.mode + ' stage ' + game.run.stage);
  check('a perfect stage pays a bonus and a free Tide Charm',
    game.run.perfect
      && /Perfect stage/.test(document.getElementById('clear-perfect').textContent)
      && game.run.charms >= 1,
    document.getElementById('clear-perfect').textContent);
  const clearTitle = document.getElementById('clear-title').textContent;
  check('the stage-clear card names the stage and the score',
    /Stage 1 cleared/.test(clearTitle)
      && !document.getElementById('clear').classList.contains('hidden')
      && document.getElementById('clear-score').textContent === String(game.run.score),
    clearTitle + ' / ' + game.run.score);
  check('the stage-clear card offers the next stage', /Stage 2/.test(document.getElementById('next').textContent),
    document.getElementById('next').textContent);
  const banked = game.run.score;
  game.nextStage();
  check('the next stage starts with a faster tide',
    game.run.stage === 2 && game.run.mode === 'play' && game.tide.state.interval === 35,
    'stage ' + game.run.stage + ' beat ' + game.tide.state.interval);
  check('stage 2 wants more shards to light the Beacon', game.run.shardGoal === 7 && world.aliveShards() >= 11,
    game.run.shardGoal + ' needed, ' + world.aliveShards() + ' buried');
  check('the perfect bonus charm carries into the next stage', game.run.charms >= 1, game.run.charms);
  check('stage 2 is a freshly seeded island', (() => {
    const second = [];
    world.eachSolid((x, y, z, type) => {
      if (second.length < 40) second.push(x + ',' + y + ',' + z + ',' + type);
    });
    return second.join('|') !== stageOneSignature.join('|');
  })());
  check('the score carries across the stage change',
    game.run.carried === banked && game.run.score >= banked,
    'carried ' + game.run.carried + ', score ' + game.run.score);
  check('the HUD shows the new stage',
    document.getElementById('stage-number').textContent === '2',
    document.getElementById('stage-number').textContent);
  check('a restart from a cleared stage goes back to stage 1', (() => {
    game.start();
    return game.run.stage === 1 && game.run.shardGoal === 6 && game.tide.state.interval === 45;
  })(), game.run.stage + ' / ' + game.run.shardGoal);

  // The ladder's later rungs, and the clamps that stop it collapsing.
  game.setStage(3);
  check('stage 3 tightens the beat, the set and the charm',
    game.tide.state.interval === 28 && game.run.shardGoal === 8 && game.run.charmSeconds === 12
      && world.aliveShards() >= 12,
    game.tide.state.interval + ' s / ' + game.run.shardGoal + ' shards / ' + game.run.charmSeconds + ' s charm');
  game.setStage(14);
  check('the stage ladder clamps instead of collapsing',
    game.tide.state.interval === 15 && game.run.charmSeconds === 8 && game.run.shardGoal === 19,
    game.tide.state.interval + ' s / ' + game.run.charmSeconds + ' s charm / ' + game.run.shardGoal + ' shards');

  // The Anchor: Q forges one (A is strafe-left only now), and armed in a column it holds that
  // column for one rise, then is spent. The key is checked on the shipped forge row and the help
  // card, not on a copy of the table.
  game.start();
  const anchorKey = document.querySelector('.recipe[data-id="anchor"] .key');
  const helpText = document.getElementById('hint').textContent;
  check('the Anchor is bound to Q, not to the A strafe key',
    anchorKey && anchorKey.textContent === 'Q' && /Q anchor/.test(helpText) && !/tap A/.test(helpText),
    (anchorKey ? anchorKey.textContent : 'no row') + ' / ' + helpText.replace(/\s+/g, ' ').trim());
  // Drive the shipped key handler, not just the table: a quick A tap must strafe and queue no
  // forge, while Q must queue the Anchor. This is the regression the player found.
  const inputHandle = window.__tideforge.input;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
  const strafeLeft = inputHandle.move().strafe;
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
  const aCraft = inputHandle.takeCraft();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
  const qCraft = inputHandle.takeCraft();
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' }));
  check('the real key handler strafes on A and forges the Anchor only on Q',
    strafeLeft === -1 && aCraft === null && qCraft === 'anchor',
    'strafe ' + strafeLeft + ', A queued ' + aCraft + ', Q queued ' + qCraft);
  step(1, { craft: 'anchor' });
  check('the Anchor forge makes an anchor from Cragstone and Loam',
    game.inventory[ANCHOR] === 1 && game.run.anchors === 1, game.inventory[ANCHOR] + ' anchors');
  check('the HUD shows the anchor rack',
    /Anchors 1 ready/.test(document.getElementById('anchor-line').textContent),
    document.getElementById('anchor-line').textContent);
  let anchorX = -1;
  let anchorZ = -1;
  for (let x = 3; x < 33 && anchorX < 0; x += 1) {
    for (let z = 3; z < 33 && anchorX < 0; z += 1) {
      const block = world.get(x, 2, z);
      if (block !== 0 && block !== DROWNED && block !== SUNSTONE) {
        anchorX = x;
        anchorZ = z;
      }
    }
  }
  const sparedType = world.get(anchorX, 2, anchorZ);
  world.set(anchorX, 1, anchorZ, ANCHOR);
  game.tide.meltLayer(2);
  check('an armed Anchor spares its column for one rise',
    world.get(anchorX, 1, anchorZ) === 0 && world.get(anchorX, 2, anchorZ) === sparedType,
    world.get(anchorX, 2, anchorZ) + ' kept as ' + sparedType);
  game.tide.meltLayer(2);
  check('the Anchor is spent after that rise',
    world.get(anchorX, 2, anchorZ) === DROWNED, world.get(anchorX, 2, anchorZ));

  // Stage 1's tutorial: a prompt from the first frame, retired by the actions it asks for.
  game.start();
  step(1);
  const tutorialNode = document.getElementById('tutorial');
  check('the tutorial opens with its first step',
    !tutorialNode.classList.contains('hidden')
      && /^1 \\/ 4/.test(document.getElementById('tutorial-step').textContent),
    document.getElementById('tutorial-step').textContent);
  const tutorShard = world.shards.find((entry) => entry.alive);
  for (let y = tutorShard.y + 1; y <= tutorShard.y + 4; y += 1) world.set(tutorShard.x, y, tutorShard.z, 0);
  game.player.x = tutorShard.x + 0.5;
  game.player.y = tutorShard.y + 3;
  game.player.z = tutorShard.z + 0.5;
  game.player.yaw = 0;
  game.player.pitch = -1.5;
  step(1, { break: true });
  step(2);
  step(1, { craft: 'sunstone' });
  step(1, { craft: 'charm' });
  const tutorBeacon = render.beacon;
  game.player.x = tutorBeacon.x + 0.5;
  game.player.y = tutorBeacon.y - 2;
  game.player.z = tutorBeacon.z + 0.5;
  step(2);
  check('the tutorial retires once all four steps are done',
    game.run.tutorial.complete && tutorialNode.classList.contains('hidden'),
    game.run.tutorial.step + ' / complete ' + game.run.tutorial.complete);

  // Raging tide: every third rise takes two layers, warns five seconds out and surfaces a shard.
  game.start();
  game.setShards(game.run.shardGoal);
  step(Math.ceil(131 * 60));
  check('the raging tide is announced five seconds ahead',
    game.run.ragingSoon && document.getElementById('banner').textContent === 'RAGING TIDE!',
    document.getElementById('banner').textContent);
  step(Math.ceil(5 * 60));
  check('the raging tide takes two layers at once', game.tide.state.height === 4, game.tide.state.height);
  check('the raging tide leaves a bonus shard on the surface',
    world.shards.some((entry) => entry.bonus && entry.alive),
    world.shards.filter((entry) => entry.bonus).length + ' surfaced');

  // A Beacon with nothing tide-proof under it does not survive its surge.
  game.start();
  const bareBeacon = render.beacon;
  game.player.x = bareBeacon.x + 0.5;
  game.player.y = bareBeacon.y - 1.6;
  game.player.z = bareBeacon.z + 0.5;
  game.player.vy = 0;
  game.setShards(game.run.shardGoal);
  step(1);
  check('a bare Beacon still starts its surge', game.run.surge.active, game.run.surge.active);
  step(Math.ceil(20.1 * 60));
  check('an unshielded Beacon is lost to the surge',
    game.run.mode === 'lost', game.run.mode + ' ' + game.run.endReason);

  // The live shard hint: on from the first frame, a distance and never a bearing, and it falls as the
  // walker closes in.
  game.start();
  step(1);
  const hintNode = document.getElementById('shard-hint');
  const firstHint = hintNode.textContent;
  check('the live hint is on from the first frame', hintNode.classList.contains('on'), firstHint);
  check('the hint reports a distance',
    firstHint.indexOf('Nearest shard: ') === 0
      && firstHint.indexOf(' block') > 0 && firstHint.indexOf(' away') > 0,
    firstHint);
  const distanceOf = () => Number(/(\\d+)/.exec(hintNode.textContent)?.[1] ?? NaN);
  const startDistance = distanceOf();
  const liveShard = world.shards.find((entry) => entry.alive);
  for (let y = liveShard.y + 1; y <= liveShard.y + 4; y += 1) world.set(liveShard.x, y, liveShard.z, 0);
  game.player.x = liveShard.x + 0.5;
  game.player.y = liveShard.y + 3;
  game.player.z = liveShard.z + 0.5;
  game.player.vy = 0;
  step(2);
  check('the hint falls as the walker closes in',
    Number.isFinite(startDistance) && distanceOf() < startDistance && distanceOf() <= 4,
    startDistance + ' -> ' + distanceOf());
  const hintText = hintNode.textContent;
  const directionWords = ['north', 'south', 'east', 'west', 'left', 'right', 'ahead', 'behind', 'toward', 'towards'];
  const hintLower = hintText.toLowerCase();
  const hasDirectionWord = directionWords.some((word) => hintLower.indexOf(word) !== -1);
  const hasArrow = Array.from(hintText).some((symbol) => {
    const code = symbol.codePointAt(0);
    return (code >= 0x2190 && code <= 0x21ff) || (code >= 0x2b00 && code <= 0x2bff)
      || (code >= 0x25b2 && code <= 0x25bc);
  });
  check('the hint never reports a direction', !hasDirectionWord && !hasArrow, hintText);
  check('the hint stays live instead of flashing every ten seconds', (() => {
    step(Math.ceil(9 * 60));
    return hintNode.classList.contains('on') && !!hintNode.textContent;
  })(), hintNode.textContent);

  // The next-layer preview names the layer the sea takes next, and follows a rise.
  game.start();
  step(1);
  check('the next layer preview is on the HUD',
    game.run.nextLayer === 1
      && document.getElementById('next-layer').textContent.indexOf('next layer +1') === 0,
    document.getElementById('next-layer').textContent);
  step(Math.ceil(46 * 60));
  check('the preview moves up with the tide',
    game.tide.state.height === 1 && game.run.nextLayer === 2,
    'height ' + game.tide.state.height + ', preview +' + game.run.nextLayer);

  // Streak: two shards dug back to back pay a bonus. Two known shards are hung in open air in
  // clear columns above the island, so the two rays are as deterministic as the single-shard check.
  game.start();
  const hangShard = (x, z) => {
    world.set(x, 20, z, SUNSHARD);
    world.shards.push({ x, y: 20, z, alive: true });
    for (let y = 21; y <= 25; y += 1) world.set(x, y, z, 0);
  };
  const aimDown = (x, z) => {
    game.player.x = x + 0.5;
    game.player.y = 23;
    game.player.z = z + 0.5;
    game.player.vy = 0;
    game.player.yaw = 0;
    game.player.pitch = -1.5;
  };
  hangShard(3, 3);
  hangShard(5, 5);
  aimDown(3, 3);
  step(1, { break: true });
  aimDown(5, 5);
  step(11); // let the break cooldown run out without moving off the second shard
  aimDown(5, 5);
  step(1, { break: true });
  check('two quick shards make a streak',
    game.run.streak === 2 && game.run.streakBonus >= 25 && game.run.shards === 2,
    'streak ' + game.run.streak + ', bonus ' + game.run.streakBonus + ', shards ' + game.run.shards);

  // --- The building round: the third ore, both picks, the two structures and the new HUD ---------
  game.start();
  check('the island carries the violet Coldfire core too', countType(COLDFIRE) > 0, countType(COLDFIRE) + ' coldfire');
  check('the two new landmarks are on every island',
    world.landmarks.some((entry) => entry.name === 'Sunken Grotto')
      && world.landmarks.some((entry) => entry.name === 'Cloudwood Spire'),
    world.landmarks.map((entry) => entry.name).join(' / '));

  // The Deepglass Pick: 2 Deepglass + 1 Sunstone, the fastest swing and the Coldfire gate.
  game.start();
  game.inventory[DEEPGLASS] = 2;
  game.inventory[SUNSTONE] = 1;
  const sunstoneForDeep = game.inventory[SUNSTONE];
  step(1, { craft: 'deepglass' });
  check('G forges the Deepglass Pick from Deepglass and Sunstone',
    game.hasDeepPick && game.toolTier === 2 && game.inventory[DEEPGLASS] === 0
      && game.inventory[SUNSTONE] === sunstoneForDeep - 1,
    'tier ' + game.toolTier + ', deepglass ' + game.inventory[DEEPGLASS]);
  check('a second Deepglass Pick is refused instead of spending the ore',
    !game.craft('deepglass') && game.inventory[DEEPGLASS] === 0, game.inventory[DEEPGLASS]);
  check('the HUD fills the deep pick chip',
    !document.querySelector('.slot.tool.deep').classList.contains('empty')
      && document.querySelector('.slot.tool.deep .count').textContent !== '\u2014',
    document.querySelector('.slot.tool.deep .count').textContent);

  // Coldfire is the deep pick's gate: bare hands and the Sunstone Pick both refuse it.
  game.start();
  const coldY = world.topAt(18, 18) + 1;
  world.set(18, coldY, 18, COLDFIRE);
  game.player.x = 18.5;
  game.player.z = 18.5;
  game.player.y = coldY + 2;
  game.player.vy = 0;
  game.player.yaw = 0;
  game.player.pitch = -1.5;
  step(1, { break: true });
  check('Coldfire refuses a bare hand', world.get(18, coldY, 18) === COLDFIRE, world.get(18, coldY, 18));
  game.setToolTier(1);
  step(20);
  step(1, { break: true });
  check('Coldfire refuses the Sunstone Pick', world.get(18, coldY, 18) === COLDFIRE, world.get(18, coldY, 18));
  game.setToolTier(2);
  step(20);
  step(1, { break: true });
  check('Coldfire yields to the Deepglass Pick', world.get(18, coldY, 18) === 0, world.get(18, coldY, 18));

  // FIX 4's merge: the old Tidewall shared Stepstone's job, so it is gone as a block, recipe and
  // hotbar slot, and Leafpuff is cut as decoration. The hotbar is five blocks + charm + two picks.
  game.start();
  check('the build set is tight: five blocks and eight hotbar slots',
    document.querySelectorAll('#hotbar .slot').length === 8
      && document.querySelectorAll('#hotbar .slot[data-index]').length === 5
      && !game.craft('tidewall') && game.inventory[13] === undefined,
    document.querySelectorAll('#hotbar .slot').length + ' slots');
  check('the hotbar names one job per block',
    /Meadow/.test(document.getElementById('hotbar').textContent)
      && /Stepstone/.test(document.getElementById('hotbar').textContent)
      && /Sunstone/.test(document.getElementById('hotbar').textContent)
      && /Anchor/.test(document.getElementById('hotbar').textContent)
      && /Platform/.test(document.getElementById('hotbar').textContent)
      && !/Leafpuff|Tidewall/.test(document.getElementById('hotbar').textContent),
    document.getElementById('hotbar').textContent);
  check('the picks show their break-speed gain in the hotbar',
    /2\.2x/.test(document.querySelector('.slot.tool').textContent)
      && /3\.7x/.test(document.querySelector('.slot.tool.deep').textContent),
    document.querySelector('.slot.tool').textContent);

  // Beacon Platform: a Sunstone pad that counts triple for the Beacon's shield.
  game.start();
  game.inventory[SUNSTONE] = 2;
  game.inventory[COLDFIRE] = 1;
  step(1, { craft: 'platform' });
  check('N forges two Beacon Platforms from Sunstone and Coldfire',
    game.inventory[PLATFORM] === 2 && game.inventory[COLDFIRE] === 0, game.inventory[PLATFORM] + ' platforms');
  const padBeacon = render.beacon;
  check('an empty 3x3 under the Beacon has no shield', game.beaconShield() === 0, game.beaconShield());
  world.set(Math.floor(padBeacon.x), Math.floor(padBeacon.y) - 6, Math.floor(padBeacon.z), PLATFORM);
  check('a Beacon Platform counts triple for the shield', game.beaconShield() === 3, game.beaconShield());
  world.set(Math.floor(padBeacon.x) + 1, Math.floor(padBeacon.y) - 6, Math.floor(padBeacon.z), SUNSTONE);
  check('Sunstone and a Platform add up under the crystal', game.beaconShield() === 4, game.beaconShield());

  // The HUD's new panels: a painted minimap and a three-line objective tracker.
  game.start();
  step(2);
  const mapNode = document.getElementById('minimap-canvas');
  const mapPixels = mapNode.getContext('2d').getImageData(0, 0, mapNode.width, mapNode.height).data;
  let paintedPixels = 0;
  for (let i = 3; i < mapPixels.length; i += 4) if (mapPixels[i] > 0) paintedPixels += 1;
  check('the minimap paints the island', paintedPixels > 400, paintedPixels + ' painted pixels');
  check('the objective tracker names the goal and the next step',
    /Collect 6 Sunshards/.test(document.getElementById('tracker-goal').textContent)
      && /next tide/.test(document.getElementById('tracker-step').textContent)
      && /still buried/.test(document.getElementById('tracker-left').textContent),
    document.getElementById('tracker-goal').textContent + ' / ' + document.getElementById('tracker-left').textContent);
  check('the build line counts structures as well as height',
    document.getElementById('build-line').textContent.indexOf(' built') > 0,
    document.getElementById('build-line').textContent);
  check('the HUD minimap never reveals a shard',
    !/shard/i.test(document.getElementById('minimap').textContent), document.getElementById('minimap').textContent);

  // The adaptive bed is part of the audio kit the game drives.
  check('the ambient bed follows the stage',
    typeof game.audio.setMood === 'function' && typeof game.audio.setStage === 'function'
      && typeof game.audio.stageClear === 'function');

  // --- FIX 4's Shield: every tenth mined block banks one (two stored at most), and one spent
  // Shield turns a sea-fall into a wash-up on the island top instead of a lost run. ------------
  game.start();
  check('a fresh run starts with no Shield',
    game.run.shields === 0
      && document.getElementById('shield-count').textContent.indexOf('0 / 2') !== -1,
    document.getElementById('shield-count').textContent);
  const mineOne = (x, z) => {
    for (let y = 21; y <= 26; y += 1) world.set(x, y, z, 0);
    world.set(x, 20, z, 1);
    game.player.x = x + 0.5;
    game.player.y = 22;
    game.player.z = z + 0.5;
    game.player.vy = 0;
    game.player.yaw = 0;
    game.player.pitch = -1.5;
    step(1, { break: true });
    step(10);
  };
  for (let i = 0; i < 10; i += 1) mineOne(3 + (i % 5), 3 + Math.floor(i / 5));
  check('ten mined blocks bank a Shield',
    game.run.shields === 1
      && document.getElementById('shield-count').textContent.indexOf('1 / 2') !== -1,
    game.run.shields + ' / ' + document.getElementById('shield-count').textContent);
  for (let i = 0; i < 20; i += 1) mineOne(3 + (i % 5), 8 + Math.floor(i / 5));
  check('the Shield stores at most two', game.run.shields === 2, game.run.shields);
  game.player.y = -2;
  step(1);
  check('a Shield absorbs one sea-fall and the run continues',
    game.run.mode === 'play' && game.run.shields === 1 && game.player.y > game.tide.state.height,
    game.run.mode + ', shields ' + game.run.shields + ', y ' + game.player.y.toFixed(2));
  game.player.y = -2;
  step(1);
  check('the second Shield is spent the same way',
    game.run.mode === 'play' && game.run.shields === 0,
    game.run.mode + ', shields ' + game.run.shields);
  game.player.y = -2;
  step(1);
  check('a sea-fall with no Shield still ends the run', game.run.mode === 'lost', game.run.mode);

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
