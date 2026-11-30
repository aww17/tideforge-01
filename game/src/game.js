// The rules of a run, start to finish. This module owns the walker, the tide, the inventory and every
// number the HUD reads, and it is the only place that decides when a run is won or lost.
//
// The loop it enforces:
//   mine  break Meadow, Loam, Cragstone, Cloudwood and the three ores
//   dive  break down to the low rock for the buried Sunshards, before the tide's layer reaches them
//   craft Z forges Sunstone from Cragstone and Loam, X forges a Tide Charm that holds the clock,
//         Q forges an Anchor that holds a whole column for one rise, C forges the Sunstone Pick
//         (breaks 2.2x faster, longer reach, and the only way through Deepglass), G forges the
//         Deepglass Pick, and V turns two Cragstone into six Stepstone, the one cheap builder a
//         tower is built out of
//   build F stacks the selected block under your feet, so a climb is a key held, not a puzzle
//   survive the sea climbs one layer per beat and drowns what it finds; Sunstone stands, anchors
//           hold a column once, and every third rise is a raging double wave
//   surge   the last shard lights the Beacon and the sea answers: twenty seconds of fast climbing.
//           The stage is won only if the Beacon is still shielded by Sunstone when it falls back
//   clear   a cleared stage starts the next, harder one on a fresh island; a stage with no Sunshard
//           drowned on the way to the Beacon also pays a bonus and a free Tide Charm
//   lose    going under, losing the Beacon to the surge, or drowning so many shards that the stage
//           can no longer be finished, ends the whole run
//
// It also owns the collection Shield: every tenth block mined banks one (two stored at most), and a
// stored Shield spends itself to turn one sea-fall into a wash-up on the island top instead of a
// lost run. The HUD only reports the count; the rule lives here.
//
// It also owns the two search aids the HUD shows: a live, distance-only readout of the nearest living
// Sunshard (updated every frame, never a bearing), and a preview of the layer the sea takes next.
// Stage 1 carries a four-step tutorial over the first thirty seconds; its prompts retire as each
// step is done. Nothing here ever adds an enemy: the sea, the clock and the shards are the game.
//
// The screenshot scenes drive this same object, so a still is always a state the game can be in.

import {
  AIR,
  ANCHOR,
  BLOCK_TYPES,
  CHARM_SECONDS,
  COLDFIRE,
  DEEPGLASS,
  EMBERSTONE,
  PLACEABLE,
  PLATFORM,
  SHARD_GOAL,
  STEPSTONE,
  SUNSHARD,
  SUNSTONE,
  breakTime,
  hardenedType,
  hintBand,
  oreTier,
  stagePlan,
} from './blocks.js';
import { RECIPES, canAfford, costLabel, forge, summary } from './crafting.js';
import {
  canMineWith,
  nextOreGate,
  oreGateHint,
  oreHint,
  toolInfo,
  toolName,
  toolTierOf,
} from './ores.js';
import {
  advanceSwing,
  canOccupy,
  createPlayer,
  eyePosition,
  lookDirection,
  nearestShardDistance,
  pickVoxel,
  playerFits,
  respawn,
  respawnOnIslandTop,
  startSwing,
  stepPlayer,
  toolReach,
} from './player.js';
import { SURGE_LAYERS, SURGE_SECONDS, TIDE_INTERVAL, createTide } from './tide.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_CLEAR = 'clear';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

/** What a fresh run starts with, keyed by block id. Sunstone is earned, never given. */
const STARTING_BLOCKS = {
  1: 24, // Meadow: the free starter stack
  2: 20, // Loam: forge material
  3: 16, // Cragstone: forge material
  5: 12, // Cloudwood: forge material
  7: 0,  // Sunstone: mined or forged, never given
  [EMBERSTONE]: 6, // the warm ore: a Stepstone batch is forgeable from the first frame
  [STEPSTONE]: 20,
};

/** Every this many blocks mined banks one Shield, up to the stored cap. */
const SHIELD_EVERY = 10;
const SHIELD_MAX = 2;

/** The bare-handed fallback when a material's own hardness is missing from the block table. */
const BREAK_FALLBACK = 0.2;
const PLACE_COOLDOWN = 0.2;
const RAISE_COOLDOWN = 0.09;
const BEACON_COOLDOWN = 1.4;

