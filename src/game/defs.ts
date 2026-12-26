// ---------------------------------------------------------------------------
// Ancient Onslaught — static definitions and tuning tables.
// Everything the simulation and renderer need to agree on lives here.
// ---------------------------------------------------------------------------

export const WORLD_W = 540;
export const WORLD_H = 960;

export const PLAYER = {
  radius: 15,
  moveSpeed: 192,
  maxHp: 20,
  fireInterval: 0.225,
  boltDamage: 16,
  boltSpeed: 860,
  boltRadius: 7,
  range: 300,
  invulnTime: 1.05,
  knockback: 320,
} as const;

export const MAX_ENEMIES = 320;
export const WRATH_MAX = 100;
export const FINAL_WAVE = 20;
export const BOSS_EVERY = 4;

export const ENEMY_KEYS = [
  'ghoul', 'orc', 'ogre', 'hexer', 'spider',
  'ogre_king', 'broodmother', 'lich_king',
] as const;
export type EnemyKey = (typeof ENEMY_KEYS)[number];

export interface EnemyDef {
  key: EnemyKey;
  name: string;
  hp: number;
  speed: number;
  radius: number;
  gateDamage: number;
  coins: number;
  score: number;
  wrath: number;
  /** goo colour for particles */
  gore: string;
  /** secondary particle colour */
  gore2: string;
  boss: boolean;
  eliteEligible: boolean;
  /** fixed HP multiplier for bosses (replaces wave scaling) */
  bossHpBase?: number;
}

export const ENEMIES: Record<EnemyKey, EnemyDef> = {
  ghoul: {
    key: 'ghoul', name: 'Rot Ghoul', hp: 14, speed: 80, radius: 11,
    gateDamage: 1, coins: 1, score: 10, wrath: 0.5,
    gore: '#8fe04a', gore2: '#d8ff6a', boss: false, eliteEligible: false,
  },
  orc: {
    key: 'orc', name: 'Orc Raider', hp: 58, speed: 54, radius: 15,
    gateDamage: 2, coins: 2.5, score: 25, wrath: 0.9,
    gore: '#ff7043', gore2: '#ffb74d', boss: false, eliteEligible: true,
  },
  ogre: {
    key: 'ogre', name: 'Ogre Brute', hp: 360, speed: 36, radius: 23,
    gateDamage: 6, coins: 8, score: 80, wrath: 2.4,
    gore: '#c79a4a', gore2: '#ffd54f', boss: false, eliteEligible: true,
  },
  hexer: {
    key: 'hexer', name: 'Pox Hexer', hp: 82, speed: 46, radius: 13,
    gateDamage: 3, coins: 4, score: 40, wrath: 1.3,
    gore: '#b06cff', gore2: '#ff7bff', boss: false, eliteEligible: false,
  },
  spider: {
    key: 'spider', name: 'Broodling', hp: 9, speed: 94, radius: 8,
    gateDamage: 1, coins: 0.5, score: 6, wrath: 0.25,
    gore: '#ff5cae', gore2: '#ffb3d9', boss: false, eliteEligible: false,
  },
  ogre_king: {
    key: 'ogre_king', name: 'Grom the Unbroken', hp: 1300, speed: 35, radius: 33,
    gateDamage: 10, coins: 60, score: 1000, wrath: 9,
    gore: '#ff5a3c', gore2: '#ffcf5a', boss: true, eliteEligible: false,
  },
  broodmother: {
    key: 'broodmother', name: 'The Broodmother', hp: 1400, speed: 37, radius: 32,
    gateDamage: 10, coins: 70, score: 1100, wrath: 9,
    gore: '#e05aff', gore2: '#ff9de2', boss: true, eliteEligible: false,
  },
  lich_king: {
    key: 'lich_king', name: 'Malakar the Undying', hp: 1450, speed: 36, radius: 29,
    gateDamage: 10, coins: 80, score: 1200, wrath: 9,
    gore: '#5cf2ff', gore2: '#c9fbff', boss: true, eliteEligible: false,
  },
};

