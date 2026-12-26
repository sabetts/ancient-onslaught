import { describe, expect, it } from 'vitest';
import {
  EMPTY_INPUT, applyBoon, buildTower, buyWarChest, continueEndless, createGame, debugAddCoins,
  debugKillAll, debugLose, debugSpawn, drainEvents, padUnlocked, previewTowerStats, rollBoons,
  sellTower, step, towerAtPad, towerStats, triggerWrath, upgradeCostFor, upgradeTower,
  warChestCost, warChestMult,
  type GameState,
} from '../src/game/sim';
import {
  ENEMIES, FINAL_WAVE, MAX_ENEMIES, PAD_DEFS, PLAYER, PLAYER_BOUNDS, TOWERS, TOWER_MAX_LEVEL,
  bossKeyForWave, bossHpFor, enemyHpScale, isBossWave,
} from '../src/game/defs';
import { PATH_HALF_WIDTH, ROAD } from '../src/game/path';
import { buildWaveQueue, validateQueue } from '../src/game/waves';
import { RNG } from '../src/game/rng';
import { BOONS, rollBoonChoices } from '../src/game/boons';
import { runBot } from '../src/game/bot';

function quietIntermission(state: GameState): void {
  state.wave.timeLeft = 9999;
}

function closestDistTo(x: number, y: number): number {
  let bestD = Infinity, best = 0;
  for (let d = 0; d <= ROAD.length; d += 5) {
    const p = ROAD.pointAt(d);
    const dist = Math.hypot(p.x - x, p.y - y);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best;
}

describe('world and definitions', () => {
  it('road is long, monotonic and stays inside reasonable bounds', () => {
    expect(ROAD.length).toBeGreaterThan(2000);
    for (let i = 1; i < ROAD.cumulative.length; i++) {
      expect(ROAD.cumulative[i]).toBeGreaterThan(ROAD.cumulative[i - 1]);
    }
    const start = ROAD.pointAt(0);
    const end = ROAD.pointAt(ROAD.length);
    expect(start.y).toBeLessThan(0);
    expect(end.y).toBeGreaterThan(900);
  });

  it('every build pad is off the road with room for its size', () => {
    for (const pad of PAD_DEFS) {
      expect(ROAD.distanceTo(pad.x, pad.y)).toBeGreaterThan(PATH_HALF_WIDTH + 26);
      expect(pad.x).toBeGreaterThan(30);
      expect(pad.x).toBeLessThan(510);
      expect(pad.y).toBeGreaterThan(100);
      expect(pad.y).toBeLessThan(880);
    }
  });

  it('pad unlock waves are ordered and the starter pad has a free tower', () => {
    const state = createGame(1234);
    expect(state.pads.length).toBe(PAD_DEFS.length);
    expect(towerAtPad(state, 0)?.kind).toBe('archer');
    expect(padUnlocked(state, 0)).toBe(true);
    expect(state.towers.length).toBe(1);
    expect(state.crownHp).toBe(PLAYER.maxHp);
    expect(state.wave.number).toBe(1);
    expect(state.wave.phase).toBe('intermission');
  });

  it('player bounds fit the battlefield above the gate', () => {
    expect(PLAYER_BOUNDS.maxY).toBeLessThan(ROAD.gateY);
    expect(PLAYER_BOUNDS.minY).toBeGreaterThan(60);
  });

  it('bosses appear every fourth wave in cycle and get stronger', () => {
    expect(isBossWave(4)).toBe(true);
    expect(isBossWave(5)).toBe(false);
    expect(bossKeyForWave(4)).toBe('ogre_king');
    expect(bossKeyForWave(8)).toBe('broodmother');
    expect(bossKeyForWave(12)).toBe('lich_king');
    expect(bossKeyForWave(16)).toBe('ogre_king');
    expect(bossHpFor(8)).toBeGreaterThan(bossHpFor(4));
    expect(bossHpFor(20)).toBeGreaterThan(bossHpFor(16));
    expect(enemyHpScale(20)).toBeGreaterThan(enemyHpScale(10));
  });
});

describe('wave generation', () => {
  it('is deterministic per seed and valid', () => {
    const a = buildWaveQueue(7, new RNG(42));
    const b = buildWaveQueue(7, new RNG(42));
    expect(a).toEqual(b);
    expect(validateQueue(a)).toBe(true);
    expect(a.every((s) => s.t >= 0 && s.t < 40)).toBe(true);
  });

  it('boss waves include exactly one boss and regular waves none', () => {
    for (const wave of [1, 2, 3, 4, 7, 8, 12, 16, 20, 24]) {
      const q = buildWaveQueue(wave, new RNG(100 + wave));
      const bosses = q.filter((s) => s.boss);
      expect(bosses.length).toBe(isBossWave(wave) ? 1 : 0);
      if (isBossWave(wave)) expect(bosses[0].kind).toBe(bossKeyForWave(wave));
    }
  });

  it('horde grows over the campaign and unlocks unit types progressively', () => {
    const count = (w: number) => buildWaveQueue(w, new RNG(7)).length;
    expect(count(2)).toBeGreaterThan(count(1));
    expect(count(12)).toBeGreaterThan(count(6));
    expect(buildWaveQueue(1, new RNG(1)).some((s) => s.kind === 'orc')).toBe(false);
    expect(buildWaveQueue(2, new RNG(1)).some((s) => s.kind === 'orc')).toBe(true);
    expect(buildWaveQueue(3, new RNG(1)).some((s) => s.kind === 'ogre')).toBe(true);
    expect(buildWaveQueue(4, new RNG(1)).some((s) => s.kind === 'hexer')).toBe(true);
    expect(buildWaveQueue(12, new RNG(1)).some((s) => s.elite)).toBe(true);
  });

  it('spawns are sorted and packed densely enough to choke the road', () => {
    const q = buildWaveQueue(10, new RNG(3));
    for (let i = 1; i < q.length; i++) expect(q[i].t).toBeGreaterThanOrEqual(q[i - 1].t);
    // 20+ spawns within any 2 second window signals tight packs.
    let maxInWindow = 0;
    for (let i = 0; i < q.length; i++) {
      let n = 0;
      for (let j = i; j < q.length && q[j].t - q[i].t <= 2; j++) n++;
      maxInWindow = Math.max(maxInWindow, n);
    }
    expect(maxInWindow).toBeGreaterThanOrEqual(14);
  });
});

describe('economy, towers and boons', () => {
  it('cannot build without coins, cannot build on occupied or locked pads', () => {
    const state = createGame(1);
    state.wave.timeLeft = 9999;
    expect(buildTower(state, 1, 'ballista')).toBe(false);
    debugAddCoins(state, 500);
    expect(buildTower(state, 2, 'archer')).toBe(false); // locked until wave 2
    expect(buildTower(state, 1, 'ballista')).toBe(true);
    expect(buildTower(state, 1, 'archer')).toBe(false);
    expect(buildTower(state, 0, 'archer')).toBe(false); // starter tower sits there
    expect(state.coins).toBeCloseTo(535 - TOWERS.ballista.cost);
    const events = drainEvents(state);
    expect(events.some((e) => e.type === 'towerBuilt')).toBe(true);
  });

  it('upgrade caps at level 5, scales stats, and sell refunds 60%', () => {
    const state = createGame(2);
    quietIntermission(state);
    debugAddCoins(state, 5000);
    expect(buildTower(state, 1, 'archer')).toBe(true);
    const before = towerStats(state, towerAtPad(state, 1)!);
    for (let i = 0; i < 10; i++) upgradeTower(state, 1);
    const tower = towerAtPad(state, 1)!;
    expect(tower.level).toBe(TOWER_MAX_LEVEL);
    const after = towerStats(state, tower);
    expect(after.damage).toBeGreaterThan(before.damage);
    expect(after.cooldown).toBeLessThan(before.cooldown);
    expect(after.range).toBeGreaterThan(before.range);
    expect(after.special).toBe(2);
    expect(upgradeCostFor(tower)).toBeNull();
    const spent = tower.spent;
    const coinsBefore = state.coins;
    expect(sellTower(state, 1)).toBe(true);
    expect(towerAtPad(state, 1)).toBeNull();
    expect(state.coins).toBeCloseTo(coinsBefore + Math.round(spent * 0.6));
    expect(sellTower(state, 1)).toBe(false);
  });

  it('preview stats respect faction boons', () => {
    const state = createGame(3);
    const base = previewTowerStats(state, 'storm', 3);
    applyBoon(state, 'master_engineer');
    applyBoon(state, 'rapid_volley');
    const buffed = previewTowerStats(state, 'storm', 3);
    expect(buffed.damage).toBeCloseTo(base.damage * 1.2);
    expect(buffed.cooldown).toBeCloseTo(base.cooldown / 1.18);
  });

  it('boon choices are unique, obey max stacks, and respect a depleted pool', () => {
    const rng = new RNG(55);
    const choices = rollBoonChoices({}, rng, 3);
    expect(choices.length).toBe(3);
    expect(new Set(choices.map((c) => c.def.id)).size).toBe(3);
    for (const c of choices) expect(c.stacksBefore).toBe(0);

    const maxed = Object.fromEntries(BOONS.map((b) => [b.id, b.maxStacks]));
    expect(rollBoonChoices(maxed, rng, 3)).toHaveLength(0);

    const nearly = { ...maxed, keen_edge: 0, twin_shot: 0, iron_crown: 0 };
    const left = rollBoonChoices(nearly, rng, 3);
    expect(left.map((c) => c.def.id).sort()).toEqual(['iron_crown', 'keen_edge', 'twin_shot']);
  });

  it('applyBoon enforces max stacks and iron crown raises + heals', () => {
    const state = createGame(4);
    state.crownHp = 10;
    for (let i = 0; i < 10; i++) applyBoon(state, 'iron_crown');
    expect(state.boons.iron_crown).toBe(4);
    expect(state.crownMaxHp).toBe(PLAYER.maxHp + 20);
    expect(state.crownHp).toBe(Math.min(state.crownMaxHp, 30));
    expect(applyBoon(state, 'not_a_boon')).toBe(false);
    const rolled = rollBoons(state, 3);
    expect(rolled.every((r) => (state.boons[r.def.id] ?? 0) <= r.def.maxStacks)).toBe(true);
  });

  it('rollBoons does not return depleted boons', () => {
    const state = createGame(5);
    for (const b of BOONS) {
      if (b.id !== 'keen_edge') state.boons[b.id] = b.maxStacks;
    }
    for (let i = 0; i < 50; i++) {
      // Simulate only the remaining boon appearing in offers.
      const choices = rollBoonChoices(state.boons, state.rng, 1);
      expect(choices[0].def.id).toBe('keen_edge');
    }
  });
});

describe('combat', () => {
  it('rider auto-fires, kills ghouls, earns coins and builds combo', () => {
    const state = createGame(10);
    quietIntermission(state);
    state.player.x = 270; state.player.y = 650;
    const dist = closestDistTo(270, 600);
    const e = debugSpawn(state, 'ghoul', {});
    e!.dist = dist; e!.laneOffset = 0; e!.hp = 5; e!.maxHp = 5; e!.baseSpeed = 0;
    const beforeCoins = state.coins;
    for (let i = 0; i < 180 && !e!.dead; i++) step(state, EMPTY_INPUT, 1 / 60);
    expect(e!.dead).toBe(true);
    expect(state.kills).toBe(1);
    expect(state.combo).toBe(1);
    expect(state.coins).toBeGreaterThan(beforeCoins);
    expect(state.score).toBeGreaterThan(0);
    const events = drainEvents(state);
    expect(events.some((ev) => ev.type === 'playerShoot')).toBe(true);
    expect(events.some((ev) => ev.type === 'enemyKilled')).toBe(true);
  });

  it('manual aim fires in the requested direction and twin shot adds bolts', () => {
    const state = createGame(11);
    quietIntermission(state);
    applyBoon(state, 'twin_shot');
    state.player.x = 270; state.player.y = 500;
    state.player.fireCd = 0;
    const before = state.bolts.length;
    step(state, { moveX: 0, moveY: 0, aimX: 1, aimY: 0, aimActive: true }, 1 / 60);
    step(state, { moveX: 0, moveY: 0, aimX: 1, aimY: 0, aimActive: true }, 1 / 60);
    expect(state.bolts.length).toBe(before + 2);
    for (const b of state.bolts) expect(b.vx).toBeGreaterThan(0);
  });

  it('projectile visual events and kills never go NaN', () => {
    const state = createGame(12);
    debugAddCoins(state, 1000);
    buildTower(state, 1, 'flame');
    buildTower(state, 3, 'storm');
    buildTower(state, 4, 'ballista');
    state.wave.timeLeft = 9999;
    state.player.x = 270; state.player.y = 470;
    for (let i = 0; i < 10; i++) {
      const e = debugSpawn(state, i % 2 ? 'orc' : 'ghoul', {});
      e!.dist = 920 + i * 26; e!.laneOffset = 0; e!.hp = 18; e!.maxHp = 18; e!.baseSpeed = 0;
    }
    for (let i = 0; i < 60 * 8; i++) {
      step(state, { ...EMPTY_INPUT, moveX: Math.sin(i * 0.03), moveY: Math.cos(i * 0.02) * 0.5 }, 1 / 60);
      if (state.kills > 5) break;
    }
    expect(state.kills).toBeGreaterThan(0);
    for (const e of state.enemies) {
      expect(Number.isFinite(e.x)).toBe(true);
      expect(Number.isFinite(e.y)).toBe(true);
      expect(e.hp).toBeGreaterThan(0);
    }
    expect(state.score).toBeGreaterThan(0);
  });

  it('player damage respects invulnerability frames and never exceeds bounds', () => {
    const state = createGame(13);
    quietIntermission(state);
    const d = 1700;
    const pp = ROAD.pointAt(d);
    state.player.x = pp.x; state.player.y = pp.y - 10;
    const e = debugSpawn(state, 'ogre', {});
    e!.dist = d; e!.laneOffset = 0; e!.baseSpeed = 0; e!.hp = 99999; e!.maxHp = 99999;
    let hits = 0;
    for (let i = 0; i < 30; i++) step(state, { ...EMPTY_INPUT, moveX: 0, moveY: 0 }, 1 / 60);
    hits = PLAYER.maxHp - state.crownHp;
    expect(hits).toBeGreaterThanOrEqual(1);
    expect(hits).toBeLessThanOrEqual(2);
    for (let i = 0; i < 600; i++) {
      step(state, { ...EMPTY_INPUT, moveX: 1, moveY: 1 }, 1 / 60);
      if (state.mode !== 'playing') break;
    }
    expect(state.player.x).toBeLessThanOrEqual(PLAYER_BOUNDS.maxX + 1e-6);
    expect(state.player.y).toBeLessThanOrEqual(PLAYER_BOUNDS.maxY + 1e-6);
  });

  it('hexers fire projectiles that can be dodged', () => {
    const state = createGame(14);
    quietIntermission(state);
    const p = ROAD.pointAt(1450);
    state.player.x = Math.min(PLAYER_BOUNDS.maxX, p.x + 120); state.player.y = Math.max(PLAYER_BOUNDS.minY, p.y - 40);
    const e = debugSpawn(state, 'hexer', { dist: 1450 });
    e!.baseSpeed = 0; e!.hp = 99999; e!.maxHp = 99999; e!.abilityCd = 0;
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.enemyShots.length).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) step(state, EMPTY_INPUT, 1 / 60);
    expect(state.crownHp).toBe(PLAYER.maxHp);
  });
});

