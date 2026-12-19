// Math engine: grid, win evaluation, tumbles, orbs, free spins, bet modes.
// Pure module with no DOM code: the browser and the Node simulator both import it.
// All amounts here are multiples of the total bet ("X"). The caller converts to credits.

export const SYMBOLS = ['H1', 'H2', 'H3', 'H4', 'L1', 'L2', 'L3', 'L4', 'L5', 'SC', 'MO'];
export const NPAY = 9;
export const SC = 9;
export const MO = 10;

// ---------------------------------------------------------------- compile

function compileWeightSet(set, orbValues) {
  const w = new Float64Array(11);
  for (let i = 0; i < NPAY; i++) w[i] = set.symbols[SYMBOLS[i]] || 0;
  w[SC] = set.SC || 0;
  w[MO] = set.MO || 0;
  const cum = new Float64Array(11);
  const cumNoSc = new Float64Array(11);
  let t = 0, t2 = 0;
  for (let i = 0; i < 11; i++) {
    t += w[i];
    cum[i] = t;
    t2 += i === SC ? 0 : w[i];
    cumNoSc[i] = t2;
  }
  const ow = set.orbWeights;
  if (ow.length !== orbValues.length) throw new Error('orbWeights length must match orbValues');
  const ocum = new Float64Array(ow.length);
  let ot = 0;
  for (let i = 0; i < ow.length; i++) { ot += ow[i]; ocum[i] = ot; }
  return { cum, total: t, cumNoSc, totalNoSc: t2, ocum, ototal: ot, orbValues, orbWeights: ow, minOrbCache: {} };
}

const ctxCache = new WeakMap();

/** Compiled lookup tables for a config. Cached per config object (recompile by passing a new object). */
export function getContext(cfg) {
  let ctx = ctxCache.get(cfg);
  if (ctx) return ctx;
  const n = cfg.cols * cfg.rows;
  const pay = new Float64Array(NPAY * (n + 1));
  for (let s = 0; s < NPAY; s++) {
    const p = cfg.paytable[SYMBOLS[s]];
    for (let k = 0; k <= n; k++) pay[s * (n + 1) + k] = payFor(p, k, cfg.minCount);
  }
  const cws = {};
  for (const name of Object.keys(cfg.weights)) cws[name] = compileWeightSet(cfg.weights[name], cfg.orbValues);
  ctx = {
    cfg, n, cols: cfg.cols, rows: cfg.rows, pay, cws,
    counts: new Int32Array(NPAY),
    grid: { sym: new Int8Array(n), orb: new Int32Array(n) },
  };
  ctxCache.set(cfg, ctx);
  return ctx;
}

function payFor(p, k, minCount) {
  if (k < minCount) return 0;
  if (k <= minCount + 1) return p[0]; // 8-9
  if (k <= minCount + 3) return p[1]; // 10-11
  return p[2]; // 12-30
}

// ---------------------------------------------------------------- drawing

function drawSym(cw, rng, allowSc) {
  const cum = allowSc ? cw.cum : cw.cumNoSc;
  const x = rng() * (allowSc ? cw.total : cw.totalNoSc);
  let i = 0;
  while (i < 10 && x >= cum[i]) i++;
  return i;
}

function drawOrb(cw, rng, minVal = 0) {
  let ocum = cw.ocum, total = cw.ototal;
  if (minVal > 0) {
    let c = cw.minOrbCache[minVal];
    if (!c) {
      const arr = new Float64Array(cw.ocum.length);
      let t = 0;
      for (let i = 0; i < arr.length; i++) { if (cw.orbValues[i] >= minVal) t += cw.orbWeights[i]; arr[i] = t; }
      c = cw.minOrbCache[minVal] = { arr, t };
    }
    ocum = c.arr; total = c.t;
  }
  const x = rng() * total;
  let i = 0;
  while (i < ocum.length - 1 && x >= ocum[i]) i++;
  return cw.orbValues[i];
}

