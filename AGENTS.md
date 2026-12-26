# AGENTS.md — working on Ancient Onslaught

Read this before changing gameplay, UI, or tooling.

## What this repo is

A portrait, mobile-first browser game: a king or queen on horseback defends a winding road against dense hordes, builds four tower types, drafts boons ("Royal Decrees") and unleashes a screen-clearing "Crownfire" ultimate. The campaign is 20 waves with bosses every 4th wave, then optional Endless.

**The deliverable is `dists/index.html`: one self-contained file.** It must run by double-clicking (`file://`) with networking disabled, with all JS, CSS and fonts inline. npm, Vite, TypeScript, Vitest and Playwright are dev-only.

## Commands

```bash
npm install
npm run dev                                 # Vite dev server (debug panel always on)
npm run build                               # tsc --noEmit && vite build -> dists/index.html
npm test                                    # Vitest (tests/sim.test.ts)
npm run simulate -- --seeds 12 --verbose    # balance bot; see tools/README.md for flags
npm run verify                              # static single-file checks
npx playwright install chromium             # once
npm run qa                                  # Playwright E2E on the built file -> tools/out/qa/*.png
```

Before claiming anything works: `npm run build && npm test && npm run verify && npm run qa`. If gameplay numbers changed, run `npm run simulate` for the policies you touched. Rebuild and commit `dists/index.html` after any source change.

## Non-negotiable invariants

1. **Final artifact has no runtime dependencies.** No external scripts, styles, fonts, images, audio, fetch/XHR/WebSocket, CDN, or analytics. `tools/verify-dist.mjs` and `tools/qa.mjs` enforce this. Fonts come from `@fontsource` and inline as woff2 data URIs; art is procedural; audio is synthesized.
2. **The simulation stays pure and deterministic.** `src/game/*` must not touch DOM, Canvas, or timers. Renderer/audio/controller consume emitted `SimEvent`s. RNG is seeded (`RNG`); tests and debug tools rely on repeatable runs.
3. **`dists/index.html` is committed.** `dists/` contains only `index.html`.
4. **Debug tooling stays in this repo** under `tools/` or behind `?debug=1`. `tools/out/` is gitignored for generated screenshots.
5. **Keep the single-file game working at every commit.** Run the full verification chain; do not leave `dists/` stale.

## Architecture at a glance

```
src/main.ts          fonts + style imports, constructs App, attaches debug panel/surface
src/app.ts           App class: rAF loop, view state machine, HUD, overlays, focus/inert, debug host
src/layout.ts        540px-wide logical shell; logicalH = clamp(540*vh/vw, 960, 1280)
src/input.ts         pointer + keyboard; floating move stick (left half), aim stick (right half)
src/audio.ts         SoundEngine: WebAudio SFX per SimEvent + procedural battle loop
src/icons.ts         inline SVG icon strings
src/debug.ts         DebugHost interface + DebugPanel DOM client
src/game/defs.ts     ALL tuning tables: PLAYER, ENEMIES, TOWERS, PAD_DEFS, WAR_CHEST, boss scaling
src/game/path.ts     ROAD: sampled Catmull-Rom centerline, length ~2607px
src/game/waves.ts    buildWaveQueue(wave, rng): sorted spawn plan
src/game/boons.ts    BOONS + weighted rollBoonChoices (respects max stacks)
src/game/rng.ts      mulberry32 RNG
src/game/sim.ts      createGame, step, actions (buildTower/upgradeTower/sellTower/buyWarChest/
                     applyBoon/triggerWrath), events, debug helpers
src/game/bot.ts      deterministic auto-player used by tools/simulate.ts and integration tests
src/render/          background.ts, sprites.ts, towerArt.ts, renderer.ts (draw + FX)
src/style.css        all DOM UI
index.html           page skeleton: HUD, overlays, debug panel, safe-area probe
tests/sim.test.ts    Vitest simulation tests
tools/               qa.mjs, verify-dist.mjs, simulate.ts, README.md (debug guide)
```

## Run flow and view state (src/app.ts)

