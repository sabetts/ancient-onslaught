// A deterministic auto-player used for headless balance runs and tests.
// It lives under src/game so the simulation tests and tuning tools can share
// exactly the same rules the browser game uses.

import {
  EMPTY_INPUT, applyBoon, buildTower, buyWarChest, continueEndless, createGame,
  currentBoss, drainEvents, rollBoons, step, triggerWrath,
  upgradeTower, upgradeCostFor, warChestCost, type GameState, type InputFrame,
  type SimEvent,
} from './sim';
import { FINAL_WAVE, TOWERS, type TowerKey } from './defs';

export type BotPolicy =
  | 'balanced'
  | 'archer_spam'
  | 'all_ballista'
  | 'all_storm'
  | 'all_flame'
  | 'no_towers'
  | 'no_upgrades';

export type MovementMode = 'kite' | 'zero' | 'lazy';

export interface BotOptions {
  policy?: BotPolicy;
  /** stop once this wave has been cleared (default 20 = campaign) */
  stopAfterWave?: number;
  /** keep playing after wave 20 into Endless (stopAfterWave defaults to 999) */
  endless?: boolean;
  noBoons?: boolean;
  noWrath?: boolean;
  movement?: MovementMode;
  boonPriority?: string[];
  /** Optional override for planned tower purchases (custom build tests). */
  plan?: Array<{ pad: number; kind: TowerKey }>;
  onEvent?: (e: SimEvent, state: GameState) => void;
  onWaveCleared?: (wave: number, state: GameState) => void;
  maxSeconds?: number;
}

export interface BotResult {
  won: boolean;
  campaignWon: boolean;
  waveReached: number;
  wavesCleared: number;
  crownHp: number;
  kills: number;
  leaks: number;
  damageTaken: number;
  score: number;
  coins: number;
  totalCoins: number;
  bossesKilled: number;
  bestCombo: number;
  wraths: number;
  maxEnemies: number;
  warChest: number;
  towers: Array<{ pad: number; kind: TowerKey; level: number }>;
  boons: Record<string, number>;
  time: number;
  stuckAtWave: number | null;
}

const BOON_PRIORITY = [
  'twin_shot', 'master_engineer', 'blast_powder', 'seeker_bolts', 'giant_slayer',
  'rapid_reload', 'rapid_volley', 'keen_edge', 'war_drums', 'iron_crown',
  'royal_steed', 'winter_curse', 'golden_touch',
];

/** Planned empty-pad purchases, in pad unlock order. Starter pad 0 is archer. */
function planFor(policy: BotPolicy): Array<{ pad: number; kind: TowerKey }> {
  switch (policy) {
    case 'balanced':
      return [
        { pad: 1, kind: 'flame' },
        { pad: 2, kind: 'storm' },
        { pad: 3, kind: 'storm' },
        { pad: 4, kind: 'ballista' },
        { pad: 5, kind: 'ballista' },
        { pad: 6, kind: 'flame' },
        { pad: 7, kind: 'storm' },
      ];
    case 'archer_spam':
      return [1, 2, 3, 4, 5, 6, 7].map((pad) => ({ pad, kind: 'archer' as TowerKey }));
    case 'all_ballista':
      return [1, 2, 3, 4, 5, 6, 7].map((pad) => ({ pad, kind: 'ballista' as TowerKey }));
    case 'all_storm':
      return [1, 2, 3, 4, 5, 6, 7].map((pad) => ({ pad, kind: 'storm' as TowerKey }));
    case 'all_flame':
      return [1, 2, 3, 4, 5, 6, 7].map((pad) => ({ pad, kind: 'flame' as TowerKey }));
    case 'no_upgrades':
      return [
        { pad: 1, kind: 'archer' }, { pad: 2, kind: 'flame' }, { pad: 3, kind: 'archer' },
        { pad: 4, kind: 'storm' }, { pad: 5, kind: 'ballista' }, { pad: 6, kind: 'flame' },
        { pad: 7, kind: 'archer' },
      ];
    case 'no_towers':
    default:
      return [];
  }
}

