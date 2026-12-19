import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { createRng } from '../src/rng.js';
import {
  evaluateCells, tumbleCells, playRound, applyBaseOrbs, applyFreeSpinMultiplier, generateCells, getContext,
} from '../src/engine.js';
import { createSessionStore, resolvePress, toOre } from '../src/session.js';

const ROWS = config.rows;
// Filler that never reaches 8 of a kind: 22 cells over 8 symbols (max 3 each).
const FILLER = ['H2', 'H3', 'H4', 'L1', 'L2', 'L3', 'L4', 'L5'];
function grid(special) {
  // special: list of cell strings placed first; the rest is filler.
  const cells = [...special];
  let k = 0;
  while (cells.length < 30) cells.push(FILLER[k++ % FILLER.length]);
  return cells;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const rep = (s, n) => Array(n).fill(s);

test('1. 8 H1 pays 10x, 11 pays 25x, 12 pays 50x', () => {
  near(evaluateCells(config, grid(rep('H1', 8))).win, 10);
  near(evaluateCells(config, grid(rep('H1', 11))).win, 25);
  near(evaluateCells(config, grid(rep('H1', 12))).win, 50);
});

test('2. two winning symbols in one step pay the sum', () => {
  const cells = [...rep('H1', 8), ...rep('L5', 8)];
  const others = ['H2', 'H3', 'H4', 'L1', 'L2', 'L3', 'L4'];
  for (let k = 0; cells.length < 30; k++) cells.push(others[k % others.length]);
  near(evaluateCells(config, cells).win, 10 + 0.25);
});

test('3. 7 of a symbol pays nothing', () => {
  const cells = [...rep('H1', 7)];
  const others = ['H2', 'H3', 'H4', 'L1', 'L2', 'L3', 'L4', 'L5'];
  for (let k = 0; cells.length < 30; k++) cells.push(others[k % others.length]);
  assert.equal(evaluateCells(config, cells).win, 0);
});

test('4. tumble removes winners, keeps column order, refills full', () => {
  // column 0 (top->bottom): H2, H1, H3, H1, H4 ; H1 is the winner (8 of them)
  const cells = grid([]);
  const col0 = ['H2', 'H1', 'H3', 'H1', 'H4'];
  for (let r = 0; r < ROWS; r++) cells[r] = col0[r];
  // 6 more H1 in other columns
  [5, 6, 10, 11, 15, 16].forEach((i) => (cells[i] = 'H1'));
  assert.equal(evaluateCells(config, cells).wins[0].sym, 'H1');
  const after = tumbleCells(config, cells, createRng(1));
  assert.equal(after.length, 30);
  assert.ok(after.every((s) => typeof s === 'string' && s.length >= 2));
  // survivors of column 0 fall to the bottom in the same order
  assert.deepEqual(after.slice(2, 5), ['H2', 'H3', 'H4']);
  // untouched column 5 unchanged
  for (let r = 0; r < ROWS; r++) assert.equal(after[25 + r], cells[25 + r]);
});

test('5. base: 2x win with 5x + 10x orbs pays 30x; orbs without a win pay 0', () => {
  near(applyBaseOrbs(2, 15), 30);
  assert.equal(applyBaseOrbs(0, 15), 0);
  // full round: 8 H4 (1.5x) with orbs 5 + 10 => 22.5x
  const cells = grid([...rep('H4', 8), 'MO:5', 'MO:10']);
  // make sure filler does not create more H4 wins
  const r = playRound({ config, mode: 'normal', rng: createRng(7), forceGrid: cells });
  assert.ok(r.orbApplied);
  near(r.baseWin, r.seqWin * r.orbSum);
});

test('6. scatter pay is not multiplied by orbs', () => {
  const cells = grid([]);
  // scatters at the top of columns 0-3 (one per column), orbs elsewhere, no symbol win
  [0, 5, 10, 15].forEach((i) => (cells[i] = 'SC'));
  cells[20] = 'MO:10';
  const r = playRound({ config, mode: 'normal', rng: createRng(3), forceGrid: cells });
  if (r.seqWin === 0) near(r.totalX - (r.freeSpins ? r.freeSpins.total : 0), 3);
  assert.equal(r.scatterPay, 3);
  near(r.baseWin + r.scatterPay + (r.freeSpins ? r.freeSpins.total : 0), r.totalX);
});

test('7. 4/5/6 scatters pay 3/5/100x and award 15 free spins', () => {
  for (const [n, pay] of [[4, 3], [5, 5], [6, 100]]) {
    const cells = grid([]);
    for (let c = 0; c < n; c++) cells[c * ROWS] = 'SC';
    const r = playRound({ config, mode: 'normal', rng: createRng(n), forceGrid: cells });
    assert.equal(r.scatterPay, pay);
    assert.ok(r.triggered);
    assert.ok(r.freeSpins.played >= config.freeSpinsAwarded);
    assert.equal(r.freeSpins.spins[0].spinsLeft + 1 - r.freeSpins.spins[0].retrigger, config.freeSpinsAwarded);
  }
});

test('8. free spins: total 10x, 5x win with 2x+3x orbs -> total 15x, pays 75x', () => {
  const r = applyFreeSpinMultiplier(5, 5, 10);
  assert.equal(r.totalMult, 15);
  near(r.pay, 75);
});

test('9. free spins: total 15x, 4x win with no orb pays 4x, total stays', () => {
  const r = applyFreeSpinMultiplier(4, 0, 15);
  assert.equal(r.totalMult, 15);
  near(r.pay, 4);
});

test('10. free spins: orb on a losing spin leaves total unchanged', () => {
  const r = applyFreeSpinMultiplier(0, 50, 15);
  assert.equal(r.totalMult, 15);
  assert.equal(r.pay, 0);
});

test('11. 3 scatters in free spins add 5 spins', () => {
  // play bonuses until a retrigger happens and check bookkeeping
  const rng = createRng(11);
  let found = false;
  for (let k = 0; k < 400 && !found; k++) {
    const r = playRound({ config, mode: 'buy', rng });
    for (const s of r.freeSpins.spins) {
      const sc = s.tumbles.length ? s.tumbles.at(-1).after : s.initial;
      const count = sc.sym.filter((x) => x === 9).length;
      if (count >= 3) { assert.equal(s.retrigger, 5); found = true; }
      else assert.equal(s.retrigger, 0);
    }
  }
  assert.ok(found, 'no retrigger seen');
});

test('12. a round reaching 15,000x stops and pays exactly 15,000x', () => {
  const cells = grid([...rep('H1', 12), 'MO:1000', 'MO:500']);
  const r = playRound({ config, mode: 'normal', rng: createRng(5), forceGrid: cells });
  assert.equal(r.totalX, 15000);
  assert.ok(r.capped);
  // capped inside free spins too
  const cells2 = grid([...rep('H1', 12), 'MO:500']);
  [14, 19, 24, 29].forEach((i) => (cells2[i] = 'SC'));
  const r2 = playRound({ config, mode: 'normal', rng: createRng(6), forceGrid: cells2 });
  assert.equal(r2.totalX, 15000);
  assert.equal(r2.freeSpins, null, 'free spins forfeited when the base spin already hit max');
});

test('13. Ante costs 1.25x; Buy is disabled while Ante is on', () => {
  assert.deepEqual(resolvePress(config, { bet: 10, ante: true }, 'spin'), { mode: 'ante', costOre: toOre(12.5) });
  assert.ok(resolvePress(config, { bet: 10, ante: true }, 'buy').error);
  assert.deepEqual(resolvePress(config, { bet: 10 }, 'buy'), { mode: 'buy', costOre: toOre(1000) });
  assert.ok(resolvePress(config, { bet: 10, superSpin: true }, 'buy').error);
});

test('14. Buy guarantees 4+ scatters on the trigger spin', () => {
  const rng = createRng(14);
  for (let k = 0; k < 2000; k++) {
    const cells = generateCells(config, 'buy', rng);
    assert.ok(cells.filter((c) => c === 'SC').length >= 4);
  }
  for (let k = 0; k < 200; k++) assert.ok(playRound({ config, mode: 'buy', rng, record: false }).triggered);
});

test('15. Super Spin: every grid has 1+ orb and 0 scatters; cost is 20x', () => {
  const rng = createRng(15);
  for (let k = 0; k < 5000; k++) {
    const cells = generateCells(config, 'super', rng);
    assert.ok(cells.some((c) => c.startsWith('MO')));
    assert.ok(!cells.includes('SC'));
  }
  for (let k = 0; k < 500; k++) {
    const r = playRound({ config, mode: 'super', rng });
    assert.equal(r.scatters, 0);
    assert.ok(!r.triggered);
  }
  assert.equal(resolvePress(config, { bet: 10, superSpin: true, ante: true }, 'spin').costOre, toOre(200));
});

test('16. same seed gives identical rounds', () => {
  for (const mode of ['normal', 'ante', 'buy', 'super']) {
    const a = playRound({ config, mode, rng: createRng(42) });
    const b = playRound({ config, mode, rng: createRng(42) });
    assert.deepEqual(JSON.stringify(a), JSON.stringify(b));
  }
});

test('one scatter per column, always', () => {
  const rng = createRng(99);
  for (const mode of ['normal', 'ante', 'buy']) {
    for (let k = 0; k < 3000; k++) {
      const cells = generateCells(config, mode, rng);
      for (let c = 0; c < 6; c++) assert.ok(cells.slice(c * 5, c * 5 + 5).filter((s) => s === 'SC').length <= 1);
    }
  }
  getContext(config);
});

test('18. reloading mid-session keeps balance and timer', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  let t = 1_000_000;
  const store = createSessionStore(storage, config, () => t);
  const s = store.start('Runar', 123);
  store.commitRound(s, toOre(10), toOre(55), 5.5);
  t += 4 * 60000;
  // "reload": new store object, same storage
  const store2 = createSessionStore(storage, config, () => t);
  const again = store2.start('Someone else', 999); // must not reset
  assert.equal(again.balanceOre, toOre(10000 - 10 + 55));
  assert.equal(again.name, 'Runar');
  assert.equal(store2.remainingMs(again), 6 * 60000);
  store2.reset();
  assert.equal(store2.load(), null);
});
