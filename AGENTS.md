# AGENTS.md — working on Ancient Onslaught

This file is for future coding agents and maintainers. Read it before changing gameplay, UI, or build tooling.

## What this repo is

A portrait, mobile-first browser game: a king/queen on horseback defends a winding road against dense hordes, builds four tower types, drafts boons, and triggers a screen-clearing Crownfire ultimate. The campaign is 20 waves with bosses every 4th wave, then optional Endless.

**The deliverable is `dists/index.html`: one self-contained file.** It must run by double-clicking (`file://`), with networking disabled, with all JS, CSS and fonts inline. Tooling (npm, Vite, TypeScript, Vitest, Playwright) is dev-only.

## Commands

```bash
npm install
npm run dev          # Vite dev server; debug panel always on
npm run build        # tsc --noEmit && vite build -> dists/index.html
npm test             # Vitest (tests/sim.test.ts)
npm run simulate -- --seeds 8 --verbose   # balance bot
npm run verify       # static single-file checks
npx playwright install chromium           # once
npm run qa           # Playwright E2E on the built file -> tools/out/qa/*.png
```

Before claiming anything works: `npm run build && npm test && npm run verify && npm run qa`. If gameplay code changed, run `simulate` too. After gameplay changes, rebuild and commit `dists/index.html`.

## Non-negotiable invariants

1. **Final artifact has no runtime dependencies.** No external scripts, styles, fonts, images, audio, fetch/XHR/WebSocket, CDN, or analytics. `tools/verify-dist.mjs` and `tools/qa.mjs` enforce this. Fonts come from `@fontsource` and are inlined as woff2 data URIs. Art is procedural; audio is synthesized.
2. **The simulation stays pure and deterministic.** `src/game/*` must not touch DOM, Canvas, or timers. Renderer/audio/controller consume emitted `SimEvent`s. RNG is seeded (`RNG`); tests and debug tools rely on repeatable runs.
3. **`dists/index.html` is committed.** Rebuild it whenever source changes. `dists/` contains only `index.html`.
4. **Debug tooling stays in this repo.** Anything needed to reproduce, inspect, or automate the game lives under `tools/` or behind `?debug=1`, not in `/tmp` or personal scripts. `tools/out/` is gitignored for generated screenshots.
5. **Overlays hidden with `.is-hidden`; runtime HUD visibility toggled via `setHudVisible`.** Don't use the `hidden` attribute; CSS display matters for flex overlays.

## Architecture at a glance

```
src/main.ts          fonts + style imports, constructs App, attaches debug panel/surface
src/app.ts           App class: rAF loop, view state machine, HUD, overlays, debug host impl
src/layout.ts        540px-wide logical shell; logicalH = clamp(540*vh/vw, 960, 1280)
src/input.ts         pointer + keyboard; floating move stick (left half), aim stick (right half)
src/audio.ts         SoundEngine: WebAudio SFX per SimEvent + procedural battle loop
src/icons.ts         inline SVG icon strings
src/debug.ts         DebugHost interface + DebugPanel DOM client
src/game/defs.ts     ALL tuning tables: PLAYER, ENEMIES, TOWERS, PAD_DEFS, boons constants, boss scaling
src/game/path.ts     ROAD: sampled Catmull-Rom centerline, length ~2607px, pointAt(dist), tangentAt(dist)
src/game/waves.ts    buildWaveQueue(wave, rng): sorted spawn plan
src/game/boons.ts    BOONS + rollBoonChoices (weighted, no replacement, respects max stacks)
src/game/rng.ts      mulberry32 RNG
src/game/sim.ts      createGame, step, actions (buildTower/upgradeTower/sellTower/applyBoon/triggerWrath),
                     events, debug helpers (debugSpawn/debugKillAll/debugAddCoins/debugLose)
src/game/bot.ts      headless auto-player used by simulate.ts and one integration test
src/render/          background.ts (cached battlefield), sprites.ts (cached enemies + riders),
                     towerArt.ts (vector tower art + icons), renderer.ts (draw + FX + screen overlays)
src/style.css        all DOM UI
index.html           page skeleton with HUD/overlays/debug panel markup
```

### Frame / view lifecycle (src/app.ts)

