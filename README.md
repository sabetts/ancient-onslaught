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
| Build / upgrade | Tap a glowing build pad (numbered 1–8) | Click a pad, or press `1`–`8` |
| Crownfire | Tap the glowing button at bottom-right | `Space` |
| Pause | Pause button (top-right) | `P` or `Esc` |
| Mute | Sound toggle on the title / pause screen | `M` |

The rider fires automatically at the most threatening monster in range. Manual aim is an override, not a requirement.

**Ride to fight:** bolts fired while you are moving deal **+45% damage** (and the Royal Steed boon adds another +30% per stack while moving (plus +15% speed per stack)). Standing still is safe-ish but far weaker — keep the horse moving.

### The loop

- **Coins** drop from every kill and fly straight into your purse. Spend them on four defence types across eight build pads that unlock as you survive. The battle pauses while the build sheet is open.
- **Crown HP** is shared by the rider and the palace. Contact with monsters costs 1–2 HP with a short invulnerability window; monsters reaching the gate cost more. A boss reaching the gate ends the reign immediately.
- **Waves:** twenty waves make up the campaign, with bosses at waves 4, 8, 12, 16 and 20. After victory you can continue into **Endless**, with stronger bosses, growing hordes and a Royal Decree after every wave.
- **Royal War Chest:** an unlimited coin sink in the build sheet. Each level costs more and grants +6% damage to every tower and the rider — the answer to late-game coin surpluses and deep Endless runs.
- **Royal Decrees:** earn your first pick of three boons by clearing wave 1, then another after every boss — and after every wave in Endless. Stack them to build a ridiculous engine.
- **Crownfire:** kills charge the Wrath meter. When the button ignites, tap it to freeze the action in slow motion and erase every regular monster on screen; bosses take a large chunk.

### Defences

| Tower | Cost | Role |
| --- | --- | --- |
| **Archer Nest** | 35 | Cheap, fast single-target arrows. Fires two arrows per volley at level 5. |
| **Flame Cauldron** | 45 | Wide enough to cover the road; burns every enemy packed inside its radius. Melts swarms, so pair it with boss-killers. |
| **Ballista** | 70 | Long-range piercing line shots (4–6 targets) with falloff per target; +20% damage to elites and bosses. |
| **Storm Spire** | 60 | Long-range chain lightning that jumps through dense columns (4–6 targets, strong falloff); shines against packed hordes and holds its own on bosses. |

Each tower has five levels with visible stat growth and art changes (cards in the build sheet show RANGE and DPS chips; hover a card on desktop to preview its range ring on the road). Selling refunds 60% of everything invested in that tower. Your first 35 coins are enough for an Archer Nest immediately.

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
npm run simulate -- --seeds 12 --verbose   # headless balance bot (see tools/README.md for flags)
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
- The simulation (`src/game/`) is pure TypeScript with no DOM access, which keeps it testable in Node and deterministic under a seed. Bolts use swept collision (no low-FPS tunneling), wave clears purge stray projectiles, and Crownfire requires a live target.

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

`npm run simulate` runs a deterministic bot through the campaign and prints win rate, final Crown HP, leaks, damage taken, Crownfires cast, War Chest levels, time and wave histogram. Useful flags:

```bash
npm run simulate -- --seeds 12 --policy balanced --verbose
npm run simulate -- --seeds 12 --policy balanced --movement zero   # stationary tower-defence check
npm run simulate -- --seeds 8 --policy all_ballista
npm run simulate -- --policy all_storm --seeds 8
npm run simulate -- --policy all_flame --seeds 8
npm run simulate -- --policy balanced --endless --seeds 4
npm run simulate -- --policy balanced --no-boons --seeds 8
npm run simulate -- --seeds 1 --telemetry   # per-wave leaks / coins / timing
```

Current snapshot (12 seeds): `balanced` wins 10/12 at avg final HP ~14 in ~10.7 min; a completely stationary rider (`--movement zero`) wins only 4/12 with more than twice the leaks; `--no-boons` fails 0/12; all-Ballista 3/12, all-Flame 0/12, all-Archer 0/12, and all-Storm ties the mixed plan at 10/12. The scripted balanced plan uses all four tower types (2 Flame, 3 Storm, 2 Ballista + starter Archer). Most tuning lives in `src/game/defs.ts` and `src/game/waves.ts`; see `AGENTS.md` for a full list of knobs.

### Debug tools

Open the game with `?debug=1` (or run `npm run dev`) to get a small debug panel and `window.__ancientOnslaught`. It can jump waves, spawn bosses/elites, add coins, fill/trigger Crownfire, toggle god mode, change simulation speed, force victory/defeat, open a decree and restart with a set seed. Full reference: [`tools/README.md`](tools/README.md).

### Credits

Design, code, procedural art and synthesized audio created for this project. Fonts: [Lilita One](https://fonts.google.com/specimen/Lilita+One) and [Nunito](https://fonts.google.com/specimen/Nunito), bundled via `@fontsource` under the SIL Open Font License.
