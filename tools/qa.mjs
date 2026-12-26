// End-to-end QA for the built single-file game.
//
//   npm run qa
//
// Opens dists/index.html straight from the filesystem (no server, no network)
// in Chromium via Playwright, drives the game with real touch/keyboard/mouse
// input, uses the hidden `?debug=1` hooks to reach late-game states quickly,
// and saves screenshots to tools/out/qa/. Exits non-zero on any failed check.
//
// Requirements: `npm install` and `npx playwright install chromium`.

import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dists', 'index.html');
const SHOTS = path.join(ROOT, 'tools', 'out', 'qa');
if (!existsSync(DIST)) {
  console.error('dists/index.html is missing. Run `npm run build` first.');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });
const FILE_URL = pathToFileURL(DIST).href;

const failures = [];
function check(ok, label, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!ok) failures.push(label);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

async function openPage(context, query = '?debug=1&seed=123') {
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(FILE_URL + query);
  await page.waitForFunction(() => !!window.__ancientOnslaught, null, { timeout: 15000 });
  await page.waitForTimeout(450);
  return { page, errors, requests };
}

const api = (page, fn, ...args) =>
  page.evaluate(([f, a]) => window.__ancientOnslaught[f](...a), [fn, args]);
const info = (page) => api(page, 'getDebugInfo');