- `view: 'title' | 'playing' | 'build' | 'decree' | 'paused' | 'end'`.
- Only `playing` steps the sim. Build, decree, pause, help and end freeze it.
- `beginRun()` creates a `GameState`. With `starterDecree` (normal runs) it calls `openDecree('starter')`; sim is paused until a card is picked. Debug runs skip the starter decree and first-run hints.
- After every sim step / action, call `flushEvents()`: drains `state.events`, forwards to renderer and audio, then `processEvents()` (slow-mo triggers, boss decree, victory/defeat overlays).
- Wave clear: `SimEvent.waveCleared {wave, boss, bonus, perfect}`. Boss waves set `pendingBossDecree` and open a decree once the event batch finishes. Wave 20 (non-endless) emits `victory`; if a `waveCleared` happened in the same batch the pending decree is remembered as `pendingVictoryBoon` and shown after **Continue Endless**. Endless boss waves (24, 28, …) behave like normal boss waves.
- `state.timeScale` is set before each step: `0.3` while `App.slowmo > 0` (Crownfire / boss-kill slow-mo), else `1`. Intermission timers use real dt; Crownfire's `wrath.active` resolves on real dt and freezes normal systems.
- Pause paths: `pauseGame()`, `resumeGame()`, `openHelp()/closeHelp()` (help overlays pause/title), `visibilitychange` auto-pauses.

### Simulation essentials (src/game/sim.ts)

- Enemies travel along `ROAD` by arc-length `dist`; `laneOffset` spreads them across the 42px half-width. `laneOffset=0` for bosses. `placeEnemy()` recomputes x/y.
- `spawnEnemy` applies wave scaling (`enemyHpScale`, `enemySpeedScale`, `enemyCoinScale`) or `bossHpFor(wave)` for bosses; elites get 3.2× HP, ×2.5 coins, +2 gate damage and 1.22× radius.
- `damageEnemy(enemy, amount, source)` emits `enemyHit`; `killEnemy(enemy, source)` handles combo, score, coins, Wrath gain (not during Wrath), combo milestones, boss add-chain-detonation and +2 Crown heal on boss kill. Dead entities are filtered in `cleanup()`; most systems guard `dead`.
- `maybeFinishWave` runs after all other systems each step: requires queue exhausted and zero enemies. Clears, awards bonus, emits `waveCleared`, then either victory or advances `wave.number` and starts intermission. Pads unlock based on `wave.number >= unlockWave` (the wave number is incremented immediately after clear, so pads unlock during the intermission before their wave).
- `MAX_ENEMIES = 320`; non-boss spawns pause when at cap, bosses always spawn. Combo window 2.3s; multiplier `1 + min(combo,200)*0.03`.
- Boss abilities: `ogre_king` summons 4 ghouls every ~5.1s and adds a shockwave if the rider is within 185px; `broodmother` summons 3–5 spiders (enrages below 40% HP); `lich_king` fires a 5-orb fan when the rider is within 380px and teleports ahead every ~7.2s. Summoned adds have `summoned=true`, `ownerBossId`; killing the boss calls `killEnemy(..., 'wrath')` on all its live adds.
- A regular leak damages Crown HP. A **boss leak** or Crown HP hitting 0 calls `endRun()` (mode `gameover`, `gameOver` event) even if HP remains. `godMode` short-circuits rider damage and leaks (debug only).
- `triggerWrath` requires meter ≥ 100 and no active Wrath. It snapshots live enemies into delayed strikes (largest threats first), clears enemy projectiles/shockwaves, empties the meter. Regulars are erased; bosses take `170 + 45*wave + 12% maxHp`. Strike index resolves in `updateWrath`; normal sim is skipped while `wrath.active > 0`.
- Boon effects are read at use-site via `boonStacks(state, id)`: twin_shot, keen_edge, rapid_reload, seeker_bolts, blast_powder, royal_steed, iron_crown (also directly modifies crownMaxHp/current on pick), golden_touch, war_drums, master_engineer, rapid_volley, winter_curse, giant_slayer.

### Rendering (src/render)

- Canvas backing store = `540 × logicalH` × `renderScale` (≤2). All drawing uses logical coordinates via `ctx.setTransform(rs,...)`.
- World coordinates are 540×960, translated by `layout.worldOffsetY` inside the taller shell on portrait phones (extra top space for HUD, bottom for Wrath button/foreground).
- Static world is pre-rendered in `background.ts` (`buildBackground(layout)`) per resize: grass, road, gatehouse, trees, braziers. Dynamic pads/towers/entities/FX are drawn each frame.
- Sprites are cached at 2× in `sprites.ts` (`getSprites()`), one per enemy kind + 2-frame King/Queen riders + shadow. Enemies default to facing right and are mirrored when path tangent.x < -0.18.
- Tower art is vector-drawn each frame in `towerArt.ts` (`drawTowerGraphic`); level pips at the base, tower-specific animation (bobbing crystal, flickering flames, archer bow, ballista recoil). `renderTowerIcon(canvas, kind, level)` reuses it for UI cards.
- `Renderer.handleEvents(events)` turns sim events into particles, rings, beams, floating damage numbers, coins flying to HUD, banners and center call-outs. All FX are deliberately visual-only and deterministic sim never sees them.
- Screen overlays drawn after world: red/gold flashes, hurt/low-HP vignette, wave banner, center callouts, hints, joystick rings, flying coins, top fade. DOM overlays (title/decree/build/pause/end/help) sit above the canvas.
- **Center call-outs layout:** combo at y≈500, clear at y≈300, boss/wrath at y≈420 (relative to world offset). Combo milestones are suppressed while a wrath/boss callout is active. Keep these slots separated if you add new call-outs.

