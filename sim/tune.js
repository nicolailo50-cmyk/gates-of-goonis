// Tunes weight sets so each bet mode returns 96.5% of its price, then rewrites src/weights.js.
// Usage: node sim/tune.js [--fast]
//
// Method: fixed-seed bisection (common random numbers, so the RTP curve is smooth), one knob per mode:
//   freeSpins.MO      -> Buy Free Spins RTP           (bonus value)
//   base.SC / ante.SC -> free spins trigger rate      (1 in 450 / 1 in 225)
//   base.MO / ante.MO -> Normal / Ante RTP            (base part + trigger rate x bonus value)
//   superSpin orb tilt -> Super Spin RTP              (orb value weights *= (v/2)^tilt)
// Normal and Ante use the bonus value measured on the big Buy sample, which cuts the noise a lot.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { playRound } from '../src/engine.js';
import { createRng } from '../src/rng.js';
import { simulate, report } from './simulate.js';

const FAST = process.argv.includes('--fast');
const N = FAST
  ? { buy: 60_000, base: 1_000_000, trig: 1_000_000, super: 400_000, final: 0.2 }
  : { buy: 300_000, base: 4_000_000, trig: 3_000_000, super: 2_000_000, final: 1 };
const TUNE_SEED = 777;
const ORB_BASE = [3000, 2000, 1200, 1000, 800, 600, 500, 300, 250, 150, 100, 50, 25, 12, 6, 2];

const W = JSON.parse(JSON.stringify(config.weights));
const cfgWith = (w) => ({ ...config, weights: w });
const round4 = (x) => Math.round(x * 1e4) / 1e4;

function bisect(fn, lo, hi, target, iters, label) {
  let flo = fn(lo), fhi = fn(hi);
  const increasing = fhi > flo;
  if ((target - flo) * (target - fhi) > 0) throw new Error(`${label}: target ${target} not inside [${flo}, ${fhi}]`);
  let mid = lo;
  for (let i = 0; i < iters; i++) {
    mid = (lo + hi) / 2;
    const f = fn(mid);
    console.log(`  ${label} = ${mid.toFixed(4)} -> ${f.toFixed(5)}`);
    if ((f < target) === increasing) lo = mid; else hi = mid;
  }
  return round4((lo + hi) / 2);
}

/** Mean return (X) per round split into base part and free spins part, plus trigger rate. */
function measure(w, mode, n, seed = TUNE_SEED) {
  const cfg = cfgWith(w);
  const rng = createRng(seed);
  let basePart = 0, fsPart = 0, triggers = 0;
  for (let k = 0; k < n; k++) {
    const r = playRound({ config: cfg, mode, rng, record: false });
    const fs = r.freeSpins ? r.freeSpins.total : 0;
    basePart += r.totalX - fs;
    fsPart += fs;
    if (r.triggered) triggers++;
  }
  return { base: basePart / n, fs: fsPart / n, trig: triggers / n, fsPerBonus: triggers ? fsPart / triggers : 0 };
}

/** Trigger rate only: free spins are skipped by zeroing their length, which is much faster. */
function triggerRate(w, mode, n) {
  const cfg = { ...cfgWith(w), freeSpinsAwarded: 0 };
  const rng = createRng(TUNE_SEED + 1);
  let t = 0;
  for (let k = 0; k < n; k++) if (playRound({ config: cfg, mode, rng, record: false }).triggered) t++;
  return t / n;
}

function baseOnly(w, mode, n) {
  const cfg = { ...cfgWith(w), freeSpinsAwarded: 0 };
  const rng = createRng(TUNE_SEED + 2);
  let sum = 0, t = 0;
  for (let k = 0; k < n; k++) {
    const r = playRound({ config: cfg, mode, rng, record: false });
    sum += r.totalX;
    if (r.triggered) t++;
  }
  return { base: sum / n, trig: t / n };
}

const target = config.rtpTarget;
console.log(FAST ? 'FAST mode (smaller samples)\n' : '');

// 1. Bonus value via Buy Free Spins
console.log('1) freeSpins.MO for Buy RTP');
W.freeSpins.MO = bisect((mo) => {
  W.freeSpins.MO = mo;
  const m = measure(W, 'buy', N.buy);
  return (m.base + m.fs) / config.modes.buy.cost;
}, 20, 150, target, 12, 'freeSpins.MO');
const buyM = measure(W, 'buy', N.buy * 2, TUNE_SEED + 9);
const bonusValue = buyM.fsPerBonus;
console.log(`   bonus value (free spins part) = ${bonusValue.toFixed(2)}x bet\n`);

// 2. Normal and Ante: trigger rate, then base RTP
for (const [mode, setName, rate] of [['normal', 'base', config.triggerRateTarget], ['ante', 'ante', config.triggerRateTarget * 2]]) {
  const cost = config.modes[mode].cost;
  for (let pass = 0; pass < 2; pass++) {
    console.log(`2) ${setName}.SC for trigger 1 in ${(1 / rate).toFixed(0)} (pass ${pass + 1})`);
    W[setName].SC = bisect((sc) => { W[setName].SC = sc; return triggerRate(W, mode, N.trig); }, 5, 80, rate, 11, `${setName}.SC`);
    console.log(`3) ${setName}.MO for ${mode} RTP (pass ${pass + 1})`);
    W[setName].MO = bisect((mo) => {
      W[setName].MO = mo;
      const b = baseOnly(W, mode, N.base);
      return (b.base + b.trig * bonusValue) / cost;
    }, 0, 40, target, 12, `${setName}.MO`);
  }
}

// 3. Super Spin (and Super Spin 2 if enabled): orb value tilt
const superModes = ['super', ...(config.superSpin2Enabled ? ['super2'] : [])];
for (const mode of superModes) {
  const setName = config.modes[mode].weights;
  console.log(`4) ${setName} orb tilt for ${mode} RTP`);
  const setTilt = (t) => { W[setName].orbWeights = ORB_BASE.map((w, i) => round4(w * Math.pow(config.orbValues[i] / 2, t))); };
  const tilt = bisect((t) => {
    setTilt(t);
    const m = measure(W, mode, N.super);
    return m.base / config.modes[mode].cost;
  }, 0, 1.5, target, 13, `${mode}.tilt`);
  setTilt(tilt);
  W[setName].tilt = tilt;
}

// 4. Write weights.js
const file = fileURLToPath(new URL('../src/weights.js', import.meta.url));
const body = `// Weight sets [TUNABLE]. Written by sim/tune.js on ${new Date().toISOString().slice(0, 10)}. Do not hand-edit unless you re-run the simulator.
// Symbol weights are relative. Orb weights line up with config.orbValues.
export default ${JSON.stringify(W, null, 2)};
`;
writeFileSync(file, body);
console.log('\nWrote src/weights.js\n');

// 5. Verify on an independent seed
const finalCfg = cfgWith(W);
for (const mode of ['normal', 'ante', 'buy', ...superModes]) {
  const n = Math.round({ normal: 5e6, ante: 5e6, buy: 5e5, super: 5e6, super2: 2e6 }[mode] * N.final);
  console.log(report(simulate(finalCfg, mode, n, 20261219)) + '\n');
}
