// Headless balance harness built on the deterministic bot in src/game/bot.ts.
//
//   npm run simulate -- --seeds 12 --verbose
//   npm run simulate -- --policy all_flame --seeds 8
//   npm run simulate -- --policy balanced --movement zero --seeds 12
//   npm run simulate -- --policy balanced --endless --seeds 4
//   npm run simulate -- --seeds 1 --telemetry
//
// Flags: --policy <balanced|archer_spam|all_ballista|all_storm|all_flame|no_upgrades|no_towers>
//        --movement <kite|zero|lazy>  --no-boons  --no-wrath  --endless
//        --seeds N  --base SEED  --verbose  --telemetry

import { runBot, type BotOptions, type BotPolicy, type BotResult, type MovementMode } from '../src/game/bot';

const args = process.argv.slice(2);
function arg(name: string, fallback: string): string {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const policy = arg('policy', 'balanced') as BotPolicy;
const seeds = Math.max(1, Number(arg('seeds', '12')));
const baseSeed = Number(arg('base', '1001'));
const movement = arg('movement', 'kite') as MovementMode;
const endless = args.includes('--endless');
const verbose = args.includes('--verbose');
const telemetry = args.includes('--telemetry');

const opts: BotOptions = {
  policy,
  movement,
  endless,
  noBoons: args.includes('--no-boons'),
  noWrath: args.includes('--no-wrath'),
};
const results: BotResult[] = [];

for (let i = 0; i < seeds; i++) {
  const seed = baseSeed + i * 7919;
  let lastT = 0;
  const { result } = runBot(seed, {
    ...opts,
    maxSeconds: endless ? 60 * 45 : 60 * 40,
    onWaveCleared: telemetry && (!endless || results.length === 0)
      ? (wave, state) => {
        if (wave > 24) return;
        const elapsed = state.time;
        const since = elapsed - lastT;
        lastT = elapsed;
        console.log(
          `  wave ${String(wave).padStart(2)}: ${since.toFixed(1).padStart(5)}s leaked ${state.wave.leaked} ` +
          `hp ${state.crownHp}/${state.crownMaxHp} kills ${state.kills} coins ${Math.floor(state.coins)} ` +
          `towers ${state.towers.length} wc ${state.warChest} wrath ${state.wrath.meter.toFixed(0)}`,
        );
      }
      : undefined,
  });
  results.push(result);
  if (verbose) {
    console.log(
      `seed ${seed}: ${result.won ? 'WON ' : 'LOST'} wave ${String(result.waveReached).padStart(2)} ` +
      `hp ${String(result.crownHp).padStart(2)} leaks ${result.leaks} dmg ${result.damageTaken} ` +
      `time ${(result.time / 60).toFixed(1)}m wraths ${result.wraths} wc ${result.warChest} ` +
      `coins ${result.coins} earned ${result.totalCoins} ` +
      `towers ${result.towers.map((t) => `${t.kind[0]}${t.level}`).join(' ')} ` +
      `boons ${Object.keys(result.boons).length}`,
    );
  }
}

const avg = (fn: (r: BotResult) => number) => results.reduce((s, r) => s + fn(r), 0) / results.length;
const campaignWins = results.filter((r) => r.campaignWon).length;
const wins = results.filter((r) => r.won).length;
const leakRuns = results.filter((r) => r.leaks > 0).length;
const hist: Record<number, number> = {};
for (const r of results) hist[r.waveReached] = (hist[r.waveReached] ?? 0) + 1;

console.log(
  `policy=${policy}${movement !== 'kite' ? ` movement=${movement}` : ''}${opts.noBoons ? ' no-boons' : ''}` +
  `${opts.noWrath ? ' no-wrath' : ''}${endless ? ' endless' : ''} runs=${seeds}`,
);
console.log(
  `campaign wins=${campaignWins}/${seeds}  overall wins=${wins}/${seeds}  ` +
  `avg hp=${avg((r) => r.crownHp).toFixed(1)}  avg wave=${avg((r) => r.waveReached).toFixed(1)}  ` +
  `avg time=${(avg((r) => r.time) / 60).toFixed(1)}m`,
);
console.log(
  `avg leaks=${avg((r) => r.leaks).toFixed(2)} (in ${leakRuns}/${seeds} runs)  avg dmg taken=${avg((r) => r.damageTaken).toFixed(1)}  ` +
  `wraths=${avg((r) => r.wraths).toFixed(1)}  war chests=${avg((r) => r.warChest).toFixed(1)}  kills=${avg((r) => r.kills).toFixed(0)}`,
);
console.log('wave histogram:', Object.entries(hist).sort((a, b) => Number(a[0]) - Number(b[0])).map(([w, n]) => `${w}:${n}`).join(' '));
if (results[0]?.towers.length) {
  console.log('sample final towers:', results[0].towers.map((t) => `${t.kind}-L${t.level}`).join(', '));
}