### UI / DOM (index.html + style.css + app.ts)

- `#shell` is 540px wide, CSS-height set to `layout.logicalH`, transform `translate(-50%,-50%) scale(scale)`. Logical px are scaled as one unit. `App.applyLayout()` updates shell height/transform, renderer, input layout, and the rotate overlay.
- Canvas fills the shell; HUD (pointer-events:none except buttons) sits above it; overlays sit above HUD. `#overlay-help` z-index 60 > modal 40 > decree 35 > build 30 > title 20.
- `.overlay` already sets `display:flex; flex-direction:column` — required for title/decree/build/modal alignment.
- HUD updates via `updateHud()` each frame: crown bar/state classes, wave, coins (bump animation when increasing), boss bar (any live boss via `currentBoss`), combo badge (shown at ≥3), Wrath button (`--wrath` CSS var, `.is-ready`, `.is-busy`; labels `%` / `READY` / `BURN!`).
- Build sheet markup is generated in `renderBuild()`: empty pad → 4 `.build-card`s (icons via `renderTowerIcon`), occupied → stats table with current → next values and upgrade/sell actions. Actions call `buildTower` / `upgradeTower` / `sellTower`, then `flushEvents()` so sounds/FX fire.
- Decree cards are generated in `openDecree()`: 3 `.decree-card`s (rarity classes, icon medallion, description, stack pips). `chooseDecree(i)` applies the boon, flushes events, resumes play.
- End sheet: Victory → primary **Continue Endless**, secondary **New Run**, ghost Title. Defeat → primary **Ride Again**, `.btn-end-new` hidden, ghost Title centered. Best score/wave stored in `localStorage` keys `ao_best_v1` (also `ao_settings_v1`, `ao_hints_done_v1`).
- First-run hints: `hintsActive = !hintsDone && !debugRun`; drawn in canvas by `Renderer.drawHints` (copy switches on `App.touchMode`); retired once move+aim+build are all used or wave > 2. `toggleDebugPanel` etc. do not touch hints storage.

### Input (src/input.ts)

- Canvas pointer events only. On pointerdown: hit-test build pads first (`PAD_TAP_RADIUS=37`); a pending pad becomes a stick if dragged >13px, otherwise fires `onPadTap` on pointerup. Touch on left half = floating move stick; right half = aim stick. Mouse: cursor position + held left button = manual aim; pad clicks work the same via pendingPad.
- Keyboard: WASD + arrows handled via `InputManager`; App handles `P`, `Esc`, `Space`, `M`; DebugPanel handles `` ` ``. Inputs are ignored while typing in `<input>`/`<textarea>`.
- `InputManager.enabled` is false outside `playing`; callers `reset()`/`resetHints()` appropriately. `App` pushes `input.pads = state.pads.map(...)` each playing frame so locked pads are not tappable.
- **Ghost-click guard:** opening the build sheet from a canvas tap must add `.ghost-guard` to `#overlay-build` for 280ms; otherwise the trailing synthetic click lands on the newly-shown overlay and instantly buys or closes it. Keep this when changing open/close logic.

## Tuning knobs (where to change what)

| Want to change | File / symbol |
| --- | --- |
| Rider speed, HP, fire rate, bolt dmg/speed/range, i-frames | `PLAYER` in `src/game/defs.ts` |
| Enemy base stats, coin/score/Wrath values, colours | `ENEMIES` in `defs.ts` |
| Wave HP/speed/coin scaling, boss HP growth | `enemyHpScale`, `enemySpeedScale`, `enemyCoinScale`, `bossHpFor` |
| Boss cycle / titles | `BOSS_ORDER`, `bossKeyForWave`, `bossTitle` in `defs.ts` |
| Tower costs/stats/upgrade costs/level text | `TOWERS` (`stats(level)`, `upgradeCost(level)`, `specialValue`) |
| Build pads, unlock waves, starter tower | `PAD_DEFS` |
| Sell refund | `SELL_REFUND` (0.6) |
| Boon text/stack caps/odds/effects | `BOONS` in `boons.ts` (text/odds) + use-sites in `sim.ts` (numbers) |
| Wave composition, pack size, elites, boss timing | `buildWaveQueue` in `waves.ts` |
| Combo window & milestones | `COMBO_WINDOW`, `COMBO_MILESTONES` in `defs.ts` |
| Crownfire damage/cadence | `WRATH_BOSS_BASE`, `WRATH_BOSS_PER_WAVE`, per-kill `wrathValue`, `triggerWrath` |
| HUD/banner/callout look | `src/render/renderer.ts` `draw*` methods |
| Sprite art | `src/render/sprites.ts`; tower art in `towerArt.ts`; world in `background.ts` |
| Sounds & music | `src/audio.ts` |
| CSS/layout/copy | `src/style.css`, `index.html`, `src/app.ts` |

