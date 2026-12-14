# Mycelium Gambit

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/go1933/mycelium-gambit/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/go1933/mycelium-gambit/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Turn-based tactics on a glowing fungal network.** You command five mushroom
defenders — Elder Cap, Heartwood, Spitter, Bruiser and Weaver — against the
ember host: Ember Mites, Ash Archers and Borers. Survive 8 turns with the
Heartwood and the Elder alive. Every enemy attack is **telegraphed** one turn
ahead as a hatched danger zone, and a telegraph stores only a direction — so
when the Bruiser **pushes** an enemy, its declared attack re-aims from the new
tile. Shove mites into ponds, archers into their own lines, borers away from
your network.

![Cover](screenshots/1-cover.jpg)

## How to play

1. **MOVE & GAMBIT on the network.** Glowing mycelium tiles wired back to the
   Elder Cap grant **+2 network crit** damage. A connected ally beside your
   target adds **+1 chain** (bonuses cap at +2). Land a **lethal crit+chain
   hit** and it is a **GAMBIT: the attacker regains 1 AP** (once per defender
   per turn), so a well-wired colony can move, gambit-kill, and still push or
   bloom in the same turn. The forecast panel shows base, spore triangle,
   crit, chain, root cover and the gold GAMBIT +1 AP pill — and resolution
   deals exactly the number promised.
2. **PUSH enemies out of their telegraphs.** Hatched tiles are where attacks
   will land. Push into fire for 2 damage, into a pond to douse a mite
   (3 damage, telegraph cancelled), into rock or a unit for collision damage.
   The push forecast warns when the landing tile is telegraphed by someone else.
3. **BLOOM to grow & heal.** Good deeds (growing, crits, chains, connecting
   nutrient nodes, dousing, healing) fill the Bloom meter. At 6/6 the Elder
   grows mycelium in radius 2 and heals every connected defender.

Each defender has **2 AP** per turn: move (or dash with both AP), attack,
push, grow, heal, set spore traps, douse fires, block. Nutrients come from
nutrient nodes connected to the Elder at end of turn. Spawns are warned one
turn ahead with ⚠ markers. The whole game is deterministic — no dice, fixed
spawn schedule, same game every time.

**Win:** survive through turn 8's telegraphs. **Lose:** the Heartwood or the
Elder Cap falls. Score rewards surviving HP, connected nodes, neutralized
enemies and Gambits landed (+100 each).

## Controls

- **Click** a defender to select; click a bright tile to move (dashed = dash)
- **Click an enemy** to see the damage/push forecast; click again to strike
- **Ability buttons** (or keys **1–5**) for Push / Grow / Heal / Trap / Douse / Block / Bloom
- **Tab** cycle defenders · **Space** end turn · **R** restart · **M** mute

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Node 22, standard library only, no build step, no network requests — the game
is plain static files under `game/`. The hand-in program copies `game/` and
`screenshots/` to the output directory and writes `dossier.json`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Screenshots

The four screenshots are real renders of deterministic staged scenes
(`game/src/scenarios.js`), captured headless at 1280×720:

- `screenshots/1-cover.jpg` — `?shot=cover`
- `screenshots/2-telegraph.jpg` — `?shot=telegraph`
- `screenshots/3-bloom.jpg` — `?shot=bloom`
- `screenshots/4-victory.jpg` — `?shot=victory`

## Source layout

| File | Job |
| --- | --- |
| `game/src/board.js` | Terrain layout, tile queries, network connectivity |
| `game/src/units.js` | Defender/enemy definitions, the spore triangle |
| `game/src/rules.js` | AP, movement, damage forecast, push, Bloom, scoring |
| `game/src/enemy.js` | Deterministic spawn schedule and telegraphs |
| `game/src/render.js` | Canvas drawing: board, units, overlays, forecast panel |
| `game/src/input.js` | Mouse/keyboard → game intents |
| `game/src/audio.js` | Synthesized WebAudio sound effects |
| `game/src/scenarios.js` | Staged deterministic screenshot scenes |
| `game/src/main.js` | Game controller and enemy-phase sequencing |
| `main.ts` | Hand-in: copies game + screenshots, writes dossier |
| `serve.ts` | Local static server for `game/` |

Rules logic is pure and DOM-free, so the forecast/telegraph/Gambit contract
is covered by automated asserts (`node --test tests/gambit.test.mjs`:
forecast promises the Gambit, resolution refunds the AP exactly once).

Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards
