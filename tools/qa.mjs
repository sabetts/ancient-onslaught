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

/** Tap the centre of a selector using real touch coordinates (bypasses stability waits). */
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
  await page.waitForTimeout(180);
  await shot(page, '01-title');

  // --- Start: the game goes straight into wave 1; the first boon is earned after wave 1 ---
  await tapSel(page, '#btn-start');
  await page.waitForTimeout(500);
  let st = await info(page);
  check(st.view === 'playing' && st.wave === 1, 'Begin starts wave 1 immediately (no blind pre-game boon)');
  check(await page.evaluate(() => window.__ancientOnslaught.app.hintsActive === true), 'first-run hints are active');
  check(await page.evaluate(() => window.__ancientOnslaught.app.audio.unlocked === true), 'audio context unlocked by user gesture');
  await page.waitForTimeout(850);
  await shot(page, '02-hints');
  const hintMode = await page.evaluate(() => ({
    touch: window.__ancientOnslaught.app.touchMode,
    move: window.__ancientOnslaught.app.input.usedMove,
    aim: window.__ancientOnslaught.app.input.usedAim,
    build: window.__ancientOnslaught.app.input.usedBuild,
  }));
  check(hintMode.touch === true && !hintMode.move && !hintMode.aim && !hintMode.build, 'touch taps put hints into touch mode');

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
  await shot(page, '03-moving');
  await touch.send('touchEnd', []);
  check(moved.usedMove, 'touch drag registers as movement');
  check(moved.x - before.x > 25 && moved.y - before.y < -5, 'rider follows the floating movement stick', `dx=${(moved.x - before.x).toFixed(1)} dy=${(moved.y - before.y).toFixed(1)}`);

  // --- Touch aim stick (right half) ---
  const aimStart = await touch.shell(320, shellH - 135);
  await touch.send('touchStart', [{ x: aimStart.x, y: aimStart.y, id: 2 }]);
  await touch.send('touchMove', [{ x: aimStart.x + 28, y: aimStart.y - 40, id: 2 }]);
  await page.waitForTimeout(340);
  const aimed = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { usedAim: window.__ancientOnslaught.app.input.usedAim, angles: s.bolts.map((b) => b.angle) };
  });
  await shot(page, '04-aiming');
  await touch.send('touchEnd', []);
  check(aimed.usedAim, 'touch drag registers as manual aim');
  check(aimed.angles.some((ang) => ang < -0.45 && ang > -1.6), 'manual aim fires bolts up-right where the thumb points', aimed.angles.map((x) => x.toFixed(2)).join(','));

  // --- Locked pad taps are rejected without cancelling the movement stick ---
  const moveStart = await touch.shell(96, shellH - 126);
  await touch.send('touchStart', [{ x: moveStart.x, y: moveStart.y, id: 3 }]);
  await touch.send('touchMove', [{ x: moveStart.x + 40, y: moveStart.y - 12, id: 3 }]);
  await page.waitForTimeout(80);
  const lockedPos = await touch.world(335, 288); // pad 3 is locked until wave 2
  // Simulate a second finger tapping the locked pad while the movement finger
  // is still down (CDP's convenience tap would lift the first finger).
  await page.evaluate(({ x, y }) => {
    const c = document.getElementById('game');
    for (const type of ['pointerdown', 'pointerup']) {
      c.dispatchEvent(new PointerEvent(type, {
        pointerId: 44, pointerType: 'touch', clientX: x, clientY: y,
        bubbles: true, cancelable: true, isPrimary: false,
      }));
    }
  }, lockedPos);
  await page.waitForTimeout(220);
  const stillHeld = await page.evaluate(() => {
    const i = window.__ancientOnslaught.app.input;
    return { move: i.hasTouchSticks(), view: window.__ancientOnslaught.view, toast: document.getElementById('toast').textContent };
  });
  check(stillHeld.move && stillHeld.view === 'playing' && stillHeld.toast.includes('unlocks on wave 2'), 'tapping a locked pad gives feedback and keeps the movement stick alive', stillHeld.toast);
  await touch.send('touchEnd', []);
  // wait for the short toast to clear

  // --- Build sheet: unaffordable card feedback (visible above the sheet) ---
  let padPos = await touch.world(350, 458);
  await page.touchscreen.tap(padPos.x, padPos.y);
  await page.waitForTimeout(420); // ghost guard + sheet animation
  check((await info(page)).view === 'build', 'tapping a build pad opens the build sheet');
  check(await page.locator('.build-card').count() === 4, 'four defence types are offered');
  check(await page.locator('.build-card-stats').count() === 4, 'build cards show range / damage / rate stats');
  check(await page.locator('.build-card.cant-afford').count() === 3, 'cards you cannot afford are clearly marked');
  await tapSel(page, '.build-card[data-kind="flame"]');
  await page.waitForTimeout(200);
  const broke = await page.evaluate(() => {
    const fb = document.getElementById('build-feedback');
    const r = fb.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      view: window.__ancientOnslaught.view,
      text: fb.textContent,
      visible: !fb.classList.contains('is-hidden') && r.height > 0,
      onTop: !!top && (top === fb || fb.contains(top) || !!top.closest('#build-feedback')),
    };
  });
  check(broke.view === 'build' && broke.text.includes('Need 10 more coins') && broke.visible && broke.onTop, 'unaffordable tap shows visible inline feedback above the sheet', broke.text);
  await shot(page, '05-build-options-broke');
  await tapSel(page, '#btn-build-close');
  await page.waitForTimeout(300);

  // --- Now fund the run and build a Flame Cauldron ---
  await api(page, 'addCoins', 300);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(padPos.x, padPos.y);
  await page.waitForTimeout(420);
  await shot(page, '06-build-options');
  await tapSel(page, '.build-card[data-kind="flame"]');
  await page.waitForTimeout(380);
  const afterBuild = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { view: window.__ancientOnslaught.view, towers: s.towers.map((t) => `${t.kind}:${t.level}`) };
  });
  check(afterBuild.view === 'playing' && afterBuild.towers.includes('flame:1'), 'Flame Cauldron is built and battle resumes');
  await shot(page, '07-built');

  // --- Tower panel: double-tapping UPGRADE only buys one level ---
  await page.touchscreen.tap(padPos.x, padPos.y);
  await page.waitForTimeout(420);
  check((await page.locator('.tower-name').textContent()) === 'Flame Cauldron', 'tower panel shows the selected defence');
  await shot(page, '08-tower-panel');
  const upBox = await page.locator('[data-action="upgrade"]').boundingBox();
  await page.touchscreen.tap(upBox.x + upBox.width / 2, upBox.y + upBox.height / 2);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(upBox.x + upBox.width / 2, upBox.y + upBox.height / 2);
  await page.waitForTimeout(360);
  const lvl = await page.evaluate(() => window.__ancientOnslaught.getState().towers.find((t) => t.kind === 'flame').level);
  check(lvl === 2, 'double-tapping UPGRADE only buys one level', `level=${lvl}`);
  await shot(page, '09-tower-upgraded');
  // Holding Enter on the refocused action must not machine-gun upgrades.
  await page.evaluate(() => document.querySelector('[data-action="upgrade"]')?.focus());
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' };
  await touch.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', autoRepeat: false, ...key });
  await page.waitForTimeout(90);
  for (let i = 0; i < 12; i++) {
    await touch.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', autoRepeat: true, ...key });
    await page.waitForTimeout(55);
  }
  await touch.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await page.waitForTimeout(280);
  const heldLvl = await page.evaluate(() => window.__ancientOnslaught.getState().towers.find((t) => t.kind === 'flame').level);
  check(heldLvl === 3, 'holding Enter on the refocused UPGRADE button buys only one more level', `level=${heldLvl}`);
  await tapSel(page, '#btn-build-close');
  await page.waitForTimeout(300);
  check((await info(page)).view === 'playing', 'closing the build sheet resumes play');
  check(await page.evaluate(() => window.__ancientOnslaught.app.hintsActive === false), 'hints retire once all three actions are learned');

  // --- Clearing wave 1 earns the first Royal Decree ---
  await api(page, 'clearWave');
  await page.waitForTimeout(150);
  const guard = await page.evaluate(() => document.getElementById('overlay-decree').classList.contains('ghost-guard'));
  check(guard, 'freshly opened decree overlay is pointer-guarded against double-taps');
  await page.waitForTimeout(430);
  st = await info(page);
  check(st.view === 'decree' && st.wave === 2, 'clearing wave 1 opens the first Royal Decree before wave 2', `view=${st.view} wave=${st.wave}`);
  check(await page.locator('.decree-card').count() === 3, 'three boons are offered');
  await shot(page, '10-starter-decree');
  await tapSel(page, '.decree-card[data-index="0"]');
  await page.waitForTimeout(360);
  st = await info(page);
  check(st.view === 'playing' && st.wave === 2, 'choosing a decree resumes at wave 2');

  // --- Pause, boons, help, destructive confirmation, settings ---
  await tapSel(page, '#btn-pause');
  await page.waitForTimeout(300);
  check((await info(page)).view === 'paused', 'pause button pauses the game');
  check(await page.locator('#pause-boons .boon-chip').count() > 0, 'pause sheet lists owned boons');
  const t1 = await page.evaluate(() => window.__ancientOnslaught.getState().time);
  await page.waitForTimeout(280);
  const t2 = await page.evaluate(() => window.__ancientOnslaught.getState().time);
  check(Math.abs(t1 - t2) < 1e-9, 'simulation time is frozen while paused');
  await shot(page, '11-pause');
  await tapSel(page, '#btn-restart');
  await page.waitForTimeout(250);
  check(await page.locator('#pause-confirm').isVisible(), 'Restart Run asks for confirmation instead of wiping the run instantly');
  check((await info(page)).view === 'paused', 'run is still alive while the confirmation is open');
  await shot(page, '12-pause-confirm');
  await tapSel(page, '#pause-confirm-no');
  await page.waitForTimeout(220);
  check(!(await page.locator('#pause-confirm').isVisible()) && (await info(page)).view === 'paused', 'Keep Riding cancels the confirmation');
  await tapSel(page, '#btn-pause-help');
  await page.waitForTimeout(300);
  check(await page.locator('#overlay-help').isVisible(), 'help sheet opens above pause');
  await shot(page, '13-help');
  await tapSel(page, '#btn-help-ok');
  const pauseRevealGuard = await page.evaluate(() => document.getElementById('overlay-pause').classList.contains('ghost-guard'));
  check(pauseRevealGuard, 'closing help re-guards the pause sheet underneath against ghost taps');
  await page.waitForTimeout(280);
  check(await page.locator('#overlay-pause').isVisible(), 'closing help returns to the pause sheet');
  await tapSel(page, '#btn-pause-sound');
  await page.waitForTimeout(150);
  check((await page.textContent('#sound-label-pause')).includes('OFF'), 'sound toggle flips to OFF');
  await tapSel(page, '#btn-pause-shake');
  await page.waitForTimeout(150);
  check((await page.textContent('#shake-label')).includes('OFF'), 'screen-shake toggle flips to OFF');
  await tapSel(page, '#btn-resume');
  await page.waitForTimeout(340);
  check((await info(page)).view === 'playing', 'resume returns to play');

  // --- Boss wave and decree ---
  await api(page, 'addCoins', 600);
  await api(page, 'jumpToWave', 8);
  await page.waitForTimeout(3300);
  const bossInfo = await info(page);
  check(!!bossInfo.boss, 'boss spawns on wave 8', bossInfo.boss ?? '');
  check(await page.locator('#boss-bar').isVisible(), 'boss health bar is visible');
  await shot(page, '14-boss');
  await api(page, 'clearWave');
  await page.waitForTimeout(480);
  const decreeInfo = await info(page);
  check(decreeInfo.view === 'decree', 'clearing a boss wave opens a Royal Decree');
  check(await page.locator('.decree-card').count() === 3, 'boss decree offers three boons');
  await shot(page, '15-boss-decree');
  await tapSel(page, '.decree-card[data-index="0"]');
  await page.waitForTimeout(360);
  const nextWave = await info(page);
  check(nextWave.view === 'playing' && nextWave.wave === 9, 'choosing a decree resumes at wave 9', `wave=${nextWave.wave}`);

  // --- Crownfire: charged, consumed only with targets, cinematic plays ---
  // Ready state needs at least one living target; charged alone shows HOLD.
  await page.waitForFunction(() => window.__ancientOnslaught.getDebugInfo().enemies > 0, null, { timeout: 10000 });
  await api(page, 'fillWrath');
  await page.waitForTimeout(150);
  check(await page.locator('#btn-wrath').evaluate((el) => el.classList.contains('is-ready')), 'Crownfire button ignites when charged and targets exist');
  await tapSel(page, '#btn-wrath');
  await page.waitForTimeout(300);
  check((await info(page)).wrath === 0, 'Crownfire consumes the meter');
  await shot(page, '16-wrath');
  await page.waitForTimeout(950);
  check((await info(page)).view === 'playing', 'battle continues after the Crownfire cinematic');

  // --- Victory → Endless ---
  await api(page, 'win');
  await page.waitForTimeout(500);
  let end = await info(page);
  check(end.view === 'end' && end.wave === 20, 'victory overlay is shown');
  check((await page.textContent('#end-title')).includes('ENDURE'), 'victory headline is correct');
  check(await page.locator('#btn-end-new').isVisible(), 'victory offers a fresh run');
  await shot(page, '17-victory');
  await tapSel(page, '#btn-end-primary');
  await page.waitForTimeout(480);
  end = await info(page);
  check(end.view === 'decree' && end.wave === 21, 'Continue Endless opens the wave-20 boss decree at wave 21', `view=${end.view} wave=${end.wave}`);
  await shot(page, '18-endless-decree');
  await tapSel(page, '.decree-card[data-index="1"]');
  await page.waitForTimeout(380);
  end = await info(page);
  check(end.view === 'playing' && end.wave === 21, 'Endless play resumes at wave 21');
  check(await page.evaluate(() => window.__ancientOnslaught.getState().endless === true), 'endless flag is set');

  // --- Defeat and restart ---
  await api(page, 'lose');
  await page.waitForTimeout(440);
  end = await info(page);
  check(end.view === 'end', 'defeat overlay is shown');
  check((await page.textContent('#end-title')).includes('FALLEN'), 'defeat headline is correct');
  check(!(await page.locator('#btn-end-new').isVisible()), 'defeat hides the duplicate new-run button');
  const best = await page.evaluate(() => JSON.parse(localStorage.getItem('ao_best_v1') || '{}'));
  check((best.wave ?? 0) >= 20 && (best.score ?? 0) > 0, 'best wave and score are persisted', JSON.stringify(best));
  await shot(page, '19-defeat');
  await tapSel(page, '#btn-end-primary');
  await page.waitForTimeout(420);
  end = await info(page);
  check(end.view === 'playing' && end.wave === 1, 'Ride Again starts a fresh run straight at wave 1');

  // --- Quit with confirmation, then hero choice + persistence ---
  await tapSel(page, '#btn-pause');
  await page.waitForTimeout(260);
  await tapSel(page, '#btn-quit');
  await page.waitForTimeout(220);
  check(await page.locator('#pause-confirm').isVisible() && (await info(page)).view === 'paused', 'Abandon asks for confirmation');
  await tapSel(page, '#pause-confirm-yes');
  const titleGuard = await page.evaluate(() => document.getElementById('screen-title').classList.contains('ghost-guard'));
  check(titleGuard, 'title is tap-guarded right after returning from a run');
  await page.waitForTimeout(400);
  check(await page.locator('#screen-title').isVisible(), 'Abandon returns to the title screen');
  check((await page.textContent('#best-line')).includes('WAVE'), 'title shows the saved best reign');
  await tapSel(page, '#pick-queen');
  await page.waitForTimeout(240);
  check(await page.locator('#pick-queen').evaluate((el) => el.classList.contains('is-active')), 'Queen can be selected');
  await page.waitForTimeout(320);
  await shot(page, '20-title-queen-record');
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
  await page.waitForTimeout(11000);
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
  await shot(page, '21-horde-stress');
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
  await page.waitForTimeout(220);
  const rect = await page.locator('#game').boundingBox();
  check(!!rect && Math.abs(rect.width - 450) < 2 && Math.abs(rect.height - 800) < 2, 'portrait shell scales to fit desktop height', rect ? `${rect.width}×${rect.height}` : 'no rect');
  await shot(page, 'desktop-01-title');
  await page.click('#btn-start');
  await page.waitForTimeout(360);
  check((await info(page)).view === 'playing', 'desktop Start begins wave 1 immediately');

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

  // Keyboard-only building: 2 opens pad 2 (pad 1 holds the free starter archer),
  // Enter picks the focused first card.
  await page.keyboard.press('Digit2');
  await page.waitForTimeout(420);
  check((await info(page)).view === 'build' && await page.locator('.build-card').count() === 4, 'pressing 2 opens the empty pad 2 build sheet (keyboard-only path)');
  await shot(page, 'desktop-02-build');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(380);
  const built = await page.evaluate(() => {
    const s = window.__ancientOnslaught.getState();
    return { view: window.__ancientOnslaught.view, towers: s.towers.length, coins: Math.floor(s.coins) };
  });
  check(built.view === 'playing' && built.towers === 2 && built.coins < 35, 'Enter on the focused card builds an Archer Nest with coins', JSON.stringify(built));

  // Mouse pad click + Escape close.
  const pad = await page.evaluate(() => {
    const a = window.__ancientOnslaught.app;
    const g = document.getElementById('game').getBoundingClientRect();
    const s = g.width / 540;
    return { x: g.left + 350 * s, y: g.top + (458 + a.layout.worldOffsetY) * s };
  });
  await page.mouse.click(pad.x, pad.y);
  await page.waitForTimeout(420);
  check((await info(page)).view === 'build', 'clicking a pad opens the build sheet');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await info(page)).view === 'playing', 'Escape closes the build sheet');

  // Pause, key-repeat guard, resume.
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(240);
  check((await info(page)).view === 'paused', 'P pauses the game');
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p', repeat: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', repeat: true, bubbles: true }));
  });
  await page.waitForTimeout(140);
  check((await info(page)).view === 'paused', 'auto-repeat keydown events do not toggle pause');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(240);
  check((await info(page)).view === 'playing', 'P resumes the game');

  // Focus trap smoke test: opening pause moves focus inside the dialog and Tab wraps.
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(280);
  const focused = await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.className ?? 'none');
  check(focused === 'btn-resume', 'opening a dialog moves focus to its primary action', focused);
  await page.keyboard.press('Tab');
  const trapped = await page.evaluate(() => !!document.activeElement?.closest('#overlay-pause'));
  check(trapped, 'Tab keeps focus inside the open dialog');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(240);

  // Space Crownfire once a target exists.
  await page.waitForFunction(() => window.__ancientOnslaught.getDebugInfo().enemies > 0, null, { timeout: 12000 });
  await api(page, 'fillWrath');
  await page.waitForTimeout(120);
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
  console.log('\n=== Offline single-file + rotate pause + narrow desktop + debug revive ===');

  // Fully offline boot and play.
  const offline = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await offline.setOffline(true);
  const { page: op, errors: oerrs } = await openPage(offline, '?debug=1');
  check(await op.locator('#screen-title').isVisible(), 'game boots from file:// with networking disabled');
  const box = await op.locator('#btn-start').boundingBox();
  if (box) await op.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await op.waitForTimeout(500);
  check((await info(op)).view === 'playing', 'offline game starts a run directly into wave 1');
  check(oerrs.length === 0, 'no errors offline', oerrs.slice(0, 2).join(' | '));
  await offline.close();

  // Landscape phone: rotate prompt must pause the live simulation.
  const land = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const lp = await land.newPage();
  const lerrs = [];
  lp.on('pageerror', (e) => lerrs.push(e.message));
  await lp.goto(FILE_URL + '?debug=1&seed=11');
  await lp.waitForTimeout(420);
  const sb = await lp.locator('#btn-start').boundingBox();
  if (sb) await lp.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await lp.waitForTimeout(400);
  await lp.setViewportSize({ width: 844, height: 390 });
  await lp.waitForTimeout(320);
  check(await lp.locator('#rotate-overlay').isVisible(), 'landscape phone shows the rotate-to-portrait prompt');
  const rinfo1 = await api(lp, 'getDebugInfo');
  const rt1 = await lp.evaluate(() => window.__ancientOnslaught.getState().time);
  await lp.waitForTimeout(650);
  const rt2 = await lp.evaluate(() => window.__ancientOnslaught.getState().time);
  check(rinfo1.view === 'paused' && Math.abs(rt1 - rt2) < 1e-9, 'rotating to landscape pauses the sim while the prompt is up', `view=${rinfo1.view} dt=${(rt2 - rt1).toFixed(3)}`);
  await lp.screenshot({ path: path.join(SHOTS, '22-landscape-paused.png') });
  // A debug/kb run started while already landscape must pause under the prompt too.
  await lp.evaluate(() => window.__ancientOnslaught.restart(11));
  await lp.waitForTimeout(180);
  const rinfo2 = await api(lp, 'getDebugInfo');
  const rt3 = await lp.evaluate(() => window.__ancientOnslaught.getState().time);
  await lp.waitForTimeout(420);
  const rt4 = await lp.evaluate(() => window.__ancientOnslaught.getState().time);
  check(rinfo2.view === 'paused' && Math.abs(rt3 - rt4) < 1e-9, 'starting a run while already landscape pauses immediately under the prompt', `view=${rinfo2.view}`);
  await lp.setViewportSize({ width: 390, height: 844 });
  await lp.waitForTimeout(360);
  check(await lp.locator('#overlay-pause').isVisible() && (await info(lp)).view === 'paused', 'returning to portrait shows the pause sheet (no unseen damage)');
  check(lerrs.length === 0, 'no errors during rotation', lerrs.slice(0, 2).join(' | '));
  await land.close();

  // Narrow, short desktop windows are not mistaken for a landscape phone.
  const narrow = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const np = await narrow.newPage();
  const nerrs = [];
  np.on('pageerror', (e) => nerrs.push(e.message));
  await np.goto(FILE_URL + '?debug=1');
  await np.waitForTimeout(420);
  check(!(await np.locator('#rotate-overlay').isVisible()), 'narrow desktop window is not blocked by the rotate prompt');
  await np.locator('#btn-start').click();
  await np.waitForTimeout(420);
  check((await info(np)).view === 'playing', 'narrow desktop window can start and play a run');
  await np.screenshot({ path: path.join(SHOTS, '23-narrow-desktop.png') });
  check(nerrs.length === 0, 'no errors in the narrow desktop window', nerrs.slice(0, 2).join(' | '));
  await narrow.close();

  // Debug revive after defeat leaves a clean, full-health, empty run.
  const dbg = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const dp = await dbg.newPage();
  await dp.goto(FILE_URL + '?debug=1&seed=77');
  await dp.waitForTimeout(420);
  await api(dp, 'toggleDebugPanel');
  await api(dp, 'restart', 77);
  await api(dp, 'jumpToWave', 8);
  await dp.waitForTimeout(900);
  await api(dp, 'lose');
  await dp.waitForTimeout(400);
  check((await info(dp)).view === 'end', 'debug lose shows the defeat overlay');
  await api(dp, 'addCoins', 50);
  await dp.waitForTimeout(250);
  const revived = await info(dp);
  check(revived.view === 'playing' && revived.hp === revived.maxHp && revived.enemies === 0, 'debug actions after defeat revive a clean, full-health run', JSON.stringify({ hp: revived.hp, enemies: revived.enemies, view: revived.view }));
  // Debug Win + Clear Wave during an active Crownfire must resolve immediately.
  await api(dp, 'restart', 77);
  await api(dp, 'jumpToWave', 3);
  await dp.waitForTimeout(900);
  await api(dp, 'fillWrath');
  await dp.waitForTimeout(100);
  await api(dp, 'triggerWrath');
  await api(dp, 'clearWave');
  await dp.waitForTimeout(120);
  const clearedDuringWrath = await info(dp);
  check(clearedDuringWrath.wave >= 4 || clearedDuringWrath.view === 'decree', 'debug Clear Wave resolves immediately even during Crownfire', `wave=${clearedDuringWrath.wave} view=${clearedDuringWrath.view}`);
  await dbg.close();
}

