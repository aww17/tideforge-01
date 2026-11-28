// The heads-up display: shards, the big tide clock, height above the sea, the hotbar and the two
// full screens (title and the end-of-run summary). All of it is DOM over the canvas, so the text
// stays crisp at any window size.

import { BLOCK_TYPES, PLACEABLE } from './blocks.js';

export function createHud() {
  const el = {
    hud: document.getElementById('hud'),
    shards: document.getElementById('shards'),
    height: document.getElementById('height'),
    clock: document.getElementById('tide-clock'),
    level: document.getElementById('tide-level'),
    tide: document.getElementById('tide'),
    hotbar: document.getElementById('hotbar'),
    warn: document.getElementById('warning'),
    title: document.getElementById('title'),
    end: document.getElementById('end'),
    endTitle: document.getElementById('end-title'),
    endReason: document.getElementById('end-reason'),
    endShards: document.getElementById('end-shards'),
    endHeight: document.getElementById('end-height'),
    endTime: document.getElementById('end-time'),
    endScore: document.getElementById('end-score'),
    restart: document.getElementById('restart'),
    play: document.getElementById('play'),
    mute: document.getElementById('mute-note'),
  };

  const slots = [];
  for (let i = 0; i < PLACEABLE.length; i += 1) {
    const type = PLACEABLE[i];
    const def = BLOCK_TYPES[type];
    const slot = document.createElement('button');
    slot.className = 'slot';
    slot.type = 'button';
    slot.dataset.index = String(i);
    slot.innerHTML = `<span class="key">${i + 1}</span><span class="swatch" style="--swatch:#${def.side.toString(16).padStart(6, '0')}"></span><span class="name">${def.name}</span><span class="count">0</span>`;
    el.hotbar.appendChild(slot);
    slots.push(slot);
  }

  let lastSlot = -1;
  let lastWarning = null;

  function paint(rundown) {
    const { run, inventory, slot } = rundown;
    el.shards.textContent = `${run.shards} / 6`;
    el.height.textContent = `${Math.max(0, Math.round(run.height))} m`;

    const seconds = Math.max(0, Math.ceil(run.untilRise));
    el.clock.textContent = String(seconds).padStart(2, '0');
    el.level.textContent = `waterline +${run.tideHeight}`;
    el.tide.classList.toggle('urgent', run.warning);

    if (run.warning !== lastWarning) {
      el.warn.classList.toggle('on', run.warning);
      lastWarning = run.warning;
    }
    if (slot !== lastSlot) {
      slots.forEach((node, index) => node.classList.toggle('active', index === slot));
      lastSlot = slot;
    }
    for (let i = 0; i < PLACEABLE.length; i += 1) {
      const count = inventory[PLACEABLE[i]] ?? 0;
      slots[i].querySelector('.count').textContent = String(count);
      slots[i].classList.toggle('empty', count <= 0);
    }
  }

  function showGame(mode) {
    const playing = mode === 'play';
    el.hud.classList.toggle('hidden', !playing);
    el.title.classList.toggle('hidden', mode !== 'title');
    el.end.classList.toggle('hidden', mode !== 'won' && mode !== 'lost');
    if (mode !== 'title') el.warn.classList.remove('on');
  }

  function showEnd(run) {
    const won = run.mode === 'won';
    el.endTitle.textContent = won ? 'Beacon touched' : 'Tide took you';
    el.endTitle.classList.toggle('win', won);
    el.endReason.textContent = won
      ? 'You climbed above the waterline and rang the Beacon.'
      : run.endReason;
    el.endShards.textContent = `${run.shards} / 6`;
    el.endHeight.textContent = `${Math.round(run.heightReached)} m`;
    el.endTime.textContent = `${Math.floor(run.elapsed)} s`;
    el.endScore.textContent = String(run.score);
  }

  function setMuted(muted) {
    el.mute.textContent = muted ? 'muted' : 'sound on';
  }

  return { paint, showGame, showEnd, setMuted, elements: el };
}