/** Tap the centre of a selector using a real touch event (bypasses stability checks). */
async function tapSel(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`tapSel: no bounding box for ${selector}`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

function touchHelpers(context, page) {
  return (async () => {
    const cdp = await context.newCDPSession(page);
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const shell = (lx, ly) => page.evaluate(([x, y]) => {
      const a = window.__ancientOnslaught.app;
      const r = document.getElementById('game').getBoundingClientRect();
      return { x: r.left + (x / 540) * r.width, y: r.top + (y / a.layout.logicalH) * r.height };
    }, [lx, ly]);
    const world = (wx, wy) => page.evaluate(([x, y]) => {
      const a = window.__ancientOnslaught.app;
      const r = document.getElementById('game').getBoundingClientRect();
      const L = a.layout;
      return { x: r.left + (x / 540) * r.width, y: r.top + ((y + L.worldOffsetY) / L.logicalH) * r.height };
    }, [wx, wy]);
    return { cdp, send, shell, world };
  })();
}

async function mobileFlow(browser) {
  console.log('\n=== Mobile touch flow (390×844, DPR 2, Chromium) ===');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const { page, errors, requests } = await openPage(context);
  const touch = await touchHelpers(context, page);
  const shellH = await page.evaluate(() => window.__ancientOnslaught.app.layout.logicalH);
  await api(page, 'toggleDebugPanel');
  await page.waitForTimeout(150);
  await shot(page, '01-title');

  // --- Start and starter decree ---
  await tapSel(page, '#btn-start');
  await page.waitForTimeout(500);
  check(await page.locator('#overlay-decree').isVisible(), 'starter decree opens');
  check(await page.locator('.decree-card').count() === 3, 'three starter boons offered');
  await shot(page, '02-decree');
  await tapSel(page, '.decree-card[data-index="0"]');
  await page.waitForTimeout(400);
  check((await info(page)).view === 'playing', 'game resumes after choosing starter boon');
  check(await page.evaluate(() => window.__ancientOnslaught.app.hintsActive === true), 'first-run hints are active');
  check(await page.evaluate(() => window.__ancientOnslaught.app.audio.unlocked === true), 'audio context unlocked by user gesture');
  await page.waitForTimeout(1200);
  await shot(page, '03-hints');
  // The touch tap should have put the hint copy into touch mode.
  const hintMode = await page.evaluate(() => ({
    touch: window.__ancientOnslaught.app.touchMode,
    move: window.__ancientOnslaught.app.input.usedMove,
    aim: window.__ancientOnslaught.app.input.usedAim,
    build: window.__ancientOnslaught.app.input.usedBuild,
  }));
  check(hintMode.touch === true && !hintMode.move && !hintMode.aim && !hintMode.build, 'hints tracked as touch controls before use');

  // --- Touch movement stick (left half) ---
  const before = await page.evaluate(() => {
    const p = window.__ancientOnslaught.getState().player;
    return { x: p.x, y: p.y };
  });
  const a = await touch.shell(90, shellH - 120);
  await touch.send('touchStart', [{ x: a.x, y: a.y, id: 1 }]);
  await touch.send('touchMove', [{ x: a.x + 44, y: a.y - 22, id: 1 }]);
  await page.waitForTimeout(420);
  const moved = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { x: s.player.x, y: s.player.y, usedMove: window.__ancientOnslaught.app.input.usedMove };
  });
  await shot(page, '04-moving');
  await touch.send('touchEnd', []);
  check(moved.usedMove, 'touch drag registers as movement');
  check(moved.x - before.x > 25 && moved.y - before.y < -5, 'rider follows the floating movement stick', `dx=${(moved.x - before.x).toFixed(0)} dy=${(moved.y - before.y).toFixed(0)}`);

  // --- Touch aim stick (right half) ---
  const aimStart = await touch.shell(320, shellH - 135);
  await touch.send('touchStart', [{ x: aimStart.x, y: aimStart.y, id: 2 }]);
  await touch.send('touchMove', [{ x: aimStart.x + 28, y: aimStart.y - 40, id: 2 }]);
  await page.waitForTimeout(360);
  const aimed = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return {
      usedAim: window.__ancientOnslaught.app.input.usedAim,
      angles: s.bolts.map((b) => b.angle),
    };
  });
  await shot(page, '05-aiming');
  await touch.send('touchEnd', []);
  check(aimed.usedAim, 'touch drag registers as manual aim');
  check(aimed.angles.some((ang) => ang < -0.45 && ang > -1.6), 'manual aim fires bolts up-right where the thumb points', aimed.angles.map((x) => x.toFixed(2)).join(','));

  // --- Build panel + flame cauldron ---
  await api(page, 'addCoins', 300);
  await page.waitForTimeout(120);
  let padPos = await touch.world(350, 458);
  await page.touchscreen.tap(padPos.x, padPos.y);
  await page.waitForTimeout(420);
  check((await info(page)).view === 'build', 'tapping a build pad opens the build sheet');
  check(await page.locator('.build-card').count() === 4, 'four defence types are offered');
  await shot(page, '06-build-options');
  await tapSel(page, '.build-card[data-kind="flame"]');
  await page.waitForTimeout(380);
  const afterBuild = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { view: window.__ancientOnslaught.view, towers: s.towers.map((t) => `${t.kind}:${t.level}`) };
  });
  check(afterBuild.view === 'playing' && afterBuild.towers.includes('flame:1'), 'Flame Cauldron is built and battle resumes');
  await shot(page, '07-built');
  // Upgrade panel
  await page.touchscreen.tap(padPos.x, padPos.y);
  await page.waitForTimeout(420);
  check((await page.locator('.tower-name').textContent()) === 'Flame Cauldron', 'tower panel shows the selected defence');
  await shot(page, '08-tower-panel');
  await tapSel(page, '[data-action="upgrade"]');
  await page.waitForTimeout(280);
  const lvl = await page.evaluate(() => window.__ancientOnslaught.getState().towers.find((t) => t.kind === 'flame').level);
  check(lvl === 2, 'upgrade button raises tower level to 2');
  await shot(page, '09-tower-upgraded');
  await tapSel(page, '#btn-build-close');
  await page.waitForTimeout(300);
  check((await info(page)).view === 'playing', 'closing the build sheet resumes play');
  await page.waitForTimeout(350);
  check(await page.evaluate(() => window.__ancientOnslaught.app.hintsActive === false), 'hints retire once all three actions are learned');

  // --- Pause, help, settings ---
  await tapSel(page, '#btn-pause');
  await page.waitForTimeout(260);
  check((await info(page)).view === 'paused', 'pause button pauses the game');
  const t1 = await page.evaluate(() => window.__ancientOnslaught.getState().time);
  await page.waitForTimeout(300);
  const t2 = await page.evaluate(() => window.__ancientOnslaught.getState().time);
  check(Math.abs(t1 - t2) < 1e-9, 'simulation time is frozen while paused');
  await shot(page, '10-pause');
  await tapSel(page, '#btn-pause-help');
  await page.waitForTimeout(300);
  check(await page.locator('#overlay-help').isVisible(), 'help sheet opens above pause');
  await shot(page, '11-help');
  await tapSel(page, '#btn-help-ok');
  await page.waitForTimeout(250);
  check(await page.locator('#overlay-pause').isVisible(), 'closing help returns to the pause sheet');
  await tapSel(page, '#btn-pause-sound');
  await page.waitForTimeout(150);
  check((await page.textContent('#sound-label-pause')).includes('OFF'), 'sound toggle flips to OFF');
  await tapSel(page, '#btn-pause-shake');
  await page.waitForTimeout(150);
  check((await page.textContent('#shake-label')).includes('OFF'), 'screen-shake toggle flips to OFF');
  await tapSel(page, '#btn-resume');
  await page.waitForTimeout(320);
  check((await info(page)).view === 'playing', 'resume returns to play');

  // --- Boss wave and decree ---
  await api(page, 'addCoins', 600);
  await api(page, 'jumpToWave', 8);
  await page.waitForTimeout(3300);
  const bossInfo = await info(page);
  check(!!bossInfo.boss, 'boss spawns on wave 8', bossInfo.boss ?? '');
  check(await page.locator('#boss-bar').isVisible(), 'boss health bar is visible');
  await shot(page, '12-boss');
  await api(page, 'clearWave');
  await page.waitForTimeout(420);
  const decreeInfo = await info(page);
  check(decreeInfo.view === 'decree', 'clearing a boss wave opens a Royal Decree');
  check(await page.locator('.decree-card').count() === 3, 'boss decree offers three boons');
  await shot(page, '13-boss-decree');
  await tapSel(page, '.decree-card[data-index="0"]');
  await page.waitForTimeout(360);
  const nextWave = await info(page);
  check(nextWave.view === 'playing' && nextWave.wave === 9, 'choosing a decree resumes at wave 9', `wave=${nextWave.wave}`);

  // --- Crownfire ---
  await api(page, 'fillWrath');
  await page.waitForTimeout(120);
  check(await page.locator('#btn-wrath').evaluate((el) => el.classList.contains('is-ready')), 'Crownfire button ignites when charged');
  await tapSel(page, '#btn-wrath');
  await page.waitForTimeout(300);
  check((await info(page)).wrath === 0, 'Crownfire consumes the Wrath meter');
  await shot(page, '14-wrath');
  await page.waitForTimeout(950);
  check((await info(page)).view === 'playing', 'battle continues after the Crownfire cinematic');

  // --- Victory → Endless ---
  await api(page, 'win');
  await page.waitForTimeout(550);
  let end = await info(page);
  check(end.view === 'end' && end.wave === 20, 'victory overlay is shown');
  check((await page.textContent('#end-title')).includes('ENDURE'), 'victory headline is correct');
  check(await page.locator('#btn-end-new').isVisible(), 'victory offers a fresh run');
  await shot(page, '15-victory');
  await tapSel(page, '#btn-end-primary');
  await page.waitForTimeout(480);
  end = await info(page);
  check(end.view === 'decree' && end.wave === 21, 'Continue Endless opens the wave-20 boss decree at wave 21', `view=${end.view} wave=${end.wave}`);
  await shot(page, '16-endless-decree');
  await tapSel(page, '.decree-card[data-index="1"]');
  await page.waitForTimeout(420);
  end = await info(page);
  check(end.view === 'playing' && end.wave === 21, 'Endless play resumes at wave 21');
  check(await page.evaluate(() => window.__ancientOnslaught.getState().endless === true), 'endless flag is set');

  // --- Defeat and restart ---
  await api(page, 'lose');
  await page.waitForTimeout(450);
  end = await info(page);
  check(end.view === 'end', 'defeat overlay is shown');
  check((await page.textContent('#end-title')).includes('FALLEN'), 'defeat headline is correct');
  check(!(await page.locator('#btn-end-new').isVisible()), 'defeat hides the duplicate new-run button');
  const best = await page.evaluate(() => JSON.parse(localStorage.getItem('ao_best_v1') || '{}'));
  check((best.wave ?? 0) >= 20 && (best.score ?? 0) > 0, 'best wave and score are persisted', JSON.stringify(best));
  await shot(page, '17-defeat');
  await tapSel(page, '#btn-end-primary');
  await page.waitForTimeout(420);
  check((await info(page)).view === 'decree', 'Ride Again starts a fresh run at the starter decree');
  await tapSel(page, '.decree-card[data-index="0"]');
  await page.waitForTimeout(360);
  end = await info(page);
  check(end.view === 'playing' && end.wave === 1, 'fresh run begins at wave 1');

  // --- Quit, hero choice, persistence across reload ---
  await tapSel(page, '#btn-pause');
  await page.waitForTimeout(220);
  await tapSel(page, '#btn-quit');
  await page.waitForTimeout(420);
  check(await page.locator('#screen-title').isVisible(), 'Abandon returns to the title screen');
  check((await page.textContent('#best-line')).includes('WAVE'), 'title shows the saved best reign');
  await tapSel(page, '#pick-queen');
  await page.waitForTimeout(220);
  check(await page.locator('#pick-queen').evaluate((el) => el.classList.contains('is-active')), 'Queen can be selected');
  await page.waitForTimeout(350);
  await shot(page, '18-title-queen-record');
  check(requests.every((u) => u.startsWith('file:')), 'no network requests during the whole mobile flow', [...new Set(requests.map((u) => u.split(':')[0]))].join(','));
  check(errors.length === 0, 'no console or page errors in the mobile flow', errors.slice(0, 3).join(' | '));

  await page.reload();
  await page.waitForFunction(() => !!window.__ancientOnslaught);
  await page.waitForTimeout(500);
  await api(page, 'toggleDebugPanel');
  await page.waitForTimeout(200);
  check(await page.locator('#pick-queen').evaluate((el) => el.classList.contains('is-active')), 'Queen choice persists after reload');
  check((await page.textContent('#best-line')).includes('WAVE'), 'best reign persists after reload');
  check((await page.textContent('#sound-label-title')).includes('OFF'), 'mute setting persists after reload');
  check((await page.textContent('#shake-label')).includes('OFF'), 'screen-shake setting persists after reload');

  await context.close();
}

