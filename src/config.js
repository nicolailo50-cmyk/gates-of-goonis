// Every number the game uses lives here (weights live in weights.js, written by sim/tune.js).
import weights from './weights.js';

export const config = {
  title: 'Gates of Goonis 1000',
  version: '1000.1',

  // ---- party session ----
  currency: 'kr',
  startBalance: 10000, // kr
  betLevels: [2, 4, 6, 8, 10, 15, 20, 30, 40, 50, 75, 100], // kr
  defaultBet: 10,
  sessionMinutes: 10,
  partyCode: 'GOONIS', // ?reset=GOONIS clears this phone's session, ?host=GOONIS opens the host page
  checkSalt: 'goonar-1000',
  storageKey: 'gog1000.session',

  // ---- grid & pays ----
  cols: 6,
  rows: 5,
  minCount: 8,
  // multiples of total bet for 8-9 / 10-11 / 12-30 of a kind
  paytable: {
    H1: [10, 25, 50],
    H2: [2.5, 10, 25],
    H3: [2, 5, 15],
    H4: [1.5, 2, 12],
    L1: [1, 1.5, 10],
    L2: [0.8, 1.2, 8],
    L3: [0.5, 1, 5],
    L4: [0.4, 0.9, 4],
    L5: [0.25, 0.75, 2],
  },
  scatterPay: { 4: 3, 5: 5, 6: 100 },
  triggerScatters: 4,
  freeSpinsAwarded: 15,
  retriggerScatters: 3,
  retriggerSpins: 5,
  maxWinX: 15000,

  orbValues: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 50, 100, 250, 500, 1000],

  // ---- bet modes ----
  modes: {
    normal: { cost: 1, weights: 'base', scatters: true },
    ante: { cost: 1.25, weights: 'ante', scatters: true },
    buy: { cost: 100, weights: 'buyTrigger', scatters: true },
    super: { cost: 20, weights: 'superSpin', scatters: false, guaranteeOrb: 2 },
    super2: { cost: 250, weights: 'superSpin2', scatters: false, guaranteeOrb: 25 },
  },
  superSpin2Enabled: false,
  buyScatterWeights: { 4: 85, 5: 12, 6: 3 },
  freeSpinsWeights: 'freeSpins',
  weights,

  // ---- tuning targets ----
  rtpTarget: 0.965,
  rtpTolerance: 0.003,
  triggerRateTarget: 1 / 450, // Normal mode; Ante = 2x

  // ---- presentation ----
  bigWins: [
    { x: 100, label: 'EPIC WIN' },
    { x: 50, label: 'MEGA WIN' },
    { x: 20, label: 'BIG WIN' },
  ],
  art: {
    H1: 'assets/minttu.png',
    H2: 'assets/fireball.png',
    H3: 'assets/smirnoff.png',
    H4: 'assets/isbjorn.png',
    L1: 'assets/redbull.png',
    L2: 'assets/pizza.png',
    L3: 'assets/hotdog.png',
    L4: 'assets/fries.png',
    L5: 'assets/burger.png',
    SC: 'assets/scatter.png',
    MO: 'assets/football.png',
    character: 'assets/goonar-zeus-web.png',
    background: null, // set to 'assets/bg.png' when you have one
  },
  names: {
    H1: 'Minttu', H2: 'Fireball', H3: 'Smirnoff Ice', H4: 'Isbjørn', L1: 'Red Bull',
    L2: 'Pizza', L3: 'Hot dog', L4: 'Fries', L5: 'Burger', SC: 'Scatter', MO: 'Multiplier',
  },
  // milliseconds at normal speed (turbo halves them)
  timing: {
    dropCol: 380,
    dropStagger: 70,
    winPulse: 520,
    pop: 260,
    fall: 300,
    afterTumble: 140,
    orbFly: 520,
    countUp: 900,
    banner: 1500,
    betweenFreeSpins: 380,
  },
};

export default config;
