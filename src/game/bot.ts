// A simple deterministic auto-player used for headless balance runs and tests.
// It is NOT shipped in the UI path, but lives in src/game so tests and tools can share it.

import {
  EMPTY_INPUT, applyBoon, buildTower, createGame, currentBoss, debugSkipIntermission,
  drainEvents, rollBoons, step, towerAtPad, triggerWrath, upgradeTower,
  upgradeCostFor, type GameState, type InputFrame, type SimEvent,
} from './sim';
import { FINAL_WAVE, TOWERS, type TowerKey } from './defs';

export type BotPolicy = 'balanced' | 'archer_spam' | 'no_towers' | 'no_hero';

export interface BotOptions {
  policy?: BotPolicy;
  /** stop once this wave number has been cleared (default FINAL_WAVE) */
  stopAfterWave?: number;
  /** don't open decrees / buy things while true */
  onEvent?: (e: SimEvent, state: GameState) => void;
  onWaveCleared?: (wave: number, state: GameState) => void;
  maxSeconds?: number;
}

export interface BotResult {
  won: boolean;
  waveReached: number;
  wavesCleared: number;
  crownHp: number;
  kills: number;
  score: number;
  coins: number;
  totalCoins: number;
  bossesKilled: number;
  bestCombo: number;
  towers: Array<{ pad: number; kind: TowerKey; level: number }>;
  boons: Record<string, number>;
  time: number;
  stuckAtWave: number | null;
}

const BOON_PRIORITY = [
  'twin_shot', 'master_engineer', 'blast_powder', 'seeker_bolts', 'rapid_reload',
  'rapid_volley', 'keen_edge', 'giant_slayer', 'iron_crown', 'war_drums',
  'winter_curse', 'golden_touch', 'royal_steed',
];

const BUILD_PLAN: Array<{ pad: number; kind: TowerKey }> = [
  { pad: 1, kind: 'flame' },
  { pad: 2, kind: 'archer' },
  { pad: 3, kind: 'storm' },
  { pad: 4, kind: 'ballista' },
  { pad: 5, kind: 'archer' },
  { pad: 6, kind: 'flame' },
  { pad: 7, kind: 'storm' },
];

export function botChooseBoon(state: GameState): string | null {
  const choices = rollBoons(state, 3);
  if (!choices.length) return null;
  for (const id of BOON_PRIORITY) {
    if (choices.some((c) => c.def.id === id)) return id;
  }
  return choices[0].def.id;
}

function botSpend(state: GameState, policy: BotPolicy): void {
  if (policy === 'no_towers') return;
  let acted = true;
  let guard = 0;
  while (acted && guard++ < 20) {
    acted = false;
    if (policy === 'archer_spam') {
      // Build/upgrade cheap archers everywhere.
      for (const pad of state.pads) {
        if (state.wave.number < pad.unlockWave) continue;
        if (!pad.towerId && state.coins >= TOWERS.archer.cost) {
          if (buildTower(state, pad.index, 'archer')) { acted = true; break; }
        }
      }
      if (acted) continue;
      for (const t of [...state.towers].sort((a, b) => a.level - b.level)) {
        const c = upgradeCostFor(t);
        if (c != null && state.coins >= c) {
          if (upgradeTower(state, t.padIndex)) { acted = true; break; }
        }
      }
      continue;
    }

    // Balanced: follow the plan. Save for the next planned tower if close,
    // otherwise take affordable upgrades on low-level towers.
    let nextBuild: { pad: number; kind: TowerKey } | null = null;
    for (const item of BUILD_PLAN) {
      const pad = state.pads[item.pad];
      if (state.wave.number < pad.unlockWave) continue;
      if (pad.towerId != null) continue;
      nextBuild = item;
      break;
    }
    const allPadsBuilt = nextBuild == null;
    if (nextBuild) {
      const cost = TOWERS[nextBuild.kind].cost;
      // Save for the next tower unless an upgrade is very cheap relative to coins.
      if (state.coins >= cost) {
        if (buildTower(state, nextBuild.pad, nextBuild.kind)) { acted = true; continue; }
      }
    }
    // Upgrade if we're flush or everything is built.
    const candidates = [...state.towers]
      .filter((t) => upgradeCostFor(t) != null)
      .sort((a, b) => a.level - b.level);
    for (const t of candidates) {
      const c = upgradeCostFor(t)!;
      const reserve = nextBuild && !allPadsBuilt ? TOWERS[nextBuild.kind].cost * 0.45 : 0;
      if (state.coins >= c + reserve) {
        if (upgradeTower(state, t.padIndex)) { acted = true; break; }
      }
    }
  }
}

