# Tools & debug guide

Everything in this folder is for building, verifying and debugging **Ancient Onslaught**. Nothing here is needed by `dists/index.html` at runtime, and every script lives in the repo so the next person (or agent) can pick it up.

| Tool | Command | What it does |
| --- | --- | --- |
| Build | `npm run build` | Type-check and emit the single-file `dists/index.html`. |
| Verify dist | `npm run verify` | Static checks: one file, inline JS/CSS/fonts, no external URLs/URL-loading attributes, no leftover imports. |
| Sim tests | `npm test` | Vitest suite for the pure simulation in `src/game/`. |
| Balance bot | `npm run simulate -- [flags]` | Headless deterministic playthroughs (`tools/simulate.ts`). |
| Browser QA | `npm run qa` | Playwright end-to-end checks on the built file (`tools/qa.mjs`). Screenshots land in `tools/out/qa/` (gitignored). |

QA needs Chromium once: `npx playwright install chromium`. Both `qa.mjs` and the bot run entirely from local files and make no network requests.

---

## Balance bot (`tools/simulate.ts`)

```bash
npm run simulate -- --seeds 12 --verbose
npm run simulate -- --seeds 8 --policy archer_spam
npm run simulate -- --policy no_hero --seeds 6
npm run simulate -- --seeds 3 --telemetry      # per-wave duration, leaks, coins, towers
npm run simulate -- --base 5000 --seeds 4      # different seed range
```

Policies: `balanced` (planned tower mix + upgrades), `archer_spam` (only archer nests), `no_towers` (only the free starter; checks hero-only is non-viable), `no_hero` (weak drift movement). The bot reads the same `createGame` / `step` API the game uses. It chooses boons by a fixed priority list in `src/game/bot.ts`.

Useful when tuning: edit numbers in `src/game/defs.ts` or `src/game/waves.ts`, then compare `--policy balanced` vs `--policy archer_spam` / `no_towers`. The bot is intentionally strong and perfect at spending, so treat it as a regression floor rather than the desired human difficulty.

---

## Debug mode

Append **`?debug=1`** to the built file (e.g. `dists/index.html?debug=1`) or run `npm run dev` (debug is always on in dev). This exposes:

1. A floating **DEBUG** panel in the top-left of the shell. Press `` ` `` to hide/show it; use **HIDE** inside it to collapse just the body. Add `&seed=12345` to the URL to make the first run deterministic.
2. `window.__ancientOnslaught` — the same capabilities for scripts and Playwright.
3. Hotkeys: `` ` `` toggles the panel, `M` mutes, `P`/`Esc` pauses, `Space` fires Crownfire. In debug mode, `?seed=` is consumed by the first run only; later runs use random seeds unless you call `restart(seed)`.

### Panel buttons

| Button | Effect |
| --- | --- |
| **Wave** + `GO` | Jump the current run to that wave (clears live projectiles/monsters, sets the next intermission). Pads unlock immediately based on the wave number. |
| **Clear wave** | Kill everything, empty the queue and complete the current wave. On a boss wave this opens the Royal Decree overlay; wave 20 triggers the victory overlay. |
| **+500 coins** | Adds coins to the active run (auto-starts a debug run if none). |
| **Fill Wrath** / (trigger) | Fills the Wrath meter to 100. Trigger it with the real Crownfire button, `Space`, or the API. |
| **Kill all** | Kills all living monsters and awards coins/score; does not skip queued spawns. |
| **Spawn boss** | Spawns the next boss archetype at the top of the road, even on a non-boss wave. |
| **Spawn elites** | Spawns 2 elite ogres and 2 elite orcs in the first half of the road. |
| **Decree** | Opens a fresh Royal Decree choice (applies to the current run, then resumes after picking). |
| **God: ON/OFF** | `state.godMode = true`: rider contact, hex orbs, shockwaves, gate leaks and boss gate-breaches do nothing. Enemies still take damage and die. |
| **Speed x1/x2/x4** | Steps the simulation 1, 2 or 4 times per rendered frame. |
| **Win** | Completes wave 20 immediately and shows the victory overlay. |
| **Lose** | Ends the run immediately and shows the defeat overlay. |
| **Seed** + **Restart** | Starts a fresh debug run (skips the starter decree and first-run hints) with that RNG seed. Blank = random. |