async function stressFlow(browser) {
  console.log('\n=== Horde stress + FPS sample (mobile viewport) ===');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const { page, errors } = await openPage(context, '?debug=1&seed=777');
  await api(page, 'toggleDebugPanel');
  await api(page, 'restart', 777);
  await api(page, 'jumpToWave', 19);
  await api(page, 'toggleGod');
  await page.waitForTimeout(11500);
  const state = await info(page);
  const fps = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const t0 = performance.now();
    const tick = () => {
      frames++;
      if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
      else resolve(frames / ((performance.now() - t0) / 1000));
    };
    requestAnimationFrame(tick);
  }));
  await shot(page, '19-horde-stress');
  check(state.enemies > 35, 'late-game wave fills the road with a dense horde', `enemies=${state.enemies}`);
  check(fps > 40, 'headless Chromium keeps a playable frame rate during the horde', `${fps.toFixed(1)} fps`);
  check(errors.length === 0, 'no errors during the stress run', errors.slice(0, 2).join(' | '));
  await context.close();
}

async function desktopFlow(browser) {
  console.log('\n=== Desktop flow (1280×800, keyboard + mouse) ===');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const { page, errors, requests } = await openPage(context, '?debug=1&seed=321');
  await api(page, 'toggleDebugPanel');
  await page.waitForTimeout(200);
  const rect = await page.locator('#game').boundingBox();
  check(!!rect && Math.abs(rect.width - 450) < 2 && Math.abs(rect.height - 800) < 2, 'portrait shell scales to fit desktop height', rect ? `${rect.width}×${rect.height}` : 'no rect');
  await shot(page, 'desktop-01-title');
  await page.click('#btn-start');
  await page.waitForTimeout(420);
  await page.click('.decree-card[data-index="0"]');
  await page.waitForTimeout(160);

  const p0 = await page.evaluate(() => {
    const p = window.__ancientOnslaught.getState().player;
    return { x: p.x, y: p.y };
  });
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(380);
  await page.keyboard.up('KeyD');
  const p1 = await page.evaluate(() => {
    const p = window.__ancientOnslaught.getState().player;
    return { x: p.x, y: p.y };
  });
  check(p1.x - p0.x > 35, 'keyboard D moves the rider right');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(240);
  await page.keyboard.up('ArrowUp');
  const p2 = await page.evaluate(() => {
    const p = window.__ancientOnslaught.getState().player;
    return { x: p.x, y: p.y };
  });
  check(p2.y - p1.y < -20, 'arrow keys also steer the rider');

  // Hold the mouse to aim manually toward an empty patch of ground.
  const target = await page.evaluate(() => {
    const a = window.__ancientOnslaught.app;
    const g = document.getElementById('game').getBoundingClientRect();
    const s = g.width / 540;
    return { x: g.left + 480 * s, y: g.top + (515 + a.layout.worldOffsetY) * s };
  });
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await page.waitForTimeout(340);
  const aimed = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { angles: s.bolts.map((b) => b.angle), usedAim: window.__ancientOnslaught.app.input.usedAim };
  });
  await page.mouse.up();
  check(aimed.usedAim, 'mouse hold registers as manual aim');
  check(aimed.angles.some((ang) => ang < -0.3 && ang > -1.4), 'held mouse fires toward the cursor', aimed.angles.map((x) => x.toFixed(2)).join(','));

  const pad = await page.evaluate(() => {
    const a = window.__ancientOnslaught.app;
    const g = document.getElementById('game').getBoundingClientRect();
    const s = g.width / 540;
    return { x: g.left + 350 * s, y: g.top + (458 + a.layout.worldOffsetY) * s };
  });
  await page.mouse.click(pad.x, pad.y);
  await page.waitForTimeout(380);
  check((await info(page)).view === 'build', 'clicking a pad opens the build sheet');
  await shot(page, 'desktop-02-build');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(260);
  check((await info(page)).view === 'playing', 'Escape closes the build sheet');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(240);
  check((await info(page)).view === 'paused', 'P pauses the game');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(240);
  check((await info(page)).view === 'playing', 'P resumes the game');
  await api(page, 'fillWrath');
  await page.waitForTimeout(100);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  check((await info(page)).wrath === 0, 'Space unleashes Crownfire');
  await page.waitForTimeout(900);
  await shot(page, 'desktop-03-play');
  check(requests.every((u) => u.startsWith('file:')), 'no network requests on desktop');
  check(errors.length === 0, 'no console or page errors on desktop', errors.slice(0, 2).join(' | '));
  await context.close();
}

