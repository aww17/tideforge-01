[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun rank](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun reward](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# Tideforge

A floating voxel island in a luminous sea that climbs. Every 45 seconds the tide rises one whole
layer, and the rock it reaches turns to **Drowned Rock**: dark, dead, and only walkable at the
waterline. Only **Sunstone** — anything you place above the water — keeps its colour and its place.

So the island shrinks from the bottom while the sea grows, and a run is a race with two clocks:
dig six **Sunshards** out of the low rock before their layer drowns, then forge a tower of Sunstone
up to the **Beacon** at y = 30 and touch it. The Beacon stays cold and grey until the sixth shard is
in hand, so the goal and the resource are the same thing.

Built with Freebuff for make.fun's *Make Minecraft (with a twist!)* bounty.

## The loop

| Step | What you do | What the tide does about it |
| --- | --- | --- |
| **mine** | break Meadow, Loam, Cragstone, Cloudwood, Leafpuff; `F` stacks one under your feet | the layer it reaches turns to Drowned Rock |
| **dig** | break down into the low rock for Sunshards (ten are buried, six are needed) | a shard still buried when its layer drowns is lost for good |
| **craft** | `Z` forges **Sunstone ×2** from 3 Cragstone + 1 Loam; `X` forges a **Tide Charm** from 4 Loam + 2 Cloudwood | a charm (`T`) holds the clock still for 20 seconds |
| **build** | anything placed above the waterline hardens into Sunstone, which the sea cannot take | the higher your platform, the longer it stands |
| **survive** | stay above the waterline: the sea ends a run that goes under | the last five seconds of each rise turn the screen red |
| **win** | carry six Sunshards to the Beacon; it answers only to a full set | — |

A run is lost if you go under, or if the tide drowns so many Sunshards that six can no longer be
found — the end screen names which. It shows shards carried, height climbed, seconds survived and a
score (`150 × shards + 8 × height + seconds of island left`), and `R` forges a fresh island.

## Why the twist is legible

Three things carry it, all of them visible at once in the cover screenshot:

- **the sea itself rises.** The water plane is driven by the tide, not a background; a rise is a
  swell you can watch from anywhere, and the camera goes deep blue if you fall in.
- **the island keeps its drowned rock.** Rock the sea takes stays put and goes dark, so the waterline
  is a hard colour line climbing the island instead of an abstraction. Dry land genuinely shrinks.
- **the clock is the objective.** Sunshards sleep in the bottom three layers, exactly where the sea
  goes first, so "dig now" and "the tide rises in 12" are the same instruction.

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
| `1`-`6` / wheel | Meadow, Loam, Cragstone, Cloudwood, Leafpuff, Sunstone |
| `Z` | forge Sunstone ×2 (3 Cragstone + 1 Loam) |
| `X` | forge a Tide Charm (4 Loam + 2 Cloudwood) |
| `T` | spend a Tide Charm: hold the tide for 20 s |
| `R` | restart after a loss or a win |
| `M` | mute |
| `Esc` | release the mouse |

## The island

- **Meadow / Loam / Cragstone** — a 36×36 island of columns 2–10 layers deep, a wobbling rim, a
  tapered underside, six to eight Cloudwood groves with Leafpuff canopies.
- **The spawn pit** — a shallow pit a few steps from where you start, with two Sunshards in its wall:
  the first thing a new run teaches you is that shards are underground and the tide is coming.
- **Sunshard** — ten buried in the lowest three layers; six light the Beacon, so losing a few hurts
  but does not end the run on its own.
- **Sunstone** — hardened, tide-proof and forgeable; the only thing still standing at +8.
- **Drowned Rock** — what natural rock becomes once the sea has reached it. The dark band on the
  island's flank *is* the waterline, and it climbs.

The island is generated from a seed (`?seed=7`), so a restart rebuilds exactly the same island.

## Screenshots

`shots.json` names the four staged scenes; `?shot=tide|title|dig|win&seed=7` stages one and raises
`window.__shotReady` when the frame is painted. Every scene starts from the real seeded island, then
applies real state — layers genuinely drowned, blocks genuinely placed, the win genuinely triggered
by standing at the crystal with six shards — so a still is a frame the game itself can produce.

1. `1-tide.jpg` (cover) — the sea at +5: the drowned flank, a Sunstone tower and a half-built bridge
2. `2-title.jpg` — the title screen's goal, its twist and its controls
3. `3-dig.jpg` — the opening move: a quarry with Sunshards in it and seven seconds on the clock
4. `4-win.jpg` — the Beacon lit with six shards, score, and the restart

## Layout

```
game/index.html        the page, its HUD, the forge panel and its two full screens
game/src/main.js       boot and the one loop
game/src/world.js      seeded island generation, the spawn pit and the shard records
game/src/blocks.js     the eight blocks, the recipes and the palette
game/src/render.js     scene, rising sea, waterline tint, Beacon, exposed-face meshing
game/src/player.js     first-person movement, collision, sprint, coyote jump and the aiming ray
game/src/input.js      keyboard, mouse look with pointer lock, held mine/place, forge keys
game/src/tide.js       the 45-second rise, the drowning, the charm's hold
game/src/game.js       the rules of a run: break, place, build up, craft, collect, win, lose
game/src/hud.js        shards, pips, tide clock, forge panel, hotbar, toast, end screen
game/src/audio.js      every sound synthesised with WebAudio behind a limiter
game/src/shots.js      the four staged screenshot scenes
main.ts                hand-in: copies game/ and screenshots/, writes dossier.json
serve.ts               static server for game/ on port 8080
scripts/verify.mjs     drives the real game headlessly and asserts the rules
scripts/shoot.mjs      captures shots.json in one headless browser
```

## Checks

```sh
node scripts/verify.mjs      # 27 behaviour checks in headless Edge, plus a console/error gate
node scripts/shoot.mjs       # re-render all four screenshots into screenshots/
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`scripts/verify.mjs` drives the shipped `game.update` with synthetic controls, so it checks the
rules the player gets, not a copy of them: the tide's 45-second beats, Sunstone surviving a rise,
Drowned Rock staying as terrain, a buried Sunshard drowning, breaking a shard scoring, hardening
above the waterline, both forge recipes, a charm freezing the clock, `F` building up, a cold Beacon
refusing a 3-shard run, six shards winning it, the sea ending a submerged run, the dead-end guard
when too few shards remain, the restart, and the seed rebuilding the same island.

## License

MIT — see `LICENSE`.