/** Two shards dug inside this window chain into a streak; the window restarts with every shard. */
const STREAK_WINDOW = 25;
const STREAK_BONUS = 25;
/** What one delivered Sunshard is worth, and what a stage with none lost on the way pays extra. */
const SHARD_SCORE = 150;
const PERFECT_BONUS = 500;
/** Sunstone (or a spent anchor) the Beacon needs under it to outlive its surge. */
const BEACON_SHIELD = 2;

/** Stage 1's four tutorial steps, in the order the loop wants them done. */
const TUTORIAL_STEPS = [
  { key: 'mined', text: 'Mine a block — hold left click' },
  { key: 'forged', text: 'Forge Sunstone — press Z' },
  { key: 'charmed', text: 'Forge a Tide Charm — press X' },
  { key: 'carried', text: 'Carry a Sunshard toward the Beacon' },
];

export function createGame({ world, render, audio, hud }) {
  const player = createPlayer(world.spawn);
  // The HUD paints the island from the world itself; give it the source once, at boot.
  if (hud.setMapSource) hud.setMapSource(world);
  const inventory = { ...STARTING_BLOCKS };
  let slot = 0;
  let target = null;
  let breakTimer = 0;
  let placeTimer = 0;
  let raiseTimer = 0;
  let beaconTimer = 0;
  let warnedBelowTide = false;
  // The tool, not a block: once forged it stays equipped for the whole run, and it is a tier, not a
  // flag. 0 bare hands, 1 Sunstone Pick, 2 Deepglass Pick.
  let toolTier = 0;
  let lastBreakCooldown = BREAK_FALLBACK;

  const run = {
    mode: MODE_TITLE,
    shards: 0,
    shardGoal: SHARD_GOAL,
    shardsLeft: 0,
    atRisk: 0,
    elapsed: 0,
    height: world.spawn.y,
    heightReached: world.spawn.y,
    towerHeight: 0,
    safeLine: 0,
    hasPick: false,
    hasDeepPick: false,
    toolTier: 0,
    toolName: 'Bare Hands',
    // --- the building round: walls, platforms and the objective tracker --------------------
    structures: 0,
    walls: 0,
    platforms: 0,
    stepsBuilt: 0,
    tracker: { goal: '', step: '', left: '' },
    landmarks: [],
    landmarksFound: [],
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
    // --- shard proximity hint: live, distance only, never a direction ------------------------
    hintText: '',
    hintAge: 99,
    hintDistance: 0,
    hintBand: '',
    // --- streak: shards dug back to back inside STREAK_WINDOW --------------------------------
    streak: 0,
    streakWindow: 0,
    streakBest: 0,
    streakBonus: 0,
    // --- anchors and the surge ---------------------------------------------------------------
    anchors: 0, // forged and not yet placed
    anchorsPlaced: 0, // armed in the rock and not yet spent
    // --- the collection Shield: mining pays it, a sea-fall spends it -------------------------
    shields: 0,
    shieldMax: SHIELD_MAX,
    shieldsEarned: 0,
    shieldsSpent: 0,
    drowned: 0, // every Sunshard the sea took this stage
    drownedBeforeBeacon: 0, // the ones lost while the set was still being gathered
    bonusScore: 0, // surfaced shards and other windfalls
    perfect: false,
    freeCharm: 0,
    surge: {
      active: false,
      left: 0,
      duration: SURGE_SECONDS,
      shield: 0,
      required: BEACON_SHIELD,
      survived: false,
    },
    // --- stage 1's first-thirty-seconds tutorial --------------------------------------------
    tutorial: {
      step: 0,
      mined: false,
      forged: false,
      charmed: false,
      carried: false,
      complete: false,
      text: '',
    },
    ragingSoon: false,
    endReason: '',
  };

  /** Short player-facing line in the middle of the screen; the HUD owns the fade. */
  function toast(text, tone = 'info') {
    if (hud.toast) hud.toast(text, tone);
  }

  const tide = createTide(world, render, audio, {
    onShardLost(drowned) {
      run.drowned += drowned;
      // The count left is what a player actually needs: how close the stage now is to unwinnable.
      const left = world.aliveShards() + run.shards;
      toast(drowned > 1
        ? `${drowned} Sunshards drowned — ${left} left`
        : `A Sunshard drowned — ${left} left`, 'danger');
    },
    onRise(layer) {
      render.addShake(0.14 + Math.min(0.12, layer * 0.012));
      if (layer === 1) toast('The sea is climbing — stay above the waterline', 'danger');
    },
    onRagingSoon() {
      hud.banner('RAGING TIDE!', 'danger', 3.2);
      toast('Raging tide in 5 s — two layers at once, one shard surfaced', 'danger');
    },
    onRaging() {
      render.addShake(0.5);
      audio.ragingRise();
      hud.banner('RAGING TIDE', 'danger', 2.6);
      toast('Raging tide — two layers gone, a Sunshard left on the surface', 'danger');
    },
    onBonusShard() {
      toast('A bonus Sunshard surfaced — grab it', 'good');
    },
    onAnchorHold(count) {
      run.anchorsPlaced = Math.max(0, run.anchorsPlaced - count);
      render.addShake(0.2);
      audio.anchorHold();
      toast(count > 1
        ? `${count} Anchors held their columns for one rise`
        : 'An Anchor held its column for one rise', 'good');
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

  /**
   * How much tide-proof material the Beacon is standing on: Sunstone in the 3x3 columns under the
   * crystal, plus two for an armed Anchor there. The surge reads this at the moment it falls back.
   */
  function beaconShield() {
    const beacon = render.beacon;
    const bx = Math.floor(beacon.x);
    const bz = Math.floor(beacon.z);
    let shield = 0;
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oz = -1; oz <= 1; oz += 1) {
        for (let y = Math.floor(beacon.y) - 6; y <= Math.floor(beacon.y) - 1; y += 1) {
          const type = world.get(bx + ox, y, bz + oz);
          // A Beacon Platform is Sunstone cut to a pad: it counts triple, which is what makes the
          // new block worth its Coldfire. An Anchor is a one-shot brace, worth two.
          if (type === SUNSTONE) shield += 1;
          else if (type === PLATFORM) shield += 3;
          else if (type === ANCHOR) shield += 2;
        }
      }
    }
    return shield;
  }

  /**
   * The objective tracker's three lines. One place answers "what now": the goal, the next step, and
   * what is actually left. It reads the same numbers the rest of the HUD uses, so it can never offer
   * a step the run does not need.
   */
  function trackerLines() {
    if (run.surge.active) {
      const enough = run.surge.shield >= run.surge.required;
      return {
        goal: 'Outlast the Beacon surge',
        step: enough ? 'Stay above the waterline' : 'Cap the Beacon with Sunstone or a Platform',
        left: `${Math.ceil(run.surge.left)} s \u00b7 shield ${run.surge.shield}/${run.surge.required}`,
      };
    }
    if (run.shards < run.shardGoal) {
      const need = run.shardGoal - run.shards;
      return {
        goal: `Collect ${run.shardGoal} Sunshards (${run.shards}/${run.shardGoal})`,
        step: `Dig the low rock \u2014 next tide takes +${run.nextLayer}`,
        left: `${need} to light it \u00b7 ${world.aliveShards()} still buried`
          + (run.atRisk > 0 ? ` \u00b7 ${run.atRisk} at risk` : ''),
      };
    }
    return {
      goal: 'Carry the set to the Beacon',
      step: `Climb to y=30 \u00b7 tower ${run.towerHeight} m \u00b7 ${run.structures} built`,
      left: `shield ${beaconShield()}/${run.surge.required} under the crystal`,
    };
  }

  function refreshNumbers() {
    run.tideHeight = tide.state.height;
    run.safeLine = tide.state.height;
    // The building goal, in the same units the HUD prints: how far above the spawn surface the
    // run's highest foot has been, against the Beacon at y=30 and the waterline right now.
    run.towerHeight = Math.max(0, Math.round(run.heightReached - (world.spawn.y - 1)));
    run.toolTier = toolTier;
    run.hasPick = toolTier >= 1;
    run.hasDeepPick = toolTier >= 2;
    run.toolName = toolInfo(toolTier).name;
    run.landmarks = world.landmarks;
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
        run.carried + run.shards * SHARD_SCORE + run.heightReached * 8
        + Math.max(0, islandLifetime() - run.elapsed) + run.streakBonus + run.bonusScore,
      );
    run.anchors = inventory[ANCHOR] ?? 0;
    run.structures = run.platforms + (run.stepsBuilt ?? 0);
    // The minimap reads the walker's column and the tide; it never reads the shard list.
    run.playerX = player.x;
    run.playerZ = player.z;
    run.tracker = trackerLines();
    run.ragingSoon = tide.state.ragingSoon;
    run.surge.active = tide.state.surge.active;
    run.surge.left = tide.state.surge.left;
    run.surge.duration = tide.state.surge.duration;
    run.surge.shield = beaconShield();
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
    render.setToolLevel(0);
    render.markDirty();
    toolTier = 0;
    lastBreakCooldown = BREAK_FALLBACK;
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
    run.streak = 0;
    run.streakWindow = 0;
    run.streakBonus = 0;
    run.nextLayer = 1;
    run.nextLayerShards = world.shardsInLayer(1);
    run.towerHeight = 0;
    run.safeLine = 0;
    run.hasPick = false;
    run.hasDeepPick = false;
    run.toolTier = 0;
    run.toolName = 'Bare Hands';
    run.structures = 0;
    run.platforms = 0;
    run.stepsBuilt = 0;
    run.shields = 0;
    run.shieldsEarned = 0;
    run.shieldsSpent = 0;
    run.tracker = { goal: '', step: '', left: '' };
    run.landmarksFound = [];
    run.anchors = 0;
    run.anchorsPlaced = 0;
    run.drowned = 0;
    run.drownedBeforeBeacon = 0;
    run.bonusScore = 0;
    run.perfect = false;
    run.freeCharm = 0;
    run.surge.active = false;
    run.surge.left = 0;
    run.surge.shield = 0;
    run.surge.survived = false;
    run.tutorial = {
      step: 0,
      mined: false,
      forged: false,
      charmed: false,
      carried: false,
      complete: false,
      text: '',
    };
    run.ragingSoon = false;
    run.perfectText = '';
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
    // Perfect is judged on the gathering: a shard lost before the set was complete is exactly the
    // mistake the bonus is there to discourage. The surge's own drownings happen after the set is
    // safe, so they do not spoil a careful run.
    const perfect = run.drownedBeforeBeacon === 0;
    let stageScore = Math.floor(
      run.shards * SHARD_SCORE + run.heightReached * 8
      + Math.max(0, islandLifetime() - run.elapsed) + run.streakBonus + run.bonusScore,
    );
    run.perfect = perfect;
    if (perfect) {
      stageScore += PERFECT_BONUS;
      run.charms += 1;
      run.freeCharm = 1;
      run.perfectText = `Perfect stage · +${PERFECT_BONUS} · one free Tide Charm`;
      audio.perfectBonus();
    } else {
      run.perfectText = `${run.drownedBeforeBeacon} Sunshard${run.drownedBeforeBeacon === 1 ? '' : 's'}
        drowned before the set was complete`.replace(/\s+/g, ' ');
    }
    run.carried += stageScore;
    run.mode = MODE_CLEAR;
    run.clearIn = 6;
    run.endReason = `All ${run.shardGoal} Sunshards carried to the Beacon at the top of the tower.`;
    refreshNumbers();
    hud.showGame(MODE_CLEAR);
    hud.showClear(run, stagePlan(run.stage + 1));
    audio.stageClear();
    if (perfect) toast(`Perfect stage — +${PERFECT_BONUS} and a free Tide Charm`, 'good');
  }

  /** Leave the stage-clear card and rebuild the island for the next stage. */
  function nextStage() {
    if (run.mode !== MODE_CLEAR) return false;
    const carried = run.carried;
    // The free charm a perfect stage pays is banked into the next stage, not lost with the reset.
    const bonusCharm = run.freeCharm;
    reset(true, run.stage + 1);
    run.carried = carried;
    run.charms = bonusCharm;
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
    if (type === AIR) return false;

    // The tool ladder's gate: the refusal names the block, the pick it wants and the forge key.
    if (!canMineWith(type, toolTier)) {
      toast(oreGateHint(type, toolTier), 'danger');
      audio.deny();
      return false;
    }

    const tier = oreTier(type);
    // A swing on every break, with the arc the equipped pick earns: the tool is felt, not just read.
    startSwing(player, toolTier);
    world.set(hit.x, hit.y, hit.z, AIR);
    render.markDirty();
    const def = BLOCK_TYPES[type];
    // A richer burst and a higher ring for each tier: the crack stages and the pitch carry the
    // difference between soil, Emberstone and Deepglass without a single new texture.
    render.spawnDebris(hit.x, hit.y, hit.z, def.side, 7 + tier * 2, 3.4 + tier * 0.5, 0.55);
    audio.crackHit(3, tier);
    audio.oreBreak(tier);
    audio.swing(toolTier);
    if (tier >= 3) render.spawnOreFlash(hit.x, hit.y, hit.z, def.top, tier);
    run.blocksMined += 1;
    run.tutorial.mined = true;
    // The collection reward: every tenth block mined banks a Shield, two stored at most. Mining
    // past the cap is not wasted: the next tenth after a shield is spent pays again.
    if (run.blocksMined % SHIELD_EVERY === 0 && run.shields < SHIELD_MAX) {
      run.shields += 1;
      run.shieldsEarned += 1;
      audio.shieldGain();
      toast(`Shield earned — ${run.shields} / ${SHIELD_MAX} stored. It absorbs one sea-fall.`, 'good');
    }

    if (type === SUNSHARD) {
      const shard = world.shards.find(
        (entry) => entry.alive && entry.x === hit.x && entry.y === hit.y && entry.z === hit.z,
      );
      if (shard) shard.alive = false;
      const alreadyFull = run.shards >= run.shardGoal;
      run.shards = Math.min(run.shardGoal, run.shards + 1);
      // A shard dug inside the streak window chains onto the last one and pays a rising bonus.
      run.streak = run.streakWindow > 0 ? run.streak + 1 : 1;
      run.streakWindow = STREAK_WINDOW;
      run.streakBest = Math.max(run.streakBest, run.streak);
      if (run.streak > 1) run.streakBonus += STREAK_BONUS * (run.streak - 1);
      // A shard over the set (a surfacing bonus, say) still pays: the set is capped, the score is not.
      if (alreadyFull) run.bonusScore += 200;
      const gained = SHARD_SCORE + (run.streak > 1 ? STREAK_BONUS * (run.streak - 1) : 0)
        + (alreadyFull ? 200 : 0);
      // Juice: the pickup rings higher with the streak, shakes the frame and floats its score up.
      render.spawnScorePop(hit.x + 0.5, hit.y + 0.9, hit.z + 0.5, `+${gained}`);
      render.addShake(0.18);
      audio.shardChime(run.streak);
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
    return true;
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
    // The ripening structures: a pad that steadies the Beacon and the steps a climb is made of.
    // Each is a number on the HUD from this frame on.
    if (type === PLATFORM) {
      run.platforms += 1;
      audio.platformSet();
      render.spawnHardenFlash(x, y, z);
      toast('Beacon Platform set — it counts triple for the Beacon shield', 'good');
    } else if (type === STEPSTONE) {
      run.stepsBuilt += 1;
    }
    if (placed === ANCHOR) {
      run.anchorsPlaced += 1;
      toast('Anchor armed — it holds this column for one rise', 'good');
    }
    render.markDirty();
    render.spawnDebris(x, y - 0.35, z, BLOCK_TYPES[placed].side, 3, 1.2, 0.35);
    audio.placeThunk();
    if (placed !== type) {
      // The hardening flash: the block visibly snaps from its mined colour to Sunstone gold.
      audio.hardenSpark();
      render.spawnHardenFlash(x, y, z);
    }
    if (placed === type && y <= tide.state.height && !warnedBelowTide) {
      warnedBelowTide = true;
      toast('Below the waterline nothing hardens — the next rise takes it', 'danger');
    }
  }

  /**
   * The live shard hint: how far the nearest shard still living is, in whole blocks. It reads the
   * shard list but reports only a distance and a hot/warm/cold band; the bearing stays hidden, so
   * finding the shard is still the work. Called every frame, so the number drops as you close in.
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
    run.hintText = `Nearest shard: ${run.hintDistance} block${run.hintDistance === 1 ? '' : 's'} away`;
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
    if (type === PLATFORM) run.platforms += 1;
    else if (type === STEPSTONE) run.stepsBuilt += 1;
    if (placed === ANCHOR) run.anchorsPlaced += 1;
    player.y = cy + 1.02;
    player.vy = 0;
    player.onGround = true;
    render.markDirty();
    render.spawnDebris(cx, cy + 0.1, cz, BLOCK_TYPES[placed].side, 3, 1.0, 0.3);
    audio.placeThunk();
    if (placed !== type) {
      audio.hardenSpark();
      render.spawnHardenFlash(cx, cy, cz);
    }
    return true;
  }

  /** Spend mined blocks on a recipe. Returns true when something was made. */
  /** Equip a pick tier. The tool is permanent, visible and refreshed everywhere at once. */
  function equipTool(tier) {
    toolTier = toolTierOf(tier);
    render.setToolLevel(toolTier);
    player.toolName = toolInfo(toolTier).name;
    run.toolTier = toolTier;
    run.hasPick = toolTier >= 1;
    run.hasDeepPick = toolTier >= 2;
    run.toolName = player.toolName;
    refreshNumbers();
  }

  /**
   * Spend mined blocks on a recipe. The trade itself lives in crafting.js; this function supplies the
   * run's inventory and the run's voice, then turns a success into sparks in front of the player and
   * a tick in the tutorial. A refusal has already said its line and made its sound by the time it
   * returns.
   */
  function craft(id) {
    const result = forge(id, {
      inventory,
      toolTier,
      charmSeconds: run.charmSeconds,
      say: toast,
      sound: (name) => {
        if (typeof audio[name] === 'function') audio[name]();
      },
      equipTool,
      selectType: (type) => {
        const index = PLACEABLE.indexOf(type);
        if (index >= 0) slot = index;
      },
      addCharm: (count) => {
        run.charms += count;
      },
    });
    if (!result.ok) return false;
    // The tutorial watches what was actually made, not what was asked for.
    if (id === 'sunstone') run.tutorial.forged = true;
    if (id === 'charm') run.tutorial.charmed = true;
    // Forge sparks at the block in front of the player: a craft is a place, not a menu.
    const direction = lookDirection(player);
    const sx = Math.floor(player.x + direction.x * 1.6);
    const sy = Math.floor(player.y + 1.2 + direction.y * 1.6);
    const sz = Math.floor(player.z + direction.z * 1.6);
    const deep = result.recipe.gives.toolTier === 2;
    const sparkColor = deep ? BLOCK_TYPES[DEEPGLASS].top : BLOCK_TYPES[SUNSTONE].top;
    render.spawnForgeSparks(sx, sy, sz, sparkColor, deep ? 16 : 9);
    refreshNumbers();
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

  /**
   * The last shard is delivered: the Beacon lights and the sea answers. This is the climax, not the
   * clear — a twenty-second surge has to be outlived with the Beacon still shielded.
   */
  function beginSurge() {
    if (run.surge.active || run.mode !== MODE_PLAY) return false;
    run.drownedBeforeBeacon = run.drowned;
    run.surge.active = true;
    run.surge.left = SURGE_SECONDS;
    run.surge.duration = SURGE_SECONDS;
    run.surge.shield = beaconShield();
    run.surge.survived = false;
    // How far the surge climbs: ten layers, but never so far that it swallows the Beacon (or the
    // player standing at it). A late stage's sea is already high, so its surge is shorter, not fatal.
    const room = Math.floor(render.beacon.y) - 2 - tide.state.height;
    const layers = Math.max(2, Math.min(SURGE_LAYERS, room));
    tide.beginSurge(SURGE_SECONDS, layers);
    render.setSurge(true, 0);
    render.beaconSurgePulse();
    audio.surgeAlarm();
    hud.banner('BEACON SURGE', 'danger', 3.4);
    toast(`The sea answers. Survive ${SURGE_SECONDS} s with the Beacon shielded`, 'danger');
    refreshNumbers();
    return true;
  }

  /** The surge has run out: the Beacon either stands or is taken. */
  function resolveSurge() {
    if (!run.surge.active) return;
    run.surge.active = false;
    run.surge.shield = beaconShield();
    render.setSurge(false, 0);
    if (run.mode !== MODE_PLAY) return;
    if (run.surge.shield >= run.surge.required) {
      run.surge.survived = true;
      audio.surgeClear();
      clearStage();
    } else {
      finish(
        MODE_LOST,
        `The surge took the Beacon — it needs ${run.surge.required} Sunstone under it. Forge a cap before you light it.`,
      );
    }
  }

  /**
   * Stage 1's tutorial: four steps, each retired by the action itself. The pointer is the first step
   * not yet done, so a player who forges before mining still sees the mining prompt.
   */
  function refreshTutorial() {
    const t = run.tutorial;
    if (run.stage !== 1) {
      t.complete = true;
      t.text = '';
      t.step = 0;
      return;
    }
    if (!t.carried && run.shards > 0) {
      // "Toward the Beacon" means within sight of the crystal in all three axes, not merely on the
      // island: the walk that matters is the climb.
      const beacon = render.beacon;
      const reach = Math.hypot(player.x - beacon.x, player.y + 1.1 - beacon.y, player.z - beacon.z);
      if (reach < 9) t.carried = true;
    }
    let step = 0;
    for (const entry of TUTORIAL_STEPS) {
      if (!t[entry.key]) break;
      step += 1;
    }
    t.step = step;
    if (step >= TUTORIAL_STEPS.length) {
      if (!t.complete) {
        t.complete = true;
        toast('Tutorial complete — light the Beacon before the surge', 'good');
        audio.perfectBonus();
      }
      t.text = '';
      return;
    }
    t.text = `${step + 1} / ${TUTORIAL_STEPS.length} · ${TUTORIAL_STEPS[step].text}`;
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
    // A landmark is 'found' the first time the walker comes close: the HUD keeps the list, the toast
    // names the place, and the motif is soft enough not to interrupt a dig.
    for (const landmark of world.landmarks) {
      if (run.landmarksFound.includes(landmark.name)) continue;
      const reach = Math.hypot(player.x - (landmark.x + 0.5), player.y - landmark.y, player.z - (landmark.z + 0.5));
      if (reach < 7) {
        run.landmarksFound.push(landmark.name);
        toast(`Landmark found: ${landmark.name}`, 'good');
        audio.landmarkFound();
      }
    }

    breakTimer = Math.max(0, breakTimer - dt);
    placeTimer = Math.max(0, placeTimer - dt);
    raiseTimer = Math.max(0, raiseTimer - dt);
    beaconTimer = Math.max(0, beaconTimer - dt);

    // Crafting and charms land before the clock advances, so a charm holds the very frame it is used.
    if (controls.craft) craft(controls.craft);
    if (controls.charm) useCharm();

    stepPlayer(world, player, dt, controls.move, controls.jump, !!controls.sprint);
    advanceSwing(player, dt);
    render.setSwing(player.swing);
    // The Shield ring follows the body every frame; the count itself lives in the run.
    render.setShield(player.x, player.y, player.z, run.shields > 0);
    run.elapsed += dt;
    tide.update(dt);

    const direction = lookDirection(player);
    // Each pick's longer haft buys more reach, so the tool changes how you stand as well as how
    // fast the block yields.
    target = pickVoxel(world, eyePosition(player), direction, toolReach(toolTier));
    render.setHighlight(target ? target.x : null, target ? target.y : 0, target ? target.z : 0);
    // The crack overlay grows while the button is held and fades after a hit: three visible stages,
    // and a block that needs the pick shows them turning red instead of gold.
    const targetType = target ? world.get(target.x, target.y, target.z) : AIR;
    const crack = target && breakTimer > 0
      ? Math.max(0, 1 - breakTimer / Math.max(0.001, lastBreakCooldown))
      : 0;
    render.setCrack(target, crack, !canMineWith(targetType, toolTier));
    if (target && controls.break && breakTimer <= 0) {
      const broke = breakBlock(target);
      lastBreakCooldown = broke
        ? breakTime(targetType, toolTier)
        : Math.max(0.3, breakTime(targetType, toolTier));
      breakTimer = lastBreakCooldown;
    }
    if (target && controls.place && placeTimer <= 0) {
      placeBlock(target);
      placeTimer = PLACE_COOLDOWN;
    }
    if (controls.raise && raiseTimer <= 0) {
      if (raiseUp()) raiseTimer = RAISE_COOLDOWN;
      else raiseTimer = 0.3;
    }

    // The surge resolves before the rest of the frame reads the mode: the Beacon either stands and
    // the stage is cleared, or it is taken and the run ends on this frame.
    if (run.surge.active) {
      run.surge.left = tide.state.surge.left;
      render.setSurge(true, 1 - run.surge.left / Math.max(1, run.surge.duration));
      if (!tide.state.surge.active) resolveSurge();
    }

    refreshNumbers();
    refreshTutorial();
    // The shard hint is live: recomputed every frame from where the walker actually is, so the number
    // visibly drops as the nearest living Sunshard gets closer.
    pulseShardHint();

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

    // The Beacon: cold until the stage's full set is in hand, then it lights and the surge begins.
    const beacon = render.beacon;
    const reach = Math.hypot(player.x - beacon.x, player.y + 1.1 - beacon.y, player.z - beacon.z);
    if (run.mode === MODE_PLAY && reach < 3.1) {
      if (run.surge.active) {
        if (beaconTimer <= 0) {
          const held = run.surge.shield >= run.surge.required;
          toast(`Beacon shield ${run.surge.shield} / ${run.surge.required} — ${held
            ? 'it will hold, keep the sea off you'
            : 'cap it with Sunstone (Z)'}`, held ? 'good' : 'danger');
          beaconTimer = BEACON_COOLDOWN;
        }
      } else if (run.shards >= run.shardGoal) {
        beginSurge();
      } else if (beaconTimer <= 0) {
        toast(`The Beacon is cold: ${run.shards} / ${run.shardGoal} Sunshards`, 'danger');
        audio.beaconCold();
        beaconTimer = BEACON_COOLDOWN;
      }
    }

    if (run.mode === MODE_PLAY) {
      if (player.y < drowningLine()) {
        if (run.shields > 0) {
          // A stored Shield buys one wash-up: it breaks with a flash and a sound, and the walker
          // is put back on the highest dry column instead of the stage ending.
          run.shields -= 1;
          run.shieldsSpent += 1;
          audio.shieldBreak();
          render.spawnShieldFlash(player.x, player.y + 0.9, player.z);
          render.addShake(0.55);
          const spot = respawnOnIslandTop(world, player, tide.state.height + 1.4);
          toast(`Shield broke — washed up at ${Math.round(spot.x)}, ${Math.round(spot.z)} (${run.shields} left)`, 'danger');
        } else {
          audio.splash();
          finish(MODE_LOST, 'The sea closed over you. Build and dig above the waterline.');
        }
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
    beginSurge,
    resolveSurge,
    beaconShield,
    /** Refresh stage 1's tutorial line without stepping the world (the staged scenes use it). */
    tutorial: refreshTutorial,
    /** The live distance to the nearest living Sunshard, in whole blocks (never a bearing). */
    get nearestShard() {
      return run.hintDistance;
    },
    get anchors() {
      return run.anchors;
    },
    /** Fire one proximity pulse now (the staged scenes use it; play pulses on its own clock). */
    hint: pulseShardHint,
    get slot() {
      return slot;
    },
    /** The anchor count that is forged and still in the hotbar, plus the armed ones in the rock. */
    get anchorTotal() {
      return run.anchors + run.anchorsPlaced;
    },
    setSlot(next) {
      slot = Math.max(0, Math.min(PLACEABLE.length - 1, next));
    },
    /** Equip (or unequip) the Sunstone Pick: the staged stills use this to show the tool in hand. */
    setPick(value = true) {
      equipTool(value ? 1 : 0);
    },
    /** Put a specific pick tier in hand: the staged stills and the checks use this. */
    setToolTier(tier = 0) {
      equipTool(tier);
    },
    get hasPick() {
      return toolTier >= 1;
    },
    get hasDeepPick() {
      return toolTier >= 2;
    },
    get toolTier() {
      return toolTier;
    },
    /** The forge's one-line status, for the console and the checks. */
    get forgeSummary() {
      return summary(inventory, toolTier);
    },
    /** The tracker's three lines as the HUD is painting them. */
    get tracker() {
      return run.tracker;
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