async function edgeFlows(browser) {
  console.log('\n=== Offline single-file + landscape phone ===');
  const offline = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await offline.setOffline(true);
  const { page: op, errors: oerrs } = await openPage(offline, '?debug=1');
  check(await op.locator('#screen-title').isVisible(), 'game boots from file:// with networking disabled');
  // Tap the actual CTA centre instead of hard-coded pixels.
  const box = await op.locator('#btn-start').boundingBox();
  if (box) await op.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await op.waitForTimeout(420);
  check(await op.locator('#overlay-decree').isVisible(), 'offline game can start a run');
  check(oerrs.length === 0, 'no errors offline', oerrs.slice(0, 2).join(' | '));
  await offline.close();

  const land = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const lp = await land.newPage();
  await lp.goto(FILE_URL + '?debug=1');
  await lp.waitForTimeout(450);
  check(await lp.locator('#rotate-overlay').isVisible(), 'landscape phone shows the rotate-to-portrait prompt');
  await lp.screenshot({ path: path.join(SHOTS, '20-landscape-rotate.png') });
  await land.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await mobileFlow(browser);
  await stressFlow(browser);
  await desktopFlow(browser);
  await edgeFlows(browser);
} finally {
  await browser.close();
}

console.log('\n' + '='.repeat(56));
if (failures.length) {
  console.log(`QA FAILED — ${failures.length} check(s):`);
  for (const f of failures) console.log('  - ' + f);
  process.exitCode = 1;
} else {
  console.log(`QA PASSED — all checks green. Screenshots in tools/out/qa/`);
}
