// Browser UI: animates the step list the engine returns. No game math here.
import { config } from './config.js';
import { playRound, SYMBOLS, MO, SC } from './engine.js';
import { createRng, hash32 } from './rng.js';
import { createSessionStore, resolvePress, checkCode, toOre } from './session.js';
import { sfx } from './audio.js';
import { startSnow } from './snow.js';

const $ = (id) => document.getElementById(id);
const ROWS = config.rows;
const COLS = config.cols;
const T = config.timing;
const PREFS_KEY = 'gog1000.prefs';
const store = createSessionStore(localStorage, config);

// ------------------------------------------------------------------ formatting

const nf0 = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function kr(ore) {
  const v = Math.round(ore) / 100;
  return (Number.isInteger(v) ? nf0.format(v) : nf2.format(v)) + ' kr';
}
const fmtX = (x) => new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 2 }).format(x) + 'x';
const xToOre = (x, bet) => Math.round(x * bet * 100);
const mmss = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ------------------------------------------------------------------ state

const prefs = loadPrefs();
const ui = {
  bet: config.betLevels.includes(prefs.bet) ? prefs.bet : config.defaultBet,
  ante: false,
  superSpin: false,
  turbo: !!prefs.turbo,
  busy: false,
  skip: false,
};
let session = null;
let shownBalanceOre = 0;
let timeUp = false;

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
}
function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ bet: ui.bet, turbo: ui.turbo, muted: sfx.muted }));
}

// ------------------------------------------------------------------ timing (turbo + skip aware)

const waiters = new Set();
const anims = new Set();
const dur = (ms) => (ui.skip ? 0 : ms * (ui.turbo ? 0.5 : 1));

function sleep(ms) {
  const d = dur(ms);
  if (d <= 0) return Promise.resolve();
  return new Promise((res) => {
    const w = { res, t: setTimeout(() => { waiters.delete(w); res(); }, d) };
    waiters.add(w);
  });
}

function animate(el, frames, ms, opts = {}) {
  const a = el.animate(frames, {
    duration: dur(ms),
    delay: opts.delay ? dur(opts.delay) : 0,
    easing: opts.easing || 'ease-out',
    fill: opts.fill || 'backwards',
    iterations: opts.iterations || 1,
  });
  anims.add(a);
  if (ui.skip) a.finish();
  return a.finished.catch(() => {}).finally(() => anims.delete(a));
}

function skipNow() {
  if (!ui.busy || ui.skip) return;
  ui.skip = true;
  for (const w of waiters) { clearTimeout(w.t); w.res(); }
  waiters.clear();
  for (const a of anims) { try { a.finish(); } catch { /* already done */ } }
}

// ------------------------------------------------------------------ board

const board = $('board');
let cells = new Array(ROWS * COLS).fill(null);

function placeCell(el, i) {
  el.style.left = `${(Math.floor(i / ROWS) * 100) / COLS}%`;
  el.style.top = `${((i % ROWS) * 100) / ROWS}%`;
  el.dataset.i = i;
}

function makeCell(sym, orb, i) {
  const el = document.createElement('div');
  const name = SYMBOLS[sym];
  el.className = `cell s-${name}${name[0] === 'H' ? ' high' : ''}`;
  const img = document.createElement('img');
  img.src = config.art[name];
  img.alt = config.names[name];
  img.draggable = false;
  el.appendChild(img);
  if (sym === MO) {
    const v = document.createElement('span');
    v.className = 'orbv';
    v.textContent = `${orb}x`;
    el.appendChild(v);
    el.dataset.orb = orb;
  }
  placeCell(el, i);
  board.appendChild(el);
  return el;
}

