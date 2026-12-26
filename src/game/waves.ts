import { bossKeyForWave, ENEMY_KEYS, isBossWave, type EnemyKey } from './defs';
import type { RNG } from './rng';

export interface SpawnOrder {
  /** seconds after the wave starts */
  t: number;
  kind: EnemyKey;
  elite: boolean;
  boss: boolean;
}

/**
 * Build the complete spawn script for a wave. Quantities scale with wave number
 * and every wave is a sequence of tight ghoul packs separated by short breaths,
 * so the road keeps refilling instead of trickling.
 */
export function buildWaveQueue(wave: number, rng: RNG): SpawnOrder[] {
  const bossWave = isBossWave(wave);
  const out: SpawnOrder[] = [];
  const duration = bossWave ? 23 : Math.min(28, 10.5 + wave * 0.85);
  const factor = bossWave ? 0.64 : 1;
  // Late waves swell into a proper flood (capped by MAX_ENEMIES in the sim).
  const late = 1 + Math.max(0, wave - 11) * 0.055;

  const add = (t: number, kind: EnemyKey, elite = false, boss = false) => {
    out.push({ t: Math.max(0.3, t), kind, elite, boss });
  };

  // --- Ghouls arrive in tight packs -------------------------------------
  const ghouls = Math.round(((23 + (wave - 1) * 7.6) * factor + (bossWave ? 8 : 0)) * late);
  const burst = Math.min(12, 5 + Math.floor(wave / 3));
  const packs = Math.max(1, Math.ceil(ghouls / burst));
  const ghoulStart = bossWave ? 2.2 : 0.9;
  const ghoulEnd = duration - 1.2;
  for (let p = 0; p < packs; p++) {
    const remaining = ghouls - p * burst;
    const n = Math.min(burst, remaining);
    const tt = ghoulStart + ((ghoulEnd - ghoulStart) * p) / Math.max(1, packs - 1) + rng.range(-0.12, 0.12);
    for (let j = 0; j < n; j++) {
      add(tt + j * 0.075 + rng.range(0, 0.035), 'ghoul');
    }
  }

  // --- Orc raiders ------------------------------------------------------
  if (wave >= 2) {
    const orcs = Math.max(1, Math.round((wave - 1) * 2.15 * (bossWave ? 0.5 : 1) * late));
    for (let i = 0; i < orcs; i++) {
      const t = 1.4 + ((duration - 2.7) * (i + rng.range(0.15, 0.85))) / orcs;
      add(t, 'orc');
    }
  }

  // --- Ogre brutes (regular waves) --------------------------------------
  if (wave >= 3) {
    let ogres = Math.floor((wave - 1) / 2) - (bossWave ? 2 : 0);
    ogres = Math.max(0, ogres + (bossWave ? 0 : Math.floor(Math.max(0, wave - 11) / 4)));
    for (let i = 0; i < ogres; i++) {
      const t = 4.5 + ((duration - 6) * (i + rng.range(0.1, 0.9))) / Math.max(1, ogres);
      add(t, 'ogre');
    }
  }

  // --- Hexers -----------------------------------------------------------
  if (wave >= 4) {
    const hexers = bossWave ? Math.max(1, Math.floor(wave / 4)) : Math.floor(wave / 3);
    for (let i = 0; i < hexers; i++) {
      const t = 3 + ((duration - 5) * (i + rng.range(0.2, 0.8))) / Math.max(1, hexers);
      add(t, 'hexer');
    }
  }

  // --- Elites: the "oh no" units ---------------------------------------
  if (wave >= 6) {
    const eliteOgres = bossWave ? (wave >= 12 ? 1 : 0) : Math.floor((wave - 2) / 4);
    for (let i = 0; i < Math.min(5, eliteOgres); i++) {
      add(6 + i * 3.2 + rng.range(0, 1.2), 'ogre', true);
    }
  }
  if (wave >= 7) {
    const eliteOrcs = bossWave ? Math.floor((wave - 3) / 6) : Math.floor((wave - 3) / 3);
    for (let i = 0; i < Math.min(7, eliteOrcs); i++) {
      add(2.8 + i * 2.3 + rng.range(0, 0.8), 'orc', true);
    }
  }

  // --- The boss ---------------------------------------------------------
  if (bossWave) {
    add(0.9, bossKeyForWave(wave), false, true);
  }

  out.sort((a, b) => a.t - b.t);
  return out;
}

/** Sanity helper used by tests: no spawn refers to an unknown enemy. */
export function validateQueue(queue: SpawnOrder[]): boolean {
  const valid = new Set<string>(ENEMY_KEYS);
  return queue.every((s) => valid.has(s.kind) && Number.isFinite(s.t) && s.t >= 0);
}
