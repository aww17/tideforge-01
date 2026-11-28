// Boot and the one loop: read the input, advance the game, move the camera, paint the frame.
// ?seed=N fixes the island; ?shot=title|play|shard|beacon stages a still instead and sets
// window.__shotReady once it has painted.

import { createAudio } from './audio.js';
import { MODE_LOST, MODE_PLAY, MODE_TITLE, MODE_WON, createGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { EYE_HEIGHT } from './player.js';
import { createRender } from './render.js';
import { stageShot } from './shots.js';
import { createWorld } from './world.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam >>> 0 : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('view');
const world = createWorld(seed);
const render = createRender(canvas, world);
const audio = createAudio();
const hud = createHud();
const game = createGame({ world, render, audio, hud });
// Handy for the browser console and for the build's own checks; the game never depends on it.
window.__tideforge = { game, world, render, seed };

function fit() {
  render.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', fit);
fit();

function runShot(name) {
  stageShot(name, game);
  let painted = 0;
  function paint() {
    render.camera.updateMatrixWorld();
    render.updateSea(0);
    render.render(0);
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const pause = document.createElement('div');
  pause.id = 'pause';
  pause.className = 'screen hidden';
  pause.innerHTML = '<div class="card"><div class="eyebrow">Tideforge</div><h2 style="margin:0 0 8px">Paused</h2>'
    + '<p style="margin:0 0 18px;color:rgba(255,240,220,0.8)">The tide waits while your cursor is free.</p>'
    + '<button class="cta" type="button" id="resume">Click to resume</button></div>';
  document.body.appendChild(pause);
  const resume = pause.querySelector('#resume');
  pause.style.zIndex = '9';

  const begin = () => {
    audio.unlock();
    game.start();
    input.lock();
  };
  document.getElementById('play').addEventListener('click', begin);
  document.getElementById('restart').addEventListener('click', begin);
  resume.addEventListener('click', () => input.lock());
  canvas.addEventListener('mousedown', () => {
    if (!input.locked && (game.run.mode === MODE_PLAY || game.run.mode === MODE_TITLE)) input.lock();
  });

  let last = performance.now();
  let clock = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt;

    const mode = game.run.mode;
    const look = input.takeLook();
    const slot = input.takeSlot();
    const breaking = input.takeBreak();
    const placing = input.takePlace();
    if (input.takeMute()) hud.setMuted(audio.toggleMute());

    if (input.takeRestart() && (mode === MODE_WON || mode === MODE_LOST)) begin();

    if (mode === MODE_PLAY && !input.locked) {
      pause.classList.remove('hidden');
    } else {
      pause.classList.add('hidden');
    }

    const frozen = mode === MODE_PLAY && !input.locked;
    if (!frozen) {
      game.update(dt, {
        look,
        slot,
        move: input.move(),
        jump: input.jump(),
        break: breaking,
        place: placing,
      });
    }

    if (game.run.mode === MODE_TITLE) {
      const camera = render.camera;
      camera.rotation.order = 'YXZ';
      const angle = clock * 0.075;
      camera.position.set(world.size * 0.5 + Math.cos(angle) * 50, 26, world.size * 0.5 + Math.sin(angle) * 50);
      camera.lookAt(world.size * 0.5, 6, world.size * 0.5);
    } else {
      const player = game.player;
      const camera = render.camera;
      camera.rotation.order = 'YXZ';
      camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
    }

    render.updateSea(dt);
    render.updateEffects(dt);
    render.render(clock);
  }

  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
