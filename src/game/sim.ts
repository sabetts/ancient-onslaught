// ---------------------------------------------------------------------------
// Ancient Onslaught — pure game simulation.
// No DOM, no canvas, no timers: step() takes real dt and an input frame.
// Rendering, audio and the DOM controller consume the emitted events.
// ---------------------------------------------------------------------------

import {
  BALLISTA_BOSS_BONUS, BALLISTA_PIERCE_FALLOFF, BOSS_EVERY, COMBO_MILESTONES, COMBO_WINDOW,
  ENEMIES, FINAL_WAVE, MAX_ENEMIES, PAD_DEFS, PLAYER, PLAYER_BOUNDS, SELL_REFUND,
  STORM_CHAIN_FALLOFF, STORM_CHAIN_RADIUS, TOWERS, WAR_CHEST,
  TOWER_MAX_LEVEL, WRATH_BOSS_BASE, WRATH_BOSS_PER_WAVE, WRATH_MAX,
  bossHpFor, bossTitle, enemyCoinScale, enemyHpScale, enemySpeedScale, isBossWave,
  type EnemyKey, type PadDef, type TowerKey, type TowerStats,
} from './defs';
import { PATH_HALF_WIDTH, ROAD, type Pt } from './path';
import { RNG, randomSeed } from './rng';
import { BOONS, BOON_BY_ID, rollBoonChoices, type BoonDef } from './boons';
import { buildWaveQueue, type SpawnOrder } from './waves';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DamageSource = 'player' | 'tower' | 'splash' | 'wrath' | 'detonate';

export interface InputFrame {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  aimActive: boolean;
}

export const EMPTY_INPUT: InputFrame = { moveX: 0, moveY: 0, aimX: 1, aimY: 0, aimActive: false };

export type SimMode = 'playing' | 'victory' | 'gameover';

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  knockX: number;
  knockY: number;
  aimAngle: number;
  flipX: 1 | -1;
  fireCd: number;
  invuln: number;
  hitFlash: number;
  muzzle: number;
  moving: boolean;
  animTime: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKey;
  x: number;
  y: number;
  dist: number;
  laneOffset: number;
  hp: number;
  maxHp: number;
  radius: number;
  baseSpeed: number;
  elite: boolean;
  boss: boolean;
  summoned: boolean;
  ownerBossId: number | null;
  gateDmg: number;
  coinValue: number;
  scoreValue: number;
  wrathValue: number;
  hitFlash: number;
  stopTimer: number;
  abilityCd: number;
  tpCd: number;
  enraged: boolean;
  dead: boolean;
  anim: number;
  spawnFade: number;
  spawnWave: number;
}

export interface Bolt {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  angle: number;
  damage: number;
  mult: number;
  bouncesLeft: number;
  homingId: number | null;
  hitIds: number[];
  life: number;
  dead: boolean;
}

export interface Arrow {
  id: number;
  x: number;
  y: number;
  targetId: number;
  damage: number;
  speed: number;
  dead: boolean;
}

export type EnemyShotKind = 'hex' | 'bossOrb' | 'bossFan';

export interface EnemyShot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  kind: EnemyShotKind;
  dead: boolean;
}

export interface Shockwave {
  id: number;
  x: number;
  y: number;
  r: number;
  maxR: number;
  speed: number;
  damage: number;
  done: boolean;
  dead: boolean;
}

export interface Tower {
  id: number;
  padIndex: number;
  kind: TowerKey;
  level: number;
  cooldown: number;
  angle: number;
  spent: number;
  kills: number;
  flash: number;
  pulse: number;
  anim: number;
}

export interface Pad {
  index: number;
  x: number;
  y: number;
  unlockWave: number;
  towerId: number | null;
}

export type WavePhase = 'intermission' | 'spawning' | 'clearing' | 'done';

export interface WaveState {
  number: number;
  phase: WavePhase;
  timeLeft: number;
  queue: SpawnOrder[];
  queueIndex: number;
  waveTime: number;
  leaked: number;
  killsThisWave: number;
  hasBoss: boolean;
  bossId: number | null;
}

export interface WrathStrike {
  delay: number;
  enemyId: number;
  x: number;
  y: number;
  boss: boolean;
  elite: boolean;
}

export interface WrathState {
  meter: number;
  active: number;
  elapsed: number;
  strikes: WrathStrike[];
  strikeIndex: number;
}

export interface BestRecord {
  score: number;
  wave: number;
}

export type SimEvent =
  | { type: 'playerShoot'; x: number; y: number; angle: number; count: number }
  | { type: 'enemyHit'; x: number; y: number; amount: number; source: DamageSource; boss: boolean; elite: boolean }
  | { type: 'enemyKilled'; id: number; kind: EnemyKey; x: number; y: number; elite: boolean; boss: boolean; coins: number; score: number; source: DamageSource; summoned: boolean }
  | { type: 'boltBounce'; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'enemyLeak'; x: number; y: number; kind: EnemyKey; damage: number; boss: boolean }
  | { type: 'playerHit'; x: number; y: number; damage: number }
  | { type: 'heal'; amount: number; x: number; y: number }
  | { type: 'hexCast'; x: number; y: number; kind: EnemyShotKind }
  | { type: 'hexHit'; x: number; y: number; hitPlayer: boolean }
  | { type: 'arrowFired'; x: number; y: number; count: number }
  | { type: 'ballistaFire'; x: number; y: number; angle: number; length: number }
  | { type: 'chainLightning'; points: Pt[] }
  | { type: 'flamePulse'; x: number; y: number; radius: number }
  | { type: 'towerBuilt'; padIndex: number; kind: TowerKey; free: boolean }
  | { type: 'towerUpgraded'; padIndex: number; kind: TowerKey; level: number }
  | { type: 'towerSold'; padIndex: number; kind: TowerKey; refund: number }
  | { type: 'bossSpawn'; id: number; kind: EnemyKey; name: string }
  | { type: 'bossKilled'; id: number; kind: EnemyKey; x: number; y: number; name: string }
  | { type: 'bossSummon'; x: number; y: number; kind: EnemyKey; count: number }
  | { type: 'bossTeleport'; x: number; y: number; kind: EnemyKey }
  | { type: 'bossShockwave'; x: number; y: number }
  | { type: 'bossEnrage'; x: number; y: number }
  | { type: 'waveStart'; wave: number; boss: boolean; bossName: string | null }
  | { type: 'waveCleared'; wave: number; boss: boolean; bonus: number; perfect: boolean }
  | { type: 'comboMilestone'; combo: number; label: string; x: number; y: number }
  | { type: 'wrathTrigger' }
  | { type: 'wrathStrike'; x: number; y: number; boss: boolean; elite: boolean }
  | { type: 'wrathEnd' }
  | { type: 'boonChosen'; id: string }
  | { type: 'warChestBought'; level: number; cost: number }
  | { type: 'padUnlocked'; padIndex: number }
  | { type: 'gameOver' }
  | { type: 'victory' };

