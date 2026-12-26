// Headless balance harness: node tools/simulate.ts [--policy balanced] [--seeds 20] [--verbose]
import { runBot, type BotPolicy, type BotResult } from '../src/game/bot';

const args = process.argv.slice(2);
function arg(name: string, fallback: string): string {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const policy = arg('policy', 'balanced') as BotPolicy;
const seeds = Number(arg('seeds', '12'));
const verbose = args.includes('--verbose');
const telemetry = args.includes('--telemetry');
const baseSeed = Number(arg('base', '1001'));

const results: BotResult[] = [];
for (let i = 0; i < seeds; i++) {
  const seed = baseSeed + i * 7919;
  let lastT = 0;
  const { result } = runBot(seed, {
    policy,
    onWaveCleared: telemetry
      ? (wave, state) => {
          const now = state.time;
          const since = now - lastT;
          lastT = now;
          console.log(
            `  wave ${String(wave).padStart(2)}: ${since.toFixed(1).padStart(5)}s leaked ${state.wave.leaked} hp ${state.crownHp}/${state.crownMaxHp} ` +
            `kills ${state.kills} coins ${Math.floor(state.coins)} towers ${state.towers.length} wrath ${state.wrath.meter.toFixed(0)}`,
          );
        }
      : undefined,
  });
  results.push(result);
  if (verbose) {
    console.log(
      `seed ${seed}: ${result.won ? 'WON ' : 'LOST'} wave ${String(result.waveReached).padStart(2)} ` +
      `hp ${String(result.crownHp).padStart(2)} kills ${String(result.kills).padStart(4)} ` +
      `score ${String(result.score).padStart(6)} time ${result.time.toFixed(0)}s ` +
      `coins ${result.coins} earned ${result.totalCoins} ` +
      `towers ${result.towers.map((t) => `${t.kind[0]}${t.level}`).join(' ')} ` +
      `boons ${Object.keys(result.boons).length}`,
    );
  }
}

const wins = results.filter((r) => r.won).length;
const avg = (fn: (r: BotResult) => number) => (results.reduce((s, r) => s + fn(r), 0) / results.length);
const hist: Record<number, number> = {};
for (const r of results) hist[r.waveReached] = (hist[r.waveReached] ?? 0) + 1;
console.log(`policy=${policy} runs=${seeds} wins=${wins}/${seeds}`);
console.log(`avg wave=${avg((r) => r.waveReached).toFixed(1)} kills=${avg((r) => r.kills).toFixed(0)} score=${avg((r) => r.score).toFixed(0)} time=${avg((r) => r.time).toFixed(0)}s hp=${avg((r) => r.crownHp).toFixed(1)}`);
console.log('wave histogram:', Object.entries(hist).sort((a, b) => Number(a[0]) - Number(b[0])).map(([w, n]) => `${w}:${n}`).join(' '));
if (results.length && results[0].towers.length) {
  console.log('sample final towers:', results[0].towers.map((t) => `${t.kind}-L${t.level}`).join(', '));
}
