[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun rank](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun reward](https://make.fun/badge/make-minecraft-01/aww17/tideforge-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# Tideforge

A floating voxel island over a glowing sea, with a tide that eats it from below.

Every 45 seconds the luminous tide climbs one layer and melts every block in it. The island is your
only ground, and it is on a timer, so the only way to survive is to build upward: a block you place
above the waterline hardens into **Sunstone** and holds when the sea reaches it. Gather the six
**Sunshards** buried low in the rock, raise a tower, and touch the **Beacon** that hangs at y≈30
above the island's peak.

Built with Freebuff for make.fun's *Make Minecraft (with a twist!)* bounty.

## Play

```sh
node serve.ts
```

then open <http://localhost:8080>. The game is plain static files under `game/`: three.js r128 is
vendored at `game/vendor/three.min.js`, every other sound and image is generated in code, and
nothing is requested over the network at runtime. It plays offline in desktop Chrome.

| Control | Action |
| --- | --- |
| `WASD` | walk |
| mouse | look (click the canvas for pointer lock) |
| `Space` | jump |
| left click | break a block |
| right click | place the selected block |
| `1`-`6` | pick Meadow, Loam, Cragstone, Cloudwood, Leafpuff, Sunshard |
| `R` | restart after a loss or a win |
| `M` | mute |
| `Esc` | release the mouse |

**Win:** touch the Beacon. **Lose:** fall into the sea, or let the tide melt the ground under your
feet. The end screen shows Sunshards collected, height reached and time survived; the score is
Sunshards + seconds of island left.

## The island

- **Meadow** — grass on top, Loam beneath it, **Cragstone** below that: 36×36 columns, 6–12 layers
  deep, floating with a tapered underside.
- **Sunshard** — six glowing amber pockets set low in the rock; each one is a point.
- **Cloudwood** and **Leafpuff** — pale trunks under teal canopies.
- **Sunstone** — what any block you place above the waterline becomes; the tide cannot melt it.

The island is generated from a seed (`?seed=7`), so a restart rebuilds exactly the same island.
`?shot=title|play|shard|beacon&seed=7` stages the four screenshot scenes and sets
`window.__shotReady` when the frame is painted; `shots.json` lists them.

## Layout

```
game/index.html        the page, its HUD and its two full screens
game/src/main.js       boot and the one loop
game/src/world.js      seeded island generation and the block store
game/src/blocks.js     the seven blocks, their names and their palette
game/src/render.js     scene, sky, sea, tide sheet, Beacon, exposed-face meshing
game/src/player.js     first-person movement, collision and the aiming ray
game/src/input.js      keyboard, mouse look with pointer lock, edits
game/src/tide.js       the 45-second rise and the melting
game/src/game.js       the rules of a run: break, place, collect, climb, win, lose
game/src/hud.js        shards, tide clock, height, hotbar, end screen
game/src/audio.js      every sound synthesised with WebAudio
game/src/shots.js      the four staged screenshot scenes
main.ts                hand-in: copies game/ and screenshots/, writes dossier.json
serve.ts               static server for game/ on port 8080
```

## Checks

```sh
node scripts/verify.mjs          # drives the real game in a headless browser and asserts the rules
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`.