- `view: 'title' | 'playing' | 'build' | 'decree' | 'paused' | 'end'`. Only `playing` steps the sim. Build, decree, pause, help and end freeze it.
- `beginRun()` always enters `playing` immediately. **No pre-wave starter decree.** Clearing wave 1 emits `waveCleared {wave:1, boss:false}` → `processEvents` opens the first Royal Decree (`pendingStarterDecree`), then resumes wave 2 after the pick. Boss waves (multiples of 4) open a decree after clearing. In Endless, **every** wave clear opens a decree. Wave 20 victory stores `pendingVictoryBoon`; after **Continue Endless** that decree is shown for wave 21.
- `flushEvents()` drains `state.events` → `Renderer.handleEvents` → `Audio.handleEvents` → `processEvents` (slow-mo triggers, decrees, victory/defeat). Call it after every action or step batch.
- `finishWave` clears `enemyShots`/`shockwaves` before intermission; there are no lingering projectiles to hit you after a wave is won. Intermission is 0.9s (regular) / 1.6s (boss).
- `state.timeScale` is set before each step: `0.3` while `App.slowmo > 0`, else `1`. Intermission timers use real dt; Crownfire's `wrath.active` resolves on real dt and freezes normal systems. Don't set `timeScale` from sim except resets on end states / `continueEndless`.
- Rotating a touch device into landscape while `playing` automatically calls `pauseGame()` (the rotate overlay covers a paused sheet). Returning to portrait leaves the pause sheet up. The frame loop also has a hard guard: if `rotateActive && view === 'playing'` it pauses before stepping, so starting/reviving a run while already landscape cannot run unseen. Only coarse-pointer devices get the prompt; narrow desktop windows keep playing.
- `pauseGame()` builds owned-boon chips. Restart/Abandon require confirmation via `#pause-confirm`; `pendingDestructive` routes Escape to cancel the confirm, and Tab is scoped to the confirm while open.
- `visibilitychange` and `window.blur` auto-pause a live run; `InputManager.onBlur` clears sticks/keys.

### Overlay / focus / ghost-click rules

- `showOverlay(el)` adds `.ghost-guard` (`pointer-events:none`, 280ms) to every freshly shown overlay and calls `syncModalState()`. `hideOverlay(el)` also guards the layer revealed underneath (so closing Help cannot ghost-tap the title or pause sheet). This stops double-taps from activating buttons on a new screen. Never remove these guards. Help remembers and restores its opener on close.
- `syncModalState()` sets `inert` on `#hud`, the title and every non-top overlay, remembers the top modal, and on change (`requestAnimationFrame`) moves focus to a priority control (`focusFirstIn`) if focus is outside the dialog. Overlay element IDs are kebab-case (`overlay-build`, etc.) — the `preferred` map in `focusFirstIn` must use those exact IDs and an **ordered array** of selectors (querySelector on a selector list returns DOM order, not priority order).
- `focusableIn(root)` excludes hidden, `inert`, and non-rendered controls. The global Tab handler cycles inside `focusScope ?? topModalLayer()`.
- `hidden` is not enough for overlays: use `.is-hidden` (`display:none !important`). HUD + modal visibility is also managed by `setHudVisible`.
- New interactions that act on a just-rendered button (UPGRADE, WAR CHEST) must debounce via `buildLockUntil` (~260–280ms), or a double-tap buys twice. Keydown handlers must `preventDefault` auto-repeated `Enter`/`NumpadEnter` (as well as P/Esc/Space/Backquote) — otherwise holding Enter machine-guns purchases and auto-picks decree cards even though pointer guards exist.
- `hideToast()` is called when opening build/pause/decree because `#toast` now sits outside `#hud` at z-index 70 (visible above sheets) and stale toasts must not cover new panels.

### Simulation essentials (src/game/sim.ts)