async function spinIn(snap) {
  const old = cells.filter(Boolean);
  old.forEach((el) => {
    const c = Math.floor(Number(el.dataset.i) / ROWS);
    animate(el, [{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(160%)', opacity: 0 }], 200, { delay: c * 25, fill: 'forwards', easing: 'ease-in' })
      .then(() => el.remove());
  });
  await sleep(90);
  cells = new Array(ROWS * COLS).fill(null);
  const done = [];
  for (let i = 0; i < ROWS * COLS; i++) {
    const el = makeCell(snap.sym[i], snap.orb[i], i);
    cells[i] = el;
    const c = Math.floor(i / ROWS);
    done.push(animate(el, [
      { transform: 'translateY(-620%)' },
      { transform: 'translateY(5%)', offset: 0.8 },
      { transform: 'translateY(-2%)', offset: 0.9 },
      { transform: 'translateY(0)' },
    ], T.dropCol, { delay: c * T.dropStagger, easing: 'cubic-bezier(.5,0,.75,1)' }));
  }
  // land sounds + orb/scatter landing effects per column
  (async () => {
    for (let c = 0; c < COLS; c++) {
      await sleep(c === 0 ? T.dropCol * 0.8 : T.dropStagger);
      if (ui.skip) break;
      sfx.thud();
    }
  })();
  await Promise.all(done);
  landEffects(cells.filter(Boolean));
}

function landEffects(els) {
  let orb = false;
  for (const el of els) {
    if (el.classList.contains('s-MO')) {
      orb = true;
      animate(el, [{ transform: 'rotate(-200deg) scale(.3)', filter: 'brightness(3)' }, { transform: 'rotate(0) scale(1)', filter: 'brightness(1)' }], 420, { easing: 'cubic-bezier(.2,1.4,.4,1)' });
    }
    if (el.classList.contains('s-SC')) el.classList.add('sc-land');
  }
  if (orb) { sfx.zap(); zapGoonar(); }
}

function centerOf(indices) {
  let x = 0, y = 0;
  for (const i of indices) { x += Math.floor(i / ROWS) + 0.5; y += (i % ROWS) + 0.5; }
  return { x: (x / indices.length / COLS) * 100, y: (y / indices.length / ROWS) * 100 };
}

function floatText(text, pos, cls = '') {
  const el = document.createElement('div');
  el.className = `float ${cls}`;
  el.textContent = text;
  el.style.left = `${pos.x}%`;
  el.style.top = `${pos.y}%`;
  board.appendChild(el);
  animate(el, [{ transform: 'translate(-50%,-30%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-80%) scale(1.1)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%,-180%) scale(1)', opacity: 0 }], 1100, { fill: 'forwards' })
    .then(() => el.remove());
}

async function playTumble(t, step, bet, runningLabel) {
  const removed = new Set(t.removed);
  t.removed.forEach((i) => {
    cells[i].classList.add('win');
    animate(cells[i], [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], T.winPulse / 2, { iterations: 2, easing: 'ease-in-out' });
  });
  sfx.win(step);
  for (const w of t.wins) {
    const idx = t.removed.filter((i) => SYMBOLS[cellsSym(i)] === w.sym);
    floatText(`+${kr(xToOre(w.pay, bet))}`, centerOf(idx.length ? idx : t.removed));
  }
  setPanel(runningLabel, xToOre(t.runningWin, bet));
  await sleep(T.winPulse);

  // pop
  sfx.pop();
  await Promise.all(t.removed.map((i) => animate(cells[i], [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.35)', opacity: 0.9, offset: 0.3 }, { transform: 'scale(0)', opacity: 0 }], T.pop, { fill: 'forwards' })));
  t.removed.forEach((i) => { cells[i].remove(); cells[i] = null; });

  // gravity + refill
  const next = new Array(ROWS * COLS).fill(null);
  const done = [];
  const landed = [];
  for (let c = 0; c < COLS; c++) {
    const survivors = [];
    for (let r = 0; r < ROWS; r++) if (!removed.has(c * ROWS + r)) survivors.push(r);
    const k = ROWS - survivors.length;
    survivors.forEach((oldRow, j) => {
      const newRow = k + j;
      const el = cells[c * ROWS + oldRow];
      next[c * ROWS + newRow] = el;
      if (newRow !== oldRow) {
        placeCell(el, c * ROWS + newRow);
        done.push(animate(el, [{ transform: `translateY(${-(newRow - oldRow) * 100}%)` }, { transform: 'translateY(0)' }], T.fall, { easing: 'cubic-bezier(.5,0,.8,1.3)' }));
      }
    });
    for (let r = 0; r < k; r++) {
      const i = c * ROWS + r;
      const el = makeCell(t.after.sym[i], t.after.orb[i], i);
      next[i] = el;
      landed.push(el);
      done.push(animate(el, [{ transform: `translateY(${-(k * 100 + 40)}%)`, opacity: 0 }, { transform: `translateY(${-(k * 100)}%)`, opacity: 1, offset: 0.15 }, { transform: 'translateY(0)', opacity: 1 }], T.fall + 80, { delay: c * 30, easing: 'cubic-bezier(.5,0,.8,1.2)' }));
    }
  }
  cells = next;
  await Promise.all(done);
  landEffects(landed);
  await sleep(T.afterTumble);
}

function cellsSym(i) {
  const el = cells[i];
  if (!el) return -1;
  const cls = [...el.classList].find((c) => c.startsWith('s-'));
  return SYMBOLS.indexOf(cls.slice(2));
}

/** Orbs fly to a target; onEach(value) runs as each one arrives. */
async function flyOrbs(orbs, target, onEach) {
  const tr = target.getBoundingClientRect();
  const flights = orbs.map((o, k) => {
    const src = cells[o.i];
    if (!src) return Promise.resolve();
    const r = src.getBoundingClientRect();
    const fly = src.cloneNode(true);
    fly.className = 'cell fly s-MO';
    Object.assign(fly.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    document.body.appendChild(fly);
    const dx = tr.left + tr.width / 2 - (r.left + r.width / 2);
    const dy = tr.top + tr.height / 2 - (r.top + r.height / 2);
    src.classList.add('spent');
    return animate(fly, [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${dx * 0.3}px,${dy * 0.3 - 40}px) scale(1.25)`, offset: 0.35 }, { transform: `translate(${dx}px,${dy}px) scale(.4)`, opacity: 0.6 }], T.orbFly, { delay: k * 140, fill: 'forwards', easing: 'ease-in' })
      .then(() => { fly.remove(); sfx.orbHit(); onEach(o.v); pulse(target); });
  });
  await Promise.all(flights);
}

function pulse(el) {
  animate(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 260);
}

async function countUp(el, fromOre, toOre, ms, fmt = kr) {
  const d = dur(ms);
  if (d <= 0 || toOre === fromOre) { el.textContent = fmt(toOre); return; }
  const t0 = performance.now();
  await new Promise((res) => {
    const w = { res, t: null };
    waiters.add(w);
    const step = (now) => {
      if (!waiters.has(w)) { el.textContent = fmt(toOre); res(); return; }
      const p = Math.min(1, (now - t0) / d);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(fromOre + (toOre - fromOre) * e);
      if (p < 1) requestAnimationFrame(step);
      else { waiters.delete(w); res(); }
    };
    requestAnimationFrame(step);
  });
  el.textContent = fmt(toOre);
}

function zapGoonar() {
  const g = $('goonar');
  g.classList.remove('zap');
  void g.offsetWidth;
  g.classList.add('zap');
}

// ------------------------------------------------------------------ panel, balance, controls

function setPanel(label, ore = null, sub = '') {
  $('panelLabel').textContent = label;
  $('panelWin').textContent = ore == null ? '' : kr(ore);
  $('panelSub').textContent = sub;
}

function paintBalance() {
  $('balance').textContent = kr(shownBalanceOre);
}

function currentPress(action = 'spin') {
  return resolvePress(config, { bet: ui.bet, ante: ui.ante, superSpin: ui.superSpin }, action);
}

function paintControls() {
  const spin = currentPress('spin');
  const buy = currentPress('buy');
  $('betVal').textContent = kr(toOre(ui.bet));
  $('spinCost').textContent = kr(spin.costOre);
  $('spinBtn').classList.toggle('super', ui.superSpin);
  $('spinLabel').textContent = ui.superSpin ? 'GOONI SPIN' : 'SPIN';
  $('anteBtn').classList.toggle('on', ui.ante);
  $('superBtn').classList.toggle('on', ui.superSpin);
  $('turboBtn').classList.toggle('on', ui.turbo);
  $('soundBtn').textContent = sfx.muted ? '🔇' : '🔊';
  $('buyCost').textContent = kr(toOre(config.modes.buy.cost * ui.bet));
  $('superCost').textContent = `${kr(toOre(config.modes.super.cost * ui.bet))} · orb every spin`;
  const locked = ui.busy || !session || session.locked || timeUp;
  $('spinBtn').disabled = locked;
  $('buyBtn').disabled = locked || !!buy.error;
  $('anteBtn').disabled = locked;
  $('superBtn').disabled = locked;
  const i = config.betLevels.indexOf(ui.bet);
  $('betMinus').disabled = locked || i <= 0;
  $('betPlus').disabled = locked || i >= config.betLevels.length - 1;
  $('spinBtn').classList.toggle('short', !!session && spin.costOre > session.balanceOre);
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}

// ------------------------------------------------------------------ modals

function openModal(html, cls = '') {
  const m = $('modal');
  m.className = `modal show ${cls}`;
  m.innerHTML = `<div class="sheet">${html}</div>`;
  return m;
}
function closeModal() {
  const m = $('modal');
  m.className = 'modal';
  m.innerHTML = '';
}

/** Full-screen banner. Resolves on tap, or after autoMs. */
function banner(title, sub = '', { autoMs = 3500, cls = '' } = {}) {
  return new Promise((res) => {
    const m = openModal(`<div class="banner ${cls}"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`, 'banner-wrap');
    let done = false;
    const finish = () => { if (done) return; done = true; closeModal(); res(); };
    setTimeout(() => m.addEventListener('pointerdown', finish, { once: true }), 250);
    setTimeout(finish, ui.turbo ? autoMs * 0.6 : autoMs);
  });
}

async function bigWinScreen(x, bet, capped) {
  const tier = capped ? { label: 'MAX WIN' } : config.bigWins.find((b) => x >= b.x);
  if (!tier) return;
  sfx.bigWin();
  zapGoonar();
  const m = openModal(`<div class="banner bigwin"><h1>${tier.label}</h1><div class="amount" id="bwAmount">0 kr</div><p>${fmtX(x)} your bet</p></div>`, 'banner-wrap');
  const amountEl = $('bwAmount');
  const local = { stop: false };
  const tapped = new Promise((res) => setTimeout(() => m.addEventListener('pointerdown', () => { local.stop = true; res(); }, { once: true }), 200));
  const counting = (async () => {
    const t0 = performance.now();
    const total = xToOre(x, bet);
    const ms = capped ? 3500 : 2200;
    while (!local.stop) {
      const p = Math.min(1, (performance.now() - t0) / ms);
      amountEl.textContent = kr(total * (1 - Math.pow(1 - p, 2)));
      if (p >= 1) break;
      await new Promise((r) => requestAnimationFrame(r));
    }
    amountEl.textContent = kr(total);
  })();
  await Promise.race([tapped, counting.then(() => new Promise((r) => setTimeout(r, 1800)))]);
  local.stop = true;
  amountEl.textContent = kr(xToOre(x, bet));
  await new Promise((r) => setTimeout(r, 250));
  closeModal();
}

function confirmBuy(costOre) {
  return new Promise((res) => {
    openModal(`
      <h2>Buy free spins</h2>
      <p>Pay <b>${kr(costOre)}</b> for ${config.freeSpinsAwarded} free spins.<br>The spin lands 4 or more scatters.</p>
      <div class="btnrow"><button class="ghost" id="buyNo">Cancel</button><button class="gold" id="buyYes">BUY</button></div>`);
    $('buyNo').onclick = () => { closeModal(); res(false); };
    $('buyYes').onclick = () => { closeModal(); res(true); };
  });
}

function showInfo() {
  const bet = ui.bet;
  const rows = Object.keys(config.paytable).map((s) => {
    const p = config.paytable[s];
    return `<tr><td><img src="${config.art[s]}" alt=""><span>${esc(config.names[s])}</span></td>${p.map((x) => `<td>${kr(xToOre(x, bet))}</td>`).join('')}</tr>`;
  }).join('');
  const sc = config.scatterPay;
  openModal(`
    <button class="close" id="infoClose" aria-label="Close">✕</button>
    <h2>Paytable</h2>
    <p class="muted">At your bet of ${kr(toOre(bet))}. Pays are for symbols anywhere on the screen.</p>
    <table class="pay"><thead><tr><th></th><th>8-9</th><th>10-11</th><th>12+</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="infoline"><img src="${config.art.SC}" alt=""><div><b>Scatter</b>: 4 = ${kr(xToOre(sc[4], bet))}, 5 = ${kr(xToOre(sc[5], bet))}, 6 = ${kr(xToOre(sc[6], bet))}. 4 or more start ${config.freeSpinsAwarded} free spins. Max one per reel.</div></div>
    <div class="infoline"><img src="${config.art.MO}" alt=""><div><b>Multiplier orb</b>: 2x to 1000x. At the end of a spin with a win, all orbs on screen are added up and multiply the win.</div></div>
    <h2>Free spins</h2>
    <p>Every orb that lands on a winning free spin is added to the <b>total multiplier</b>, and that spin's win is multiplied by the total. A winning spin with no new orb pays 1x. 3 or more scatters give +${config.retriggerSpins} spins.</p>
    <h2>Bet modes</h2>
    <p><b>Ante Bet</b> (bet x${config.modes.ante.cost}): twice the chance of free spins. Buy is off while it is on.<br>
    <b>Buy Free Spins</b> (bet x${config.modes.buy.cost}): the next spin starts the bonus.<br>
    <b>Gooni Spin</b> (bet x${config.modes.super.cost}): at least one multiplier orb on every spin. No scatters, so no free spins. A win is not guaranteed.</p>
    <h2>The rules</h2>
    <p>Winning symbols vanish, the rest fall down and new ones drop in, until there are no more wins. Max win is ${nf0.format(config.maxWinX)}x the bet per round. Tap the board to skip an animation. ⚡ = turbo.</p>
    <p class="muted">Tuned to 96.5% RTP by simulation (our own math model). Play money only, nothing here is real money. Build ${config.version}.</p>
  `, 'info');
  $('infoClose').onclick = closeModal;
}

// ------------------------------------------------------------------ round playback

async function animateRound(r, bet) {
  ui.skip = false;
  setPanel(r.mode === 'buy' ? 'Buying free spins…' : 'Good luck!', null);
  await spinIn(r.initial);
  let step = 0;
  for (const t of r.tumbles) await playTumble(t, step++, bet, 'WIN');

  // multiplier orbs at the end of the tumble sequence
  if (r.orbApplied) {
    let sum = 0;
    setPanel('WIN', xToOre(r.seqWin, bet), 'x0');
    await flyOrbs(r.orbs, $('panelSub'), (v) => { sum += v; $('panelSub').textContent = `x${sum}`; });
    sfx.zap();
    zapGoonar();
    $('panelSub').textContent = `${kr(xToOre(r.seqWin, bet))} x ${r.orbSum}`;
    await countUp($('panelWin'), xToOre(r.seqWin, bet), xToOre(r.baseWin, bet), T.countUp);
  } else if (r.orbs && r.orbs.length) {
    r.orbs.forEach((o) => cells[o.i] && cells[o.i].classList.add('dud'));
  }

  if (r.scatterPay > 0) {
    r.scatterCells.forEach((i) => cells[i] && cells[i].classList.add('sc-glow'));
    sfx.scatter();
    floatText(`+${kr(xToOre(r.scatterPay, bet))}`, { x: 50, y: 50 }, 'scatter');
    await sleep(900);
  }
  const baseTotal = r.baseWin + r.scatterPay;
  if (baseTotal > 0) setPanel('WIN', xToOre(Math.min(baseTotal, config.maxWinX), bet));
  else setPanel(r.mode === 'super' ? 'No win this time' : 'Spin again!', null);

  if (r.triggered) await playFreeSpins(r.freeSpins, baseTotal, bet);
  await bigWinScreen(r.totalX, bet, r.capped);
  if (r.totalX > 0) setPanel(r.triggered ? 'TOTAL WIN' : 'WIN', xToOre(r.totalX, bet));
}

async function playFreeSpins(fs, alreadyX, bet) {
  sfx.fanfare();
  zapGoonar();
  await banner(`${config.freeSpinsAwarded} FREE SPINS`, 'Tap to start');
  document.body.classList.add('in-fs');
  let left = config.freeSpinsAwarded;
  $('fsLeft').textContent = left;
  $('fsMult').textContent = 'x0';
  $('fsWin').textContent = kr(0);
  let bonus = 0;
  for (const s of fs.spins) {
    ui.skip = false;
    left = s.spinsLeft - s.retrigger;
    $('fsLeft').textContent = left;
    setPanel('FREE SPIN', null);
    await spinIn(s.initial);
    let step = 0;
    for (const t of s.tumbles) await playTumble(t, step++, bet, 'SPIN WIN');
    if (s.applied) {
      let m = s.totalMultBefore;
      await flyOrbs(s.orbs, $('fsMult'), (v) => { m += v; $('fsMult').textContent = `x${m}`; });
      sfx.zap();
      zapGoonar();
      $('panelSub').textContent = `${kr(xToOre(s.seqWin, bet))} x ${s.totalMult}`;
      await countUp($('panelWin'), xToOre(s.seqWin, bet), xToOre(s.pay, bet), T.countUp);
    } else if (s.orbs && s.orbs.length) {
      s.orbs.forEach((o) => cells[o.i] && cells[o.i].classList.add('dud'));
    }
    if (s.pay > 0) {
      const from = bonus;
      bonus += s.pay;
      countUp($('fsWin'), xToOre(from, bet), xToOre(bonus, bet), 500);
    }
    if (s.retrigger) {
      s.scatterCells.forEach((i) => cells[i] && cells[i].classList.add('sc-glow'));
      sfx.fanfare();
      await banner(`+${s.retrigger} FREE SPINS`, '', { autoMs: 1600 });
      $('fsLeft').textContent = s.spinsLeft;
    }
    if (s.capped) break;
    await sleep(T.betweenFreeSpins + (s.pay > 0 ? 350 : 0));
  }
  document.body.classList.remove('in-fs');
  sfx.fanfare();
  await banner('FREE SPINS DONE', `Bonus win <b>${kr(xToOre(bonus, bet))}</b><br>Total multiplier x${fs.totalMult}`, { autoMs: 4000 });
  void alreadyX;
}

// ------------------------------------------------------------------ actions

async function onPress(action) {
  if (ui.busy || !session || session.locked || timeUp) return;
  const press = currentPress(action);
  if (press.error) { toast(press.error); return; }
  if (press.costOre > session.balanceOre) { toast('Not enough balance for this. Lower the bet.'); return; }
  if (action === 'buy' && !(await confirmBuy(press.costOre))) return;
  sfx.click();
  ui.busy = true;
  paintControls();
  const bet = ui.bet;
  const rng = createRng(hash32(session.seed, session.round));
  const r = playRound({ config, mode: press.mode, rng });
  const winOre = xToOre(r.totalX, bet);
  const before = session.balanceOre;
  store.commitRound(session, press.costOre, winOre, r.totalX); // booked before any animation
  shownBalanceOre = before - press.costOre;
  paintBalance();
  try {
    await animateRound(r, bet);
  } catch (e) {
    console.error(e);
  }
  shownBalanceOre = session.balanceOre;
  paintBalance();
  ui.busy = false;
  ui.skip = false;
  if (session.out) endSession('out');
  else if (timeUp) endSession('time');
  paintControls();
}

function endSession(reason) {
  if (!session) return;
  if (!session.locked) store.lock(session);
  timeUp = true;
  paintControls();
  const code = checkCode(config, session);
  const title = reason === 'out' || session.out ? 'OUT OF CREDITS' : "TIME'S UP!";
  openModal(`
    <div class="final">
      <h1>${title}</h1>
      <div class="who">${esc(session.name)}</div>
      <div class="big">${kr(session.balanceOre)}</div>
      <dl>
        <dt>Biggest win</dt><dd>${fmtX(session.biggestWinX)} (${kr(session.biggestWinOre)})</dd>
        <dt>Spins</dt><dd>${session.spins}</dd>
        <dt>Session</dt><dd>${session.id}</dd>
        <dt>Check code</dt><dd class="code">${code}</dd>
      </dl>
      <p class="muted">Show this screen to the host.</p>
    </div>`, 'final-wrap');
}

// ------------------------------------------------------------------ start / host / reset

function showStart() {
  openModal(`
    <div class="start">
      <img class="startGoonar" src="${config.art.character}" alt="">
      <h1 class="logo">GATES OF <b>GOONIS</b><span>1000</span></h1>
      <p>Everyone gets <b>${kr(toOre(config.startBalance))}</b> of play money and ${config.sessionMinutes} minutes. Highest balance wins.</p>
      <input id="nameIn" maxlength="20" placeholder="Your name" autocomplete="off" enterkeyhint="go">
      <button class="gold big" id="startBtn">START ${config.sessionMinutes} MINUTES</button>
      <p class="muted">Play money only. No real money.</p>
    </div>`, 'start-wrap');
  const go = () => {
    const name = $('nameIn').value.trim();
    if (!name) { $('nameIn').focus(); toast('Type your name first'); return; }
    sfx.setMuted(false);
    sfx.unlock();
    savePrefs();
    session = store.start(name);
    closeModal();
    enterGame();
  };
  $('startBtn').onclick = go;
  $('nameIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

function showHost() {
  openModal(`
    <div class="host">
      <h2>Host: check a result</h2>
      <p class="muted">Type what the player's final screen shows.</p>
      <input id="hName" placeholder="Name"><input id="hBal" placeholder="Final balance (kr)" inputmode="decimal">
      <input id="hId" placeholder="Session"><input id="hCode" placeholder="Check code">
      <button class="gold" id="hCheck">CHECK</button>
      <div id="hResult" class="hresult"></div>
      <p class="muted">To give this phone a fresh session, open the page with ?reset=${esc(config.partyCode)}</p>
    </div>`, 'host-wrap');
  $('hCheck').onclick = () => {
    const bal = Number(String($('hBal').value).replace(/\s/g, '').replace('kr', '').replace(',', '.'));
    const s = { name: $('hName').value, balanceOre: toOre(bal), id: $('hId').value.trim().toUpperCase() };
    const ok = checkCode(config, s) === $('hCode').value.trim().toUpperCase();
    $('hResult').textContent = ok ? '✓ Valid' : '✗ Does not match';
    $('hResult').className = `hresult ${ok ? 'ok' : 'bad'}`;
  };
}

function enterGame() {
  shownBalanceOre = session.balanceOre;
  paintBalance();
  setPanel(`Good luck, ${session.name}!`, null);
  if (!cells[0]) {
    const rng = createRng(hash32(session.seed, 'intro'));
    const r = playRound({ config, mode: 'normal', rng });
    spinIn(r.initial);
  }
  tick();
  paintControls();
  if (session.locked || session.out) endSession(session.out ? 'out' : 'time');
}

function tick() {
  if (!session) return;
  const ms = store.remainingMs(session);
  $('timer').textContent = mmss(ms);
  $('timer').classList.toggle('low', ms <= 60000);
  if (ms <= 0 && !timeUp) {
    timeUp = true;
    if (!ui.busy) endSession('time');
    else toast('Time is up! Finishing this round…');
    paintControls();
  }
}

function preload() {
  const srcs = [...new Set(Object.values(config.art).filter(Boolean))];
  return Promise.all(srcs.map((src) => new Promise((res) => {
    const img = new Image();
    img.onload = img.onerror = res;
    img.src = src;
  })));
}

// ------------------------------------------------------------------ wire up

function bind() {
  $('spinBtn').onclick = () => onPress('spin');
  $('buyBtn').onclick = () => {
    const b = currentPress('buy');
    if (b.error) { toast(b.error); return; }
    onPress('buy');
  };
  $('anteBtn').onclick = () => { ui.ante = !ui.ante; if (ui.ante) ui.superSpin = false; sfx.click(); paintControls(); };
  $('superBtn').onclick = () => { ui.superSpin = !ui.superSpin; if (ui.superSpin) ui.ante = false; sfx.click(); paintControls(); };
  $('betMinus').onclick = () => { const i = config.betLevels.indexOf(ui.bet); if (i > 0) ui.bet = config.betLevels[i - 1]; sfx.tick(); savePrefs(); paintControls(); };
  $('betPlus').onclick = () => { const i = config.betLevels.indexOf(ui.bet); if (i < config.betLevels.length - 1) ui.bet = config.betLevels[i + 1]; sfx.tick(); savePrefs(); paintControls(); };
  $('turboBtn').onclick = () => { ui.turbo = !ui.turbo; savePrefs(); paintControls(); toast(ui.turbo ? 'Turbo on' : 'Turbo off'); };
  $('soundBtn').onclick = () => { sfx.setMuted(!sfx.muted); savePrefs(); paintControls(); };
  $('infoBtn').onclick = () => { if (!ui.busy) showInfo(); };
  $('boardWrap').addEventListener('pointerdown', skipNow);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !$('modal').classList.contains('show')) { e.preventDefault(); if (ui.busy) skipNow(); else onPress('spin'); }
  });
}

async function main() {
  startSnow($('snow'));
  if (config.art.background) document.body.style.backgroundImage = `url(${config.art.background})`;
  $('goonarImg').src = config.art.character;
  bind();
  paintControls();
  const params = new URLSearchParams(location.search);
  if (params.get('reset') === config.partyCode) {
    store.reset();
    history.replaceState(null, '', location.pathname);
    toast('Session reset on this phone');
  }
  openModal('<div class="loading">Loading…</div>');
  await preload();
  closeModal();
  if (params.get('host') === config.partyCode) { showHost(); return; }
  session = store.load();
  if (prefs.muted === false && session) sfx.setMuted(false); // still needs a tap to actually play
  if (session) enterGame();
  else showStart();
  setInterval(tick, 250);
  document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
}

main();