export const BOSS_ORDER: EnemyKey[] = ['ogre_king', 'broodmother', 'lich_king'];

export function enemyHpScale(wave: number): number {
  const w = Math.max(1, wave) - 1;
  return 1 + 0.14 * w + 0.032 * w * w;
}

export function enemySpeedScale(wave: number): number {
  return 1 + Math.min(0.36, 0.02 * Math.max(0, wave - 1));
}

export function enemyCoinScale(wave: number): number {
  return 1 + 0.02 * Math.max(0, wave - 1);
}

/** Bosses do not use the normal HP curve; each appearance is a step up. */
export function bossHpFor(wave: number): number {
  const tier = Math.max(0, wave / BOSS_EVERY - 1);
  if (tier <= 4) return Math.round(1300 * Math.pow(2.1, tier));
  return Math.round(Math.round(1300 * Math.pow(2.1, 4)) * Math.pow(1.45, tier - 4));
}

// ---------------------------------------------------------------------------
// Towers
// ---------------------------------------------------------------------------

export type TowerKey = 'archer' | 'flame' | 'ballista' | 'storm';

export interface TowerStats {
  damage: number;
  cooldown: number;
  range: number;
  /** archer: arrows per volley, storm: chain targets, ballista: pierce, flame: unused */
  special: number;
}

export interface TowerDef {
  key: TowerKey;
  name: string;
  blurb: string;
  cost: number;
  maxLevel: number;
  color: string;
  glow: string;
  stats(level: number): TowerStats;
  upgradeCost(level: number): number;
  specialLabel: string;
  specialValue(stats: TowerStats, level: number): string;
}

export const TOWER_MAX_LEVEL = 5;

export const TOWERS: Record<TowerKey, TowerDef> = {
  archer: {
    key: 'archer', name: 'Archer Nest', color: '#7dffb2', glow: '#43e08a',
    blurb: 'Rapid arrows. Cheap and reliable.',
    cost: 35, maxLevel: TOWER_MAX_LEVEL, specialLabel: 'Arrows',
    stats(level) {
      const l = Math.max(1, Math.min(TOWER_MAX_LEVEL, level));
      return {
        damage: 8.0 * Math.pow(1.5, l - 1),
        cooldown: 0.56 * Math.pow(0.92, l - 1),
        range: 138 + 8 * (l - 1),
        special: l >= 5 ? 2 : 1,
      };
    },
    upgradeCost(level) {
      return Math.round(this.cost * 0.85 * Math.pow(2.15, level - 1));
    },
    specialValue(s) { return s.special >= 2 ? '2 arrows' : '1 arrow'; },
  },
  flame: {
    key: 'flame', name: 'Flame Cauldron', color: '#ff9f43', glow: '#ff5e1a',
    blurb: 'Burns every enemy packed around it.',
    cost: 45, maxLevel: TOWER_MAX_LEVEL, specialLabel: 'Targets',
    stats(level) {
      const l = Math.max(1, Math.min(TOWER_MAX_LEVEL, level));
      return {
        damage: 4.8 * Math.pow(1.5, l - 1),
        cooldown: 0.40 * Math.pow(0.96, l - 1),
        range: 110 + 8 * (l - 1),
        special: 0,
      };
    },
    upgradeCost(level) {
      return Math.round(this.cost * 0.85 * Math.pow(2.15, level - 1));
    },
    specialValue() { return 'All in range'; },
  },
  ballista: {
    key: 'ballista', name: 'Ballista', color: '#ffd76a', glow: '#ffb300',
    blurb: 'Piercing bolts. Strong against elites and bosses.',
    cost: 70, maxLevel: TOWER_MAX_LEVEL, specialLabel: 'Pierce',
    stats(level) {
      const l = Math.max(1, Math.min(TOWER_MAX_LEVEL, level));
      return {
        damage: 31 * Math.pow(1.5, l - 1),
        cooldown: 2.15 * Math.pow(0.95, l - 1),
        range: 300 + 8 * (l - 1),
        special: l >= 5 ? 6 : l >= 3 ? 5 : 4,
      };
    },
    upgradeCost(level) {
      return Math.round(this.cost * 0.85 * Math.pow(2.15, level - 1));
    },
    specialValue(s) { return `${s.special} targets`; },
  },
  storm: {
    key: 'storm', name: 'Storm Spire', color: '#6fe7ff', glow: '#3bb9ff',
    blurb: 'Chain lightning that arcs through the horde.',
    cost: 60, maxLevel: TOWER_MAX_LEVEL, specialLabel: 'Chain targets',
    stats(level) {
      const l = Math.max(1, Math.min(TOWER_MAX_LEVEL, level));
      return {
        damage: 29 * Math.pow(1.5, l - 1),
        cooldown: 1.5 * Math.pow(0.93, l - 1),
        range: 190 + 10 * (l - 1),
        special: 3 + Math.floor((l + 1) / 2),
      };
    },
    upgradeCost(level) {
      return Math.round(this.cost * 0.85 * Math.pow(2.15, level - 1));
    },
    specialValue(s) { return `${s.special} targets`; },
  },
};

