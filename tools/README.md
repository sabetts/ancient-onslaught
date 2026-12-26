# Tools & debug guide

Everything in this folder is for building, verifying and debugging **Ancient Onslaught**. Nothing here is needed by `dists/index.html` at runtime, and every script lives in the repo so the next person (or agent) can pick it up.

| Tool | Command | What it does |
| --- | --- | --- |
| Build | `npm run build` | Type-check and emit the single-file `dists/index.html`. |
| Verify dist | `npm run verify` | Static checks: one file, inline JS/CSS/fonts, no external URLs/URL-loading attributes, no leftover imports. |
| Sim tests | `npm test` | Vitest suite for the pure simulation in `src/game/`. |
| Balance bot | `npm run simulate -- [flags]` | Headless deterministic playthroughs (`tools/simulate.ts`): policies, movement modes, Endless. |
| Browser QA | `npm run qa` | Playwright end-to-end checks on the built file (`tools/qa.mjs`). Screenshots land in `tools/out/qa/` (gitignored). |

QA needs Chromium once: `npx playwright install chromium`. Both `qa.mjs` and the bot run entirely from local files and make no network requests.

---

## Balance bot (`tools/simulate.ts`)

```bash
npm run simulate -- --seeds 12 --verbose                          # balanced plan, moving rider
npm run simulate -- --seeds 12 --movement zero                    # stationary tower-defence check
npm run simulate -- --seeds 8 --policy all_ballista
npm run simulate -- --policy all_storm --seeds 8
npm run simulate -- --policy all_flame --seeds 8
npm run simulate -- --policy archer_spam --seeds 8
npm run simulate -- --policy balanced --no-boons --seeds 8
npm run simulate -- --policy balanced --no-wrath --seeds 8
npm run simulate -- --policy balanced --endless --seeds 4        # continue past wave 20
npm run simulate -- --seeds 1 --telemetry                        # per-wave time/leaks/coins
```

Policies: `balanced` (planned tower mix + upgrades + War Chest), `archer_spam`, `all_ballista`, `all_storm`, `all_flame`, `no_upgrades`, `no_towers`. `--movement` is `kite` (default; orbits and dodges), `lazy` (orbits without avoidance) or `zero` (never moves). `--no-boons` and `--no-wrath` disable those systems. Endless runs stop at 45 simulated minutes or death and report the wave reached.

The bot reads the same `createGame`/`step` API as the game: it takes the first boon after wave 1 and after every boss, takes a boon every wave in Endless, buys towers/upgrades with a small reserve for the next planned pad, and buys War Chests once all pads are built. It is intentionally strong and perfect at spending; treat it as a regression floor, not a human difficulty target. Compare policies at the same seed count; 12 seeds gives a useful picture, 6 seeds is noisy.

---

## Debug mode

Append **`?debug=1`** to the built file (e.g. `dists/index.html?debug=1`) or run `npm run dev` (debug is always on in dev). Debug runs skip first-run hints and the wave-1 starter decree; use **Clear wave** on wave 1 to exercise the starter decree. This exposes:

1. A floating **DEBUG** panel in the top-left of the shell. Press `` ` `` to hide/show it; use **HIDE** inside it to collapse just the body. Add `&seed=12345` to the URL to make the first run deterministic.
2. `window.__ancientOnslaught` — the same capabilities for scripts and Playwright.
3. Hotkeys: `` ` `` toggles the panel, `M` mutes, `P`/`Esc` pauses, `Space` fires Crownfire. In debug mode, `?seed=` is consumed by the first run only; later runs use random seeds unless you call `restart(seed)`.

### Panel buttons