export interface GameState {
  seed: number;
  rng: RNG;
  time: number;
  /** slow-motion factor applied by the controller (does not scale "real" timers) */
  timeScale: number;
  mode: SimMode;
  endless: boolean;
  player: PlayerState;
  crownHp: number;
  crownMaxHp: number;
  enemies: Enemy[];
  bolts: Bolt[];
  arrows: Arrow[];
  enemyShots: EnemyShot[];
  shockwaves: Shockwave[];
  towers: Tower[];
  pads: Pad[];
  wave: WaveState;
  coins: number;
  totalCoins: number;
  coinsSpent: number;
  score: number;
  kills: number;
  combo: number;
  comboTimer: number;
  bestCombo: number;
  bossesKilled: number;
  wavesCleared: number;
  boons: Record<string, number>;
  /** Unlimited coin sink: +6% damage to towers and rider per level. */
  warChest: number;
  wrath: WrathState;
  nextId: number;
  events: SimEvent[];
  /** Debug-only invincibility toggle (set from the debug panel). */
  godMode: boolean;
  /** Set whenever something changes that the HUD should eagerly refresh. */
  hudDirty: boolean;
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export function createGame(seed: number = randomSeed()): GameState {
  const rng = new RNG(seed);
  const pads: Pad[] = PAD_DEFS.map((p: PadDef, index: number) => ({
    index, x: p.x, y: p.y, unlockWave: p.unlockWave, towerId: null,
  }));
  const state: GameState = {
    seed,
    rng,
    time: 0,
    timeScale: 1,
    mode: 'playing',
    endless: false,
    player: {
      x: 270, y: 760, vx: 0, vy: 0, knockX: 0, knockY: 0,
      aimAngle: -Math.PI / 2, flipX: 1, fireCd: 0.15, invuln: 0,
      hitFlash: 0, muzzle: 0, moving: false, animTime: 0,
    },
    crownHp: PLAYER.maxHp,
    crownMaxHp: PLAYER.maxHp,
    enemies: [],
    bolts: [],
    arrows: [],
    enemyShots: [],
    shockwaves: [],
    towers: [],
    pads,
    wave: {
      number: 1,
      phase: 'intermission',
      timeLeft: 1.1,
      queue: [],
      queueIndex: 0,
      waveTime: 0,
      leaked: 0,
      killsThisWave: 0,
      hasBoss: false,
      bossId: null,
    },
    coins: 35,
    totalCoins: 35,
    coinsSpent: 0,
    score: 0,
    kills: 0,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    bossesKilled: 0,
    wavesCleared: 0,
    boons: {},
    warChest: 0,
    wrath: { meter: 0, active: 0, elapsed: 0, strikes: [], strikeIndex: 0 },
    nextId: 1,
    events: [],
    godMode: false,
    hudDirty: true,
  };
  // Starter defence is free and online from the first second.
  PAD_DEFS.forEach((def, i) => {
    if (def.starter) {
      const tower = makeTower(state, i, def.starter, 0);
      pads[i].towerId = tower.id;
      state.towers.push(tower);
    }
  });
  return state;
}

function emit(state: GameState, event: SimEvent): void {
  state.events.push(event);
}

export function drainEvents(state: GameState): SimEvent[] {
  const out = state.events;
  state.events = [];
  return out;
}

export function boonStacks(state: GameState, id: string): number {
  return state.boons[id] ?? 0;
}

function makeTower(state: GameState, padIndex: number, kind: TowerKey, spent: number): Tower {
  const pad = state.pads[padIndex];
  return {
    id: state.nextId++, padIndex, kind, level: 1, cooldown: 0.25,
    angle: -Math.PI / 2, spent, kills: 0, flash: 0.5, pulse: 0, anim: 0,
  };
}

// ---------------------------------------------------------------------------
// Queries / helpers shared with the UI
// ---------------------------------------------------------------------------

export function padUnlocked(state: GameState, padIndex: number): boolean {
  const pad = state.pads[padIndex];
  return !!pad && state.wave.number >= pad.unlockWave;
}

export function towerAtPad(state: GameState, padIndex: number): Tower | null {
  const pad = state.pads[padIndex];
  if (!pad || pad.towerId == null) return null;
  return state.towers.find((t) => t.id === pad.towerId) ?? null;
}

export function warChestCost(state: GameState): number {
  return Math.round(WAR_CHEST.baseCost * Math.pow(WAR_CHEST.costGrowth, state.warChest));
}

export function warChestMult(state: GameState): number {
  return Math.pow(1 + WAR_CHEST.damageBonus, state.warChest);
}

export function towerStats(state: GameState, tower: Tower): TowerStats {
  const base = TOWERS[tower.kind].stats(tower.level);
  const dmgMul = Math.pow(1.2, boonStacks(state, 'master_engineer')) * warChestMult(state);
  const cdMul = 1 / Math.pow(1.18, boonStacks(state, 'rapid_volley'));
  return {
    damage: base.damage * dmgMul,
    cooldown: base.cooldown * cdMul,
    range: base.range,
    special: base.special,
  };
}

/** Preview stats for a tower type at a level (used by the build panel). */
export function previewTowerStats(state: GameState, kind: TowerKey, level: number): TowerStats {
  const base = TOWERS[kind].stats(level);
  return {
    damage: base.damage * Math.pow(1.2, boonStacks(state, 'master_engineer')) * warChestMult(state),
    cooldown: base.cooldown / Math.pow(1.18, boonStacks(state, 'rapid_volley')),
    range: base.range,
    special: base.special,
  };
}

export function upgradeCostFor(tower: Tower): number | null {
  if (tower.level >= TOWER_MAX_LEVEL) return null;
  return TOWERS[tower.kind].upgradeCost(tower.level);
}

export function sellValueFor(tower: Tower): number {
  return Math.round(tower.spent * SELL_REFUND);
}

export function currentBoss(state: GameState): Enemy | null {
  for (const e of state.enemies) {
    if (e.boss && !e.dead) return e;
  }
  return null;
}

export function rollBoons(state: GameState, count = 3): Array<{ def: BoonDef; stacksBefore: number; stacksAfter: number }> {
  return rollBoonChoices(state.boons, state.rng, count);
}

export function waveScoreScale(wave: number): number {
  return 1 + Math.max(0, wave - 1) * 0.04;
}

export function totalDpsPreview(stats: TowerStats, kind: TowerKey): number {
  if (kind === 'ballista' || kind === 'flame') return stats.damage / stats.cooldown;
  return (stats.damage * (kind === 'archer' ? stats.special : stats.special)) / stats.cooldown;
}

// ---------------------------------------------------------------------------
// Player-facing actions (called by the controller)
// ---------------------------------------------------------------------------

export function buildTower(state: GameState, padIndex: number, kind: TowerKey): boolean {
  if (state.mode !== 'playing') return false;
  const pad = state.pads[padIndex];
  if (!pad || !padUnlocked(state, padIndex) || pad.towerId != null) return false;
  const def = TOWERS[kind];
  if (state.coins + 1e-6 < def.cost) return false;
  state.coins -= def.cost;
  state.coinsSpent += def.cost;
  const tower = makeTower(state, padIndex, kind, def.cost);
  state.towers.push(tower);
  pad.towerId = tower.id;
  state.hudDirty = true;
  emit(state, { type: 'towerBuilt', padIndex, kind, free: false });
  return true;
}

export function upgradeTower(state: GameState, padIndex: number): boolean {
  if (state.mode !== 'playing') return false;
  const tower = towerAtPad(state, padIndex);
  if (!tower) return false;
  const cost = upgradeCostFor(tower);
  if (cost == null || state.coins + 1e-6 < cost) return false;
  state.coins -= cost;
  state.coinsSpent += cost;
  tower.spent += cost;
  tower.level += 1;
  tower.level = Math.min(TOWER_MAX_LEVEL, tower.level);
  tower.flash = 0.7;
  tower.pulse = 0.6;
  state.hudDirty = true;
  emit(state, { type: 'towerUpgraded', padIndex, kind: tower.kind, level: tower.level });
  return true;
}

export function sellTower(state: GameState, padIndex: number): boolean {
  if (state.mode !== 'playing') return false;
  const tower = towerAtPad(state, padIndex);
  if (!tower) return false;
  const refund = sellValueFor(tower);
  state.coins += refund;
  const pad = state.pads[padIndex];
  pad.towerId = null;
  state.towers = state.towers.filter((t) => t.id !== tower.id);
  state.hudDirty = true;
  emit(state, { type: 'towerSold', padIndex, kind: tower.kind, refund });
  return true;
}

export function buyWarChest(state: GameState): boolean {
  if (state.mode !== 'playing') return false;
  const cost = warChestCost(state);
  if (state.coins + 1e-6 < cost) return false;
  state.coins -= cost;
  state.coinsSpent += cost;
  state.warChest += 1;
  state.hudDirty = true;
  emit(state, { type: 'warChestBought', level: state.warChest, cost });
  return true;
}

export function applyBoon(state: GameState, id: string): boolean {
  const def = BOON_BY_ID[id];
  if (!def) return false;
  const before = state.boons[id] ?? 0;
  if (before >= def.maxStacks) return false;
  state.boons[id] = before + 1;
  if (id === 'iron_crown') {
    state.crownMaxHp += 5;
    state.crownHp = Math.min(state.crownMaxHp, state.crownHp + 5);
  }
  state.hudDirty = true;
  emit(state, { type: 'boonChosen', id });
  return true;
}

export function triggerWrath(state: GameState): boolean {
  if (state.mode !== 'playing') return false;
  if (state.wrath.active > 0 || state.wrath.meter < WRATH_MAX - 1e-6) return false;
  // Never waste the meter during an intermission or on an empty road.
  if (!state.enemies.some((e) => !e.dead)) return false;
  state.wrath.meter = 0;
  state.wrath.active = 0.92;
  state.wrath.elapsed = 0;
  state.wrath.strikeIndex = 0;
  const alive = state.enemies.filter((e) => !e.dead);
  // Strike larger threats first so the big hits land early in the cinematic.
  alive.sort((a, b) => Number(b.boss) - Number(a.boss) || Number(b.elite) - Number(a.elite) || b.dist - a.dist);
  const n = alive.length;
  state.wrath.strikes = alive.map((e, i) => ({
    delay: 0.035 + (n <= 1 ? 0 : (i / (n - 1)) * 0.58) + state.rng.range(0, 0.025),
    enemyId: e.id,
    x: e.x,
    y: e.y,
    boss: e.boss,
    elite: e.elite,
  }));
  // Clear hostile projectiles in the flash.
  state.enemyShots = [];
  state.shockwaves = [];
  state.hudDirty = true;
  emit(state, { type: 'wrathTrigger' });
  return true;
}

export function continueEndless(state: GameState): boolean {
  if (state.mode !== 'victory') return false;
  state.mode = 'playing';
  state.endless = true;
  state.wave.number = FINAL_WAVE + 1;
  state.wave.phase = 'intermission';
  state.wave.timeLeft = 1.5;
  state.wave.queue = [];
  state.wave.queueIndex = 0;
  state.wave.hasBoss = false;
  state.wave.bossId = null;
  state.timeScale = 1;
  unlockPads(state);
  state.hudDirty = true;
  return true;
}

/** Debug helper: instantly clear every enemy (still awards coins/score). */
export function debugKillAll(state: GameState): void {
  for (const e of state.enemies) {
    if (!e.dead) killEnemy(state, e, 'player');
  }
}

/** Debug helper: add coins. */
export function debugAddCoins(state: GameState, amount: number): void {
  state.coins += amount;
  state.totalCoins += amount;
  state.hudDirty = true;
}

// ---------------------------------------------------------------------------
// Main step
// ---------------------------------------------------------------------------

export function step(state: GameState, input: InputFrame, dtReal: number): void {
  if (state.mode !== 'playing') return;
  const dtRealClamped = Math.min(0.05, Math.max(0, dtReal));
  if (dtRealClamped <= 0) return;

  // Wrath is a real-time cinematic: resolve strikes even while the world is
  // frozen by slow motion. Normal simulation only runs once it finishes.
  if (state.wrath.active > 0) {
    updateWrath(state, dtRealClamped);
    state.timeScale = 1;
    return;
  }

  const dt = dtRealClamped * state.timeScale;
  state.time += dt;

  updateWave(state, dtRealClamped, dt);
  updatePlayer(state, input, dt);
  updateBolts(state, dt);
  updateArrows(state, dt);
  updateTowers(state, dt);
  updateEnemies(state, dt);
  if (state.mode !== 'playing') { cleanup(state); return; }
  updateEnemyShots(state, dt);
  if (state.mode !== 'playing') { cleanup(state); return; }
  updateShockwaves(state, dt);
  if (state.mode !== 'playing') { cleanup(state); return; }
  tickCombo(state, dt);
  cleanup(state);

  // Check wave completion after all damage/kills this tick.
  maybeFinishWave(state);
}

function updateWrath(state: GameState, dtReal: number): void {
  const wr = state.wrath;
  wr.elapsed += dtReal;
  wr.active = Math.max(0, wr.active - dtReal);
  while (wr.strikeIndex < wr.strikes.length && wr.strikes[wr.strikeIndex].delay <= wr.elapsed) {
    const strike = wr.strikes[wr.strikeIndex++];
    const enemy = state.enemies.find((e) => e.id === strike.enemyId && !e.dead);
    const x = enemy ? enemy.x : strike.x;
    const y = enemy ? enemy.y : strike.y;
    const isBoss = enemy ? enemy.boss : strike.boss;
    const isElite = enemy ? enemy.elite : strike.elite;
    emit(state, { type: 'wrathStrike', x, y, boss: isBoss, elite: isElite });
    if (enemy) {
      if (enemy.boss) {
        const dmg = WRATH_BOSS_BASE + WRATH_BOSS_PER_WAVE * state.wave.number
          + (0.12 + 0.05 * boonStacks(state, 'war_drums')) * enemy.maxHp;
        damageEnemy(state, enemy, dmg, 'wrath');
      } else {
        // Regular monsters are simply erased.
        enemy.hp = 0;
        killEnemy(state, enemy, 'wrath');
      }
    }
  }
  if (wr.active <= 0) {
    wr.active = 0;
    wr.strikes = [];
    wr.strikeIndex = 0;
    emit(state, { type: 'wrathEnd' });
    state.hudDirty = true;
  }
}

// ---------------------------------------------------------------------------
// Waves
// ---------------------------------------------------------------------------

function unlockPads(state: GameState): void {
  for (const pad of state.pads) {
    if (pad.unlockWave === state.wave.number) {
      emit(state, { type: 'padUnlocked', padIndex: pad.index });
    }
  }
}

function updateWave(state: GameState, dtReal: number, dt: number): void {
  const w = state.wave;
  if (w.phase === 'intermission') {
    // Intermission is real-time so slow motion effects never stretch the wait.
    w.timeLeft -= dtReal;
    if (w.timeLeft <= 0) startWave(state);
    return;
  }
  if (w.phase === 'spawning') {
    w.waveTime += dt;
    let guard = 0;
    while (w.queueIndex < w.queue.length && guard++ < 40) {
      const next = w.queue[w.queueIndex];
      if (next.t > w.waveTime) break;
      const atCap = state.enemies.length >= MAX_ENEMIES;
      if (atCap && !next.boss) break;
      w.queueIndex++;
      spawnEnemy(state, next.kind, {
        elite: next.elite,
        boss: next.boss,
        wave: w.number,
        dist: next.headStart,
      });
    }
    if (w.queueIndex >= w.queue.length) w.phase = 'clearing';
  }
}

function startWave(state: GameState): void {
  const w = state.wave;
  w.queue = buildWaveQueue(w.number, state.rng);
  w.queueIndex = 0;
  w.waveTime = 0;
  w.leaked = 0;
  w.killsThisWave = 0;
  w.hasBoss = isBossWave(w.number);
  w.bossId = null;
  w.phase = 'spawning';
  emit(state, {
    type: 'waveStart',
    wave: w.number,
    boss: w.hasBoss,
    bossName: w.hasBoss ? bossTitle(w.number) : null,
  });
  unlockPads(state);
  state.hudDirty = true;
}

function maybeFinishWave(state: GameState): void {
  const w = state.wave;
  if (w.phase === 'done' || w.phase === 'intermission') return;
  if (w.queueIndex < w.queue.length) return;
  if (state.enemies.some((e) => !e.dead)) return;
  if (state.mode !== 'playing') return;

  // The road is clear: no stray orb or shockwave may follow the player into
  // the intermission or the next wave.
  state.enemyShots = [];
  state.shockwaves = [];
  state.bolts = state.bolts.filter((b) => !b.dead);
  state.arrows = state.arrows.filter((a) => !a.dead);

  const clearedWave = w.number;
  const perfect = w.leaked === 0;
  const bonus = Math.round(8 + clearedWave + (perfect ? 6 + clearedWave * 0.5 : 0));
  addCoins(state, bonus);
  state.wavesCleared += 1;
  state.hudDirty = true;
  emit(state, { type: 'waveCleared', wave: clearedWave, boss: w.hasBoss, bonus, perfect });

  if (clearedWave >= FINAL_WAVE && !state.endless) {
    w.phase = 'done';
    state.mode = 'victory';
    state.timeScale = 1;
    emit(state, { type: 'victory' });
    return;
  }

  w.number = clearedWave + 1;
  w.phase = 'intermission';
  w.timeLeft = w.hasBoss ? 1.6 : 0.9;
  w.hasBoss = false;
  w.bossId = null;
  w.queue = [];
  w.queueIndex = 0;
  state.hudDirty = true;
}

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------

interface SpawnOpts {
  elite?: boolean;
  boss?: boolean;
  summoned?: boolean;
  ownerBossId?: number | null;
  dist?: number;
  wave?: number;
}

function spawnEnemy(state: GameState, kind: EnemyKey, opts: SpawnOpts = {}): Enemy | null {
  const def = ENEMIES[kind];
  const wave = opts.wave ?? state.wave.number;
  const boss = def.boss;
  const elite = !!opts.elite && def.eliteEligible;

  let hp = def.hp * enemyHpScale(wave);
  if (boss) hp = bossHpFor(wave) * (def.hp / 1300);
  if (elite) hp *= 3.2;

  const radius = def.radius * (elite ? 1.22 : 1);
  const dist = opts.dist ?? (boss ? 320 : 0);
  const laneOffset = boss ? 0 : state.rng.range(-1, 1) * Math.max(0, PATH_HALF_WIDTH - radius - 4);
  const b = ROAD.pointAt(dist);
  const t = ROAD.tangentAt(dist);

  const enemy: Enemy = {
    id: state.nextId++,
    kind,
    x: b.x - t.y * laneOffset,
    y: b.y + t.x * laneOffset,
    dist,
    laneOffset,
    hp,
    maxHp: hp,
    radius,
    baseSpeed: def.speed * enemySpeedScale(wave) * (elite ? 0.94 : 1),
    elite,
    boss,
    summoned: !!opts.summoned,
    ownerBossId: opts.ownerBossId ?? null,
    gateDmg: def.gateDamage + (elite ? 1 : 0),
    coinValue: def.coins * enemyCoinScale(wave) * (elite ? 2.5 : 1),
    scoreValue: def.score * waveScoreScale(wave) * (elite ? 3 : 1),
    wrathValue: def.wrath * (elite ? 2 : 1),
    hitFlash: 0,
    stopTimer: 0,
    abilityCd: boss ? 4.0 : state.rng.range(1.6, 3.4),
    tpCd: boss && kind === 'lich_king' ? 5.5 : 0,
    enraged: false,
    dead: false,
    anim: state.rng.range(0, Math.PI * 2),
    spawnFade: 0.22,
    spawnWave: wave,
  };
  state.enemies.push(enemy);

  if (boss) {
    state.wave.bossId = enemy.id;
    emit(state, { type: 'bossSpawn', id: enemy.id, kind, name: bossTitle(wave) });
  }
  return enemy;
}

function placeEnemy(enemy: Enemy): void {
  const p = ROAD.pointAt(enemy.dist);
  const t = ROAD.tangentAt(enemy.dist);
  enemy.x = p.x - t.y * enemy.laneOffset;
  enemy.y = p.y + t.x * enemy.laneOffset;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

function updatePlayer(state: GameState, input: InputFrame, dt: number): void {
  const p = state.player;
  p.fireCd = Math.max(0, p.fireCd - dt);
  p.invuln = Math.max(0, p.invuln - dt);
  p.hitFlash = Math.max(0, p.hitFlash - dt);
  p.muzzle = Math.max(0, p.muzzle - dt);

  // Movement (digital keys or analogue stick).
  let mx = input.moveX;
  let my = input.moveY;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const speedMul = 1 + 0.15 * boonStacks(state, 'royal_steed');
  const speed = PLAYER.moveSpeed * speedMul;
  p.vx = mx * speed;
  p.vy = my * speed;
  p.moving = Math.hypot(mx, my) > 0.08;
  if (p.moving) p.animTime += dt * (0.8 + Math.hypot(mx, my) * 0.5);

  // Knockback impulse decays quickly.
  p.x += (p.vx + p.knockX) * dt;
  p.y += (p.vy + p.knockY) * dt;
  const decay = Math.exp(-9 * dt);
  p.knockX *= decay;
  p.knockY *= decay;
  p.x = Math.max(PLAYER_BOUNDS.minX, Math.min(PLAYER_BOUNDS.maxX, p.x));
  p.y = Math.max(PLAYER_BOUNDS.minY, Math.min(PLAYER_BOUNDS.maxY, p.y));

  // Aiming and firing.
  const hasManualAim = input.aimActive && Math.hypot(input.aimX, input.aimY) > 0.15;
  let target: Enemy | null = null;
  let aimAngle = p.aimAngle;
  if (hasManualAim) {
    aimAngle = Math.atan2(input.aimY, input.aimX);
  } else {
    target = bestTarget(state, p.x, p.y, PLAYER.range);
    if (target) {
      aimAngle = Math.atan2(target.y - p.y, target.x - p.x);
    } else if (p.moving) {
      aimAngle = Math.atan2(my, mx);
    }
  }
  p.aimAngle = aimAngle;
  const cosA = Math.cos(aimAngle);
  if (Math.abs(cosA) > 0.12) p.flipX = cosA >= 0 ? 1 : -1;

  if (p.fireCd <= 0 && (hasManualAim || target)) {
    firePlayerVolley(state, aimAngle, hasManualAim ? null : target);
  }
}

function bestTarget(state: GameState, x: number, y: number, range: number): Enemy | null {
  let best: Enemy | null = null;
  let bestScore = -Infinity;
  const r2 = range * range;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    if (dx * dx + dy * dy > r2) continue;
    // Prefer whatever is closest to the palace gate; bosses get a small nudge.
    const score = e.dist + (e.boss ? 120 : 0);
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return best;
}

function firePlayerVolley(state: GameState, baseAngle: number, target: Enemy | null): void {
  const p = state.player;
  const count = 1 + boonStacks(state, 'twin_shot');
  const spread = 0.105;
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * spread;
    const angle = baseAngle + offset;
    const speed = PLAYER.boltSpeed;
    const sx = p.x + Math.cos(angle) * 22;
    const sy = p.y - 8 + Math.sin(angle) * 22;
    state.bolts.push({
      id: state.nextId++,
      x: sx, y: sy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      angle,
      damage: PLAYER.boltDamage * Math.pow(1.25, boonStacks(state, 'keen_edge')) * warChestMult(state) * (p.moving ? 1 + 0.45 + 0.30 * boonStacks(state, 'royal_steed') : 1),
      mult: 1,
      bouncesLeft: 2 * boonStacks(state, 'seeker_bolts'),
      homingId: target ? target.id : null,
      hitIds: [],
      life: target ? 0.8 : PLAYER.range / speed,
      dead: false,
    });
  }
  p.fireCd = PLAYER.fireInterval / Math.pow(1.22, boonStacks(state, 'rapid_reload'));
  p.muzzle = 0.08;
  emit(state, { type: 'playerShoot', x: p.x, y: p.y - 8, angle: baseAngle, count });
}

/** Earliest t in [0,1] where segment a→b enters circle (c, r), or null. */
function sweptHitT(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, r: number,
): number | null {
  const dx = bx - ax, dy = by - ay;
  const fx = ax - cx, fy = ay - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

function updateBolts(state: GameState, dt: number): void {
  for (const bolt of state.bolts) {
    if (bolt.dead) continue;
    bolt.life -= dt;
    if (bolt.life <= 0) { bolt.dead = true; continue; }

    if (bolt.homingId != null) {
      const t = state.enemies.find((e) => e.id === bolt.homingId && !e.dead);
      if (t) {
        const desired = Math.atan2(t.y - bolt.y, t.x - bolt.x);
        let diff = desired - bolt.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turn = Math.sign(diff) * Math.min(Math.abs(diff), 11 * dt);
        bolt.angle += turn;
        bolt.vx = Math.cos(bolt.angle) * bolt.speed;
        bolt.vy = Math.sin(bolt.angle) * bolt.speed;
      }
    }

    const prevX = bolt.x, prevY = bolt.y;
    const nextX = prevX + bolt.vx * dt;
    const nextY = prevY + bolt.vy * dt;
    bolt.x = nextX;
    bolt.y = nextY;
    if (nextX < -40 || nextX > 580 || nextY < -60 || nextY > 1030) { bolt.dead = true; continue; }

    // Swept collision: find the first enemy along this tick's movement, so
    // fast bolts cannot tunnel through small monsters on a slow device.
    let hit: Enemy | null = null;
    let bestT = Infinity;
    let bestD = Infinity;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const rr = e.radius + PLAYER.boltRadius;
      const t = sweptHitT(prevX, prevY, nextX, nextY, e.x, e.y, rr);
      if (t == null) continue;
      const dx = e.x - nextX;
      const dy = e.y - nextY;
      const d2 = dx * dx + dy * dy;
      if (t < bestT - 1e-9 || (Math.abs(t - bestT) <= 1e-9 && d2 < bestD)) {
        bestT = t; bestD = d2; hit = e;
      }
    }
    if (!hit) continue;

    const target = hit;
    bolt.hitIds.push(target.id);
    const dmg = bolt.damage * bolt.mult;
    damageEnemy(state, target, dmg, 'player');

    // Explosive splash.
    const blastStacks = boonStacks(state, 'blast_powder');
    if (blastStacks > 0) {
      const splashFrac = 0.45 * blastStacks;
      const radius = 68;
      for (const other of state.enemies) {
        if (other.dead || other.id === target.id) continue;
        const dx = other.x - target.x;
        const dy = other.y - target.y;
        const rr = radius + other.radius * 0.5;
        if (dx * dx + dy * dy <= rr * rr) {
          damageEnemy(state, other, dmg * splashFrac, 'splash');
        }
      }
    }

    // Ricochet to a nearby untouched enemy.
    if (bolt.bouncesLeft > 0) {
      const fromX = target.x;
      const fromY = target.y;
      let next: Enemy | null = null;
      let nd = Infinity;
      for (const other of state.enemies) {
        if (other.dead || bolt.hitIds.includes(other.id)) continue;
        const dx = other.x - fromX;
        const dy = other.y - fromY;
        const d2 = dx * dx + dy * dy;
        if (d2 < 155 * 155 && d2 < nd) { nd = d2; next = other; }
      }
      if (next) {
        bolt.x = fromX;
        bolt.y = fromY;
        bolt.homingId = next.id;
        bolt.angle = Math.atan2(next.y - fromY, next.x - fromX);
        bolt.vx = Math.cos(bolt.angle) * bolt.speed;
        bolt.vy = Math.sin(bolt.angle) * bolt.speed;
        bolt.mult *= 0.7;
        bolt.bouncesLeft -= 1;
        bolt.life = Math.max(bolt.life, 0.45);
        emit(state, { type: 'boltBounce', fromX, fromY, toX: next.x, toY: next.y });
        continue;
      }
    }
    bolt.dead = true;
  }
}

// ---------------------------------------------------------------------------
// Towers
// ---------------------------------------------------------------------------

function updateArrows(state: GameState, dt: number): void {
  for (const arrow of state.arrows) {
    if (arrow.dead) continue;
    const target = state.enemies.find((e) => e.id === arrow.targetId && !e.dead);
    if (!target) { arrow.dead = true; continue; }
    const dx = target.x - arrow.x;
    const dy = target.y - arrow.y;
    const d = Math.hypot(dx, dy);
    const stepLen = arrow.speed * dt;
    if (d <= target.radius + Math.max(6, stepLen)) {
      damageEnemy(state, target, arrow.damage, 'tower');
      arrow.dead = true;
      continue;
    }
    arrow.x += (dx / d) * stepLen;
    arrow.y += (dy / d) * stepLen;
  }
}

function updateTowers(state: GameState, dt: number): void {
  for (const tower of state.towers) {
    const stats = towerStats(state, tower);
    tower.cooldown -= dt;
    tower.anim += dt;
    tower.flash = Math.max(0, tower.flash - dt);
    tower.pulse = Math.max(0, tower.pulse - dt);
    if (tower.cooldown > 0) continue;

    const pad = state.pads[tower.padIndex];
    switch (tower.kind) {
      case 'archer': {
        const targets: Enemy[] = [];
        const first = bestTarget(state, pad.x, pad.y, stats.range);
        if (!first) break;
        targets.push(first);
        if (stats.special >= 2) {
          let second: Enemy | null = null;
          let bestScore = -Infinity;
          for (const e of state.enemies) {
            if (e.dead || e.id === first.id) continue;
            const dx = e.x - pad.x, dy = e.y - pad.y;
            if (dx * dx + dy * dy > stats.range * stats.range) continue;
            const sc = e.dist + (e.boss ? 120 : 0);
            if (sc > bestScore) { bestScore = sc; second = e; }
          }
          targets.push(second ?? first);
        }
        tower.angle = Math.atan2(first.y - pad.y, first.x - pad.x);
        for (const tgt of targets) {
          state.arrows.push({
            id: state.nextId++,
            x: pad.x + Math.cos(tower.angle) * 14,
            y: pad.y - 18 + Math.sin(tower.angle) * 14,
            targetId: tgt.id,
            damage: stats.damage,
            speed: 760,
            dead: false,
          });
        }
        tower.cooldown = stats.cooldown;
        tower.flash = 0.18;
        tower.pulse = 0.35;
        emit(state, { type: 'arrowFired', x: pad.x, y: pad.y - 14, count: targets.length });
        break;
      }
      case 'flame': {
        let hitAny = false;
        const r2 = stats.range * stats.range;
        for (const e of state.enemies) {
          if (e.dead) continue;
          const dx = e.x - pad.x, dy = e.y - pad.y;
          if (dx * dx + dy * dy <= r2 + e.radius * 8) {
            damageEnemy(state, e, stats.damage, 'tower');
            hitAny = true;
          }
        }
        if (hitAny) {
          tower.cooldown = stats.cooldown;
          tower.flash = 0.2;
          tower.pulse = 0.5;
          emit(state, { type: 'flamePulse', x: pad.x, y: pad.y, radius: stats.range });
        }
        break;
      }
      case 'ballista': {
        const target = bestTarget(state, pad.x, pad.y, stats.range);
        if (!target) break;
        const angle = Math.atan2(target.y - pad.y, target.x - pad.x);
        tower.angle = angle;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const hits: Array<{ e: Enemy; proj: number }> = [];
        for (const e of state.enemies) {
          if (e.dead) continue;
          const ex = e.x - pad.x, ey = e.y - pad.y;
          const proj = ex * dx + ey * dy;
          if (proj < 0 || proj > stats.range) continue;
          const perp = Math.abs(ex * -dy + ey * dx);
          if (perp <= 15 + e.radius * 0.55) hits.push({ e, proj });
        }
        hits.sort((a, b) => a.proj - b.proj);
        const maxHits = stats.special;
        let n = 0;
        for (const h of hits) {
          if (n >= maxHits) break;
          if (h.e.dead) continue;
          const bonus = h.e.boss || h.e.elite ? BALLISTA_BOSS_BONUS : 1;
          damageEnemy(state, h.e, stats.damage * bonus * Math.pow(BALLISTA_PIERCE_FALLOFF, n), 'tower');
          n++;
        }
        tower.cooldown = stats.cooldown;
        tower.flash = 0.3;
        tower.pulse = 0.7;
        emit(state, {
          type: 'ballistaFire', x: pad.x, y: pad.y - 16, angle, length: stats.range,
        });
        break;
      }
      case 'storm': {
        const first = bestTarget(state, pad.x, pad.y, stats.range);
        if (!first) break;
        const points: Pt[] = [{ x: pad.x, y: pad.y - 24 }, { x: first.x, y: first.y }];
        const hitIds: number[] = [first.id];
        let current = first;
        let dmg = stats.damage;
        damageEnemy(state, first, dmg, 'tower');
        for (let jump = 1; jump < stats.special; jump++) {
          let next: Enemy | null = null;
          let nd = Infinity;
          for (const e of state.enemies) {
            if (e.dead || hitIds.includes(e.id)) continue;
            const dx = e.x - current.x, dy = e.y - current.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < STORM_CHAIN_RADIUS * STORM_CHAIN_RADIUS && d2 < nd) { nd = d2; next = e; }
          }
          if (!next) break;
          hitIds.push(next.id);
          points.push({ x: next.x, y: next.y });
          dmg *= STORM_CHAIN_FALLOFF;
          damageEnemy(state, next, dmg, 'tower');
          current = next;
        }
        tower.angle = Math.atan2(first.y - pad.y, first.x - pad.x);
        tower.cooldown = stats.cooldown;
        tower.flash = 0.28;
        tower.pulse = 0.6;
        emit(state, { type: 'chainLightning', points });
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

function updateEnemies(state: GameState, dt: number): void {
  const p = state.player;
  const slowMul = Math.pow(0.85, boonStacks(state, 'winter_curse'));
  const len = ROAD.length;

  for (const e of state.enemies) {
    if (e.dead) continue;
    const def = ENEMIES[e.kind];
    e.hitFlash = Math.max(0, e.hitFlash - dt);
    e.spawnFade = Math.max(0, e.spawnFade - dt);
    e.stopTimer = Math.max(0, e.stopTimer - dt);
    e.abilityCd -= dt;
    e.anim += dt * (e.boss ? 1.4 : 2.4);

    // --- Special abilities ------------------------------------------------
    if (e.kind === 'hexer') {
      const dx = p.x - e.x, dy = p.y - e.y;
      if (e.abilityCd <= 0 && e.stopTimer <= 0 && dx * dx + dy * dy < 240 * 240) {
        e.abilityCd = state.rng.range(3.3, 4.4);
        e.stopTimer = 0.35;
        castEnemyShot(state, e, p.x, p.y, 158, 'hex', 1, 7);
        emit(state, { type: 'hexCast', x: e.x, y: e.y - 10, kind: 'hex' });
      }
    } else if (e.kind === 'ogre_king') {
      if (e.abilityCd <= 0) {
        e.abilityCd = 5.1;
        const count = 4;
        const spawned = summonAdds(state, e, 'ghoul', count);
        emit(state, { type: 'bossSummon', x: e.x, y: e.y, kind: 'ghoul', count: spawned });
        const dx = p.x - e.x, dy = p.y - e.y;
        if (dx * dx + dy * dy < 185 * 185) {
          state.shockwaves.push({
            id: state.nextId++, x: e.x, y: e.y, r: 26, maxR: 175, speed: 340,
            damage: 1, done: false, dead: false,
          });
          emit(state, { type: 'bossShockwave', x: e.x, y: e.y });
        }
      }
    } else if (e.kind === 'broodmother') {
      if (!e.enraged && e.hp < e.maxHp * 0.4) {
        e.enraged = true;
        e.baseSpeed *= 1.28;
        emit(state, { type: 'bossEnrage', x: e.x, y: e.y });
      }
      if (e.abilityCd <= 0) {
        e.abilityCd = e.enraged ? 3.6 : 4.5;
        const count = 3 + Math.min(2, Math.floor(state.wave.number / 8));
        const spawned = summonAdds(state, e, 'spider', count);
        emit(state, { type: 'bossSummon', x: e.x, y: e.y, kind: 'spider', count: spawned });
      }
    } else if (e.kind === 'lich_king') {
      if (e.abilityCd <= 0) {
        const dx = p.x - e.x, dy = p.y - e.y;
        if (dx * dx + dy * dy < 380 * 380) {
          e.abilityCd = 3.5;
          e.stopTimer = 0.4;
          const base = Math.atan2(dy, dx);
          for (let i = -2; i <= 2; i++) {
            const a = base + i * 0.23;
            castEnemyShotAngle(state, e, a, 168, 'bossFan', 1, 7);
          }
          emit(state, { type: 'hexCast', x: e.x, y: e.y - 12, kind: 'bossFan' });
        } else {
          e.abilityCd = 0.6;
        }
      }
      if (e.tpCd > 0) {
        e.tpCd -= dt;
        if (e.tpCd <= 0 && e.dist < len - 190) {
          e.dist = Math.min(len - 130, e.dist + state.rng.range(82, 112));
          placeEnemy(e);
          e.tpCd = 7.2;
          emit(state, { type: 'bossTeleport', x: e.x, y: e.y, kind: e.kind });
        } else if (e.tpCd <= 0) {
          e.tpCd = 4.0;
        }
      }
    }

    // --- Walk the road ----------------------------------------------------
    if (e.stopTimer <= 0) {
      e.dist += e.baseSpeed * slowMul * dt;
    }
    if (e.dist >= len) {
      handleLeak(state, e);
      if (state.mode !== 'playing') break;
      continue;
    }
    placeEnemy(e);

    // --- Contact with the rider ------------------------------------------
    if (p.invuln <= 0) {
      const dx = p.x - e.x, dy = p.y - e.y;
      const rr = e.radius + PLAYER.radius - 2;
      if (dx * dx + dy * dy <= rr * rr) {
        hitRider(state, e.boss ? 2 : 1, e.x, e.y);
        if (state.mode !== 'playing') break;
      }
    }
  }
}

function summonAdds(state: GameState, boss: Enemy, kind: EnemyKey, count: number): number {
  let spawned = 0;
  for (let i = 0; i < count; i++) {
    if (state.enemies.length >= MAX_ENEMIES) break;
    const dist = Math.max(2, boss.dist - state.rng.range(16, 58));
    const add = spawnEnemy(state, kind, { summoned: true, ownerBossId: boss.id, dist, wave: state.wave.number });
    if (add) {
      spawned++;
    }
  }
  return spawned;
}

function castEnemyShot(
  state: GameState, enemy: Enemy, tx: number, ty: number, speed: number,
  kind: EnemyShotKind, damage: number, radius: number,
): void {
  const a = Math.atan2(ty - enemy.y, tx - enemy.x);
  castEnemyShotAngle(state, enemy, a, speed, kind, damage, radius);
}

function castEnemyShotAngle(
  state: GameState, enemy: Enemy, angle: number, speed: number,
  kind: EnemyShotKind, damage: number, radius: number,
): void {
  const sx = enemy.x + Math.cos(angle) * (enemy.radius * 0.6);
  const sy = enemy.y - (enemy.boss ? 12 : 8) + Math.sin(angle) * (enemy.radius * 0.6);
  state.enemyShots.push({
    id: state.nextId++,
    x: sx, y: sy,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius, damage, life: 4.2, kind, dead: false,
  });
}

function updateEnemyShots(state: GameState, dt: number): void {
  const p = state.player;
  for (const shot of state.enemyShots) {
    if (shot.dead) continue;
    shot.x += shot.vx * dt;
    shot.y += shot.vy * dt;
    shot.life -= dt;
    if (shot.life <= 0 || shot.x < -30 || shot.x > 570 || shot.y < -50 || shot.y > 1010) {
      shot.dead = true;
      continue;
    }
    const dx = p.x - shot.x, dy = p.y - shot.y;
    const rr = shot.radius + PLAYER.radius;
    if (dx * dx + dy * dy <= rr * rr) {
      shot.dead = true;
      const invuln = p.invuln > 0;
      const hit = invuln ? false : hitRider(state, shot.damage, shot.x, shot.y);
      if (state.mode !== 'playing') break;
      emit(state, { type: 'hexHit', x: shot.x, y: shot.y, hitPlayer: hit });
    }
  }
}

function updateShockwaves(state: GameState, dt: number): void {
  const p = state.player;
  for (const sw of state.shockwaves) {
    if (sw.dead) continue;
    sw.r += sw.speed * dt;
    if (sw.r >= sw.maxR) {
      sw.done = true;
      sw.dead = true;
      continue;
    }
    if (!sw.done) {
      const d = Math.hypot(p.x - sw.x, p.y - sw.y);
      if (Math.abs(d - sw.r) <= 18 + PLAYER.radius * 0.5 && p.invuln <= 0) {
        sw.done = true;
        hitRider(state, sw.damage, sw.x, sw.y);
        if (state.mode !== 'playing') break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Damage, kills, rewards
// ---------------------------------------------------------------------------

function damageEnemy(state: GameState, enemy: Enemy, amount: number, source: DamageSource): void {
  if (enemy.dead || amount <= 0) return;
  if (source !== 'wrath' && (enemy.elite || enemy.boss)) {
    amount *= Math.pow(1.2, boonStacks(state, 'giant_slayer'));
  }
  const before = enemy.hp;
  enemy.hp = Math.max(0, enemy.hp - amount);
  enemy.hitFlash = 0.12;
  emit(state, {
    type: 'enemyHit', x: enemy.x, y: enemy.y - enemy.radius * 0.7,
    amount: Math.min(amount, before), source, boss: enemy.boss, elite: enemy.elite,
  });
  if (enemy.hp <= 0) {
    killEnemy(state, enemy, source);
  }
}

function comboMultiplier(combo: number): number {
  return 1 + Math.min(combo, 200) * 0.03;
}

function addCoins(state: GameState, amount: number): void {
  state.coins += amount;
  state.totalCoins += amount;
}

function killEnemy(state: GameState, enemy: Enemy, source: DamageSource): void {
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.hp = 0;

  // Combo + score.
  state.combo += 1;
  state.comboTimer = COMBO_WINDOW;
  if (state.combo > state.bestCombo) state.bestCombo = state.combo;
  const multiplier = comboMultiplier(state.combo);
  const scoreGain = Math.round(enemy.scoreValue * multiplier);
  state.score += scoreGain;

  const golden = boonStacks(state, 'golden_touch');
  let coinGain = enemy.coinValue * Math.pow(1.25, golden);
  if (source === 'wrath') coinGain *= 1 + 0.5 * golden;
  addCoins(state, coinGain);
  state.kills += 1;

  emit(state, {
    type: 'enemyKilled', id: enemy.id, kind: enemy.kind, x: enemy.x, y: enemy.y,
    elite: enemy.elite, boss: enemy.boss, coins: coinGain, score: scoreGain,
    source, summoned: enemy.summoned,
  });

  // Combo celebration.
  for (const m of COMBO_MILESTONES) {
    if (state.combo === m.at) {
      emit(state, { type: 'comboMilestone', combo: state.combo, label: m.label, x: enemy.x, y: enemy.y });
    }
  }

  // Wrath charge (kills caused by Wrath itself do not recharge it).
  if (source !== 'wrath' && source !== 'detonate' && state.wrath.active <= 0) {
    const gain = enemy.wrathValue * Math.pow(1.25, boonStacks(state, 'war_drums'));
    state.wrath.meter = Math.min(WRATH_MAX, state.wrath.meter + gain);
  }

  if (enemy.boss) {
    state.bossesKilled += 1;
    // The death of a boss detonates every add it summoned.
    const adds = state.enemies.filter((e) => !e.dead && e.summoned && e.ownerBossId === enemy.id);
    // Only a Crownfire boss kill counts as Crownfire for the adds it detonates.
    const addSource: DamageSource = source === 'wrath' ? 'wrath' : 'detonate';
    for (const add of adds) killEnemy(state, add, addSource);
    emit(state, {
      type: 'bossKilled', id: enemy.id, kind: enemy.kind, x: enemy.x, y: enemy.y,
      name: ENEMIES[enemy.kind].name,
    });
  }
  state.hudDirty = true;
}

function hitRider(state: GameState, damage: number, fromX: number, fromY: number): boolean {
  const p = state.player;
  if (p.invuln > 0 || state.mode !== 'playing') return false;
  if (state.godMode) { p.invuln = PLAYER.invulnTime; return false; }
  state.crownHp = Math.max(0, state.crownHp - damage);
  p.invuln = PLAYER.invulnTime;
  p.hitFlash = 0.35;
  const dx = p.x - fromX;
  const dy = p.y - fromY;
  const d = Math.hypot(dx, dy) || 1;
  p.knockX = (dx / d) * PLAYER.knockback;
  p.knockY = (dy / d) * PLAYER.knockback;
  state.hudDirty = true;
  emit(state, { type: 'playerHit', x: p.x, y: p.y, damage });
  if (state.crownHp <= 0) endRun(state);
  return true;
}

function handleLeak(state: GameState, enemy: Enemy): void {
  enemy.dead = true;
  if (state.godMode) return;
  state.wave.leaked += 1;
  state.crownHp = Math.max(0, state.crownHp - enemy.gateDmg);
  state.hudDirty = true;
  emit(state, {
    type: 'enemyLeak', x: enemy.x, y: Math.min(905, enemy.y), kind: enemy.kind,
    damage: enemy.gateDmg, boss: enemy.boss,
  });
  // A boss reaching the gate ends the reign immediately, even if Crown HP remains.
  if (enemy.boss || state.crownHp <= 0) endRun(state);
}

function endRun(state: GameState): void {
  if (state.mode !== 'playing') return;
  state.mode = 'gameover';
  state.timeScale = 1;
  state.hudDirty = true;
  emit(state, { type: 'gameOver' });
}

function tickCombo(state: GameState, dt: number): void {
  if (state.combo > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboTimer = 0;
    }
  }
}

function cleanup(state: GameState): void {
  if (state.enemies.some((e) => e.dead)) {
    state.enemies = state.enemies.filter((e) => !e.dead);
  }
  if (state.bolts.some((b) => b.dead)) state.bolts = state.bolts.filter((b) => !b.dead);
  if (state.arrows.some((a) => a.dead)) state.arrows = state.arrows.filter((a) => !a.dead);
  if (state.enemyShots.some((s) => s.dead)) state.enemyShots = state.enemyShots.filter((s) => !s.dead);
  if (state.shockwaves.some((s) => s.dead)) state.shockwaves = state.shockwaves.filter((s) => !s.dead);
}

/** Human-readable boon list for results screens / debug. */
export function ownedBoons(state: GameState): Array<{ def: BoonDef; stacks: number }> {
  return BOONS
    .filter((b) => (state.boons[b.id] ?? 0) > 0)
    .map((b) => ({ def: b, stacks: state.boons[b.id] }));
}

/** Debug helper: end the run immediately. */
export function debugLose(state: GameState): void {
  if (state.mode !== 'playing') return;
  state.crownHp = 0;
  endRun(state);
}

/** Debug helper: advance the intermission immediately. */
export function debugSkipIntermission(state: GameState): boolean {
  if (state.wave.phase === 'intermission' && state.mode === 'playing') {
    state.wave.timeLeft = 0.01;
    return true;
  }
  return false;
}

/** Debug helper: spawn a specific enemy immediately at the top of the road. */
export function debugSpawn(state: GameState, kind: EnemyKey, opts: SpawnOpts = {}): Enemy | null {
  return spawnEnemy(state, kind, { ...opts, wave: state.wave.number });
}

export const DEBUG_BOSS_EVERY = BOSS_EVERY;
