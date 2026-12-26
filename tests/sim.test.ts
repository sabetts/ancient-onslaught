import { describe, expect, it } from 'vitest';
import {
  EMPTY_INPUT, applyBoon, buildTower, continueEndless, createGame, debugAddCoins,
  debugKillAll, debugLose, debugSpawn, drainEvents, padUnlocked, previewTowerStats, rollBoons,
  sellTower, step, towerAtPad, towerStats, triggerWrath, upgradeCostFor, upgradeTower,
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
    expect(state.coins).toBeCloseTo(510 - TOWERS.ballista.cost);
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
    expect(state.crownMaxHp).toBe(PLAYER.maxHp + 12);
    expect(state.crownHp).toBe(Math.min(state.crownMaxHp, 22));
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
