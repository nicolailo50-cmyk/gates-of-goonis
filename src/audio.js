// Synthesized sound effects (Web Audio API), no audio files needed.
let ctx = null;
let master = null;
let muted = true;

function tone(freq, dur, { type = 'sine', vol = 0.2, to = null, when = 0, attack = 0.005 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(dur, { vol = 0.2, freq = 800, when = 0, q = 1 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

const NOTES = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];

export const sfx = {
  unlock() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.45;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { /* audio is optional */ }
  },
  get muted() { return muted; },
  setMuted(m) { muted = m; if (!m) this.unlock(); },
  click() { tone(1100, 0.05, { type: 'square', vol: 0.08 }); },
  thud() { tone(140, 0.12, { type: 'sine', vol: 0.25, to: 55 }); noise(0.06, { vol: 0.08, freq: 300 }); },
  win(step = 0) {
    const base = Math.min(step, 3);
    for (let i = 0; i < 3; i++) tone(NOTES[base + i], 0.22, { type: 'triangle', vol: 0.12, when: i * 0.07 });
  },
  pop() { tone(500, 0.09, { type: 'triangle', vol: 0.12, to: 1400 }); },
  zap() { tone(1900, 0.22, { type: 'sawtooth', vol: 0.07, to: 160 }); noise(0.18, { vol: 0.12, freq: 2500, q: 0.7 }); },
  orbHit() { tone(880, 0.12, { type: 'square', vol: 0.06, to: 1760 }); },
  scatter() { [0, 2, 4].forEach((n, i) => tone(NOTES[n] * 2, 0.5, { vol: 0.1, when: i * 0.09 })); },
  fanfare() {
    [0, 1, 2, 3, 2, 3, 5].forEach((n, i) => tone(NOTES[n], 0.28, { type: 'triangle', vol: 0.14, when: i * 0.12 }));
    noise(0.6, { vol: 0.05, freq: 5000, when: 0.7, q: 0.3 });
  },
  tick() { tone(1500, 0.025, { vol: 0.05 }); },
  bigWin() {
    for (let i = 0; i < 10; i++) tone(NOTES[i % 6], 0.3, { type: 'triangle', vol: 0.12, when: i * 0.09 });
  },
};
