// Boot and the one loop. It reads the URL for a seed (or a screenshot scene), builds the world and
// the renderer, then either paints a staged still and raises window.__shotReady, or runs the game:
// collect input, advance the game, aim the camera, paint the frame. A stage-clear card is the one
// moment the loop takes an extra input: Enter (or the card's button) starts the next stage early.
//
// The loop is also where the sea is felt rather than read: the renderer's waterline is fed by the
// tide each frame, and a submerged camera tells the HUD to tint the whole screen.

import { createAudio } from './audio.js';
import { MODE_CLEAR, MODE_LOST, MODE_PLAY, MODE_TITLE, MODE_WON, createGame } from './game.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { EYE_HEIGHT } from './player.js';
import { createRender } from './render.js';
import { stageShot } from './shots.js';
import { createWorld } from './world.js';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedRaw = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedRaw) ? seedRaw >>> 0 : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('view');
const world = createWorld(seed);
const render = createRender(canvas, world);
const audio = createAudio();
const hud = createHud();
const game = createGame({ world, render, audio, hud });

// A handle for the console and the build's checks. The game itself never reads it.
window.__tideforge = { game, world, render, seed, audio, hud };

function fit() {
  render.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', fit);
fit();

function runShot(name) {
  stageShot(name, game);
  // A small, readable signature of the still for scripts/shoot.mjs: which stage it is, and what the
  // HUD's proximity line says. It never affects the frame.
  window.__shotMeta = {
    scene: name,
    stage: game.run.stage,
    mode: game.run.mode,
    shardGoal: game.run.shardGoal,
    hint: game.run.hintText || null,
    nextLayer: game.run.nextLayer,
    // The final round's new state, so a re-shoot prints what the still shows (tool in hand, tower
    // height) instead of only the stage and the hint.
    pick: game.run.hasPick,
    deepPick: game.run.hasDeepPick,
    toolTier: game.run.toolTier,
    tower: game.run.towerHeight,
    structures: game.run.structures,
    safeLine: game.run.safeLine,
    tracker: game.run.tracker ? game.run.tracker.goal : null,
    minimap: !!document.getElementById('minimap-canvas'),
    // The fix round: a re-shoot can prove the Shield readout and the Q binding are in the frame.
    shields: game.run.shields ?? 0,
    anchorKey: document.querySelector('.recipe[data-id="anchor"] .key')?.textContent ?? null,
  };
  let painted = 0;
  function paint() {
    render.camera.updateMatrixWorld();
    render.setSwing(0);
    render.updateSea(0);
    render.updateEffects(0);
    render.render(0);
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  // The console handle exposes the input too, so the checks can prove the real key handler sends A
  // to strafe and only Q to the Anchor forge (the FIX 1 regression).
  window.__tideforge.input = input;

  // A pause card, shown whenever a live run has lost the pointer lock.
  const pause = document.createElement('div');
  pause.id = 'pause';
  pause.className = 'screen hidden';
  pause.style.zIndex = '9';
  pause.innerHTML = '<div class="card"><div class="eyebrow">Tideforge</div>'
    + '<h2 style="margin:0 0 8px">Paused</h2>'
    + '<p style="margin:0 0 18px;color:rgba(255,240,220,0.8)">The tide waits while your cursor is free.</p>'
    + '<button class="cta" type="button" id="resume">Click to resume</button></div>';
  document.body.appendChild(pause);

  const resume = pause.querySelector('#resume');

  const begin = () => {
    audio.unlock();
    game.start();
    input.lock();
  };

  document.getElementById('play').addEventListener('click', begin);
  document.getElementById('restart').addEventListener('click', begin);
  document.getElementById('next').addEventListener('click', () => {
    game.nextStage();
    input.lock();
  });
  resume.addEventListener('click', () => input.lock());
  canvas.addEventListener('mousedown', () => {
    if (!input.locked && (game.run.mode === MODE_PLAY || game.run.mode === MODE_TITLE)) input.lock();
  });

  let last = performance.now();
  let clock = 0;
  let fpsClock = 0;
  let fpsFrames = 0;
  let slowFrames = 0;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const stats = { fps: 0, pixelRatio };
  window.__tideforge.stats = stats;

  // A tab that comes back from the background must not deliver one enormous delta frame.
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt;

    const mode = game.run.mode;
    const look = input.takeLook();
    const slot = input.takeSlot();
    const craft = input.takeCraft();
    const charm = input.takeCharm();
    if (input.takeMute()) hud.setMuted(audio.toggleMute());
    // The stage-clear card is a real screen with a button, so give the cursor back for it. Enter still
    // skips straight through, and the next lock is taken when play resumes.
    if (mode === MODE_CLEAR && input.locked) input.unlock();
    if (input.takeAdvance() && mode === MODE_CLEAR) {
      // Enter and the button are the same action, and both try to take the mouse back for play.
      game.nextStage();
      input.lock();
    }
    if (input.takeRestart() && (mode === MODE_WON || mode === MODE_LOST)) begin();

    const frozen = mode === MODE_PLAY && !input.locked;
    pause.classList.toggle('hidden', !frozen);

    if (!frozen) {
      game.update(dt, {
        look,
        slot,
        move: input.move(),
        jump: input.jump(),
        break: input.breaking,
        place: input.placing,
        sprint: input.sprint(),
        raise: input.raise(),
        craft,
        charm,
      });
    }

    // A cheap frame meter for the checks: no work when nobody is reading it.
    fpsFrames += 1;
    fpsClock += dt;
    if (fpsClock >= 1) {
      stats.fps = Math.round(fpsFrames / fpsClock);
      fpsFrames = 0;
      fpsClock = 0;
    }

    // Cheap insurance against a slow machine: after two seconds of long frames, render fewer pixels
    // rather than fewer frames. It never goes below 1:1, and it recovers the ratio on a fast machine
    // only by restarting the game, which is the right trade for a 45-second clock.
    slowFrames = dt > 1 / 40 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
    if (slowFrames > 120 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      render.setPixelRatio(pixelRatio);
      stats.pixelRatio = pixelRatio;
      slowFrames = 0;
    }

    const camera = render.camera;
    camera.rotation.order = 'YXZ';
    if (game.run.mode === MODE_TITLE) {
      const angle = clock * 0.075;
      camera.position.set(
        world.size * 0.5 + Math.cos(angle) * 50,
        26,
        world.size * 0.5 + Math.sin(angle) * 50,
      );
      camera.lookAt(world.size * 0.5, 6, world.size * 0.5);
    } else {
      const player = game.player;
      camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0);
    }

    render.updateSea(dt);
    render.updateEffects(dt);
    render.render(clock);
    hud.setUnderwater(render.underwater());
  }

  requestAnimationFrame(frame);
}

if (shotName) runShot(shotName);
else runGame();