| Button | Effect |
| --- | --- |
| **Wave** + `GO` | Jump the current run to that wave (clamped 1–60; clears live projectiles/monsters, sets the next intermission). Pads unlock immediately based on the wave number. The field max is 60 to keep queue generation cheap. |
| **Clear wave** | Kill everything, empty the queue and complete the current wave. Cancels an active Crownfire cinematic and resolves immediately. Wave 1 opens the starter Royal Decree, boss waves open a boss decree, wave 20 triggers victory. |
| **+500 coins** | Adds coins to the active run (auto-starts/revives a debug run if none; reviving sets Crown HP back to max and clears enemies/projectiles). |
| **Fill Wrath** | Fills the Crownfire meter to 100. It only becomes `.is-ready`/castable while at least one monster is alive (otherwise the button shows `WAIT`); trigger it with the real button, `Space`, or `triggerWrath()`. |
| **Kill all** | Kills all living monsters and awards coins/score; does not skip queued spawns. |
| **Spawn boss** | Spawns the next boss archetype at the top of the road, even on a non-boss wave. |
| **Spawn elites** | Spawns 2 elite ogres and 2 elite orcs in the first half of the road. |
| **Decree** | Opens a fresh Royal Decree choice for the current run (closes other overlays and resumes after picking). |
| **God: ON/OFF** | `state.godMode = true`: rider contact, hex orbs, shockwaves, gate leaks and boss gate-breaches do nothing. Enemies still take damage and die. |
| **Speed x1/x2/x4** | Steps the simulation 1, 2 or 4 times per rendered frame. |
| **Win** | Completes wave 20 immediately and shows the victory overlay (Continue Endless then presents the wave-20 boss decree). |
| **Lose** | Ends the run immediately and shows the defeat overlay. |
| **Seed** + **Restart** | Starts a fresh debug run (skips hints/starter decree) with that RNG seed. Blank = random. |

### `window.__ancientOnslaught` API

```ts
const api = window.__ancientOnslaught;

api.getDebugInfo()      // { active, seed, view, wave, phase, hp, maxHp, coins, kills, score, enemies, towers, boss, wrath, god, speed }
api.getState()          // the live GameState (or null on the title screen)
api.view                // 'title' | 'playing' | 'build' | 'decree' | 'paused' | 'end'
api.app                 // the App instance (layout, input, renderer, audio, settings, ...)

api.jumpToWave(n)       // starts/revives a debug run if needed; closes overlays; teleports to wave n (clamped 1..60)
api.addCoins(n)
api.fillWrath()
api.triggerWrath()      // triggers Crownfire only if charged AND at least one live enemy exists
api.killAll()
api.clearWave()         // ends the current wave; handles boss decrees / victory
api.spawnBoss()
api.spawnElites()
api.toggleGod()
api.cycleSpeed()        // x1 → x2 → x4 → x1
api.win()
api.lose()
api.openDecree()        // debug run if needed
api.restart(seed?)      // fresh debug run, no hints / starter decree
api.toggleDebugPanel()
api.panel               // DebugPanel instance (show(), hide(), toggle(), refresh())
api.version
```

Notes:
- `jumpToWave` / `addCoins` / etc. call an internal `debugEnsurePlaying()` that closes any end/decree/pause overlay. If the run had ended, it revives it cleanly: Crown HP restored to max, all enemies/projectiles/shots/shockwaves/Wrath state/queue cleared, phase set to intermission. `restart()` gives a fresh debug run (starter archer, 35 coins).
- Positions are in **world coordinates** (540×960). On tall phones the world is shifted down inside a taller logical shell; `App.layout.worldOffsetY` and `logicalH` describe this. See the click helper in `tools/qa.mjs` for converting world → client pixels.
- `App.input` can be inspected for touch flags (`usedMove`, `usedAim`, `usedBuild`) and `App.hintsActive` says whether first-run hints are showing. `App.view` matches the API's `view`.
- The first Royal Decree is granted after clearing wave 1. A fresh debug run starts directly in wave 1, so call `clearWave()` during wave 1 to see that overlay. `clearWave()` during Crownfire cancels the cinematic and finishes the wave immediately.

### Example: automate a boss fight (Playwright)

```js
await page.goto('file:///abs/path/dists/index.html?debug=1&seed=42');
await page.evaluate(() => window.__ancientOnslaught.toggleDebugPanel()); // hide panel for screenshots
await page.evaluate(() => window.__ancientOnslaught.restart(42));
await page.evaluate(() => window.__ancientOnslaught.addCoins(5000));
await page.evaluate(() => window.__ancientOnslaught.jumpToWave(8));
await page.waitForTimeout(3200);                 // boss walks in, HUD boss bar appears
await page.evaluate(() => window.__ancientOnslaught.clearWave()); // -> Royal Decree overlay
```

