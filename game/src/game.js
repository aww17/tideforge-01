// The rules of a run, start to finish. This module owns the walker, the tide, the inventory and every
// number the HUD reads, and it is the only place that decides when a run is won or lost.
//
// The loop it enforces:
//   mine  break Meadow, Loam, Cragstone, Cloudwood, Leafpuff
//   dive  break down to the low rock for the buried Sunshards, before the tide's layer reaches them
//   craft Z forges Sunstone from Cragstone and Loam, X forges a Tide Charm that holds the clock
//   build F stacks the selected block under your feet, so a climb is a key held, not a puzzle
//   survive the sea climbs one layer per beat and drowns what it finds; Sunstone stands
//   clear   carry the stage's full set up and touch the Beacon; it stays cold until the last is in
//           hand, and clearing a stage starts the next, harder one on a fresh island
//   lose    going under, or drowning so many shards that the stage can no longer be finished, ends
//           the whole run
//
// It also owns the two search aids the HUD shows: a distance-only proximity pulse every ten seconds,
// and a preview of the layer the sea takes next. Neither ever points at a shard.
//
// The screenshot scenes drive this same object, so a still is always a state the game can be in.

import {
  AIR,
  BLOCK_TYPES,
  CHARM_SECONDS,
  PLACEABLE,
  RECIPES,
  SHARD_GOAL,
  SUNSHARD,
  canAfford,
  costLabel,
  hardenedType,
  hintBand,
  stagePlan,
} from './blocks.js';
import {
  canOccupy,
  createPlayer,
  eyePosition,
  lookDirection,
  nearestShardDistance,
  pickVoxel,
  playerFits,
  respawn,
  stepPlayer,
} from './player.js';
import { TIDE_INTERVAL, createTide } from './tide.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_CLEAR = 'clear';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

/** What a fresh run starts with, keyed by block id. Sunstone is earned, never given. */
const STARTING_BLOCKS = {
  1: 24,
  2: 20,
  3: 16,
  5: 12,
  6: 8,
  7: 0,
};

const BREAK_COOLDOWN = 0.17;
const PLACE_COOLDOWN = 0.2;
const RAISE_COOLDOWN = 0.09;
const BEACON_COOLDOWN = 1.4;

/** How often the proximity hint pulses, and how long one pulse stays legible on the HUD. */
const HINT_PERIOD = 10;
const HINT_VISIBLE = 5;
/** Two shards dug inside this window chain into a streak; the window restarts with every shard. */
const STREAK_WINDOW = 25;
const STREAK_BONUS = 25;