function generate(ctx, cw, rng, allowSc, g) {
  const { cols, rows } = ctx;
  for (let c = 0; c < cols; c++) {
    let hasSc = false;
    for (let r = 0; r < rows; r++) {
      const i = c * rows + r;
      const s = drawSym(cw, rng, allowSc && !hasSc);
      if (s === SC) hasSc = true;
      g.sym[i] = s;
      g.orb[i] = s === MO ? drawOrb(cw, rng) : 0;
    }
  }
}

// ---------------------------------------------------------------- evaluation & tumble

/** Returns total pay (X) for the grid and a bitmask of winning symbols in ctx._mask. */
function evaluate(ctx, g) {
  const counts = ctx.counts;
  counts.fill(0);
  const n = ctx.n;
  for (let i = 0; i < n; i++) { const s = g.sym[i]; if (s < NPAY) counts[s]++; }
  let win = 0, mask = 0;
  for (let s = 0; s < NPAY; s++) {
    if (counts[s] >= ctx.cfg.minCount) { win += ctx.pay[s * (n + 1) + counts[s]]; mask |= 1 << s; }
  }
  ctx._mask = mask;
  return win;
}

/** Removes winning symbols, drops survivors (order kept), refills from the top. */
function tumble(ctx, g, mask, cw, rng, allowSc) {
  const { cols, rows } = ctx;
  for (let c = 0; c < cols; c++) {
    const base = c * rows;
    let w = rows - 1;
    let hasSc = false;
    for (let r = rows - 1; r >= 0; r--) {
      const s = g.sym[base + r];
      if (s < NPAY && (mask >> s) & 1) continue;
      g.sym[base + w] = s;
      g.orb[base + w] = g.orb[base + r];
      if (s === SC) hasSc = true;
      w--;
    }
    for (let r = w; r >= 0; r--) {
      const s = drawSym(cw, rng, allowSc && !hasSc);
      if (s === SC) hasSc = true;
      g.sym[base + r] = s;
      g.orb[base + r] = s === MO ? drawOrb(cw, rng) : 0;
    }
  }
}

const snap = (g) => ({ sym: Array.from(g.sym), orb: Array.from(g.orb) });

/** Evaluate + tumble until no win. Orbs and scatters stay on the grid. */
function runSequence(ctx, g, cw, rng, allowSc, rec) {
  let win = 0;
  const tumbles = rec ? [] : null;
  for (;;) {
    const w = evaluate(ctx, g);
    if (w <= 0) break;
    win += w;
    const mask = ctx._mask;
    let t = null;
    if (rec) {
      const wins = [];
      for (let s = 0; s < NPAY; s++) {
        if ((mask >> s) & 1) {
          const count = ctx.counts[s];
          wins.push({ sym: SYMBOLS[s], count, pay: ctx.pay[s * (ctx.n + 1) + count] });
        }
      }
      const removed = [];
      for (let i = 0; i < ctx.n; i++) { const s = g.sym[i]; if (s < NPAY && (mask >> s) & 1) removed.push(i); }
      t = { wins, removed, win: w, runningWin: win };
    }
    tumble(ctx, g, mask, cw, rng, allowSc);
    if (rec) { t.after = snap(g); tumbles.push(t); }
  }
  let orbSum = 0, scatters = 0;
  const orbs = rec ? [] : null;
  const scatterCells = rec ? [] : null;
  for (let i = 0; i < ctx.n; i++) {
    const s = g.sym[i];
    if (s === MO) { orbSum += g.orb[i]; if (rec) orbs.push({ i, v: g.orb[i] }); }
    else if (s === SC) { scatters++; if (rec) scatterCells.push(i); }
  }
  return { win, orbSum, scatters, tumbles, orbs, scatterCells };
}

// ---------------------------------------------------------------- multiplier rules (exported for tests)

/** Base game: orbs on the grid add up and multiply the sequence win, only if there was a win. */
export function applyBaseOrbs(seqWin, orbSum) {
  return seqWin > 0 && orbSum > 0 ? seqWin * orbSum : seqWin;
}