In dev mode, import modules directly from `src/` and call pure sim helpers (`buildTower`, `upgradeTower`, `debugSpawn`, ...) if the host API isn't enough. The host API is the stable surface for automations.

---

## Browser QA (`tools/qa.mjs`)

`npm run qa` loads `dists/index.html` via `file://` (never a server) and writes numbered screenshots to `tools/out/qa/` (gitignored). It currently runs six Chromium contexts:

1. **Mobile touch flow (390×844, DPR 2, hasTouch)** — real CDP touch drags for move/aim sticks, touches through Start, locked-pad rejection while a stick is held, build cards with RANGE/DPS/RATE stats and affordability, inline "Need X more coins" feedback visible above the sheet, build/upgrade with double-tap debounce, **CDP auto-repeat Enter keydowns** on the refocused UPGRADE button (only one extra level may be bought), first decree after clearing wave 1, pause with boon chips, restart confirmation, help (revealed pause sheet is ghost-guarded on close), settings, boss → decree, Crownfire gating + slow-mo, victory → Continue Endless → decree, defeat → Ride Again, quit confirmation → title pointer guard, hero choice, best/settings persistence after reload, zero network requests and zero console/page errors.
2. **Horde stress** — jumps to wave 19 with god mode, lets the horde accumulate, checks density and samples FPS (fails under 40 fps in headless Chromium), saves a stress screenshot.
3. **Desktop flow (1280×800)** — scaled portrait shell, WASD/arrows, mouse-hold aiming, keyboard-only build (`Digit2`, `Enter` on the focused first card), mouse pad open + Escape close, P pause with auto-repeat guard, focus move + Tab trap, Space Crownfire once a target is live.
4. **Offline boot** — full run start with networking disabled.
5. **Landscape + narrow desktop + debug revive** — rotating a live run to landscape shows the prompt **and pauses the sim** (time frozen), rotates back to the pause sheet; starting a run while already landscape also pauses immediately under the prompt; an 800×500 fine-pointer desktop window is not blocked by the rotate prompt; debug revive after defeat restores full HP and clears enemies; debug Clear Wave during Crownfire resolves immediately.
6. **Small phone (320×568)** — no horizontal overflow, help sheet scrolls with bumped logical font size and usable Got It button (closing it re-guards the title), build sheet opens/fits with 4 cards.

When changing UI or juice, extend the assertions and screenshot set. Look at the screenshots — green checks do not catch ugly layout. Check 320×568 for small-phone readability when touching typography or sheets.

**Gotchas when scripting the UI**
- Clicking an animated element with Playwright's normal `.click()` can time out waiting for stability (the Wrath button pulses). Use touch coordinates, `click({ force: true })`, or `page.keyboard.press('Space')`.
- In mobile emulation, `page.click()` sends a **mouse** pointer event and flips hints to WASD/CLICK. Use `page.touchscreen.tap(x, y)` for touch flows so `touchMode` stays true.
- Every freshly shown overlay is ghost-guarded for 280ms. Wait ≥320ms after transitions before clicking/tapping children (the first few QA waits do this deliberately).
- After `Digit1` the first pad (starter Archer) opens as an upgrade panel; use `Digit2` to open an empty pad.
- Wrath is only `.is-ready`/castable while at least one enemy lives. Wait for `getDebugInfo().enemies > 0` before checking Ready.
- The 320px layout is intentionally served by the `#shell.is-small` CSS bump; help scrolls. Run `node`/Playwright captures at 320×568 after font-size changes.
- Don't remove `minimum-scale=1` from the viewport meta to "allow zoom" — without it mobile Chromium auto-zooms the fixed shell and the HUD slides off-screen. Maximum-scale/user-scalable are intentionally absent.

---

## Extending the tools

- Add new debug actions to `DebugHost` in `src/debug.ts`, implement them on `App` in `src/app.ts`, and (optionally) add a button to `#debug-panel` in `index.html` (keep wave inputs within `MAX_DEBUG_WAVE = 60`).
- Keep `tools/qa.mjs` headless and deterministic: prefer `restart(seed)` + `jumpToWave(n)` over waiting for random waves.
- If you add any new network-capable API or external asset, `npm run verify` will (and should) fail. Everything must remain inline.
- Do not commit anything under `tools/out/` — it is git-ignored on purpose.
