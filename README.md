[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun rank](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun reward](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# Tideforge

A floating voxel island in a luminous sea that climbs. Every stage beat — 45 seconds on the first,
and shorter after every clear — the tide rises one whole layer, and the rock it reaches turns to
**Drowned Rock**: dark, dead, and only walkable at the waterline. Only **Sunstone** — anything you
place above the water — keeps its colour and its place.

So the island shrinks from the bottom while the sea grows, and each stage is a race with two clocks:
dig that stage's full set of **Sunshards** out of the low rock before their layer drowns, then forge
a tower of Sunstone up to the **Beacon** at y = 30 and touch it. The Beacon stays cold and grey until
the last shard is in hand, so the goal and the resource are the same thing.

The rock is a ladder, not a wall: warm **Emberstone** feeds the cheap Stepstone, cold **Deepglass**
forges both picks, and the violet **Coldfire** core pays for a Beacon Platform. The **Sunstone Pick**
breaks **2.2x faster**, then two Deepglass buy the **Deepglass Pick** at **3.7x** and the core opens.
Mining is also the collection reward: every **10 blocks mined** banks a **Shield** (two stored at
most) that turns one sea-fall into a wash-up on the island top instead of a lost run. A **minimap**
shows the island's shape and the rising waterline (never a shard), and a three-line **objective
tracker** says what to do next — both in a compact HUD that leaves the island most of the screen.

Clearing a stage does **not** end the run. It banks the score and starts the next stage on a freshly
seeded island, with a faster tide, a bigger set and a shorter Tide Charm. Only the sea ends a run.

Built with Freebuff for make.fun's *Make Minecraft (with a twist!)* bounty.

## The loop

| Step | What you do | What the tide does about it |
| --- | --- | --- |
| **mine** | break Meadow, Loam, Cragstone, Cloudwood and the three ores; `F` stacks one under your feet | the layer it reaches turns to Drowned Rock |
| **dig** | break down into the low rock for Sunshards (stage 1 buries ten, wants six) | a shard still buried when its layer drowns is lost for good |
| **craft** | `Z` **Sunstone ×2**; `X` a **Tide Charm**; `C` the **Sunstone Pick** (2.2x faster); `G` the **Deepglass Pick** (3.7x faster, the only way through Coldfire); `V` **Stepstone ×6** (the one cheap builder); `N` a **Beacon Platform**; `Q` an **Anchor** | a charm (`T`) holds the clock still for the stage's charm time |
| **build** | anything placed above the waterline hardens into Sunstone; Stepstone is the cheap builder, and a Beacon Platform counts triple toward the Beacon's shield | the higher your platform, the longer it stands |
| **bank** | every 10 blocks mined adds a **Shield** (two stored at most); a Shield absorbs one sea-fall and respawns you on the island top | a fall with no Shield still ends the run |
| **survive** | stay above the waterline: the sea ends a run that goes under | the last five seconds of each rise turn the screen red |
| **clear** | carry the stage's full set to the Beacon; it answers only to a complete set | the next stage starts on a new island |

A stage-clear card names the stage, the score so far and the next stage's numbers, then the next
island is built. Any stage-clear card can be skipped with `Enter` or its button.

A run is lost if you go under, or if the tide drowns so many Sunshards that the stage's set can no
longer be completed — the end screen names which, and which stage it happened on. It shows shards
carried, height climbed, seconds survived and a score (`150 × shards + 8 × height + seconds of
island left + streak bonus`), and `R` forges a fresh stage 1.

## The stages

Every clear raises the same four numbers, so the second stage is a different game from the first:

| Stage | Tide per layer | Shards to light | Charm holds | Shards buried |
| --- | --- | --- | --- | --- |
| 1 | 45 s | 6 | 20 s | 10 |
| 2 | 35 s | 7 | 15 s | 11 |
| 3 | 28 s | 8 | 12 s | 12 |
| 4+ | −3 s each (min 15 s) | +1 each | −1 s each (min 8 s) | +1 each |

Each stage is rebuilt from a seed derived from the run's own seed, so stage 2 is a new coastline and
a new set of burying spots, not the previous crater. A restart returns to stage 1's island. The score
is banked at every clear and carried for the whole run; nothing is lost when a stage ends.

## The search stays a search

The HUD helps you look without doing the looking:

- **a live proximity readout** — `Nearest shard: 12 blocks away · warm`, updated every frame. It is
  a distance and a hot/warm/cold band, never a bearing: no arrow, no compass, no direction.
- **a minimap** — the island's shape, the drowned rock and the waterline, with the player's own dot.
  It is painted from the world's columns and never reads the shard list, so it cannot leak a bearing.
- **an objective tracker** — goal, next step and what is left, in three lines above the hotbar.
- **the next-layer preview** — `next layer +4 · 2 shards` says exactly which layer the next rise takes
  and whether anything is still buried in it, with a faint **red** sheet in the world one layer above
  the sea. It is red on purpose: amber was the sun's colour, and players read the rising danger line
  as sunlight.
- **a streak** — dig two shards inside 25 seconds of each other and the chain pays a rising bonus,
  shown in the shard toast and folded into the score.
- **a drowned-shard toast** — `A Sunshard drowned — 7 left`, so a loss is a number, not a mystery.

## Why the twist is legible

Three things carry it, all of them visible at once in the cover screenshot:

- **the sea itself rises.** The water plane is driven by the tide, not a background; a rise is a
  swell you can watch from anywhere, and the camera goes deep blue if you fall in.
- **the island keeps its drowned rock.** Rock the sea takes stays put and goes dark, so the waterline
  is a hard colour line climbing the island instead of an abstraction. Dry land genuinely shrinks.
- **the clock is the objective.** Sunshards sleep in the bottom three layers, exactly where the sea
  goes first, so "dig now" and "the tide rises in 12" are the same instruction.
- **the stages are on the HUD.** The stage number sits above the clock it belongs to, the tide clock
  is the stage's beat, and the next-layer preview names what the clock is about to take.

## Play

```sh
node serve.ts
```

then open <http://localhost:8080>. It is plain static files under `game/`: three.js r128 is vendored
at `game/vendor/three.min.js`, every other sound and image is generated in code, and nothing is
requested over the network at runtime. It plays offline in desktop Chrome.

| Control | Action |
| --- | --- |
| `WASD` / arrows | walk |
| `Shift` | run |
| `Space` | jump |
| mouse | look (click the canvas for pointer lock) |
| left click (hold) | break a block |
| right click (hold) | place the selected block |
| `F` (hold) | build up: stack the selected block under your feet and stand on it |
| `1`-`5` / numpad / wheel | five build blocks: Meadow, Stepstone, Sunstone, Anchor, Beacon Platform (the eight-slot hotbar also carries the charm and both picks) |
| `Z` | forge Sunstone ×2 (3 Cragstone + 1 Loam) |
| `X` | forge a Tide Charm (4 Loam + 2 Cloudwood) |
| `Q` | forge an Anchor (2 Cragstone + 2 Loam) — Q is its own key; A only strafes left |
| `C` | forge the Sunstone Pick (1 Sunstone + 2 Cloudwood) — breaks 2.2x faster |
| `G` | forge the Deepglass Pick (2 Deepglass + 1 Sunstone) — breaks 3.7x faster |
| `V` | forge Stepstone ×6 (2 Cragstone + 1 Emberstone) |
| `N` | forge a Beacon Platform ×2 (2 Sunstone + 1 Coldfire) |
| `T` | spend a Tide Charm: hold the tide for the stage's charm time |
| `Enter` | skip a stage-clear card and start the next stage |
| `R` | restart after a loss (fresh stage 1) |
| `M` | mute |
| `Esc` | release the mouse |

## The island

- **Meadow / Loam / Cragstone** — a 36×36 island of columns 2–10 layers deep, a wobbling rim, a
  tapered underside, six to eight Cloudwood groves with green Meadow canopies.
- **The spawn pit** — a shallow pit a few steps from where you start, with two Sunshards in its wall:
  the first thing a new run teaches you is that shards are underground and the tide is coming.
- **Sunshard** — ten buried in the lowest three layers on stage 1 (more every stage); the stage's set
  lights the Beacon, so losing a few hurts but does not end the run on its own.
- **Emberstone / Deepglass / Coldfire** — the three mining tiers: the warm mid-layer ore feeds
  Stepstone, the cold low-layer glass feeds both picks and needs the Sunstone Pick to break, and the
  violet core feeds the Beacon Platform and needs the Deepglass Pick. Soil, wood and ore are forge
  materials, not hotbar clutter: their counts live in the forge panel.
- **Hollow caves and landmarks** — cave pockets with ore crusts riddle the rock, and a second, deeper
  network drops chimneys to the Coldfire core. Four named places break the skyline and the
  underworld: a **Cragstone Arch**, a **Cloudwood Grove** with two shards buried under it, a **Sunken
  Grotto** with a shard cache of its own, and a **Cloudwood Spire** tall enough to steer by. The HUD
  counts the landmarks as they are found, and the deepest shallow and deep caves are named
  **Deepglass Hollow** and **Coldfire Deep**.
- **Beacon Platform** — a flat Sunstone pad that counts triple toward the Beacon's shield. The HUD
  counts what has been built beside the tower height and the safe line.
- **Amber glints** — every block face touching a buried Sunshard carries a faint amber sparkle, so a
  dig has a visible trail without ever giving a bearing.
- **Stepstone** — the cheap builder, twenty to start and six per two Cragstone plus one Emberstone: a
  tower goes up fast without spending the Sunstone the Beacon needs. It is the one cheap builder:
  the old Tidewall was merged into it, because the two did the same job.
- **Shield** — a mined-block reward, shown as a shield icon and count in the HUD with a faint ring at
  the player's feet while stored. Every 10 blocks mined banks one (two at most); one sea-fall spends
  it and respawns the player on the island top instead of ending the run.
- **Leafpuff is gone** — it was pure decoration with no job, so the trees now wear Meadow canopies and
  the hotbar carries only blocks a player can use.
- **Sunstone** — hardened, tide-proof and forgeable; the only thing still standing at +8. A block
  placed above the waterline flashes amber as it snaps into Sunstone.
- **the next layer** — marked with a faint amber sheet one layer above the sea, and named on the HUD.
- **Drowned Rock** — what natural rock becomes once the sea has reached it. The dark band on the
  island's flank *is* the waterline, and it climbs.

The island is generated from a seed (`?seed=7`), so a restart rebuilds exactly the same stage 1
island; each later stage derives a new seed from it, so a run is deterministic from start to finish.

## Screenshots

`shots.json` names the four staged scenes; `?shot=tide|title|dig|win&seed=7` stages one and raises
`window.__shotReady` when the frame is painted. Every scene starts from the real seeded island, then
applies real state — layers genuinely drowned, blocks genuinely placed, the stage genuinely cleared
by standing at the crystal with a full set — so a still is a frame the game itself can produce.

1. `1-tide.jpg` (cover) — stage 2's darker sea at +5: the drowned flank, a Sunstone tower and a bridge
2. `2-title.jpg` — the title screen's goal, its stages and its controls
3. `3-dig.jpg` — the opening move: a quarry with Sunshards in it, the stage line and a proximity pulse
4. `4-win.jpg` — the stage-clear card with the carried score and the next stage's numbers

## Layout

```
game/index.html        the page, its HUD, the forge panel and its two full screens
game/src/main.js       boot and the one loop
game/src/world.js      seeded island generation, the spawn pit and the shard records
game/src/blocks.js     the thirteen blocks, the palette, the break ladder and the stage table
game/src/ores.js       the three ores: colours, tiers, depths, tool gates and forge uses
game/src/crafting.js   every recipe, its cost, the forge trade, its toasts and its sounds
game/src/render.js     scene, rising sea, waterline tint, Beacon, exposed-face meshing
game/src/player.js     first-person movement, collision, sprint, coyote jump and the aiming ray
game/src/input.js      keyboard, mouse look with pointer lock, held mine/place, forge keys
game/src/tide.js       the per-stage rise, the drowning, the charm's hold
game/src/game.js       the rules of a run: break, place, build up, craft, collect, win, lose
game/src/hud.js        stage, shards, pips, clock, preview, hint, forge, minimap, tracker, screens
game/src/audio.js      every sound synthesised with WebAudio behind a limiter
game/src/shots.js      the four staged screenshot scenes
main.ts                hand-in: copies game/ and screenshots/, writes dossier.json
serve.ts               static server for game/ on port 8080
scripts/verify.mjs     drives the real game headlessly and asserts the rules
scripts/shoot.mjs      captures shots.json in one headless browser
```

## Checks

```sh
node scripts/verify.mjs            # behaviour checks in headless Edge, plus a console/error gate
node scripts/shoot.mjs             # re-render all four screenshots into screenshots/
node scripts/shoot.mjs --only=3-dig  # re-take one scene
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`scripts/verify.mjs` drives the shipped `game.update` with synthetic controls, so it checks the
rules the player gets, not a copy of them: the tide's stage beat, Sunstone surviving a rise, Drowned
Rock staying as terrain, a buried Sunshard drowning, breaking a shard scoring, hardening above the
waterline, both forge recipes, a charm freezing the clock, `F` building up, a cold Beacon refusing a
short set, a full set clearing the stage, the stage-clear card naming the stage and score, the next
stage starting with a 35-second tide, seven shards, a new island and the carried score, the stage-3
and clamped ladder rungs, the ten-second proximity pulse being a distance and never a direction, the
next-layer preview following a rise, the shard streak, the sea ending a submerged run, the dead-end
guard when too few shards remain, and the restart rebuilding stage 1's island. The FIX 4 checks
add: the Anchor bound to Q with no `tap A` left on the help card, an eight-slot hotbar with five
named blocks and no Leafpuff or Tidewall, both pick chips printing 2.2x and 3.7x, Stepstone as the
only cheap builder, ten mined blocks banking a Shield, the two-Shield cap, one Shield absorbing a
sea-fall with the run still live, and a fall with no Shield still losing the stage.

## License

MIT — see `LICENSE`.