**Warning about flame special:** `TOWERS.flame.specialValue()` returns `'All in range'`; `renderBuild` hides the arrow/next for stats that don't change, so don't expect numeric values there. If you add a numeric special, return a string and ensure `changed` logic still works.

Balance after edits: run `npm test`, then `npm run simulate -- --seeds 12`, and compare to the last commit. Keep `balanced` winning consistently, `no_towers` losing by mid-game, and `archer_spam` notably weaker. Time-to-clear campaign for the bot is currently ~12–14 minutes; if you want a shorter/longer human run, adjust wave duration/pack timing first.

## Debug & QA workflow for agents

1. To reproduce a late-game issue, open built game with `?debug=1&seed=N`, hide the panel (`toggleDebugPanel()` or `` ` ``), then use `restart`, `jumpToWave`, `addCoins`, `spawnBoss`, `fillWrath` + real click, `clearWave`, `win`, `lose` (full reference in `tools/README.md`).
2. `tools/qa.mjs` is the canonical smoke suite. It runs real touch drags via CDP (`Input.dispatchTouchEvent`), uses mouse/keyboard on desktop, checks persistence, offline boot, landscape, FPS during a 100+ horde, and captures screenshots to `tools/out/qa/`. It relies on `dists/index.html` being freshly built.
3. Visual changes should be reviewed by actually looking at the generated screenshots (e.g. with an image viewer), not just green checks. Capture both 390×844 mobile and 1280×800 desktop if layout changed.
4. For balance/gameplay changes, run the bot across multiple seeds and add/adjust Vitest cases for new mechanics.
5. Don't add binary assets. If you truly need a file, it must be inlined at build time and pass `verify-dist`.

## Common pitfalls

- **Overlay doesn't fill / flex rules ignored:** `.overlay` must remain `display:flex; flex-direction:column`. Forgetting this collapses title/spacing (it happened once).
- **Build sheet insta-closes on phone:** missing `.ghost-guard` (see Input).
- **Playwright click times out on Wrath button:** it pulses via CSS transform; use touch coordinates or `{ force: true }` in QA scripts, not in app code.
- **Hints say WASD on a touch test:** Playwright `page.click()` uses mouse pointer events; use `page.touchscreen.tap` (or CDP touch) in touch flows.
- **HUD overlaps world on short screens:** logicalH is clamped to 960, so desktop/16:9 phones have no extra strips; HUD/buttons overlay the top/bottom edges by design. Wrath sits at bottom-right outside the gate's bounds.
- **Enemies spawn offscreen/behind HUD:** `ROAD` starts at y≈-60; the first lane runs under the top HUD. That's intentional (they emerge from the dark forest); don't "fix" by moving the path unless you also move pads and re-run collision tests.
- **Boss information:** boss bar label uses `bossTitle(wave)` only when the live boss matches that wave's `bossKeyForWave`; debug-spawned bosses use `ENEMIES[kind].name`. `bossTitle` adds "· Reborn" after the first cycle.
- **Tests import sim only:** never import renderer/audio/DOM files into `tests/` (Vitest runs in Node).
- **Title/settings persistence:** localStorage access is wrapped in try/catch for `file://` / private-mode quirks. Keep that.
- **Out-of-date dist:** changing `src` without `npm run build` makes QA test the old code. Build first.
- **Audio is gesture-gated:** `SoundEngine.unlock()` is called from click/tap handlers; don't create AudioContext at import time.
- **`timeScale` and slow-mo:** the controller sets it; `step()` reads it. Don't change `state.timeScale` inside sim except resetting to 1 on end states/continueEndless.
- **Debug + best records:** debug wins count toward local best records. That's acceptable for QA contexts (they're isolated), but don't ship debug results from manual testing as meaningful records.

## Definition of done

- [ ] `npm run build` clean; `dists/index.html` rebuilt & committed.
- [ ] `npm test` green (new mechanics have tests).
- [ ] `npm run verify` green.
- [ ] `npm run qa` green; screenshots inspected for mobile + desktop if visuals changed.
- [ ] `npm run simulate` run if balance touched; no degenerate `0/x` or `x/x` trivial outcomes introduced silently.
- [ ] Debug tools/docs updated (`tools/README.md`, this file) when adding/changing debug capabilities.
- [ ] Commit in logical units (feature / polish / tests / docs), with `dists/index.html` current in the final commit.
