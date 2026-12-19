// Party session: balance, timer, anti-restart, check code, bet-mode rules.
// No DOM code: storage is passed in (localStorage in the browser, a fake in tests).
import { hash32, randomSeed } from './rng.js';

export const toOre = (kr) => Math.round(kr * 100);

/** Which engine mode a press uses and what it costs, or an error string. */
export function resolvePress(cfg, state, action) {
  const bet = state.bet;
  if (action === 'buy') {
    if (state.ante) return { error: 'Turn off Ante Bet to buy free spins' };
    if (state.superSpin) return { error: 'Turn off Super Spin to buy free spins' };
    return { mode: 'buy', costOre: toOre(cfg.modes.buy.cost * bet) };
  }
  let mode = 'normal';
  if (state.superSpin) mode = cfg.superSpin2Enabled && state.super2 ? 'super2' : 'super';
  else if (state.ante) mode = 'ante';
  return { mode, costOre: toOre(cfg.modes[mode].cost * bet) };
}

export function checkCode(cfg, s) {
  const h = hash32(cfg.checkSalt, s.name.trim().toLowerCase(), s.balanceOre, s.id);
  return h.toString(36).toUpperCase().padStart(7, '0').slice(-6);
}

export function createSessionStore(storage, cfg, now = () => Date.now()) {
  const key = cfg.storageKey;
  const minCostOre = toOre(Math.min(...cfg.betLevels) * cfg.modes.normal.cost);

  function load() {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  function save(s) {
    storage.setItem(key, JSON.stringify(s));
    return s;
  }
  function start(name, seed = randomSeed()) {
    const existing = load();
    if (existing) return existing; // never hand out a fresh balance
    const id = (hash32(name, seed, now()) >>> 0).toString(36).toUpperCase().slice(-5);
    return save({
      id, name: name.trim().slice(0, 20) || 'Player', seed,
      balanceOre: toOre(cfg.startBalance), startTime: now(),
      round: 0, spins: 0, biggestWinX: 0, biggestWinOre: 0,
      locked: false, out: false,
    });
  }
  function remainingMs(s) {
    return Math.max(0, s.startTime + cfg.sessionMinutes * 60000 - now());
  }
  /** Book a round the moment it is resolved, before any animation. */
  function commitRound(s, costOre, winOre, winX) {
    s.balanceOre = s.balanceOre - costOre + winOre;
    s.round += 1;
    s.spins += 1;
    if (winX > s.biggestWinX) { s.biggestWinX = winX; s.biggestWinOre = winOre; }
    if (s.balanceOre < minCostOre) s.out = true;
    return save(s);
  }
  function lock(s) {
    s.locked = true;
    return save(s);
  }
  function reset() {
    storage.removeItem(key);
  }
  return { load, save, start, remainingMs, commitRound, lock, reset, minCostOre };
}
