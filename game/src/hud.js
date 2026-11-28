// The heads-up display. It is plain DOM layered over the canvas, so text stays sharp at any window
// size: the Sunshard count, the big tide clock, the height readout, the hotbar, plus the title and
// end-of-run screens. Nothing here decides a rule; it only paints what the game object reports.

import { BLOCK_TYPES, PLACEABLE } from './blocks.js';

const SHARD_GOAL = 6;

const hex = (value) => `#${value.toString(16).padStart(6, '0')}`;

export function createHud() {
  const el = {
    hud: document.getElementById('hud'),
    shards: document.getElementById('shards'),
    height: document.getElementById('height'),
    clock: document.getElementById('tide-clock'),
    level: document.getElementById('tide-level'),
    tide: document.getElementById('tide'),
    hotbar: document.getElementById('hotbar'),
    warning: document.getElementById('warning'),
    title: document.getElementById('title'),
    end: document.getElementById('end'),
    endTitle: document.getElementById('end-title'),
    endReason: document.getElementById('end-reason'),
    endShards: document.getElementById('end-shards'),
    endHeight: document.getElementById('end-height'),
    endTime: document.getElementById('end-time'),
    endScore: document.getElementById('end-score'),
    mute: document.getElementById('mute-note'),
  };

  // Build the six hotbar slots once; paint only ever updates their text and classes.
  const slots = PLACEABLE.map((type, index) => {
    const def = BLOCK_TYPES[type];
    const node = document.createElement('button');
    node.className = 'slot';
    node.type = 'button';
    node.dataset.index = String(index);
    node.innerHTML = '<span class="key">' + (index + 1) + '</span>'
      + '<span class="swatch" style="--swatch:' + hex(def.side) + '"></span>'
      + '<span class="name">' + def.name + '</span>'
      + '<span class="count">0</span>';
    el.hotbar.appendChild(node);
    return node;
  });
  const counts = slots.map((node) => node.querySelector('.count'));

  let shownSlot = -1;
  let shownWarning = null;
  let shownNotice = null;

  function paint(state) {
    const { run, inventory, slot } = state;

    el.shards.textContent = `${run.shards} / ${SHARD_GOAL}`;
    el.height.textContent = `${Math.max(0, Math.round(run.height))} m`;

    el.clock.textContent = String(Math.max(0, Math.ceil(run.untilRise))).padStart(2, '0');
    el.level.textContent = `waterline +${run.tideHeight}`;
    // The ten-second pulse yields to the red urgent warning in the last five seconds.
    el.tide.classList.toggle('soon', run.notice && !run.warning);
    el.tide.classList.toggle('urgent', run.warning);

    if (run.notice !== shownNotice) {
      el.tide.dataset.notice = run.notice ? 'on' : 'off';
      shownNotice = run.notice;
    }

    if (run.warning !== shownWarning) {
      el.warning.classList.toggle('on', run.warning);
      shownWarning = run.warning;
    }

    if (slot !== shownSlot) {
      slots.forEach((node, index) => node.classList.toggle('active', index === slot));
      shownSlot = slot;
    }

    for (let i = 0; i < PLACEABLE.length; i += 1) {
      const count = inventory[PLACEABLE[i]] ?? 0;
      counts[i].textContent = String(count);
      slots[i].classList.toggle('empty', count <= 0);
    }
  }

  function showGame(mode) {
    const playing = mode === 'play';
    el.hud.classList.toggle('hidden', !playing);
    el.title.classList.toggle('hidden', mode !== 'title');
    el.end.classList.toggle('hidden', mode !== 'won' && mode !== 'lost');
    if (!playing) {
      el.warning.classList.remove('on');
      el.tide.classList.remove('soon');
    }
  }

  function showEnd(run) {
    const won = run.mode === 'won';
    el.endTitle.textContent = won ? 'Beacon touched' : 'Tide took you';
    el.endTitle.classList.toggle('win', won);
    el.endReason.textContent = won
      ? 'You climbed above the waterline and rang the Beacon.'
      : run.endReason;
    el.endShards.textContent = `${run.shards} / ${SHARD_GOAL}`;
    el.endHeight.textContent = `${Math.round(run.heightReached)} m`;
    el.endTime.textContent = `${Math.floor(run.elapsed)} s`;
    el.endScore.textContent = String(run.score);
  }

  function setMuted(muted) {
    el.mute.textContent = muted ? 'muted' : 'sound on';
  }

  return { paint, showGame, showEnd, setMuted, elements: el };
}