- **Starting coins: 35.** Pad 0 has a free Archer Nest; pads 1–7 unlock by wave per `PAD_DEFS` (see `defs.ts`). Players press `1`–`8` (or tap) to open a pad; the starter is pad 1.
- Enemies travel along `ROAD` by arc-length `dist`; `laneOffset` spreads them across the 42px half-width. Bosses spawn at `dist = 320` (unless overridden) and walk from there.
- Scaling: `enemyHpScale = 1 + 0.14w + 0.032w²`, `enemySpeedScale = 1 + min(0.36, 0.02w)`, `enemyCoinScale = 1 + 0.02w` (w = wave-1). Base speeds: ghoul 80, orc 54, ogre 36, hexer 46, spider 94; bosses 35/37/36 (Lich base HP 1450, others 1250–1400). Elites (eligible: orc/ogre) get ×3.2 HP, ×2.5 coins, **+1 gate damage**, 1.22× radius and ×0.94 speed. Ogre/elite-ogre spawn orders use `headStart` (dist 160 / 300) so slow elites reach the fight and don't leave 60s tails.
- `bossHpFor(wave)`: `1300 * 2.1^tier` for `tier = wave/4 - 1 <= 4` (w20 ≈ 25.3k), then `base * 1.45^(tier-4)`. Boss kills do **not** heal (Iron Crown is the heal source). Killing a boss detonates its summoned adds with source `'wrath'` if the boss died to Crownfire, otherwise `'detonate'` (no Crownfire coin bonus; never recharges Wrath).
- `MAX_ENEMIES = 320`; non-boss spawns stall at cap, bosses always enter. `spawnEnemy` supports `dist`, `wave`, `elite`, `boss`, `summoned`, `ownerBossId`.
- **Bolts use swept segment-circle collision** (`sweptHitT`) — never revert to endpoint-only checks (bolts tunnel small enemies at the dt cap 0.05). Ricochets (`bouncerLeft > 0`) may chain down to tiny damage; no multiplier floor, the stack count is the only limit. `Seeker Bolts` = 2 bounces per stack, ×0.7 damage per bounce.
- **Crownfire** (`triggerWrath`) requires mode playing, meter ≥ 100, no active cast **and at least one live enemy**. During an intermission the HUD shows `HOLD` and the click explains it needs a target (no waste). Regulars are erased; bosses take `170 + 45*wave + (0.12 + 0.05*war_drums) * maxHp`. Strikes resolve on real dt; normal systems are skipped while `wrath.active > 0`.
- **Step safety:** after `updateEnemies`/`updateEnemyShots`/`updateShockwaves`, if `state.mode !== 'playing'` (lethal hit), `step` cleans up and returns immediately. Loops also break once the mode changes. Do not emit post-mortem events after `gameOver`.
- **Wave clear cleanup:** `maybeFinishWave` clears hostile shots, shockwaves, dead bolts/arrows before awarding the bonus. If you add new hostile projectile arrays, clear them there too.
- `damageEnemy(state, enemy, amount, source)` applies **Giant Slayer** (+20%/stack from tower/rider/splash sources to elites/bosses; Wrath excluded). Player bolts get War Chest multiplier + Keen Edge, and a **moving rider bonus** `1 + 0.45 + 0.30 * royal_steed` while `player.moving` (base momentum 45%; Royal Steed also grants +15%/stack move speed). Tower stats multiply Master Engineer × War Chest.
- `killEnemy`: combo window 2.3s, multiplier `1 + min(combo,200)*0.03`, coins = base × 1.25^golden_touch, and ×(1 + 0.5×golden_touch stacks) if `source === 'wrath'`. Wrath gain = value × 1.25^war_drums (not for Wrath-source kills).
- `buyWarChest(state)`: unlimited sink; `warChestCost = round(320 * 1.7^level)`, `warChestMult = 1.06^level`; emits `warChestBought`. Shown inside the build sheet for both empty pads and towers.
- Boon mechanics use `boonStacks(state, id)` at use-site: `twin_shot` (+1 bolt, max 3), `keen_edge` (×1.25 dmg, max 3), `rapid_reload` (÷1.22 cd, max 3), `seeker_bolts` (2 bounces/stack, max 3), `blast_powder` (45% splash/stack, max 2), `royal_steed` (+15% speed and +30% moving damage/stack, max 3), `iron_crown` (+5 max/heal per stack, max 4), `golden_touch` (+25% coins and Crownfire bonus, max 4), `war_drums` (+25% charge and +5% boss max-HP smite per stack, max 2), `master_engineer` (+20% tower dmg, max 4), `rapid_volley` (+18% tower speed, max 3), `winter_curse` (×0.85 speed/stack, max 2), `giant_slayer` (+20% tower/rider dmg to elites/bosses, max 2).
- Tower stats are in `defs.ts`: Archer 35c, double arrow only at L5; Flame 45c, range 110–142 (covers the road); Ballista 70c, damage 31×1.5^(l−1), `special` = **total targets** (4/4/5/5/6), 0.78 falloff per extra target, ×1.2 vs elites/bosses, no off-by-one; Storm 60c, damage 29×1.5^(l−1), range 190–230, chain targets 4/4/5/5/6 (`3 + floor((l+1)/2)`), chain radius 130, 0.90 falloff; costs/preview honor War Chest & boon multipliers; upgrades grow 2.15×. Pad locations moved so every pad is 79–94px from the road centreline.

### Rendering (src/render)