async function smallPhoneFlow(browser) {
  console.log('\n=== Small phone readability (320×568, DPR 2) ===');
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const { page, errors } = await openPage(context, '?debug=1&seed=9');
  await api(page, 'toggleDebugPanel');
  await page.waitForTimeout(220);
  await shot(page, '24-small-title');
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflowX <= 0, '320px phone has no horizontal overflow on the title screen');
  await tapSel(page, '#btn-howto-title');
  await page.waitForTimeout(420);
  const help = await page.evaluate(() => {
    const sheet = document.querySelector('.help-sheet');
    const p = document.querySelector('.help-row p');
    const overlay = document.getElementById('overlay-help');
    const r = sheet.getBoundingClientRect();
    sheet.scrollTop = sheet.scrollHeight;
    return {
      scrollable: sheet.scrollHeight > sheet.clientHeight + 2,
      scrolled: sheet.scrollTop > 0,
      fontLogical: parseFloat(getComputedStyle(p).fontSize),
      touchAction: getComputedStyle(overlay).touchAction,
      fitsViewport: r.left >= -1 && r.right <= window.innerWidth + 1,
    };
  });
  check(help.scrollable && help.scrolled, 'help sheet scrolls on a 320×568 phone');
  check(help.fontLogical >= 19, 'small-phone help copy is bumped to a readable logical size', `${help.fontLogical}px logical`);
  check(help.touchAction !== 'none' && help.fitsViewport, 'help overlay allows scrolling and fits the viewport horizontally', `touch-action:${help.touchAction}`);
  await page.waitForTimeout(120);
  await shot(page, '25-small-help-scrolled');
  const okBox = await page.locator('#btn-help-ok').boundingBox();
  if (okBox) await page.touchscreen.tap(okBox.x + okBox.width / 2, okBox.y + okBox.height / 2);
  const smallTitleGuard = await page.evaluate(() => document.getElementById('screen-title').classList.contains('ghost-guard'));
  check(smallTitleGuard, 'closing help re-guards the title screen underneath');
  await page.waitForTimeout(360);
  await tapSel(page, '#btn-start');
  await page.waitForTimeout(500);
  check((await info(page)).view === 'playing', 'run starts on a 320×568 phone');
  await api(page, 'addCoins', 300);
  await page.evaluate(() => window.__ancientOnslaught.app.onPadTap(1));
  await page.waitForTimeout(420);
  const build = await page.evaluate(() => {
    const sheet = document.querySelector('.build-sheet');
    const sheetRect = sheet.getBoundingClientRect();
    const first = document.querySelector('.build-card')?.getBoundingClientRect();
    return {
      view: window.__ancientOnslaught.view,
      cards: document.querySelectorAll('.build-card').length,
      fitsWidth: sheetRect.left >= -1 && sheetRect.right <= window.innerWidth + 1,
      firstVisible: !!first && first.top >= -1 && first.bottom <= window.innerHeight + 1,
    };
  });
  check(build.view === 'build' && build.cards === 4 && build.fitsWidth && build.firstVisible, 'build sheet is usable on a 320×568 phone');
  await shot(page, '26-small-build');
  check(errors.length === 0, 'no errors on the 320px phone', errors.slice(0, 2).join(' | '));
  await context.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await mobileFlow(browser);
  await stressFlow(browser);
  await desktopFlow(browser);
  await edgeFlows(browser);
  await smallPhoneFlow(browser);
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