/** Free spins: a winning spin with orbs adds them to the total multiplier, then pays win x total. */
export function applyFreeSpinMultiplier(spinWin, orbSum, totalMult) {
  if (spinWin > 0 && orbSum > 0) {
    const t = totalMult + orbSum;
    return { pay: spinWin * t, totalMult: t, applied: true };
  }
  return { pay: spinWin, totalMult, applied: false };
}

// ---------------------------------------------------------------- features

function weightedPick(table, rng) {
  const keys = Object.keys(table);
  let total = 0;
  for (const k of keys) total += table[k];
  let x = rng() * total;
  for (const k of keys) { x -= table[k]; if (x < 0) return Number(k); }
  return Number(keys[keys.length - 1]);
}

function placeBuyScatters(ctx, g, rng) {
  const { cols, rows, cfg } = ctx;
  // clear any scatters first so the count is exact
  for (let i = 0; i < ctx.n; i++) if (g.sym[i] === SC) { g.sym[i] = NPAY - 1; g.orb[i] = 0; }
  const k = weightedPick(cfg.buyScatterWeights, rng);
  const colsArr = [];
  for (let c = 0; c < cols; c++) colsArr.push(c);
  for (let j = 0; j < k; j++) {
    const pick = j + Math.floor(rng() * (cols - j));
    [colsArr[j], colsArr[pick]] = [colsArr[pick], colsArr[j]];
    const i = colsArr[j] * rows + Math.floor(rng() * rows);
    g.sym[i] = SC;
    g.orb[i] = 0;
  }
}

function ensureOrb(ctx, g, cw, rng, minVal) {
  const cand = [];
  for (let i = 0; i < ctx.n; i++) {
    if (g.sym[i] === MO && g.orb[i] >= minVal) return;
    if (g.sym[i] !== SC) cand.push(i);
  }
  const i = cand[Math.floor(rng() * cand.length)];
  g.sym[i] = MO;
  g.orb[i] = drawOrb(cw, rng, minVal);
}

function playFreeSpins(ctx, rng, rec, alreadyX) {
  const cfg = ctx.cfg;
  const cw = ctx.cws[cfg.freeSpinsWeights];
  const g = ctx.grid;
  let left = cfg.freeSpinsAwarded;
  let total = 0, tm = 0, played = 0, retriggers = 0, capped = false;
  const spins = rec ? [] : null;
  while (left > 0) {
    left--;
    played++;
    generate(ctx, cw, rng, true, g);
    const initial = rec ? snap(g) : null;
    const seq = runSequence(ctx, g, cw, rng, true, rec);
    const before = tm;
    const r = applyFreeSpinMultiplier(seq.win, seq.orbSum, tm);
    tm = r.totalMult;
    let pay = r.pay;
    let added = 0;
    if (seq.scatters >= cfg.retriggerScatters) { added = cfg.retriggerSpins; left += added; retriggers++; }
    if (alreadyX + total + pay >= cfg.maxWinX) {
      pay = cfg.maxWinX - alreadyX - total;
      capped = true;
      left = 0;
    }
    total += pay;
    if (rec) {
      spins.push({
        initial, tumbles: seq.tumbles, seqWin: seq.win, orbs: seq.orbs, orbSum: seq.orbSum,
        scatterCells: seq.scatterCells, totalMultBefore: before, totalMult: tm, applied: r.applied,
        pay, retrigger: added, spinsLeft: left, runningTotal: total, capped,
      });
    }
  }
  return { total, totalMult: tm, played, retriggers, capped, spins };
}

// ---------------------------------------------------------------- round

/**
 * Resolve one round (one button press) instantly.
 * opts: { config, mode, rng, record = true, forceGrid }
 * Returns totals in multiples of total bet plus, when record is on, every step for the UI.
 */