- Canvas backing = `540 × logicalH × renderScale` (≤2); draw in logical units. World (540×960) is shifted down by `layout.worldOffsetY` inside the taller shell on portrait phones; extra top space holds HUD, extra bottom holds the Wrath button/foreground.
- Background cached per resize (`background.ts`). Sprites cached at 2× in `sprites.ts`; enemies mirror when tangent.x < -0.18. Tower art is vector-drawn each frame (`towerArt.ts`), with `renderTowerIcon(canvas, kind, level)` reused in cards/panels.
- `RenderUI` carries `previewTower` (build sheet preview ring on empty pads uses level-1 range of that tower; default Archer). Pads draw a numbered badge (`index+1`) for keyboard 1–8.
- `Renderer.handleEvents` converts sim events to particles/rings/beams/floats/coins/banners/call-outs. `warChestBought` bursts gold at the last-rendered player position.
- Call-out slots: combo y≈500, clear y≈300, boss/wrath y≈420 (relative to world offset). Combo call-outs are suppressed while a boss/wrath callout exists. Keep slots separated.
- HUD: `updateHud()` updates crown bar/state classes, wave, coins (bump + aria-label), boss bar (compact HP formatting ≥100k via `fmtCompact`, name ellipsis, dark scrim), combo badge (≥3), Wrath button (`--wrath`, `.is-ready` only when meter full **and live enemies exist**, `.is-busy`, labels `%`/`HOLD`/`READY`/`BURN!`, dynamic aria-label). `fmtCompact` is in `app.ts`.

### UI / CSS / accessibility

- `#shell` is 540px wide, height = `layout.logicalH`, transform translate+scale. `applyLayout` also sets `--safe-top/right/bottom/left` from `#safe-probe` (env safe areas ÷ scale) and toggles `#shell.is-small` when scale < 0.66. Use `var(--safe-*)` on HUD/footer/sheet padding; don't hard-code screen edges.
- **Viewport meta must stay `width=device-width, initial-scale=1, minimum-scale=1, viewport-fit=cover`.** Removing `minimum-scale=1` makes mobile Chrome shrink-to-fit/auto-zoom the fixed shell after load (innerWidth inflated, HUD clipped). Do not add `maximum-scale=1` or `user-scalable=no`; pinch-zoom is intentional, and `.overlay`/`.sheet` allow browser panning/zoom.
- Touch targets are ≥54 logical px for icon/close/primary buttons and ≥58 for pause-grid buttons (so ~32–40 CSS px even on 320px phones, above WCAG 2.5.8 AA). The appended "readability, safe-area, touch-target and accessibility pass" block at the end of `style.css` overrides earlier sizes; edit there or keep both in sync. `#shell.is-small` bumps body copy for 320–350px-wide phones. `.sheet`/`.decree-cards`/`.build-sheet` keep `touch-action: pan-y` and `overflow-y:auto` so small screens can scroll.
- Build sheet: `#build-feedback` (`role=alert`) sits under the header and is visible above the sheet content; failure messages go there (no stale toasts). Cards show stats chips, cost, and a "NEED X MORE" badge with `aria-label` when unaffordable. Max-level towers render the `.tower-max` banner and a full-width sell button. Action buttons carry descriptive `aria-label`s.
- Decree cards: title + rarity badge + description + stack pips; first card receives focus. `preferred` map of `focusFirstIn` must keep IDs right (`overlay-decree` etc.).
- Help copy: use "Crownfire" (not Wrath) for player-facing text; mentions +45% moving damage and keys 1–8 for pads.
- Reduced motion: `@media (prefers-reduced-motion: reduce)` disables CSS animations/transitions and keeps a static glowing `.wrath-btn.is-ready`; JS defaults shake off and `Renderer` uses a static hint pulse.
- Title flows: Begin → wave 1 directly. Pause → Restart/Abandon open `#pause-confirm`; `YES` restarts/abandons, `NO`/Escape cancels. Pause grid has boon chips; quit/restart are separated from toggles by the confirm step.
- Buttons over canvas: HUD has `pointer-events:none`, interactive controls re-enable it. `#toast` is a direct child of `#shell` (z-index 70, `pointer-events:none`) so it is visible above sheets; it is hidden when a new sheet opens. `#debug-panel` is z-index 120 and stays usable with sheets open.

### Input (src/input.ts)

