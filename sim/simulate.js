// Monte Carlo simulator. Uses the exact engine the browser uses.
// Usage: node sim/simulate.js [mode|all] [rounds] [seed]
import { pathToFileURL } from 'node:url';
import { config } from '../src/config.js';
import { playRound } from '../src/engine.js';
import { createRng } from '../src/rng.js';

const BUCKETS = [
  ['0', (x) => x === 0],
  ['<1x', (x) => x > 0 && x < 1],
  ['1-5x', (x) => x >= 1 && x < 5],
  ['5-20x', (x) => x >= 5 && x < 20],
  ['20-100x', (x) => x >= 20 && x < 100],
  ['100-1000x', (x) => x >= 100 && x < 1000],
  ['1000-15000x', (x) => x >= 1000 && x < 15000],
  ['capped', (x) => x >= 15000],
];

export const DEFAULT_ROUNDS = { normal: 5_000_000, ante: 5_000_000, super: 5_000_000, super2: 2_000_000, buy: 500_000 };

export function simulate(cfg, mode, rounds, seed = 1) {
  const rng = createRng(seed);
  const cost = cfg.modes[mode].cost;
  let sum = 0, sumSq = 0, hits = 0, triggers = 0, capped = 0, fsSum = 0;
  const buckets = new Float64Array(BUCKETS.length);
  const bonusWins = [];
  for (let k = 0; k < rounds; k++) {
    const r = playRound({ config: cfg, mode, rng, record: false });
    const x = r.totalX;
    sum += x;
    sumSq += x * x;
    if (x > 0) hits++;
    if (r.capped) capped++;
    if (r.triggered) { triggers++; fsSum += r.freeSpins.total; bonusWins.push(r.totalX); }
    for (let b = 0; b < BUCKETS.length; b++) if (BUCKETS[b][1](x)) { buckets[b]++; break; }
  }
  const mean = sum / rounds;
  const sd = Math.sqrt(Math.max(0, sumSq / rounds - mean * mean));
  const se = sd / Math.sqrt(rounds);
  bonusWins.sort((a, b) => a - b);
  return {
    mode, rounds, cost,
    rtp: mean / cost,
    ci95: [(mean - 1.96 * se) / cost, (mean + 1.96 * se) / cost],
    sd,
    hitRate: hits / rounds,
    triggerEvery: triggers ? rounds / triggers : Infinity,
    avgBonus: triggers ? bonusWins.reduce((a, b) => a + b, 0) / triggers : 0,
    medianBonus: triggers ? bonusWins[Math.floor(triggers / 2)] : 0,
    avgFreeSpinsPart: triggers ? fsSum / triggers : 0,
    buckets: Object.fromEntries(BUCKETS.map(([name], i) => [name, buckets[i] / rounds])),
    maxWinHits: capped,
  };
}

export function report(s) {
  const pct = (v) => (v * 100).toFixed(2) + '%';
  const lines = [
    `== ${s.mode.toUpperCase()}  (${s.rounds.toLocaleString('en')} rounds, cost ${s.cost}x)`,
    `RTP ${pct(s.rtp)}   95% CI ${pct(s.ci95[0])} .. ${pct(s.ci95[1])}   sd ${s.sd.toFixed(1)}x`,
    `hit rate ${pct(s.hitRate)}   free spins 1 in ${isFinite(s.triggerEvery) ? s.triggerEvery.toFixed(0) : '-'}`,
    `bonus avg ${s.avgBonus.toFixed(1)}x  median ${s.medianBonus.toFixed(1)}x   max win hits ${s.maxWinHits}`,
    'buckets ' + Object.entries(s.buckets).map(([k, v]) => `${k}: ${pct(v)}`).join('  '),
  ];
  return lines.join('\n');
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const which = process.argv[2] || 'all';
  const n = process.argv[3] ? Number(process.argv[3]) : null;
  const seed = process.argv[4] ? Number(process.argv[4]) : 20261219;
  const modes = which === 'all' ? ['normal', 'ante', 'buy', 'super', ...(config.superSpin2Enabled ? ['super2'] : [])] : [which];
  let ok = true;
  for (const mode of modes) {
    const t = Date.now();
    const s = simulate(config, mode, n || DEFAULT_ROUNDS[mode], seed);
    console.log(report(s) + `\n(${((Date.now() - t) / 1000).toFixed(1)}s)\n`);
    if (Math.abs(s.rtp - config.rtpTarget) > config.rtpTolerance) ok = false;
  }
  console.log(ok ? 'All modes within 96.5% ± 0.3%.' : 'Some mode is outside 96.5% ± 0.3%: run node sim/tune.js');
  process.exitCode = ok ? 0 : 1;
}