export function playRound(opts) {
  const { config: cfg, mode = 'normal', rng, record = true, forceGrid = null } = opts;
  const ctx = getContext(cfg);
  const m = cfg.modes[mode];
  if (!m) throw new Error('unknown mode ' + mode);
  const cw = ctx.cws[m.weights];
  const g = ctx.grid;

  if (forceGrid) loadGrid(ctx, g, forceGrid);
  else {
    generate(ctx, cw, rng, m.scatters, g);
    if (mode === 'buy') placeBuyScatters(ctx, g, rng);
    if (m.guaranteeOrb) ensureOrb(ctx, g, cw, rng, m.guaranteeOrb);
  }
  const initial = record ? snap(g) : null;
  const seq = runSequence(ctx, g, cw, rng, m.scatters, record);
  const baseWin = applyBaseOrbs(seq.win, seq.orbSum);
  const scatterPay = m.scatters ? cfg.scatterPay[Math.min(seq.scatters, 6)] || 0 : 0;
  let totalX = baseWin + scatterPay;
  let capped = false;
  if (totalX >= cfg.maxWinX) { totalX = cfg.maxWinX; capped = true; }
  const triggered = !capped && m.scatters && seq.scatters >= cfg.triggerScatters;
  let fs = null;
  if (triggered) {
    fs = playFreeSpins(ctx, rng, record, totalX);
    totalX += fs.total;
    capped = fs.capped;
  }
  return {
    mode, costX: m.cost,
    initial, tumbles: seq.tumbles, seqWin: seq.win, orbs: seq.orbs, orbSum: seq.orbSum,
    orbApplied: seq.win > 0 && seq.orbSum > 0, baseWin,
    scatters: seq.scatters, scatterCells: seq.scatterCells, scatterPay,
    triggered, freeSpins: fs, totalX, capped,
  };
}

/** Helper for tests and debugging: cells is an array of n entries like 'H1', 'SC' or 'MO:10' (index = col*rows+row, row 0 at top). */
function loadGrid(ctx, g, cells) {
  if (cells.length !== ctx.n) throw new Error('forceGrid needs ' + ctx.n + ' cells');
  for (let i = 0; i < ctx.n; i++) {
    const [name, v] = String(cells[i]).split(':');
    const s = SYMBOLS.indexOf(name);
    if (s < 0) throw new Error('bad symbol ' + cells[i]);
    g.sym[i] = s;
    g.orb[i] = s === MO ? Number(v) : 0;
  }
}

/** Pay of a fixed grid, no tumbling (tests). Returns { win, wins:[{sym,count,pay}] }. */
export function evaluateCells(cfg, cells) {
  const ctx = getContext(cfg);
  const g = { sym: new Int8Array(ctx.n), orb: new Int32Array(ctx.n) };
  loadGrid(ctx, g, cells);
  const win = evaluate(ctx, g);
  const wins = [];
  for (let s = 0; s < NPAY; s++) if ((ctx._mask >> s) & 1) wins.push({ sym: SYMBOLS[s], count: ctx.counts[s], pay: ctx.pay[s * (ctx.n + 1) + ctx.counts[s]] });
  return { win, wins };
}

/** One tumble step on a fixed grid (tests). Returns the grid after, as cell strings. */
export function tumbleCells(cfg, cells, rng, weightsName = 'base') {
  const ctx = getContext(cfg);
  const g = { sym: new Int8Array(ctx.n), orb: new Int32Array(ctx.n) };
  loadGrid(ctx, g, cells);
  evaluate(ctx, g);
  tumble(ctx, g, ctx._mask, ctx.cws[weightsName], rng, true);
  return Array.from(g.sym, (s, i) => (s === MO ? 'MO:' + g.orb[i] : SYMBOLS[s]));
}

/** Generate an initial grid for a mode (tests), as cell strings. */
export function generateCells(cfg, mode, rng) {
  const ctx = getContext(cfg);
  const m = cfg.modes[mode];
  const cw = ctx.cws[m.weights];
  const g = { sym: new Int8Array(ctx.n), orb: new Int32Array(ctx.n) };
  generate(ctx, cw, rng, m.scatters, g);
  if (mode === 'buy') placeBuyScatters(ctx, g, rng);
  if (m.guaranteeOrb) ensureOrb(ctx, g, cw, rng, m.guaranteeOrb);
  return Array.from(g.sym, (s, i) => (s === MO ? 'MO:' + g.orb[i] : SYMBOLS[s]));
}

/** Price of one press in multiples of total bet. */
export function modeCostX(cfg, mode) {
  return cfg.modes[mode].cost;
}
