import type { RNG } from './rng';

export type Rarity = 'common' | 'uncommon' | 'rare';

export interface BoonDef {
  id: string;
  name: string;
  icon: string;
  rarity: Rarity;
  maxStacks: number;
  /** Short, punchy rules text. */
  describe(stacksAfter: number): string;
}

export const BOONS: BoonDef[] = [
  {
    id: 'twin_shot', name: 'Twin Shot', icon: 'arrows', rarity: 'rare', maxStacks: 3,
    describe: (s) => `Your volley fires ${1 + s} royal bolts instead of 1.`,
  },
  {
    id: 'keen_edge', name: 'Keen Edge', icon: 'sword', rarity: 'common', maxStacks: 4,
    describe: (s) => `+${Math.round((Math.pow(1.25, s) - 1) * 100)}% rider bolt damage.`,
  },
  {
    id: 'rapid_reload', name: 'Rapid Reload', icon: 'bolt', rarity: 'common', maxStacks: 4,
    describe: (s) => `Fire ${Math.round((1 / Math.pow(0.82, s) - 1) * 100)}% faster from the saddle.`,
  },
  {
    id: 'seeker_bolts', name: 'Seeker Bolts', icon: 'target', rarity: 'rare', maxStacks: 3,
    describe: (s) => `Bolts ricochet to ${2 * s} extra ${2 * s === 2 ? 'target' : 'targets'} for 70% damage.`,
  },
  {
    id: 'blast_powder', name: 'Blast Powder', icon: 'burst', rarity: 'rare', maxStacks: 2,
    describe: (s) => `Bolts burst for ${45 * s}% splash damage in a small radius.`,
  },
  {
    id: 'royal_steed', name: 'Royal Steed', icon: 'horse', rarity: 'common', maxStacks: 3,
    describe: (s) => `+${s * 12}% riding speed and +${s * 15}% bonus bolt damage while moving.`,
  },
  {
    id: 'iron_crown', name: 'Iron Crown', icon: 'crown', rarity: 'common', maxStacks: 4,
    describe: (s) => `+${4 * s} max Crown HP. Restore 4 now.`,
  },
  {
    id: 'golden_touch', name: 'Golden Touch', icon: 'coin', rarity: 'common', maxStacks: 4,
    describe: (s) => `+${Math.round((Math.pow(1.25, s) - 1) * 100)}% coins from every kill. Crownfire kills pay +${50 * s}% extra.`,
  },
  {
    id: 'war_drums', name: 'War Drums', icon: 'drum', rarity: 'uncommon', maxStacks: 2,
    describe: (s) => `Crownfire charges ${Math.round((Math.pow(1.25, s) - 1) * 100)}% faster and burns bosses for +${5 * s}% more max HP.`,
  },
  {
    id: 'master_engineer', name: 'Master Engineer', icon: 'hammer', rarity: 'uncommon', maxStacks: 4,
    describe: (s) => `+${Math.round((Math.pow(1.2, s) - 1) * 100)}% damage from all towers.`,
  },
  {
    id: 'rapid_volley', name: 'Rapid Volley', icon: 'volley', rarity: 'uncommon', maxStacks: 3,
    describe: (s) => `Defences attack ${Math.round((Math.pow(1.18, s) - 1) * 100)}% faster.`,
  },
  {
    id: 'winter_curse', name: 'Winter Curse', icon: 'snow', rarity: 'rare', maxStacks: 2,
    describe: (s) => `Every monster moves ${Math.round((1 - Math.pow(0.85, s)) * 100)}% slower.`,
  },
  {
    id: 'giant_slayer', name: 'Giant Slayer', icon: 'skull', rarity: 'uncommon', maxStacks: 2,
    describe: (s) => `+${Math.round((Math.pow(1.2, s) - 1) * 100)}% damage from all sources to elites and bosses.`,
  },
];

export const BOON_BY_ID: Record<string, BoonDef> = Object.fromEntries(BOONS.map((b) => [b.id, b]));

const RARITY_WEIGHT: Record<Rarity, number> = { common: 5, uncommon: 3, rare: 2 };
export const RARITY_LABEL: Record<Rarity, string> = { common: 'COMMON', uncommon: 'UNCOMMON', rare: 'RARE' };

/**
 * Roll `count` distinct boons from those that still have stacks remaining.
 * Uses weighted rarity without replacement.
 */
export function rollBoonChoices(
  stacks: Record<string, number>,
  rng: RNG,
  count = 3,
): Array<{ def: BoonDef; stacksBefore: number; stacksAfter: number }> {
  const pool = BOONS.filter((b) => (stacks[b.id] ?? 0) < b.maxStacks);
  const chosen: Array<{ def: BoonDef; stacksBefore: number; stacksAfter: number }> = [];
  while (chosen.length < count && pool.length > 0) {
    let total = 0;
    for (const b of pool) total += RARITY_WEIGHT[b.rarity];
    let r = rng.next() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= RARITY_WEIGHT[pool[i].rarity];
      if (r <= 0) { idx = i; break; }
      idx = i;
    }
    const [def] = pool.splice(idx, 1);
    const before = stacks[def.id] ?? 0;
    chosen.push({ def, stacksBefore: before, stacksAfter: before + 1 });
  }
  return chosen;
}
