// One JPEG out of headless Edge, through the DevTools protocol. It waits for the page's own
// window.__shotReady signal, so a staged scene is captured only after it has painted.
//
// usage: node scripts/shoot.mjs <url> <out.jpg> [width] [height] [waitMs]

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, outFile, widthArg, heightArg, extraWaitArg] = process.argv.slice(2);
const width = Number(widthArg ?? 1280);
const height = Number(heightArg ?? 800);
const extraWait = Number(extraWaitArg ?? 0);

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = mkdtempSync(join(tmpdir(), 'tideforge-shoot-'));
const debugPort = 9400 + Math.floor(Math.random() * 300);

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
  `--window-size=${width},${height}`,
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
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url });

  // A staged shot raises __shotReady; a plain page is captured once it has finished loading.
  for (let attempt = 0; attempt < 160; attempt += 1) {
    await sleep(100);
    const done = await evaluate('window.__shotReady === true'
      + ' || (window.__shotReady === undefined'
      + ' && document.readyState === "complete"'
      + ' && !new URLSearchParams(location.search).has("shot"))');
    if (done) break;
  }
  await sleep(700 + extraWait);

  const capture = await send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 90,
    captureBeyondViewport: false,
  });
  const bytes = Buffer.from(capture.data, 'base64');
  writeFileSync(outFile, bytes);

  const title = await evaluate('document.title');
  console.log(`wrote ${outFile} (${bytes.length} bytes) from "${title}"`);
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