export function botChooseBoon(state: GameState, priority = BOON_PRIORITY): string | null {
  const choices = rollBoons(state, 3);
  if (!choices.length) return null;
  for (const id of priority) {
    if (choices.some((c) => c.def.id === id)) return id;
  }
  return choices[0].def.id;
}

function botSpend(state: GameState, policy: BotPolicy, planOverride?: Array<{ pad: number; kind: TowerKey }>): void {
  if (policy === 'no_towers') return;
  const plan = planOverride ?? planFor(policy);
  const noUpgrades = policy === 'no_upgrades';
  let guard = 0;
  while (guard++ < 80) {
    let acted = false;

    // 1. Next planned tower (or the cheapest planned tower that is affordable).
    let nextBuild: { pad: number; kind: TowerKey; cost: number } | null = null;
    for (const item of plan) {
      const pad = state.pads[item.pad];
      if (state.wave.number < pad.unlockWave) continue;
      if (pad.towerId != null) continue;
      nextBuild = { ...item, cost: TOWERS[item.kind].cost };
      break;
    }
    if (nextBuild && state.coins + 1e-6 >= nextBuild.cost) {
      if (buildTower(state, nextBuild.pad, nextBuild.kind)) { acted = true; }
    }
    if (acted) continue;

    // 2. Upgrades: cheapest/lowest-level first, holding a little back for the
    //    next planned tower.
    const reserve = nextBuild ? nextBuild.cost * 0.35 : 0;
    if (!noUpgrades) {
      const candidates = [...state.towers]
        .filter((t) => upgradeCostFor(t) != null)
        .sort((a, b) => a.level - b.level || upgradeCostFor(a)! - upgradeCostFor(b)!);
      for (const t of candidates) {
        const cost = upgradeCostFor(t)!;
        if (state.coins + 1e-6 >= cost + reserve) {
          if (upgradeTower(state, t.padIndex)) { acted = true; break; }
        }
      }
    }
    if (acted) continue;

    // 3. Unlimited coin sink: Royal War Chest once every planned pad is built.
    if (!nextBuild) {
      const wc = warChestCost(state);
      if (state.coins + 1e-6 >= wc) {
        if (buyWarChest(state)) { acted = true; }
      }
    }
    if (!acted) break;
  }
}

function botInput(state: GameState, movement: MovementMode, t: number): InputFrame {
  if (movement === 'zero') return { ...EMPTY_INPUT };
  const p = state.player;
  // Lazy loop around the lower battlefield; 'kite' also steers away from
  // approaching monsters.
  const cx = 270, cy = 660, rx = 155, ry = 108;
  const desiredX = cx + Math.cos(t * 0.55 + 0.7) * rx;
  const desiredY = cy + Math.sin(t * 0.55 + 0.7) * ry;
  let mx = desiredX - p.x;
  let my = desiredY - p.y;
  const ml = Math.hypot(mx, my) || 1;
  mx = (mx / ml) * 0.7;
  my = (my / ml) * 0.7;
  if (movement === 'kite') {
    for (const e of state.enemies) {
      if (e.dead) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy);
      if (d < 108) {
        const push = ((108 - d) / 108) * 3.5;
        mx += (dx / (d || 1)) * push;
        my += (dy / (d || 1)) * push;
      }
    }
  }
  const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  return { ...EMPTY_INPUT, moveX: mx, moveY: my };
}

