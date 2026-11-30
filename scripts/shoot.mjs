// Screenshots out of headless Edge, through the DevTools protocol. It waits for the page's own
// window.__shotReady signal, so a staged scene is captured only after it has painted.
//
//   node scripts/shoot.mjs                        every scene in shots.json, into screenshots/
//   node scripts/shoot.mjs <url> <out.jpg>        one page, as before
//   node scripts/shoot.mjs --base http://localhost:8080 --out screenshots --quality 90
//
// One browser is reused for a whole batch, which keeps the four stills consistent in renderer and
// profile and makes a re-shoot a single command.
//
// Each shot also reads back the page's own window.__shotMeta (stage, mode, shard goal, hint line,
// pick tier, structures built, tracker goal and whether the minimap is on the page), so a re-shoot
// prints what the still actually shows instead of trusting the file name. A capture over the gate's
// 256 KiB cap is a hard error here rather than a rejection at hand-in. `--only=3-dig` re-takes a
// single scene when one frame is all that changed.

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? fallback : argv[index + 1] ?? fallback;
};

const base = flag('base', 'http://localhost:8080');
const outDir = flag('out', 'screenshots');
const quality = Number(flag('quality', 90));
const extraWait = Number(flag('wait', 0));
const only = flag('only', null);

/** Either one explicit URL and file, or the whole shots.json list. */
function planShots() {
  // The first bare argument in URL position means single-shot mode: `shoot.mjs <url> <out.jpg>`.
  if (/^https?:/.test(argv[0] ?? '')) {
    return [{ url: argv[0], file: argv[1] ?? 'shot.jpg', width: 1280, height: 800 }];
  }

  const scenes = JSON.parse(readFileSync('shots.json', 'utf8'));
  return scenes
    .filter((scene) => !only || scene.name.includes(only))
    .map((scene) => {
      const [width, height] = String(scene.size ?? '1280x800').split('x').map(Number);
      return {
        url: `${base}/${scene.query}`,
        file: join(outDir, scene.name),
        width: width || 1280,
        height: height || 800,
        wait: Number(scene.wait ?? 0),
        stage: Number(scene.stage ?? 0),
        // A scene may ask for a slightly higher JPEG quality than the batch default (the two
        // screens with type in them do).
        quality: Number(scene.quality ?? 0) || quality,
        note: scene.note ?? '',
      };
    });
}

const shots = planShots();
if (shots.length === 0) {
  console.error(`no scenes matched --only=${only}`);
  process.exit(1);
}

// Wait for the static server rather than racing it: /__health is the server's own readiness probe.
async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${base}/__health`);
      if (response.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.error(`no server at ${base} — run \`node serve.ts\` first`);
  process.exit(1);
}

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = mkdtempSync(join(tmpdir(), 'tideforge-shoot-'));
const debugPort = 9400 + Math.floor(Math.random() * 300);

await waitForServer();
const browser = spawn(EDGE, [
  '--headless=new',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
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
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await response.json();
      const page = list.find((entry) => entry.type === 'page');
      if (page) return page;
    } catch {
      // the browser is still starting
    }
    await sleep(150);
  }
  throw new Error('headless browser never came up');
}

const page = await firstPage();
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
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const details = message.params.exceptionDetails;
    problems.push(`exception: ${details.exception?.description ?? details.text}`);
  }
  if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
    const text = message.params.args.map((arg) => arg.value ?? arg.description).join(' ');
    problems.push(`console.${message.params.type}: ${text}`);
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

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result.result?.value;
}

try {
  await send('Page.enable');
  await send('Runtime.enable');

  for (const shot of shots) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Page.navigate', { url: shot.url });

    // A staged shot raises __shotReady; a plain page is captured once it has finished loading.
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await sleep(100);
      const done = await evaluate('window.__shotReady === true'
        + ' || (window.__shotReady === undefined'
        + ' && document.readyState === "complete"'
        + ' && !new URLSearchParams(location.search).has("shot"))');
      if (done) break;
    }
    await sleep(700 + extraWait + (shot.wait ?? 0));

    const capture = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: shot.quality ?? quality,
      captureBeyondViewport: false,
    });
    const bytes = Buffer.from(capture.data, 'base64');
    writeFileSync(shot.file, bytes);
    // The hand-in gate refuses an image over 256 KiB; fail here, with the file name, instead.
    if (bytes.length > 262144) {
      throw new Error(`${shot.file} is ${bytes.length} bytes, over the 256 KiB screenshot cap`);
    }
    if (shot.width > 1280 || shot.height > 1280 || Math.min(shot.width, shot.height) < 480) {
      throw new Error(`${shot.file} is ${shot.width}x${shot.height}: outside the 1280/480 capture bounds`);
    }

    const title = await evaluate('document.title');
    const meta = await evaluate('JSON.stringify(window.__shotMeta ?? null)');
    const parsed = meta ? JSON.parse(meta) : null;
    const stageLine = parsed ? `stage ${parsed.stage}, ${parsed.mode}` : 'no stage metadata';
    console.log(`wrote ${shot.file} (${bytes.length} bytes, ${shot.width}x${shot.height}) from "${title}" — ${stageLine}`);
    if (shot.note) console.log(`  scene: ${shot.note}`);
    if (parsed?.hint) console.log(`  hint: ${parsed.hint}`);
    if (parsed?.pick) {
      console.log(`  pick: tier ${parsed.toolTier ?? 1}${parsed.deepPick ? ' (Deepglass)' : ''}`
        + ` · tower ${parsed.tower ?? 0} m · ${parsed.structures ?? 0} built · safe line +${parsed.safeLine ?? 0}`);
    }
    if (parsed) console.log(`  hud: minimap ${parsed.minimap ? 'on' : 'off'} · tracker "${parsed.tracker ?? '—'}" · shield ${parsed.shields ?? 0}`);
    // The fix round's key binding is part of the still's contract: a re-shoot that lost the Q row is
    // a mistake worth printing, not a detail to discover at hand-in.
    if (parsed && parsed.anchorKey !== 'Q') console.log('  warning: the forge panel is not showing Q for the Anchor');
    if (shot.stage && parsed && parsed.stage !== shot.stage) {
      console.log(`  warning: shots.json expects stage ${shot.stage}, the page staged ${parsed.stage}`);
    }
  }

  for (const problem of problems) console.log(`  ${problem}`);
} finally {
  socket.close();
  browser.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // profile cleanup is best effort
  }
}