export const TOWER_ORDER: TowerKey[] = ['archer', 'flame', 'ballista', 'storm'];

export interface PadDef {
  x: number;
  y: number;
  unlockWave: number;
  starter?: TowerKey;
}

export const PAD_DEFS: PadDef[] = [
  { x: 185, y: 632, unlockWave: 1, starter: 'archer' },
  { x: 350, y: 458, unlockWave: 1 },
  { x: 335, y: 288, unlockWave: 2 },
  { x: 350, y: 632, unlockWave: 3 },
  { x: 185, y: 458, unlockWave: 4 },
  { x: 395, y: 793, unlockWave: 5 },
  { x: 200, y: 288, unlockWave: 6 },
  { x: 481, y: 433, unlockWave: 7 },
];

export const SELL_REFUND = 0.6;

export const WAR_CHEST = { baseCost: 320, costGrowth: 1.7, damageBonus: 0.06 } as const;
export const BALLISTA_PIERCE_FALLOFF = 0.78;
export const BALLISTA_BOSS_BONUS = 1.2;
export const STORM_CHAIN_RADIUS = 130;
export const STORM_CHAIN_FALLOFF = 0.90;

// Player bounds inside the world (keeps the rider from riding over HUD / gate art).
export const PLAYER_BOUNDS = { minX: 26, maxX: 514, minY: 104, maxY: 852 };

// Wrath / Crownfire tuning
export const WRATH_BOSS_BASE = 170;
export const WRATH_BOSS_PER_WAVE = 45;
export const COMBO_WINDOW = 2.3;
export const COMBO_MILESTONES: Array<{ at: number; label: string }> = [
  { at: 10, label: 'MASSACRE!' },
  { at: 25, label: 'RAMPAGE!' },
  { at: 50, label: 'SLAUGHTER!' },
  { at: 75, label: 'UNSTOPPABLE!' },
  { at: 100, label: 'GODLIKE!' },
  { at: 150, label: 'ANNIHILATION!' },
  { at: 225, label: 'CATACLYSM!' },
  { at: 300, label: 'LEGENDARY!' },
];

export function isBossWave(wave: number): boolean {
  return wave > 0 && wave % BOSS_EVERY === 0;
}

export function bossKeyForWave(wave: number): EnemyKey {
  const index = Math.max(0, Math.floor(wave / BOSS_EVERY) - 1);
  return BOSS_ORDER[index % BOSS_ORDER.length];
}

export function bossTitle(wave: number): string {
  const index = Math.max(0, Math.floor(wave / BOSS_EVERY) - 1);
  return index < 3 ? ENEMIES[bossKeyForWave(wave)].name : `${ENEMIES[bossKeyForWave(wave)].name} · Reborn`;
}