export function runBot(seed: number, opts: BotOptions = {}): { state: GameState; result: BotResult } {
  const policy = opts.policy ?? 'balanced';
  const movement = opts.movement ?? 'kite';
  const stopAfter = opts.stopAfterWave ?? (opts.endless ? 999 : FINAL_WAVE);
  const maxSeconds = opts.maxSeconds ?? 60 * 60;
  const state = createGame(seed);
  const customPlan = opts.plan;
  const dt = 1 / 60;
  let t = 0;
  let finished = false;
  let campaignWon = false;
  let owedDecrees = 0;
  let lastProgressTime = 0;
  let lastWave = 1;
  let lastEnemies = 0;
  let wraths = 0;
  let leaks = 0;
  let damageTaken = 0;
  let maxEnemies = 0;

  const drain = (): SimEvent[] => {
    const events = drainEvents(state);
    for (const e of events) {
      opts.onEvent?.(e, state);
      if (e.type === 'waveCleared') {
        opts.onWaveCleared?.(e.wave, state);
        if (state.endless || e.boss || e.wave === 1) owedDecrees += 1;
        if (e.wave >= stopAfter) finished = true;
        if (e.wave >= FINAL_WAVE) campaignWon = true;
      } else if (e.type === 'victory') {
        campaignWon = true;
        if (opts.endless) {
          // The victory overlay is skipped in headless mode; carry straight on.
          continueEndless(state);
          owedDecrees += 1; // wave-20 boss decree, as the UI presents after Continue Endless
        } else {
          finished = true;
        }
      } else if (e.type === 'gameOver') {
        finished = true;
      } else if (e.type === 'enemyLeak') {
        leaks += 1;
        damageTaken += e.damage;
      } else if (e.type === 'playerHit') {
        damageTaken += e.damage;
      }
    }
    if (events.some((e) => e.type === 'boonChosen')) drainEvents(state);
    return events;
  };

  while (t < maxSeconds && !finished && state.mode === 'playing') {
    // Resolve any owed Royal Decrees immediately (sim pauses for them in the UI).
    while (owedDecrees > 0) {
      owedDecrees -= 1;
      if (!opts.noBoons) {
        const choice = botChooseBoon(state, opts.boonPriority);
        if (choice) applyBoon(state, choice);
        drainEvents(state);
      }
    }

    botSpend(state, policy, customPlan);
    drain();

    if (!opts.noWrath && state.wrath.meter >= 100 && state.wrath.active <= 0) {
      if (state.enemies.length >= 4 || state.enemies.some((e) => e.elite) || currentBoss(state)) {
        if (triggerWrath(state)) wraths += 1;
      }
    }

    const input = botInput(state, movement, t);
    step(state, input, dt);
    t += dt;
    drain();
    if (state.enemies.length > maxEnemies) maxEnemies = state.enemies.length;

    if (state.wave.number !== lastWave || state.enemies.length !== lastEnemies) {
      lastWave = state.wave.number;
      lastEnemies = state.enemies.length;
      lastProgressTime = t;
    }
    if (t - lastProgressTime > 50) break;
  }

  const result: BotResult = {
    won: campaignWon || state.mode === 'victory' || (stopAfter < FINAL_WAVE && state.wavesCleared >= stopAfter),
    campaignWon,
    waveReached: state.wave.number,
    wavesCleared: state.wavesCleared,
    crownHp: state.crownHp,
    kills: state.kills,
    leaks,
    damageTaken,
    score: state.score,
    coins: Math.floor(state.coins),
    totalCoins: Math.floor(state.totalCoins),
    bossesKilled: state.bossesKilled,
    bestCombo: state.bestCombo,
    wraths,
    maxEnemies,
    warChest: state.warChest,
    towers: state.towers.map((tw) => ({ pad: tw.padIndex, kind: tw.kind, level: tw.level })),
    boons: { ...state.boons },
    time: t,
    stuckAtWave: state.mode === 'playing' && !finished ? state.wave.number : null,
  };
  return { state, result };
}

/** Small helper used by tools/simulate for multi-seed runs. */
export function simulateSeeds(seeds: number[], opts: BotOptions = {}): BotResult[] {
  return seeds.map((seed) => runBot(seed, opts).result);
}
