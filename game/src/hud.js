// The heads-up display. It is plain DOM layered over the canvas, so text stays sharp at any window
// size: the Sunshard objective with the shards that are about to drown, the big tide clock, the
// height readout, the hotbar with the forged Tide Charm beside it, the forge panel, toasts, and the
// title and end-of-run screens. Nothing here decides a rule; it only paints what the game reports.

import {
  BLOCK_TYPES,
  CHARM_SECONDS,
  PLACEABLE,
  RECIPES,
  SHARD_GOAL,
  canAfford,
  costLabel,
} from './blocks.js';

const hex = (value) => `#${value.toString(16).padStart(6, '0')}`;

export function createHud() {
  const el = {
    hud: document.getElementById('hud'),
    shards: document.getElementById('shards'),
    goalLine: document.getElementById('goal-line'),
    risk: document.getElementById('risk'),
    height: document.getElementById('height'),
    label: document.getElementById('tide-label'),
    clock: document.getElementById('tide-clock'),
    level: document.getElementById('tide-level'),
    tide: document.getElementById('tide'),
    hotbar: document.getElementById('hotbar'),
    forge: document.getElementById('forge'),
    toast: document.getElementById('toast'),
    underwater: document.getElementById('underwater'),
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

  // Six pips under the shard count: the objective at a glance, one per Sunshard still to carry.
  const pips = document.createElement('div');
  pips.className = 'pips';
  for (let i = 0; i < SHARD_GOAL; i += 1) pips.appendChild(document.createElement('i'));
  el.shards.after(pips);
  const pipNodes = Array.from(pips.children);

  // The six block slots; paint only ever updates their text and classes.
  const slots = PLACEABLE.map((type, index) => {
    const def = BLOCK_TYPES[type];
    const node = document.createElement('span');
    node.className = 'slot';
    node.dataset.index = String(index);
    node.innerHTML = '<span class="key">' + (index + 1) + '</span>'
      + '<span class="swatch" style="--swatch:' + hex(def.side) + '"></span>'
      + '<span class="name">' + def.name + '</span>'
      + '<span class="count">0</span>';
    el.hotbar.appendChild(node);
    return node;
  });
  const counts = slots.map((node) => node.querySelector('.count'));

  // The Tide Charm sits after the blocks: an item, not a material, with its own key.
  const charmSlot = document.createElement('span');
  charmSlot.className = 'slot charm';
  charmSlot.innerHTML = '<span class="key">T</span>'
    + '<span class="swatch" style="--swatch:#4ad9c0"></span>'
    + '<span class="name">Tide Charm</span>'
    + '<span class="count">0</span>';
  el.hotbar.appendChild(charmSlot);
  const charmCount = charmSlot.querySelector('.count');

  // The forge panel: one row per recipe, built once from the same table the rules use.
  const recipeRows = RECIPES.map((recipe) => {
    const row = document.createElement('div');
    row.className = 'recipe';
    row.dataset.id = recipe.id;
    row.innerHTML = '<span class="key">' + recipe.key + '</span>'
      + '<span class="body"><span class="title">' + recipe.name + '</span>'
      + '<span class="cost">' + costLabel(recipe) + ' — ' + recipe.blurb + '</span></span>';
    el.forge.appendChild(row);
    return row;
  });

  let shownSlot = -1;
  let shownWarning = null;
  let shownNotice = null;
  let shownHeld = null;
  let shownRisk = -1;
  let toastUntil = 0;
  let toastText = '';
  let toastTone = '';

  function toast(text, tone = 'info') {
    toastText = text;
    toastTone = tone;
    toastUntil = performance.now() + 2600;
    el.toast.textContent = text;
    el.toast.className = `on ${tone}`;
  }

  function paint(state) {
    const { run, inventory, slot } = state;

    el.shards.textContent = `${run.shards} / ${run.shardGoal}`;
    for (let i = 0; i < pipNodes.length; i += 1) pipNodes[i].classList.toggle('on', i < run.shards);
    if (run.shards >= run.shardGoal) {
      if (el.goalLine.dataset.lit !== 'yes') {
        el.goalLine.dataset.lit = 'yes';
        el.goalLine.innerHTML = '<b>Beacon lit.</b> Climb to the crystal at +30 and touch it.';
      }
    } else if (el.goalLine.dataset.lit === 'yes') {
      el.goalLine.dataset.lit = 'no';
      el.goalLine.innerHTML = 'Dig <b>6 Sunshards</b> out of the low rock, then climb and touch the Beacon.';
    }

    if (run.atRisk !== shownRisk) {
      shownRisk = run.atRisk;
      el.risk.classList.toggle('on', run.atRisk > 0);
      el.risk.textContent = run.atRisk > 0
        ? `${run.atRisk} shard${run.atRisk > 1 ? 's' : ''} about to drown`
        : 'Shards about to drown';
    }

    el.height.textContent = `${Math.max(0, Math.round(run.height))} m`;

    const held = run.tideHeld > 0;
    el.label.textContent = held ? `Tide held ${Math.ceil(run.tideHeld)}s` : 'Tide rises in';
    el.clock.textContent = String(Math.max(0, Math.ceil(held ? run.tideHeld : run.untilRise))).padStart(2, '0');
    el.level.textContent = `waterline +${run.tideHeight}`;
    // The ten-second pulse yields to the held state and to the red urgent warning.
    el.tide.classList.toggle('held', held);
    el.tide.classList.toggle('soon', !held && run.notice && !run.warning);
    el.tide.classList.toggle('urgent', !held && run.warning);

    if (run.notice !== shownNotice) {
      el.tide.dataset.notice = run.notice ? 'on' : 'off';
      shownNotice = run.notice;
    }
    if (held !== shownHeld) {
      el.tide.dataset.held = held ? 'on' : 'off';
      shownHeld = held;
    }

    if (run.warning !== shownWarning) {
      el.warning.classList.toggle('on', run.warning && !held);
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

    charmCount.textContent = String(run.charms);
    charmSlot.classList.toggle('empty', run.charms <= 0);
    charmSlot.classList.toggle('ready', run.charms > 0);
    charmSlot.title = `Hold the tide for ${CHARM_SECONDS} seconds`;

    for (let i = 0; i < RECIPES.length; i += 1) {
      recipeRows[i].classList.toggle('ready', canAfford(RECIPES[i], inventory));
    }

    if (toastText && performance.now() > toastUntil) {
      el.toast.className = '';
      el.toast.textContent = '';
      toastText = '';
    }
  }

  function showGame(mode) {
    const playing = mode === 'play';
    el.hud.classList.toggle('hidden', !playing);
    el.title.classList.toggle('hidden', mode !== 'title');
    el.end.classList.toggle('hidden', mode !== 'won' && mode !== 'lost');
    if (!playing) {
      el.warning.classList.remove('on');
      el.tide.classList.remove('soon', 'urgent', 'held');
      el.underwater.classList.remove('on');
      el.toast.className = '';
      el.toast.textContent = '';
    }
  }

  function showEnd(run) {
    const won = run.mode === 'won';
    el.endTitle.textContent = won ? 'Beacon lit' : 'Tide took you';
    el.endTitle.classList.toggle('win', won);
    el.endReason.textContent = won
      ? `${run.endReason} ${run.shards} shards carried, ${Math.round(run.heightReached)} m climbed.`
      : run.endReason;
    el.endShards.textContent = `${run.shards} / ${run.shardGoal}`;
    el.endHeight.textContent = `${Math.round(run.heightReached)} m`;
    el.endTime.textContent = `${Math.floor(run.elapsed)} s`;
    el.endScore.textContent = String(run.score);
    el.endReason.dataset.outcome = won ? 'win' : 'lose';
  }

  function setMuted(muted) {
    el.mute.textContent = muted ? 'muted' : 'sound on';
  }

  function setUnderwater(under) {
    el.underwater.classList.toggle('on', !!under);
  }

  return { paint, showGame, showEnd, setMuted, setUnderwater, toast, elements: el };
}