export function createGame({ world, render, audio, hud }) {
  const player = createPlayer(world.spawn);
  const inventory = { ...STARTING_BLOCKS };
  let slot = 0;
  let target = null;
  let breakTimer = 0;
  let placeTimer = 0;
  let raiseTimer = 0;
  let beaconTimer = 0;
  let warnedBelowTide = false;

  const run = {
    mode: MODE_TITLE,
    shards: 0,
    shardGoal: SHARD_GOAL,
    shardsLeft: 0,
    atRisk: 0,
    elapsed: 0,
    height: world.spawn.y,
    heightReached: world.spawn.y,
    tideHeight: 0,
    untilRise: TIDE_INTERVAL,
    tideHeld: 0,
    warning: false,
    notice: false,
    charms: 0,
    blocksPlaced: 0,
    blocksMined: 0,
    score: 0,
    // --- stages -----------------------------------------------------------------------------
    stage: 1,
    plan: stagePlan(1),
    charmSeconds: CHARM_SECONDS,
    carried: 0, // score banked from every stage already cleared in this run
    clearIn: 0, // seconds left on the stage-clear card before the next stage begins
    // --- the tide's next layer, shown before it floods --------------------------------------
    nextLayer: 1,
    nextLayerShards: 0,
    // --- shard proximity hint: distance only, never a direction ------------------------------
    hintText: '',
    hintAge: 99,
    hintDistance: 0,
    hintBand: '',
    hintIn: HINT_PERIOD,
    // --- streak: shards dug back to back inside STREAK_WINDOW --------------------------------
    streak: 0,
    streakWindow: 0,
    streakBest: 0,
    streakBonus: 0,
    endReason: '',
  };

  /** Short player-facing line in the middle of the screen; the HUD owns the fade. */
  function toast(text, tone = 'info') {
    if (hud.toast) hud.toast(text, tone);
  }

  const tide = createTide(world, render, audio, {
    onShardLost(drowned) {
      // The count left is what a player actually needs: how close the stage now is to unwinnable.
      const left = world.aliveShards() + run.shards;
      toast(drowned > 1
        ? `${drowned} Sunshards drowned — ${left} left`
        : `A Sunshard drowned — ${left} left`, 'danger');
    },
    onRise(layer) {
      if (layer === 1) toast('The sea is climbing — stay above the waterline', 'danger');
    },
    onHold(seconds) {
      toast(`Tide held for ${Math.round(seconds)} s`, 'good');
    },
    onHoldEnd() {
      toast('The tide is moving again', 'danger');
      audio.tideResume();
    },
  });

  /** How long this stage's island can survive in total: one beat per layer up to its peak. */
  const islandLifetime = () => (world.peak + 1) * run.plan.interval;

  /** The height below which the sea owns the body. */
  const drowningLine = () => Math.max(0.4, tide.state.height - 0.4);

  function refreshNumbers() {
    run.tideHeight = tide.state.height;
    run.tideHeld = tide.state.held;
    run.untilRise = tide.state.untilRise ?? TIDE_INTERVAL;
    run.warning = tide.state.warning;
    run.notice = tide.state.notice;
    run.height = player.y;
    run.heightReached = Math.max(run.heightReached, player.y);
    run.shardsLeft = world.aliveShards();
    // A shard in the layer the sea takes next is the one that cannot wait.
    run.atRisk = world.shards.filter(
      (shard) => shard.alive && shard.y <= tide.state.height + 1,
    ).length;
    // The layer the sea takes next, and how many living shards are sleeping in it. The HUD shows it
    // before the water does, so a dig can be planned instead of regretted.
    const nextLayer = tide.nextLayer;
    if (nextLayer !== run.nextLayer) {
      run.nextLayer = nextLayer;
      render.setNextLayer(nextLayer);
    }
    run.nextLayerShards = world.shardsInLayer(nextLayer);
    // While a stage is being handed over, the banked score is the whole score: the finished stage's
    // shards are already inside it and must not be counted twice.
    run.score = run.mode === MODE_CLEAR
      ? run.carried
      : Math.floor(
        run.carried + run.shards * 150 + run.heightReached * 8
        + Math.max(0, islandLifetime() - run.elapsed) + run.streakBonus,
      );
    render.setBeaconPowered(run.shards >= run.shardGoal);
  }

  function reset(toPlay, stage = 1) {
    const plan = stagePlan(stage);
    run.stage = plan.stage;
    run.plan = plan;
    run.shardGoal = plan.shardGoal;
    run.charmSeconds = plan.charmSeconds;
    // A new stage is a new island, rebuilt from that stage's seed and burying that stage's count.
    world.reset({ seed: world.stageSeed(plan.stage), shards: plan.shardCount });
    respawn(player, world.spawn);
    tide.reset(plan.interval);
    render.setStage(plan.stage);
    render.clearEffects();
    render.markDirty();
    for (const key of Object.keys(inventory)) inventory[key] = 0;
    Object.assign(inventory, STARTING_BLOCKS);
    run.mode = toPlay ? MODE_PLAY : MODE_TITLE;
    run.shards = 0;
    run.shardsLeft = world.aliveShards();
    run.atRisk = 0;
    run.elapsed = 0;
    run.charms = 0;
    run.blocksPlaced = 0;
    run.blocksMined = 0;
    run.heightReached = world.spawn.y;
    run.endReason = '';
    run.score = 0;
    run.clearIn = 0;
    run.hintText = '';
    run.hintAge = 99;
    run.hintDistance = 0;
    run.hintBand = '';
    run.hintIn = HINT_PERIOD;
    run.streak = 0;
    run.streakWindow = 0;
    run.streakBonus = 0;
    run.nextLayer = 1;
    run.nextLayerShards = world.shardsInLayer(1);
    slot = 0;
    target = null;
    breakTimer = 0;
    placeTimer = 0;
    raiseTimer = 0;
    beaconTimer = 0;
    warnedBelowTide = false;
    refreshNumbers();
    hud.showGame(run.mode);
    // Paint once here so a new stage's chip, pips and goal line are right on its first frame too.
    hud.paint({ run, inventory, slot });
  }

  function start() {
    run.carried = 0;
    run.streakBest = 0;
    reset(true, 1);
    audio.unlock();
    audio.setStage(1);
    toast('Stage 1 — dig the Sunshards before the sea reaches them', 'good');
  }

  /**
   * A stage cleared: bank its score (the score is carried across the whole run), then hand over to
   * the next, harder one. The run does not end here; only losing does.
   */
  function clearStage() {
    if (run.mode !== MODE_PLAY) return;
    const stageScore = Math.floor(
      run.shards * 150 + run.heightReached * 8
      + Math.max(0, islandLifetime() - run.elapsed) + run.streakBonus,
    );
    run.carried += stageScore;
    run.mode = MODE_CLEAR;
    run.clearIn = 6;
    run.endReason = `Stage ${run.stage} cleared with all ${run.shardGoal} Sunshards.`;
    refreshNumbers();
    hud.showGame(MODE_CLEAR);
    hud.showClear(run, stagePlan(run.stage + 1));
    audio.stageClear();
  }

  /** Leave the stage-clear card and rebuild the island for the next stage. */
  function nextStage() {
    if (run.mode !== MODE_CLEAR) return false;
    const carried = run.carried;
    reset(true, run.stage + 1);
    run.carried = carried;
    refreshNumbers();
    audio.setStage(run.stage);
    toast(`Stage ${run.stage} — ${run.plan.interval}s tide, ${run.shardGoal} shards`, 'good');
    return true;
  }

  function finish(mode, reason) {
    if (run.mode !== MODE_PLAY) return;
    run.mode = mode;
    run.endReason = reason;
    refreshNumbers();
    hud.showGame(mode);
    hud.showEnd(run);
    if (mode === MODE_WON) audio.winFanfare();
    else audio.loseDescent();
  }

  function breakBlock(hit) {
    const type = world.get(hit.x, hit.y, hit.z);
    if (type === AIR) return;

    world.set(hit.x, hit.y, hit.z, AIR);
    render.markDirty();
    const def = BLOCK_TYPES[type];
    render.spawnDebris(hit.x, hit.y, hit.z, def.side, 7, 3.4, 0.55);
    audio.breakPop();
    run.blocksMined += 1;

    if (type === SUNSHARD) {
      const shard = world.shards.find(
        (entry) => entry.alive && entry.x === hit.x && entry.y === hit.y && entry.z === hit.z,
      );
      if (shard) shard.alive = false;
      run.shards = Math.min(run.shardGoal, run.shards + 1);
      // A shard dug inside the streak window chains onto the last one and pays a rising bonus.
      run.streak = run.streakWindow > 0 ? run.streak + 1 : 1;
      run.streakWindow = STREAK_WINDOW;
      run.streakBest = Math.max(run.streakBest, run.streak);
      if (run.streak > 1) run.streakBonus += STREAK_BONUS * (run.streak - 1);
      audio.shardChime();
      if (run.shards >= run.shardGoal) {
        toast(`All ${run.shardGoal} Sunshards — the Beacon is lit. Climb to it!`, 'good');
      } else if (run.streak > 1) {
        toast(`Sunshard ${run.shards} / ${run.shardGoal} — streak ×${run.streak}`, 'good');
      } else {
        toast(`Sunshard ${run.shards} / ${run.shardGoal}`, 'good');
      }
    } else if (inventory[type] !== undefined) {
      inventory[type] = Math.min(999, inventory[type] + 1);
    }
  }

  function placeBlock(hit) {
    const type = PLACEABLE[slot];
    if (!type || (inventory[type] ?? 0) <= 0) {
      toast('That slot is empty — mine or forge more', 'danger');
      return;
    }

    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (y < 0 || y >= 47) return;
    if (!canOccupy(world, player, x, y, z)) return;

    const placed = hardenedType(type, y, tide.state.height);
    world.set(x, y, z, placed);
    inventory[type] -= 1;
    run.blocksPlaced += 1;
    render.markDirty();
    render.spawnDebris(x, y - 0.35, z, BLOCK_TYPES[placed].side, 3, 1.2, 0.35);
    audio.placeThunk();
    if (placed !== type) audio.hardenSpark();
    if (placed === type && y <= tide.state.height && !warnedBelowTide) {
      warnedBelowTide = true;
      toast('Below the waterline nothing hardens — the next rise takes it', 'danger');
    }
  }

  /**
   * One proximity pulse: how far the nearest shard still in the rock is, in whole blocks. It reads
   * the shard list but reports only a distance and a hot/warm/cold band; the bearing stays hidden,
   * so finding the shard is still the work.
   */
  function pulseShardHint() {
    run.hintAge = 0;
    const nearest = nearestShardDistance(player, world.shards);
    if (!Number.isFinite(nearest)) {
      run.hintText = 'No Sunshards left in the rock';
      run.hintDistance = 0;
      run.hintBand = 'gone';
      return;
    }
    run.hintDistance = Math.max(1, Math.round(nearest));
    run.hintBand = hintBand(run.hintDistance);
    run.hintText = `Nearest shard: ${run.hintDistance} blocks away`;
  }

  /**
   * The build-up move: stack the selected block in the cell at your feet and stand on it. This is how
   * a tower goes up during one stage beat instead of a jump-and-place puzzle.
   */
  function raiseUp() {
    const type = PLACEABLE[slot];
    if ((inventory[type] ?? 0) <= 0) {
      toast(`No ${BLOCK_TYPES[type].name} left — mine or forge more`, 'danger');
      return false;
    }
    const cx = Math.floor(player.x);
    const cy = Math.floor(player.y + 0.001);
    const cz = Math.floor(player.z);
    if (cy < 0 || cy >= 47) return false;
    if (world.get(cx, cy, cz) !== AIR) return false;
    if (!playerFits(world, player.x, player.y + 1.02, player.z)) {
      toast('No headroom to build up here', 'danger');
      return false;
    }

    const placed = hardenedType(type, cy, tide.state.height);
    world.set(cx, cy, cz, placed);
    inventory[type] -= 1;
    run.blocksPlaced += 1;
    player.y = cy + 1.02;
    player.vy = 0;
    player.onGround = true;
    render.markDirty();
    render.spawnDebris(cx, cy + 0.1, cz, BLOCK_TYPES[placed].side, 3, 1.0, 0.3);
    audio.placeThunk();
    if (placed !== type) audio.hardenSpark();
    return true;
  }

  /** Spend mined blocks on a recipe. Returns true when something was made. */
  function craft(id) {
    const recipe = RECIPES.find((entry) => entry.id === id);
    if (!recipe) return false;
    if (!canAfford(recipe, inventory)) {
      toast(`${recipe.name}: need ${costLabel(recipe)}`, 'danger');
      audio.deny();
      return false;
    }
    for (const [type, count] of recipe.cost) inventory[type] -= count;
    if (recipe.gives.type !== undefined) {
      inventory[recipe.gives.type] = Math.min(999, (inventory[recipe.gives.type] ?? 0) + recipe.gives.count);
      // Forging Sunstone selects it, so the next F or right click spends what was just made.
      slot = PLACEABLE.indexOf(recipe.gives.type);
      toast(`Forged ${recipe.name} — 1-6 to place it`, 'good');
    } else {
      run.charms += recipe.gives.charm ?? 1;
      toast(`Forged a Tide Charm — T holds the tide ${run.charmSeconds} s`, 'good');
    }
    audio.forgeClang();
    return true;
  }

  /** Spend a Tide Charm: the clock stops, the sea stops, and the HUD says so. */
  function useCharm() {
    if (run.charms <= 0) {
      toast('No Tide Charm yet — X forges one from Loam and Cloudwood', 'danger');
      audio.deny();
      return false;
    }
    if (tide.state.held > 1) {
      toast('The tide is already held', 'danger');
      return false;
    }
    run.charms -= 1;
    tide.hold(run.charmSeconds);
    return true;
  }

  /** One frame of play; `controls` is whatever the input collected since the previous frame. */
  function update(dt, controls) {
    // The stage-clear card is a short hand-over, not an ending: it counts down and then builds the
    // next island. A player who is quicker than the clock can also press on explicitly.
    if (run.mode === MODE_CLEAR) {
      run.clearIn = Math.max(0, run.clearIn - dt);
      if (run.clearIn <= 0) nextStage();
      else hud.paint({ run, inventory, slot });
      return;
    }
    if (run.mode !== MODE_PLAY) {
      refreshNumbers();
      return;
    }

    player.yaw -= controls.look.x * 0.0024;
    player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - controls.look.y * 0.0024));
    if (controls.slot >= 0) slot = controls.slot;

    breakTimer = Math.max(0, breakTimer - dt);
    placeTimer = Math.max(0, placeTimer - dt);
    raiseTimer = Math.max(0, raiseTimer - dt);
    beaconTimer = Math.max(0, beaconTimer - dt);

    // Crafting and charms land before the clock advances, so a charm holds the very frame it is used.
    if (controls.craft) craft(controls.craft);
    if (controls.charm) useCharm();

    stepPlayer(world, player, dt, controls.move, controls.jump, !!controls.sprint);
    run.elapsed += dt;
    tide.update(dt);

    const direction = lookDirection(player);
    target = pickVoxel(world, eyePosition(player), direction);
    render.setHighlight(target ? target.x : null, target ? target.y : 0, target ? target.z : 0);
    if (target && controls.break && breakTimer <= 0) {
      breakBlock(target);
      breakTimer = BREAK_COOLDOWN;
    }
    if (target && controls.place && placeTimer <= 0) {
      placeBlock(target);
      placeTimer = PLACE_COOLDOWN;
    }
    if (controls.raise && raiseTimer <= 0) {
      if (raiseUp()) raiseTimer = RAISE_COOLDOWN;
      else raiseTimer = 0.3;
    }

    refreshNumbers();

    // The proximity pulse and the streak window run on play time only, so a stage-clear card and the
    // title screen cannot spend them.
    run.hintAge += dt;
    run.hintIn -= dt;
    if (run.hintIn <= 0) {
      pulseShardHint();
      run.hintIn += HINT_PERIOD;
    }
    if (run.streakWindow > 0) {
      run.streakWindow = Math.max(0, run.streakWindow - dt);
      if (run.streakWindow === 0) run.streak = 0;
    }
    // The ambient bed follows the stage and the clock: later stages sit lower, the last ten seconds
    // before a rise push it forward, and a held tide drops it to a hush.
    audio.setMood({
      stage: run.stage,
      urgency: run.tideHeld > 0 ? 0 : run.untilRise <= 10 ? (run.warning ? 2 : 1) : 0,
      held: run.tideHeld > 0,
    });

    // The Beacon clears the stage: it only answers to the stage's full set of Sunshards.
    const beacon = render.beacon;
    const reach = Math.hypot(player.x - beacon.x, player.y + 1.1 - beacon.y, player.z - beacon.z);
    if (reach < 3.1) {
      if (run.shards >= run.shardGoal) {
        clearStage();
      } else if (beaconTimer <= 0) {
        toast(`The Beacon is cold: ${run.shards} / ${run.shardGoal} Sunshards`, 'danger');
        audio.beaconCold();
        beaconTimer = BEACON_COOLDOWN;
      }
    }

    if (run.mode === MODE_PLAY) {
      if (player.y < drowningLine()) {
        audio.splash();
        finish(MODE_LOST, 'The sea closed over you. Build and dig above the waterline.');
      } else if (world.aliveShards() + run.shards < run.shardGoal) {
        finish(MODE_LOST, 'The tide drowned the last Sunshards. Nothing can light the Beacon now.');
      }
    }

    hud.paint({ run, inventory, slot });
  }

  function snapshot() {
    return { run, inventory, slot, player, tide: tide.state, world, render, audio };
  }

  /** Jump straight to a stage (the staged scenes and the checks use this; play never does). */
  function setStage(stage) {
    reset(true, stage);
    refreshNumbers();
  }

  return {
    run,
    player,
    tide,
    world,
    render,
    audio,
    hud,
    inventory,
    start,
    reset,
    setStage,
    nextStage,
    clearStage,
    update,
    snapshot,
    toast,
    craft,
    useCharm,
    raiseUp,
    /** Fire one proximity pulse now (the staged scenes use it; play pulses on its own clock). */
    hint: pulseShardHint,
    get slot() {
      return slot;
    },
    setSlot(next) {
      slot = Math.max(0, Math.min(PLACEABLE.length - 1, next));
    },
    setShards(count) {
      run.shards = count;
    },
    setCharms(count) {
      run.charms = count;
      refreshNumbers();
    },
    /** Stage 1's shard count when a scene wants 'one short of the goal'. */
    setShardsForGoal() {
      run.shards = run.shardGoal;
      refreshNumbers();
    },
    /** Put the tide (and the clock) at a given layer: for screenshots only. */
    forceTide(height, elapsedSeconds) {
      tide.setHeight(height);
      if (typeof elapsedSeconds === 'number') tide.state.elapsed = elapsedSeconds;
      run.elapsed = tide.state.elapsed;
      const beat = run.plan.interval;
      const untilRise = beat - (run.elapsed % beat);
      tide.state.untilRise = untilRise;
      tide.state.notice = untilRise <= 10;
      tide.state.warning = untilRise <= 5;
      render.setTideHeight(height, tide.state.warning, false);
      render.snapSea();
      refreshNumbers();
    },
    /** Paint the end screen from a staged win or loss: for screenshots only. */
    finishForShot(mode, reason) {
      run.mode = MODE_PLAY;
      finish(mode, reason);
    },
    paint() {
      hud.paint({ run, inventory, slot });
    },
    showGame(mode) {
      hud.showGame(mode);
    },
    showEnd() {
      hud.showEnd(run);
    },
  };
}
