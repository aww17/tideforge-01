// The heads-up display. It is plain DOM layered over the canvas, so text stays sharp at any window
// size: the stage line, the Sunshard objective with the shards that are about to drown, the big tide
// clock, the next-layer preview, the live distance-only shard hint, the anchor rack, the building
// goal (tower height against the Beacon at y=30 and the safe line the sea is at right now), the
// hotbar with the forged Tide Charm and Sunstone Pick beside it, the forge panel (always open, with
// every recipe's cost AND your current count), stage 1's tutorial prompts, the surge watch, banners,
// toasts, and the title, stage-clear and end screens. Nothing here decides a rule; it only paints
// what the game reports.
//
// The shard hint is never hidden while a run is live: it is the number the player watches fall as
// they close in, not a pulse that appears every ten seconds.

import {
  BLOCK_TYPES,
  CHARM_SECONDS,
  PLACEABLE,
  RECIPES,
  SHARD_GOAL,
  canAfford,
  costLabel,
  stageRules,
} from './blocks.js';

const hex = (value) => `#${value.toString(16).padStart(6, '0')}`;

export function createHud() {
  const el = {
    hud: document.getElementById('hud'),
    stageNumber: document.getElementById('stage-number'),
    shards: document.getElementById('shards'),
    goalLine: document.getElementById('goal-line'),
    risk: document.getElementById('risk'),
    shardHint: document.getElementById('shard-hint'),
    anchorLine: document.getElementById('anchor-line'),
    buildLine: document.getElementById('build-line'),
    landmarkLine: document.getElementById('landmark-line'),
    tutorial: document.getElementById('tutorial'),
    tutorialStep: document.getElementById('tutorial-step'),
    banner: document.getElementById('banner'),
    surge: document.getElementById('surge'),
    surgeClock: document.getElementById('surge-clock'),
    surgeShield: document.getElementById('surge-shield'),
    nextLayer: document.getElementById('next-layer'),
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
    clear: document.getElementById('clear'),
    clearTitle: document.getElementById('clear-title'),
    clearReason: document.getElementById('clear-reason'),
    clearShards: document.getElementById('clear-shards'),
    clearTide: document.getElementById('clear-tide'),
    clearGoal: document.getElementById('clear-goal'),
    clearScore: document.getElementById('clear-score'),
    clearPerfect: document.getElementById('clear-perfect'),
    clearTower: document.getElementById('clear-tower'),
    next: document.getElementById('next'),
    end: document.getElementById('end'),
    endTitle: document.getElementById('end-title'),
    endReason: document.getElementById('end-reason'),
    endStage: document.getElementById('end-stage'),
    endShards: document.getElementById('end-shards'),
    endHeight: document.getElementById('end-height'),
    endTime: document.getElementById('end-time'),
    endScore: document.getElementById('end-score'),
    mute: document.getElementById('mute-note'),
  };

  // Pips under the shard count: the objective at a glance, one per Sunshard still to carry. The
  // count grows with the stage, so the row is rebuilt whenever the goal changes rather than fixed at
  // stage 1's six.
  const pips = document.createElement('div');
  pips.className = 'pips';
  el.shards.after(pips);
  let pipGoal = 0;
  let pipNodes = [];
  function syncPips(goal) {
    if (goal === pipGoal) return;
    pipGoal = goal;
    while (pips.children.length > goal) pips.removeChild(pips.lastElementChild);
    while (pips.children.length < goal) pips.appendChild(document.createElement('i'));
    pipNodes = Array.from(pips.children);
  }
  syncPips(SHARD_GOAL);

  // The six block slots; paint only ever updates their text and classes.
  const slots = PLACEABLE.map((type, index) => {
    const def = BLOCK_TYPES[type];
    const node = document.createElement('span');
    node.className = 'slot';
    node.dataset.index = String(index);
    // Ten slots now: 1-9 then 0 for the last (the Anchor).
    const key = index === 9 ? '0' : String(index + 1);
    node.innerHTML = '<span class="key">' + key + '</span>'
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

  // The Sunstone Pick is a tool, not a block: it gets its own chip with the key that forges it, and
  // it fills in the moment C succeeds. That is the whole tool progression, readable without a menu.
  const toolSlot = document.createElement('span');
  toolSlot.className = 'slot tool empty';
  toolSlot.innerHTML = '<span class="key">C</span>'
    + '<span class="swatch" style="--swatch:#f7d070"></span>'
    + '<span class="name">Sunstone Pick</span>'
    + '<span class="count">—</span>';
  el.hotbar.appendChild(toolSlot);
  const toolCount = toolSlot.querySelector('.count');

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

  /** A recipe's cost with the player's own counts beside each ingredient: "3 Cragstone (5)". */
  function costWithCounts(recipe, inventory) {
    return recipe.cost
      .map(([type, count]) => `${count} ${BLOCK_TYPES[type].name} (${inventory[type] ?? 0})`)
      .join(' + ');
  }

  let shownSlot = -1;
  let shownWarning = null;
  let shownNotice = null;
  let shownHeld = null;
  let shownRisk = -1;
  let toastUntil = 0;
  let toastText = '';
  let toastTone = '';
  let shownCharmSeconds = -1;

  function toast(text, tone = 'info') {
    toastText = text;
    toastTone = tone;
    toastUntil = performance.now() + 2600;
    el.toast.textContent = text;
    el.toast.className = `on ${tone}`;
  }

  // Big announcements (RAGING TIDE, BEACON SURGE) get their own line above the toast, so a surge
  // alarm cannot be mistaken for the latest pickup message.
  let bannerToken = 0;
  function banner(text, tone = 'danger', seconds = 3) {
    if (!el.banner) return;
    bannerToken += 1;
    const token = bannerToken;
    el.banner.textContent = text;
    el.banner.className = `on ${tone}`;
    window.setTimeout(() => {
      if (token === bannerToken) el.banner.className = '';
    }, Math.max(400, seconds * 1000));
  }

  /** Drop whatever toast is showing, e.g. before a staged still is captured. */
  function clearToast() {
    toastText = '';
    toastTone = '';
    toastUntil = 0;
    el.toast.className = '';
    el.toast.textContent = '';
  }

  function paint(state) {
    const { run, inventory, slot } = state;

    // The stage is on the HUD always, next to the clock it belongs to.
    el.stageNumber.textContent = String(run.stage);
    syncPips(run.shardGoal);
    el.shards.textContent = `${run.shards} / ${run.shardGoal}`;
    for (let i = 0; i < pipNodes.length; i += 1) pipNodes[i].classList.toggle('on', i < run.shards);
    const lit = run.shards >= run.shardGoal;
    const goalKey = `${lit ? 'lit' : 'dig'}:${run.shardGoal}`;
    if (el.goalLine.dataset.key !== goalKey) {
      el.goalLine.dataset.key = goalKey;
      el.goalLine.innerHTML = lit
        ? `<b>Beacon lit.</b> Climb to the crystal at y=30 and clear stage ${run.stage}.`
        : `Reach the Beacon at <b>y=30</b> — <b>${run.shardGoal} shards</b> to light it. Dig them out of the low rock.`;
    }

    if (run.atRisk !== shownRisk) {
      shownRisk = run.atRisk;
      el.risk.classList.toggle('on', run.atRisk > 0);
      el.risk.textContent = run.atRisk > 0
        ? `${run.atRisk} shard${run.atRisk > 1 ? 's' : ''} about to drown`
        : 'Shards about to drown';
    }

    el.height.textContent = `${Math.max(0, Math.round(run.height))} m`;

    // The building goal, permanently on screen: how tall the tower is, how high the Beacon sits, and
    // the safe line the sea has reached. A player always knows how much further up is enough.
    if (el.buildLine) {
      const above = run.towerHeight > run.safeLine;
      el.buildLine.textContent = `Tower ${run.towerHeight} m · Beacon y=30 · safe line +${run.safeLine}`;
      el.buildLine.classList.toggle('above', above);
    }
    if (el.landmarkLine) {
      const landmarks = run.landmarks || [];
      const found = run.landmarksFound || [];
      el.landmarkLine.textContent = landmarks.length
        ? `Landmarks ${found.length}/${landmarks.length} — ${landmarks.map((entry) => entry.name).join(' · ')}`
        : '';
    }

    // The live proximity readout: distance and a hot/warm/cold band, never a bearing. It stays on
    // for the whole run, so the number visibly falls as the walker closes in on the nearest shard.
    const hintOn = !!run.hintText;
    el.shardHint.classList.toggle('on', hintOn);
    if (hintOn) {
      el.shardHint.textContent = run.hintBand
        ? `${run.hintText} \u00b7 ${run.hintBand}`
        : run.hintText;
    }

    // The anchor rack: forged and ready, plus the ones already armed in the rock.
    if (el.anchorLine) {
      el.anchorLine.textContent = run.anchorsPlaced > 0
        ? `Anchors ${run.anchors} ready \u00b7 ${run.anchorsPlaced} armed`
        : `Anchors ${run.anchors} ready`;
      el.anchorLine.classList.toggle('ready', run.anchors + run.anchorsPlaced > 0);
    }

    // Stage 1's tutorial prompts: one line, retired by the action it asks for.
    const tutorialOn = !!run.tutorial && !run.tutorial.complete && !!run.tutorial.text;
    if (el.tutorial) {
      el.tutorial.classList.toggle('hidden', !tutorialOn);
      if (tutorialOn) el.tutorialStep.textContent = run.tutorial.text;
    }

    // The Beacon surge watch: seconds left and whether the Beacon is shielded enough to stand.
    const surging = !!run.surge && run.surge.active;
    el.hud.classList.toggle('surging', surging);
    if (el.surge) {
      el.surge.classList.toggle('hidden', !surging);
      if (surging) {
        el.surgeClock.textContent = String(Math.max(0, Math.ceil(run.surge.left)));
        const enough = run.surge.shield >= run.surge.required;
        el.surgeShield.textContent = enough
          ? `Beacon shielded ${run.surge.shield} / ${run.surge.required}`
          : `Beacon shield ${run.surge.shield} / ${run.surge.required} \u2014 cap it with Sunstone`;
        el.surgeShield.classList.toggle('ok', enough);
      }
    }

    // The next layer preview: what the clock is about to take, and whether a shard sleeps in it.
    const nextShards = run.nextLayerShards;
    el.nextLayer.textContent = nextShards > 0
      ? `next layer +${run.nextLayer} \u00b7 ${nextShards} shard${nextShards > 1 ? 's' : ''}`
      : `next layer +${run.nextLayer}`;
    el.nextLayer.classList.toggle('risk', nextShards > 0);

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
    charmSlot.title = `Hold the tide for ${run.charmSeconds ?? CHARM_SECONDS} seconds`;

    toolCount.textContent = run.hasPick ? '\u2713' : '\u2014';
    toolSlot.classList.toggle('empty', !run.hasPick);
    toolSlot.classList.toggle('ready', !!run.hasPick);
    toolSlot.title = run.hasPick
      ? 'Sunstone Pick equipped: faster mining, longer reach, Deepglass yields'
      : 'Forge the Sunstone Pick: 1 Sunstone + 2 Cloudwood';

    // The forge is always open, and every row carries the cost AND the player's own count so a new
    // player can see exactly what is missing without pressing anything.
    for (let i = 0; i < RECIPES.length; i += 1) {
      recipeRows[i].classList.toggle('ready', canAfford(RECIPES[i], inventory));
      recipeRows[i].querySelector('.cost').textContent =
        `${costWithCounts(RECIPES[i], inventory)} \u2014 ${RECIPES[i].blurb}`;
    }

    // The charm gets shorter as stages get tighter, so its recipe row says the current number.
    if (shownCharmSeconds !== run.charmSeconds) {
      shownCharmSeconds = run.charmSeconds;
      const charmRow = recipeRows.find((row) => row.dataset.id === 'charm');
      const charmRecipe = RECIPES.find((recipe) => recipe.id === 'charm');
      if (charmRow && charmRecipe) {
        charmRow.querySelector('.cost').textContent =
          `${costWithCounts(charmRecipe, inventory)} \u2014 holds the tide ${run.charmSeconds} s`;
      }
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
    el.clear.classList.toggle('hidden', mode !== 'clear');
    el.end.classList.toggle('hidden', mode !== 'won' && mode !== 'lost');
    if (!playing) {
      el.warning.classList.remove('on');
      el.tide.classList.remove('soon', 'urgent', 'held');
      el.underwater.classList.remove('on');
      el.hud.classList.remove('surging');
      el.toast.className = '';
      el.toast.textContent = '';
      el.tutorial?.classList.add('hidden');
      el.surge?.classList.add('hidden');
      bannerToken += 1;
      if (el.banner) el.banner.className = '';
    }
  }

  /** The stage-clear card: what was just done, and what the next stage will ask for. */
  function showClear(run, nextPlan) {
    el.clearTitle.textContent = `Stage ${run.stage} cleared`;
    el.clearReason.textContent = `${run.endReason} The run continues: stage ${nextPlan.stage} is a new island
      with ${stageRules(nextPlan)}.`.replace(/\s+/g, ' ');
    el.clearShards.textContent = `${run.shards} / ${run.shardGoal}`;
    el.clearTide.textContent = `${nextPlan.interval} s`;
    el.clearGoal.textContent = String(nextPlan.shardGoal);
    el.clearScore.textContent = String(run.score);
    if (el.clearTower) el.clearTower.textContent = `${run.towerHeight} m`;
    if (el.clearPerfect) {
      el.clearPerfect.textContent = run.perfectText || '';
      el.clearPerfect.classList.toggle('on', !!run.perfect);
      el.clearPerfect.classList.toggle('off', !run.perfect);
    }
    if (el.next) el.next.textContent = `On to Stage ${nextPlan.stage}`;
  }

  function showEnd(run) {
    const won = run.mode === 'won';
    el.endTitle.textContent = won ? 'Beacon lit' : 'Tide took you';
    el.endTitle.classList.toggle('win', won);
    el.endReason.textContent = won
      ? `${run.endReason} ${run.shards} shards carried, ${Math.round(run.heightReached)} m climbed.`
      : run.endReason;
    el.endStage.textContent = String(run.stage);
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

  return {
    paint,
    showGame,
    showClear,
    showEnd,
    setMuted,
    setUnderwater,
    toast,
    banner,
    clearToast,
    elements: el,
  };
}