function botInput(state: GameState, policy: BotPolicy, t: number): InputFrame {
  const p = state.player;
  // Keep moving in a lazy loop around the lower battlefield, steering away from
  // any monster that gets too close. (No manual aim: relies on auto-fire.)
  const cx = 270, cy = 660, rx = 155, ry = 108;
  const desiredX = cx + Math.cos(t * 0.55 + 0.7) * rx;
  const desiredY = cy + Math.sin(t * 0.55 + 0.7) * ry;
  let mx = desiredX - p.x;
  let my = desiredY - p.y;
  let nearest = Infinity;
  let ax = 0, ay = 0;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < nearest) nearest = d;
    if (d < 110) {
      const push = (110 - d) / 110;
      ax += (dx / (d || 1)) * push * 3.5;
      ay += (dy / (d || 1)) * push * 3.5;
    }
  }
  const ml = Math.hypot(mx, my) || 1;
  mx = (mx / ml) * 0.7 + ax;
  my = (my / ml) * 0.7 + ay;
  const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  return { ...EMPTY_INPUT, moveX: mx, moveY: my };
}

export function runBot(seed: number, opts: BotOptions = {}): { state: GameState; result: BotResult } {
  const policy = opts.policy ?? 'balanced';
  const stopAfter = opts.stopAfterWave ?? FINAL_WAVE;
  const maxSeconds = opts.maxSeconds ?? 60 * 40;
  const state = createGame(seed);
  const dt = 1 / 60;
  let t = 0;
  let pendingEvents: SimEvent[] = [];
  let victory = false;
  let lastProgressTime = 0;
  let lastWave = 1;
  let lastEnemies = 0;
  let lastDecree = 0;

  const handleEvents = (events: SimEvent[]) => {
    for (const e of events) {
      opts.onEvent?.(e, state);
      pendingEvents.push(e);
      if (e.type === 'waveCleared') {
        opts.onWaveCleared?.(e.wave, state);
        if (e.wave >= stopAfter) victory = true;
      }
      if (e.type === 'victory') victory = true;
    }
  };

  // Starter boon.
  if (policy !== 'no_towers' || true) {
    const choice = botChooseBoon(state);
    if (choice) applyBoon(state, choice);
    handleEvents(drainEvents(state));
  }

  while (t < maxSeconds && !victory && state.mode === 'playing') {
    // Handle any decree opportunities (boss waves) immediately before stepping.
    if (state.wave.phase === 'intermission' && state.wave.number > 1) {
      const cleared = state.wave.number - 1;
      if (cleared % 4 === 0 && lastDecree !== cleared) {
        lastDecree = cleared;
        const choice = botChooseBoon(state);
        if (choice) applyBoon(state, choice);
        handleEvents(drainEvents(state));
      }
    }

    botSpend(state, policy);
    handleEvents(drainEvents(state));

    if (state.wrath.meter >= 100 && state.wrath.active <= 0) {
      if (state.enemies.length >= 8 || currentBoss(state)) {
        triggerWrath(state);
        handleEvents(drainEvents(state));
      }
    }

    const input = policy === 'no_hero'
      ? { ...EMPTY_INPUT, moveX: Math.cos(t * 0.6) * 0.5, moveY: Math.sin(t * 0.6) * 0.5 }
      : botInput(state, policy, t);
    step(state, input, dt);
    t += dt;
    handleEvents(drainEvents(state));

    // Track progress so we can report if a run is stuck kiting forever.
    if (state.wave.number !== lastWave || state.enemies.length !== lastEnemies) {
      lastWave = state.wave.number;
      lastEnemies = state.enemies.length;
      lastProgressTime = t;
    }
    if (t - lastProgressTime > 45) break;
  }

  // A finished run's real end state.
  const result: BotResult = {
    won: victory || state.mode === 'victory',
    waveReached: state.wave.number,
    wavesCleared: state.wavesCleared,
    crownHp: state.crownHp,
    kills: state.kills,
    score: state.score,
    coins: Math.floor(state.coins),
    totalCoins: Math.floor(state.totalCoins),
    bossesKilled: state.bossesKilled,
    bestCombo: state.bestCombo,
    towers: state.towers.map((tw) => ({ pad: tw.padIndex, kind: tw.kind, level: tw.level })),
    boons: { ...state.boons },
    time: t,
    stuckAtWave: state.mode === 'playing' && !victory ? state.wave.number : null,
  };
  return { state, result };
}