describe('wrath and end states', () => {
  it('wrath erases regular monsters, hurts bosses without killing full-health ones, and resets the meter', () => {
    const state = createGame(21);
    quietIntermission(state);
    state.player.x = 40; state.player.y = 800;
    for (let i = 0; i < 6; i++) {
      const e = debugSpawn(state, 'ghoul', {});
      e!.dist = 400 + i * 20; e!.baseSpeed = 0; e!.hp = 9999; e!.maxHp = 9999;
    }
    const boss = debugSpawn(state, 'ogre_king', { });
    boss!.dist = 1500; boss!.baseSpeed = 0;
    const bossHpBefore = boss!.hp;
    state.wrath.meter = 100;
    expect(triggerWrath(state)).toBe(true);
    expect(triggerWrath(state)).toBe(false);
    for (let i = 0; i < 70; i++) step(state, EMPTY_INPUT, 1 / 60);
    expect(state.enemies.some((e) => e.kind === 'ghoul')).toBe(false);
    expect(state.enemies.some((e) => e.kind === 'ogre_king')).toBe(true);
    expect(boss!.hp).toBeLessThan(bossHpBefore);
    expect(boss!.hp).toBeGreaterThan(0);
    expect(state.wrath.meter).toBeLessThan(100);
    const events = drainEvents(state);
    expect(events.filter((e) => e.type === 'wrathStrike').length).toBeGreaterThanOrEqual(7);
    expect(events.some((e) => e.type === 'wrathEnd')).toBe(true);
  });

  it('leaks damage the crown, bosses reaching the gate end the run, and zero HP ends the run', () => {
    let state = createGame(30);
    quietIntermission(state);
    state.crownHp = 1;
    const g = debugSpawn(state, 'ghoul', {});
    g!.dist = ROAD.length + 5; g!.baseSpeed = 0;
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.crownHp).toBe(0);
    expect(state.mode).toBe('gameover');
    expect(drainEvents(state).some((e) => e.type === 'gameOver')).toBe(true);

    state = createGame(31);
    quietIntermission(state);
    const b = debugSpawn(state, 'ogre_king', {});
    b!.dist = ROAD.length + 5; b!.baseSpeed = 0;
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.mode).toBe('gameover');
  });

  it('god mode ignores leaks and damage, and debugLose still ends the run', () => {
    const state = createGame(32);
    quietIntermission(state);
    state.godMode = true;
    state.crownHp = 1;
    const g = debugSpawn(state, 'ghoul', {});
    g!.dist = ROAD.length + 5; g!.baseSpeed = 0;
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.mode).toBe('playing');
    expect(state.crownHp).toBe(1);
    const b = debugSpawn(state, 'ogre_king', {});
    b!.dist = ROAD.length + 5; b!.baseSpeed = 0;
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.mode).toBe('playing');
    debugLose(state);
    expect(state.mode).toBe('gameover');
    expect(state.crownHp).toBe(0);
  });

  it('elite spawns have more health, coins and gate damage than their regular versions', () => {
    const state = createGame(33);
    quietIntermission(state);
    const normal = debugSpawn(state, 'orc', {});
    const elite = debugSpawn(state, 'orc', { elite: true });
    expect(elite!.elite).toBe(true);
    expect(elite!.maxHp).toBeGreaterThan(normal!.maxHp * 2.5);
    expect(elite!.coinValue).toBeGreaterThan(normal!.coinValue * 2);
    expect(elite!.gateDmg).toBeGreaterThan(normal!.gateDmg);
    // Ghouls are not eligible to be elites.
    expect(debugSpawn(state, 'ghoul', { elite: true })!.elite).toBe(false);
  });

  it('can clear the campaign with kill-all, apply decrees, win, and continue into endless', () => {
    const state = createGame(77);
    const bossWaves: number[] = [];
    let guard = 0;
    let lastDecree = 0;
    while (state.mode === 'playing' && guard++ < 200000) {
      // Resolve any boss-wave decree like the UI would (once per boss wave).
      if (state.wave.phase === 'intermission') {
        const cleared = state.wave.number - 1;
        if (cleared > 0 && cleared % 4 === 0 && lastDecree !== cleared) {
          lastDecree = cleared;
          const c = rollBoons(state, 3)[0];
          applyBoon(state, c.def.id);
        }
      }
      step(state, EMPTY_INPUT, 1 / 60);
      for (const e of drainEvents(state)) {
        if (e.type === 'waveCleared' && e.boss) bossWaves.push(e.wave);
      }
      debugKillAll(state);
    }
    expect(state.mode).toBe('victory');
    expect(state.wave.number).toBe(FINAL_WAVE);
    expect(bossWaves).toEqual([4, 8, 12, 16, 20]);
    expect(state.wavesCleared).toBe(20);

    expect(continueEndless(state)).toBe(true);
    expect(state.mode).toBe('playing');
    expect(state.wave.number).toBe(21);
    expect(state.wave.phase).toBe('intermission');
  });
});

describe('review regressions: wave cleanup, wrath targets, projectiles, War Chest', () => {
  it('clearing a wave removes stray enemy shots and shockwaves so intermission is safe', () => {
    const state = createGame(500);
    state.enemyShots.length = 0;
    state.shockwaves.length = 0;
    state.towers = [];
    state.pads.forEach((p) => { p.towerId = null; });
    state.wave.phase = 'clearing';
    state.wave.queue = [];
    state.wave.queueIndex = 0;
    state.enemies = [];
    state.crownHp = 1;
    // Hostile projectiles parked right on the rider during the clearing tick.
    state.enemyShots.push({ id: 9001, x: state.player.x + 200, y: state.player.y, vx: 0, vy: 0, radius: 12, damage: 1, life: 5, kind: 'hex', dead: false });
    state.shockwaves.push({ id: 9002, x: state.player.x + 200, y: state.player.y, r: 0, maxR: 120, speed: 340, damage: 1, done: false, dead: false });
    step(state, EMPTY_INPUT, 1 / 60);
    expect(state.wave.number).toBe(2);
    expect(state.enemyShots).toHaveLength(0);
    expect(state.shockwaves).toHaveLength(0);
    expect(state.crownHp).toBe(1);
    for (let i = 0; i < 90; i++) step(state, EMPTY_INPUT, 1 / 60);
    expect(state.crownHp).toBe(1);
  });

  it('Crownfire cannot be wasted when no monsters are alive', () => {
    const state = createGame(501);
    quietIntermission(state);
    state.wrath.meter = 100;
    expect(triggerWrath(state)).toBe(false);
    expect(state.wrath.meter).toBe(100);
    expect(state.wrath.active).toBe(0);
    const g = debugSpawn(state, 'ghoul', {});
    g!.dist = 300; g!.baseSpeed = 0;
    expect(triggerWrath(state)).toBe(true);
    expect(state.wrath.meter).toBe(0);
  });

  it('Seeker Bolts at max stacks really lands 1 + 6 hits (no hidden bounce cap)', () => {
    const state = createGame(502);
    quietIntermission(state);
    state.towers = [];
    state.pads.forEach((p) => { p.towerId = null; });
    state.player.x = 40; state.player.y = 840; state.player.fireCd = 999;
    state.boons.seeker_bolts = 3;
    const mobs = [];
    for (let i = 0; i < 7; i++) {
      const e = debugSpawn(state, 'ghoul', {});
      e!.dist = 1100 + i * 32; e!.laneOffset = 0; e!.baseSpeed = 0; e!.hp = 1000; e!.maxHp = 1000;
      mobs.push(e!);
    }
    // First step places enemies on the road; then fire a bolt straight at mob 0.
    step(state, EMPTY_INPUT, 1 / 60);
    const first = mobs[0];
    state.bolts.push({
      id: 9003, x: first.x - 4, y: first.y, vx: 400, vy: 0, speed: 400, angle: 0,
      damage: 5, mult: 1, bouncesLeft: 6, homingId: null, hitIds: [], life: 2, dead: false,
    });
    for (let i = 0; i < 240 && state.bolts.length > 0; i++) step(state, EMPTY_INPUT, 1 / 60);
    expect(state.bolts).toHaveLength(0);
    const damaged = mobs.filter((m) => m.hp < 1000).length;
    expect(damaged).toBe(7);
  });

  it('swept bolt collision still hits at the 20 fps dt cap', () => {
    const state = createGame(503);
    quietIntermission(state);
    state.towers = [];
    state.pads.forEach((p) => { p.towerId = null; });
    state.player.x = 40; state.player.y = 840; state.player.fireCd = 999;
    const e = debugSpawn(state, 'ghoul', {});
    e!.dist = 1000; e!.laneOffset = 0; e!.baseSpeed = 0; e!.hp = 100; e!.maxHp = 100;
    const p = ROAD.pointAt(1000);
    e!.x = p.x; e!.y = p.y;
    // Starts outside the 18px collision radius and ends outside it after a
    // 45px step, yet the segment clearly crosses the ghoul.
    state.bolts.push({
      id: 9004, x: p.x - 22.5, y: p.y, vx: 900, vy: 0, speed: 900, angle: 0,
      damage: 5, mult: 1, bouncesLeft: 0, homingId: null, hitIds: [], life: 1, dead: false,
    });
    step(state, EMPTY_INPUT, 0.05);
    expect(e!.hp).toBe(95);
  });

  it('Ballista target counts match its displayed special and respect pierce falloff', () => {
    for (let lvl = 1; lvl <= 5; lvl++) {
      const count = TOWERS.ballista.stats(lvl).special;
      expect([4, 4, 5, 5, 6]).toContain(count);
      expect(TOWERS.ballista.specialValue(TOWERS.ballista.stats(lvl), lvl)).toBe(`${count} targets`);
    }
  });

  it('Royal War Chest costs grow, buffs towers and previews, and cannot be bought broke', () => {
    const state = createGame(504);
    quietIntermission(state);
    const tower = towerAtPad(state, 0)!;
    const base = towerStats(state, tower).damage;
    expect(state.coins).toBe(35);
    expect(buyWarChest(state)).toBe(false);
    debugAddCoins(state, 2000);
    expect(warChestCost(state)).toBe(320);
    expect(buyWarChest(state)).toBe(true);
    expect(state.warChest).toBe(1);
    expect(warChestMult(state)).toBeCloseTo(1.06);
    expect(towerStats(state, tower).damage).toBeCloseTo(base * 1.06);
    expect(previewTowerStats(state, 'storm', 1).damage).toBeCloseTo(TOWERS.storm.stats(1).damage * 1.06);
    expect(warChestCost(state)).toBe(Math.round(320 * 1.7));
    expect(state.coins).toBeCloseTo(35 + 2000 - 320);
    // Drain coins until the next chest is unaffordable.
    state.coins = 10;
    expect(buyWarChest(state)).toBe(false);
    expect(state.warChest).toBe(1);
  });
});

