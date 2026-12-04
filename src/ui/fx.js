/**
 * Table sounds and haptics. Everything is synthesised with WebAudio (no files to download, works
 * offline). The context is created on the first call, which is always inside a tap. Vibration is
 * used where the browser has it (Android); iOS Safari does not expose it.
 */
import { settings } from '../store.js';

let ctx = null;
const on = () => settings().sound !== false;
function audio() {
  try {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

function noise(at, dur, { freq = 3000, q = 1, gain = 0.25, type = 'bandpass', to = null } = {}) {
  const a = audio(); if (!a) return;
  const n = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, n, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, a.currentTime + at); f.Q.value = q;
  if (to) f.frequency.exponentialRampToValueAtTime(to, a.currentTime + at + dur);
  const g = a.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination); src.start(a.currentTime + at);
}
function tone(at, dur, freq, { gain = 0.12, type = 'sine', to = null } = {}) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, a.currentTime + at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, a.currentTime + at + dur);
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, a.currentTime + at);
  g.gain.exponentialRampToValueAtTime(gain, a.currentTime + at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + dur);
  o.connect(g).connect(a.destination); o.start(a.currentTime + at); o.stop(a.currentTime + at + dur + 0.02);
}
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* not allowed */ } };

const SOUNDS = {
  chip: () => { noise(0, 0.035, { freq: 4200, q: 3, gain: 0.3 }); noise(0.055, 0.03, { freq: 5200, q: 3, gain: 0.22 }); tone(0, 0.03, 2400, { gain: 0.03, type: 'triangle' }); },
  chips: () => { for (let i = 0; i < 5; i++) noise(i * 0.045, 0.03, { freq: 3800 + 400 * i, q: 3, gain: 0.24 }); },
  check: () => { tone(0, 0.05, 150, { gain: 0.22, to: 90 }); tone(0.11, 0.05, 150, { gain: 0.18, to: 90 }); },
  fold: () => noise(0, 0.16, { freq: 1800, q: 0.7, gain: 0.14, to: 500 }),
  card: () => noise(0, 0.07, { freq: 2600, q: 0.8, gain: 0.14, to: 5000 }),
  good: () => { tone(0, 0.12, 660, { gain: 0.1 }); tone(0.09, 0.2, 990, { gain: 0.1 }); },
  ok: () => tone(0, 0.12, 620, { gain: 0.07 }),
  bad: () => { tone(0, 0.16, 220, { gain: 0.12, type: 'triangle', to: 160 }); },
  win: () => { [523, 659, 784].forEach((f, i) => tone(i * 0.08, 0.18, f, { gain: 0.09 })); },
};
const HAPTIC = { chip: 8, chips: [8, 30, 8], check: 6, fold: 4, good: [10, 40, 14], bad: [30, 40, 30], win: [10, 30, 10, 30, 20] };

export function fx(name) {
  if (!on()) return;
  SOUNDS[name]?.();
  if (HAPTIC[name]) buzz(HAPTIC[name]);
}
/** The sound for an action button's label ("Fold", "Call 4bb", "Bet 33%", "All-in"). */
export function fxAction(label = '') {
  const l = label.trim().toLowerCase();
  fx(l.startsWith('fold') ? 'fold' : l.startsWith('check') ? 'check' : l.startsWith('all') ? 'chips' : 'chip');
}
/** The sound for a graded decision. */
export const fxVerdict = (v) => fx(v === 'best' || v === true ? 'good' : v === 'good' || v === 'ok' ? 'ok' : v === 'mistake' || v === 'blunder' || v === false ? 'bad' : 'ok');