- Pointer targeting: `onPointerDown` on canvas checks pads first (`PAD_TAP_RADIUS=37`). A pending pad becomes a stick/mouse-drag if moved >13px; on pointerup it validates via `input.validatePadTap(padIndex)` **before** resetting; a rejected tap (locked pad) leaves held sticks and keys untouched. `App.validatePadTap` owns the locked-pad toast.
- Touch on left half = move stick; right half = aim stick. Mouse: held left button aims toward cursor; pad clicks via pendingPad. `getSticks()` is read by the renderer.
- Keyboard: `InputManager` handles WASD/arrows; `App` handles `P`/`Esc` (pause/resume/close), `Space` (Crownfire), `M` (mute), `1`–`8` (open pad), and Tab trapping. `DebugPanel` handles `` ` ``. Keydown handlers ignore `e.repeat` (except Tab) and ignore events from `<input>`/`<textarea>`/`<select>`.
- On `window.blur`: InputManager clears keys/sticks/pendingPad/mouse; App auto-pauses if playing.
- `preventDefault` on Space/P/Esc/digits while playing/building; opening a pad from the keyboard sets `input.usedBuild` and resets input.

## Tuning knobs

| What | Where |
| --- | --- |
| Rider speed/HP/fire interval/bolt damage/range/i-frames | `PLAYER` in `defs.ts` |
| Base enemy stats, coins, score, wrath values, colours | `ENEMIES` in `defs.ts` |
| HP/speed/coin wave scaling, boss HP curve | functions in `defs.ts` |
| Boss cycle / titles | `BOSS_ORDER`, `bossKeyForWave`, `bossTitle` |
| Starting coins | `createGame` in `sim.ts` (`coins`, `totalCoins` = 35) |
| Tower costs/stats/upgrade costs | `TOWERS` in `defs.ts` |
| Global build/target caps (pierce falloff, boss bonus, chain radius/falloff) | `BALLISTA_*`, `STORM_*` constants in `defs.ts` |
| War Chest cost/growth/bonus | `WAR_CHEST` in `defs.ts` |
| Pads, unlock waves, starter tower | `PAD_DEFS` in `defs.ts` |
| Sell refund | `SELL_REFUND` (0.6) |
| Boon text/caps/odds | `boons.ts`; numeric effects at use-sites in `sim.ts` |
| Wave composition, spawn timings, pack sizes, elites, boss spawn time | `buildWaveQueue` in `waves.ts` |
| Combo window/milestones | `COMBO_WINDOW`, `COMBO_MILESTONES` in `defs.ts` |
| Crownfire boss damage and per-kill charge | `WRATH_BOSS_*` in `defs.ts`, `enemy.wrathValue`, `updateWrath` |
| Intermission lengths | `maybeFinishWave` (0.9 / 1.6) |
| HUD/banner/callouts | `src/render/renderer.ts`, `updateHud` in `app.ts` |
| Procedural audio | `src/audio.ts` |

Balance baseline (12 seeds, base 1001, `--policy balanced --seeds 12`): **10/12 campaign wins, avg final HP ~13.9, ~0.8 leaks/run, avg time ~10.7 min.** The scripted balanced plan in `bot.ts` is 2 Flame / 3 Storm / 2 Ballista + the starter Archer. `--movement zero` is much worse (4/12, avg HP ~6.8, leaks in 9/12); `--no-boons` 0/12; `--no-wrath` 3/12; `all_ballista` 3/12; `all_flame` 0/12 (reaches wave 20 but lacks boss single-target DPS — Flame is still load-bearing in mixed builds); `archer_spam` 0/12; `all_storm` 10/12 (ties the mixed plan, so it is not overpowered, just viable). Endless reaches roughly wave 30–60 depending on build (not a wall at 24). 12–20 seeds give a stable picture; 6 is noisy and RNG/timing causes ±1–2 win swings.

## Debug & QA for agents

- Open the built file with `?debug=1&seed=N` (dev always debug). Press `` ` `` or call `toggleDebugPanel()` to hide the panel for screenshots. Full API/panel reference: `tools/README.md`.
- `jumpToWave` clamps to 1..60 (`MAX_DEBUG_WAVE`); don't raise it without checking queue sizes (wave 999 builds ~540k spawn orders).
- Debug revive (`debugEnsurePlaying`) resets a finished run to full Crown HP, clears enemies/projectiles/shots/shockwaves/queue and Wrath state before reviving, and **preserves the `endless` flag** (an Endless defeat must not revive as a campaign run that shows Victory at wave 21+). Debug `killAll`/`clearWave` cancel an active Crownfire first; `clearWave` resolves immediately even mid-cinematic.
- `getDebugInfo().boss` uses the same kind-match check as HUD (`bossTitle(wave)` only when the live boss matches that wave's archetype).
- `tools/qa.mjs` runs on the **built** file via `file://` in 6 Chromium contexts: mobile touch flow, horde stress/FPS, desktop keyboard+mouse, offline/landscape/narrow-desktop/debug-revive, and a 320×568 small-phone readability flow. It checks: first-run hints, touch sticks, locked-pad rejection, build-card RANGE/DPS/RATE + affordability/feedback, double-tap UPGRADE debounce **and real CDP auto-repeat Enter** on the refocused button, first decree after wave 1, pause/boon chips/confirm/help (revealed layers re-guarded), boss → decree, Crownfire gating, victory → Endless → decree, defeat → Ride Again, quit confirm → title ghost guard, hero/settings/best persistence, no network requests, zero console/page errors, offline boot, landscape auto-pause including starting while already landscape, narrow desktop not blocked, debug revive + clear-during-Wrath, keyboard-only build via Digit2+Enter, key-repeat guard, focus move/trap, compact horde FPS, small-phone scroll/no-overflow. Update it when behavior changes.
- Visual changes: actually view screenshots (`tools/out/qa/`), including at 320×568 for small-phone readability (help scrolls, build sheet fits) and 1280×800 desktop.
- Tests: `tests/sim.test.ts` covers gen, economy, boons, combat, wrath, end states, campaign/endless, bot integration, wave cleanup, no-target Wrath, full seeker bounces, 20fps swept collision, Ballista target strings, War Chest, Royal Steed momentum, Giant Slayer, Golden Touch Crownfire coins. Keep it pure Node (no DOM imports).
- No binary assets. Never add remote URLs or non-inline files; `npm run verify` checks the artifact, `npm run qa` checks runtime.

## Common pitfalls

- **Mobile viewport auto-zoom:** see viewport meta rule. Without `minimum-scale=1`, HUD controls slide off-screen after load and pause taps miss.
- **Double taps on fresh overlays/buttons:** every overlay show is ghost-guarded; UPGRADE/WAR CHEST use `buildLockUntil`. If a new button action can be repeated, add a lock or guard.
- **Focus lands on the close button:** `querySelector` with a comma list returns DOM order; use ordered selectors in `focusFirstIn` (already fixed). Overlay IDs are kebab-case.
- **Toasts:** `#toast` is outside HUD now; build errors use inline `#build-feedback`, not toast. Hide toasts when opening overlays.
- **Wrath button stuck non-ready:** ready requires a live enemy; QA must wait for `enemies > 0` before checking `.is-ready`. `triggerWrath` also refuses empty roads.
- **Locked pad resets sticks:** validation must remain before `reset()` in `InputManager.inputPadTap`.
- **Post-death events / intermission deaths:** keep the early exits in `step` and the projectile purge in `maybeFinishWave`. New projectile systems need purge/cleanup handling.
- **Ghost click on build sheet from canvas tap:** the auto guard in `showOverlay` is required. Do not add per-call manual guards that double-reset pointer state.
- **Build sheet height:** it scrolls (`max-height:88%`, `touch-action:pan-y`); content grew with stats chips + War Chest. Keep `.build-body` gap and test at 320×568 + 390×844.
- **Old numeric labels:** README/help copy references +45% move damage, 35 starting coins, tower costs 35/45/70/70, first decree after wave 1, Crownfire = no Wrath naming. Keep docs in sync when tuning.
- **Out-of-date dist:** `npm run build` before QA; QA reads `dists/index.html` directly via file URL.
- **Audio is gesture-gated:** `unlock()` from user gestures; Sword click/unlock on Wrath. Don't create AudioContext at import time.
- **Reduced motion:** CSS media query and JS `settings.shake` default both matter; don't reintroduce infinite CSS animations outside the query's disable list.
- **Debug best records:** debug wins count toward local best; QA contexts are isolated, manual debugging isn't.

## Definition of done

- [ ] `npm run build` clean; `dists/index.html` rebuilt & committed.
- [ ] `npm test` green with tests for new mechanics/fixes.
- [ ] `npm run verify` green.
- [ ] `npm run qa` green; screenshots inspected for mobile (incl. small phone when touching layout) + desktop.
- [ ] `npm run simulate` run for affected policies when balance changed; no accidental trivial win for stationary/boonless/no-tower policies.
- [ ] Docs updated (`README.md`, `AGENTS.md`, `tools/README.md`) when behavior/debug/controls change.
- [ ] Committed in logical units, final commit includes current `dists/index.html`.