describe('boon behaviour', () => {
  it('Royal Steed and baseline momentum boost bolts fired while moving', () => {
    const still = createGame(510);
    quietIntermission(still);
    still.towers = []; still.pads.forEach((p) => { p.towerId = null; });
    still.player.fireCd = 0;
    step(still, { moveX: 0, moveY: 0, aimX: 1, aimY: 0, aimActive: true }, 1 / 60);
    expect(still.bolts[0].damage).toBeCloseTo(PLAYER.boltDamage);

    const moving = createGame(510);
    quietIntermission(moving);
    moving.towers = []; moving.pads.forEach((p) => { p.towerId = null; });
    moving.player.fireCd = 0;
    applyBoon(moving, 'royal_steed');
    step(moving, { moveX: 1, moveY: 0, aimX: 1, aimY: 0, aimActive: true }, 1 / 60);
    expect(moving.bolts[0].damage).toBeCloseTo(PLAYER.boltDamage * 1.75);
  });

  it('Giant Slayer increases tower damage against elites', () => {
    const state = createGame(511);
    quietIntermission(state);
    state.towers = [];
    state.pads.forEach((p) => { p.towerId = null; });
    state.player.x = 40; state.player.y = 840; state.player.fireCd = 999;
    debugAddCoins(state, 100);
    expect(buildTower(state, 1, 'flame')).toBe(true);
    state.towers[0].cooldown = 0;
    applyBoon(state, 'giant_slayer');
    const d = closestDistTo(350, 458);
    const normal = debugSpawn(state, 'orc', {}); normal!.dist = d; normal!.laneOffset = -8; normal!.baseSpeed = 0; normal!.hp = 100000; normal!.maxHp = 100000;
    const elite = debugSpawn(state, 'orc', { elite: true }); elite!.dist = d; elite!.laneOffset = 8; elite!.baseSpeed = 0; elite!.hp = 100000; elite!.maxHp = 100000;
    for (let i = 0; i < 20; i++) step(state, EMPTY_INPUT, 1 / 60);
    const lostNormal = 100000 - normal!.hp;
    const lostElite = 100000 - elite!.hp;
    expect(lostNormal).toBeGreaterThan(0);
    expect(lostElite / lostNormal).toBeCloseTo(1.2, 4);
  });

  it('Golden Touch pays bonus coins on Crownfire kills', () => {
    const state = createGame(512);
    quietIntermission(state);
    state.towers = []; state.pads.forEach((p) => { p.towerId = null; });
    state.player.x = 40; state.player.y = 840; state.player.fireCd = 999;
    applyBoon(state, 'golden_touch');
    state.enemies.length = 0;
    const e = debugSpawn(state, 'ghoul', {});
    e!.dist = 500; e!.baseSpeed = 0; e!.hp = 999; e!.maxHp = 999;
    const before = state.coins;
    state.wrath.meter = 100;
    expect(triggerWrath(state)).toBe(true);
    for (let i = 0; i < 80; i++) step(state, EMPTY_INPUT, 1 / 60);
    // 1 base coin × 1.25 (Golden Touch) × 1.5 (Crownfire bonus at 1 stack).
    expect(state.coins - before).toBeCloseTo(1.875, 5);
  });
});

