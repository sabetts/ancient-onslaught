# Ancient Onslaught

**Ride. Shoot. Build. Annihilate.**

A portrait, mobile-first horde-slayer / tower-defence hybrid. You are a king or queen on horseback, riding across a winding battlefield while a never-ending medieval horde pours down the road toward your palace. Shoot from the saddle, spend the coins you earn on towers, pick Royal Decrees, and charge Crownfire to erase the entire screen in golden fire.

The whole game ships as **one file**: [`dists/index.html`](dists/index.html). Double-click it — no server, no install, no network connection required.

## Play

- **Phone:** open `dists/index.html` in a modern browser (portrait). Add it to your home screen if you like — it is a single file with no external requests.
- **Desktop:** open the same file. The portrait battlefield sits in the centre of the page.

### Controls

| Action | Touch | Keyboard / mouse |
| --- | --- | --- |
| Ride | Drag anywhere on the left half (floating stick) | `WASD` / arrow keys |
| Shoot | Drag on the right half to aim; release to return to auto-fire | Hold left mouse button to aim; otherwise auto-fires |
| Build / upgrade | Tap a glowing build pad | Click a pad |
| Crownfire | Tap the glowing button at bottom-right | `Space` |
| Pause | Pause button (top-right) | `P` or `Esc` |
| Mute | Sound toggle on the title / pause screen | `M` |

The rider fires automatically at the most threatening monster in range. Manual aim is an override, not a requirement.

### The loop

- **Coins** drop from every kill and fly straight into your purse. Spend them on four defence types across eight build pads that unlock as you survive. The battle pauses while the build sheet is open.
- **Crown HP** is shared by the rider and the palace. Contact with monsters costs 1–2 HP with a short invulnerability window; monsters reaching the gate cost more. A boss reaching the gate ends the reign immediately.
- **Waves:** twenty waves make up the campaign, with bosses at waves 4, 8, 12, 16 and 20. After victory you can continue into **Endless**, with stronger bosses and growing hordes.
- **Royal Decrees:** pick one of three boons at the start and after every boss. Stack them to build a ridiculous engine.
- **Crownfire:** kills charge the Wrath meter. When the button ignites, tap it to freeze the action in slow motion and erase every regular monster on screen; bosses take a large chunk.

### Defences

| Tower | Cost | Role |
| --- | --- | --- |
| **Archer Nest** | 30 | Cheap, fast single-target arrows. Fires two arrows per volley at level 4+. |
| **Flame Cauldron** | 50 | Scorches every enemy packed inside its radius. Perfect against ghoul clumps. |
| **Ballista** | 65 | Slow, piercing line shots; bonus damage to elites and bosses. |
| **Storm Spire** | 85 | Chain lightning that jumps through dense columns. |

Each tower has five levels with visible stat growth and art changes. Selling refunds 60% of everything invested in that tower.

### Monsters

- **Rot Ghouls** — fast, weak, arrive in dense packs.
- **Orc Raiders** — armoured mid-tier fodder, later appear as **Elites** with crowns, auras and health bars.
- **Ogre Brutes** — slow tanks; elite ogres hit the gate hard.
- **Pox Hexers** — stop to fire dodgeable hex orbs at the rider.
- **Broodlings** — summoned by the Broodmother. Killing a boss detonates all of its remaining adds.
- **Bosses** — *Grom the Unbroken* (Ogre Warlord: summons ghouls, ground slam), *The Broodmother* (spawns broodlings, enrages at low health), *Malakar the Undying* (Lich: teleports, fires a fan of orbs). They cycle with ever-growing health in later and endless waves.

## Development

Requirements: Node.js 20+ and npm. Dev dependencies are only needed to build and test; the shipped file has **zero runtime dependencies**.

```bash
npm install                      # dev tooling only
npm run dev                      # Vite dev server (hot reload) at http://localhost:5173
npm run build                    # typecheck -> single-file dists/index.html
npm test                         # Vitest simulation tests
npm run simulate -- --seeds 12 --verbose   # headless balance bot
npm run verify                   # prove dists/index.html is self-contained
npx playwright install chromium  # one-time browser download for QA
npm run qa                       # Playwright end-to-end checks + screenshots
```

`npm run build` writes exactly one artifact: `dists/index.html` (currently ~300 KB, including inlined display/body fonts). Every gameplay commit rebuilds and commits it so the playable file never lags behind the source.

### Tech

- **TypeScript + Vite + Canvas 2D** + DOM/CSS overlays. No runtime framework, game engine, image files, or audio files.
- [`vite-plugin-singlefile`](https://github.com/richardtallent/vite-plugin-singlefile) inlines JS and CSS; `@fontsource` fonts are emitted as `data:` URIs by Vite.
- All art is drawn procedurally and pre-rendered to cached sprites (`src/render/sprites.ts`, `background.ts`, `towerArt.ts`).
- All audio is synthesized live with the Web Audio API (`src/audio.ts`).
- The simulation (`src/game/`) is pure TypeScript with no DOM access, which keeps it testable in Node and deterministic under a seed.

### Project map

```
index.html                 page shell, DOM markup for HUD / overlays
src/main.ts                bootstrap, debug surface
src/app.ts                 loop, modes, HUD updates, overlays, input wiring
src/layout.ts              responsive logical layout (tall phones get extra logical height)
src/input.ts               touch sticks, keyboard, mouse, pad-tap disambiguation
src/audio.ts               procedural Web Audio SFX + adaptive battle loop
src/icons.ts               inline SVG icon set
src/style.css              all UI styling (logical 540px-wide shell, CSS-scaled)
src/debug.ts               hidden debug panel client
src/game/defs.ts           tuning tables: enemies, towers, pads, boons, rewards
src/game/path.ts           sampled Catmull-Rom road (arc-length movement)
src/game/waves.ts          deterministic wave composition
src/game/boons.ts          Royal Decree pool & rolling
src/game/sim.ts            pure simulation (waves, combat, towers, events)
src/game/bot.ts            headless auto-player for balance runs
src/render/                background, sprites, tower art, renderer + FX
dists/index.html           BUILT single-file game (committed)
tests/sim.test.ts          Vitest suite
tools/                     zero-dependency scripts, QA, debug docs
AGENTS.md                  handbook for future agents working on this repo
tools/README.md            debug panel / console / simulation guide
```

### Balance and tuning

`npm run simulate` runs a deterministic bot through the campaign and prints clear rates, average wave reached, kill counts, scores and time. Useful flags:

```bash
npm run simulate -- --seeds 12 --policy balanced --verbose
npm run simulate -- --seeds 8 --policy archer_spam
npm run simulate -- --seeds 8 --policy no_towers
npm run simulate -- --seeds 1 --telemetry   # per-wave leaks / coins / timing
```

The bot plays sufficiently well that it clears the campaign reliably; it is a regression floor, not a difficulty target. `archer_spam` and `no_towers` should be noticeably weaker. Most tuning lives in `src/game/defs.ts` and `src/game/waves.ts`; see `AGENTS.md` for a full list of knobs.

### Debug tools

Open the game with `?debug=1` (or run `npm run dev`) to get a small debug panel and `window.__ancientOnslaught`. It can jump waves, spawn bosses/elites, add coins, fill/trigger Crownfire, toggle god mode, change simulation speed, force victory/defeat, open a decree and restart with a set seed. Full reference: [`tools/README.md`](tools/README.md).

### Credits

Design, code, procedural art and synthesized audio created for this project. Fonts: [Lilita One](https://fonts.google.com/specimen/Lilita+One) and [Nunito](https://fonts.google.com/specimen/Nunito), bundled via `@fontsource` under the SIL Open Font License.