### `window.__ancientOnslaught` API

```ts
const api = window.__ancientOnslaught;

api.getDebugInfo()      // { active, seed, view, wave, phase, hp, maxHp, coins, kills, score, enemies, towers, boss, wrath, god, speed }
api.getState()          // the live GameState (or null on the title screen)
api.view                // 'title' | 'playing' | 'build' | 'decree' | 'paused' | 'end'
api.app                 // the App instance (layout, input, renderer, audio, settings, ...)

api.jumpToWave(n)       // starts a debug run first if needed; closes overlays; teleports to wave n
api.addCoins(n)
api.fillWrath()
api.triggerWrath()      // triggers Crownfire if charged
api.killAll()
api.clearWave()         // ends the current wave; handles boss decrees / victory
api.spawnBoss()
api.spawnElites()
api.toggleGod()
api.cycleSpeed()        // x1 → x2 → x4 → x1
api.win()
api.lose()
api.openDecree()
api.restart(seed?)      // fresh debug run, no hints / starter decree
api.toggleDebugPanel()
api.panel               // DebugPanel instance (show(), hide(), toggle(), refresh())
api.version
```

Notes:
- `jumpToWave` / `addCoins` / etc. call an internal `debugEnsurePlaying()` that closes any end/decree/pause overlay and revives a finished run. `restart()` gives a fresh run with the starter archer and 10 coins.
- Positions are in **world coordinates** (540×960). On tall phones the world is shifted down inside a taller logical shell; `App.layout.worldOffsetY` and `logicalH` describe this. See the click helper in `tools/qa.mjs` for converting world → client pixels.
- `App.input` can be inspected for touch flags (`usedMove`, `usedAim`, `usedBuild`) and `App.hintsActive` tells you if first-run hints are currently showing.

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

`npm run qa` loads `dists/index.html` via `file://` (never a server) in four Chromium contexts and writes numbered screenshots to `tools/out/qa/`:

1. **Mobile touch flow (390×844, DPR 2, hasTouch)** — real CDP touch drags for the move/aim sticks, pad taps, starter decree, building/upgrading, pause/help/settings, boss decree, Crownfire, victory → Continue Endless → decree, defeat → Ride Again, quitting to title, hero/sound/shake/best persistence across reload, zero network requests, zero console errors.
2. **Horde stress** — jumps to wave 19 with god mode, lets the horde accumulate, asserts dense enemy count and measures an FPS sample (fails below 40 fps in headless Chromium), takes a stress screenshot.
3. **Desktop flow (1280×800)** — scaled portrait shell, WASD/arrows movement, mouse-hold aiming, pad clicks, Escape/P pause, Space Crownfire.
4. **Offline & landscape** — boots and starts a run with networking disabled; a landscape phone shows the rotate-to-portrait prompt.

Some behaviours are checked by re-reading the DOM or by `getDebugInfo()`, because visual/game feel still needs a human (or a reviewer looking at the screenshots). When changing UI or juice, update/extend both the assertions and the screenshot set.

**Gotchas when scripting the UI**
- Clicking an animated element with Playwright's normal `.click()` can time out waiting for stability (the Wrath button pulses). Use real touch coordinates or `click({ force: true })` in test code.
- In mobile emulation, `page.click()` fires a **mouse** pointer event and flips the hint copy to WASD/CLICK. Use `page.touchscreen.tap(x, y)` in the mobile flow when you want touch hints.
- The build sheet swallows its own opening ghost click for 280ms (`.ghost-guard`). Wait ≥320ms after tapping a pad before clicking a child.

---

## Extending the tools

- Add new debug actions to `DebugHost` in `src/debug.ts`, implement them on `App` in `src/app.ts`, and (optionally) add a button to `#debug-panel` in `index.html`.
- Keep `tools/qa.mjs` headless and deterministic: prefer `restart(seed)` + `jumpToWave(n)` over waiting for random waves.
- If you add any new network-capable API or external asset, `npm run verify` will (and should) fail. Everything must remain inline.
- Do not commit anything under `tools/out/` — it is git-ignored on purpose.