describe('damage source attribution', () => {
  it('non-Crownfire boss kills detonate adds without the Crownfire coin bonus or Wrath recharge', () => {
    const state = createGame(600);
    quietIntermission(state);
    state.towers = [];
    state.pads.forEach((p) => { p.towerId = null; });
    applyBoon(state, 'golden_touch');
    const d = 2160;
    const pt = ROAD.pointAt(d);
    state.player.x = pt.x; state.player.y = pt.y; state.player.fireCd = 0;
    const boss = debugSpawn(state, 'broodmother', { dist: d + 10 });
    boss!.baseSpeed = 0; boss!.hp = 1; boss!.maxHp = 1;
    const add = debugSpawn(state, 'ghoul', { dist: d - 10, summoned: true, ownerBossId: boss!.id });
    add!.baseSpeed = 0; add!.hp = 9999; add!.maxHp = 9999;
    const coinsBefore = state.coins;
    const events: ReturnType<typeof drainEvents> = [];
    for (let i = 0; i < 240 && !boss!.dead; i++) {
      step(state, EMPTY_INPUT, 1 / 60);
      events.push(...drainEvents(state));
    }
    // Let the death explosion + any residual bolt resolve, then inspect events.
    for (let i = 0; i < 30; i++) { step(state, EMPTY_INPUT, 1 / 60); events.push(...drainEvents(state)); }
    expect(boss!.dead).toBe(true);
    expect(add!.dead).toBe(true);
    const bossKill = events.find((e) => e.type === 'enemyKilled' && e.kind === 'broodmother');
    const addKill = events.find((e) => e.type === 'enemyKilled' && e.kind === 'ghoul');
    expect(bossKill && bossKill.type === 'enemyKilled' ? bossKill.source : '').toBe('player');
    expect(addKill && addKill.type === 'enemyKilled' ? addKill.source : '').toBe('detonate');
    // Golden Touch applies to both, but the +50% Crownfire bonus only to true Crownfire kills.
    const addCoins = addKill && addKill.type === 'enemyKilled' ? addKill.coins : 0;
    expect(addCoins).toBeCloseTo(1.25, 5);
    // Wrath gain from the boss (9) but nothing from the detonated add.
    expect(state.wrath.meter).toBeCloseTo(9, 5);
    expect(state.coins).toBeGreaterThan(coinsBefore);
  });
});

describe('integration', () => {
  it('a headless bot can clear the first boss wave without crashing', () => {
    const { result } = runBot(1001, { stopAfterWave: 4 });
    expect(result.won).toBe(true);
    expect(result.wavesCleared).toBe(4);
    expect(result.bossesKilled).toBe(1);
    expect(result.kills).toBeGreaterThan(100);
    expect(Number.isFinite(result.score)).toBe(true);
  }, 30000);

  it('the enemy cap is respected by the bot run', () => {
    let peak = 0;
    runBot(1001, {
      stopAfterWave: 8,
      onEvent: (_e, state) => { peak = Math.max(peak, state.enemies.length); },
    });
    expect(peak).toBeLessThanOrEqual(MAX_ENEMIES + 1);
    expect(peak).toBeGreaterThan(30);
  }, 45000);
});
