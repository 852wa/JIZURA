// Verify pure-DSP multiband + Ellis DP beat tracking (J.trackBeatsFromPCM) across:
//   1. 128 BPM kick + backbeat snare + 8th-note hi-hats (no double-tempo octave error, tight phase)
//   2. 82 BPM slow ballad kick/snare (no double-tempo 164 BPM error)
//   3. 156 BPM fast rock/Vocaloid beat (no half-tempo 78 BPM error)
//   4. Live-band tempo drift + 2-second quiet intro + 2-bar vocal breakdown (DP tracks real transients & keeps continuous grid)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const ctx = { window: {}, console, Math, Float32Array, Float64Array, Int32Array, Uint32Array, Array, Object, Number, String };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['src/01_util.js', 'src/10_audio.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const J = ctx.J;

function addKick(buf, sr, t0, amp = 0.9) {
  const i0 = Math.round(t0 * sr), dur = Math.round(0.14 * sr);
  let ph = 0;
  for (let k = 0; k < dur && i0 + k < buf.length; k++) {
    const dt = k / sr, freq = 52 + 110 * Math.exp(-dt * 45);
    ph += 2 * Math.PI * freq / sr;
    buf[i0 + k] += amp * Math.sin(ph) * Math.exp(-dt * 22);
  }
}
function addSnare(buf, sr, t0, amp = 0.65) {
  const i0 = Math.round(t0 * sr), dur = Math.round(0.11 * sr);
  let seed = 12345;
  for (let k = 0; k < dur && i0 + k < buf.length; k++) {
    const dt = k / sr;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const nz = (seed / 0xffffffff) * 2 - 1;
    buf[i0 + k] += amp * (0.65 * nz + 0.35 * Math.sin(2 * Math.PI * 210 * dt)) * Math.exp(-dt * 28);
  }
}
function addHat(buf, sr, t0, amp = 0.25) {
  const i0 = Math.round(t0 * sr), dur = Math.round(0.035 * sr);
  let seed = 67890, prev = 0;
  for (let k = 0; k < dur && i0 + k < buf.length; k++) {
    const dt = k / sr;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const nz = (seed / 0xffffffff) * 2 - 1, hp = nz - prev; prev = nz;
    buf[i0 + k] += amp * hp * Math.exp(-dt * 90);
  }
}
function nearestDiff(arr, t) {
  let best = 1e9;
  for (const x of arr) { const d = Math.abs(x - t); if (d < best) best = d; }
  return best;
}

const sr = 44100;

// 1. 128 BPM full drum pattern (kick on 1,2,3,4; snare on 2,4; 8th-note hats; bass pad)
{
  const dur = 18, bpm = 128, p = 60 / bpm, off = 0.23;
  const mono = new Float32Array(dur * sr);
  const trueBeats = [];
  for (let k = 0, t = off; t < dur - 0.2; k++, t += p) {
    trueBeats.push(t);
    addKick(mono, sr, t, 0.85);
    if (k % 2 === 1) addSnare(mono, sr, t, 0.6);
    addHat(mono, sr, t, 0.22);
    if (t + p * 0.5 < dur - 0.1) addHat(mono, sr, t + p * 0.5, 0.24);
  }
  const r = J.trackBeatsFromPCM(mono, sr, dur);
  if (Math.abs(r.bpm - bpm) > 1.5) throw new Error(`128 BPM test: expected ~128 BPM, got ${r.bpm}`);
  const errs = trueBeats.slice(1, -1).map(t => nearestDiff(r.beats, t));
  const meanErr = errs.reduce((a, b) => a + b, 0) / errs.length;
  if (meanErr > 0.025) throw new Error(`128 BPM test: mean beat error too high (${(meanErr * 1000).toFixed(1)} ms)`);
}

// 2. 82 BPM slow ballad (kick on 1,3; snare on 2,4; soft 8th hats)
{
  const dur = 20, bpm = 82, p = 60 / bpm, off = 0.35;
  const mono = new Float32Array(dur * sr);
  for (let k = 0, t = off; t < dur - 0.3; k++, t += p) {
    if (k % 2 === 0) addKick(mono, sr, t, 0.85); else addSnare(mono, sr, t, 0.7);
    if (t + p * 0.5 < dur - 0.2) addHat(mono, sr, t + p * 0.5, 0.14);
  }
  const r = J.trackBeatsFromPCM(mono, sr, dur);
  if (Math.abs(r.bpm - bpm) > 2.0) throw new Error(`82 BPM test: expected ~82 BPM, got ${r.bpm}`);
}

// 3. 156 BPM fast rock / Vocaloid beat
{
  const dur = 18, bpm = 156, p = 60 / bpm, off = 0.18;
  const mono = new Float32Array(dur * sr);
  for (let k = 0, t = off; t < dur - 0.2; k++, t += p) {
    addKick(mono, sr, t, 0.85);
    if (k % 2 === 1) addSnare(mono, sr, t, 0.65);
  }
  const r = J.trackBeatsFromPCM(mono, sr, dur);
  if (Math.abs(r.bpm - bpm) > 2.5) throw new Error(`156 BPM test: expected ~156 BPM, got ${r.bpm}`);
}

// 4. Live tempo drift (120 -> 125 BPM) + quiet 2.5s intro + 4-beat breakdown gap
{
  const dur = 24, mono = new Float32Array(dur * sr);
  const trueBeats = [];
  let t = 2.5, k = 0;
  while (t < dur - 0.3) {
    const localBpm = 120 + 5 * ((t - 2.5) / 20);
    if (!(k >= 16 && k <= 19)) {   // 4-beat vocal-only breakdown with no drums
      trueBeats.push(t);
      addKick(mono, sr, t, 0.85);
      if (k % 2 === 1) addSnare(mono, sr, t, 0.6);
    }
    t += 60 / localBpm; k++;
  }
  const r = J.trackBeatsFromPCM(mono, sr, dur);
  if (r.beats[0] > 0.6) throw new Error(`Intro extrapolation failed: first beat at ${r.beats[0]}s`);
  for (let i = 1; i < r.beats.length; i++) {
    const gap = r.beats[i] - r.beats[i - 1];
    if (gap > 0.85) throw new Error(`Breakdown gap was not bridged continuously: gap=${gap.toFixed(3)}s at ${r.beats[i].toFixed(2)}s`);
  }
  const errs = trueBeats.slice(1, -1).map(tb => nearestDiff(r.beats, tb));
  const meanErr = errs.reduce((a, b) => a + b, 0) / errs.length;
  if (meanErr > 0.03) throw new Error(`Tempo-drift DP test: mean beat error too high (${(meanErr * 1000).toFixed(1)} ms)`);
}

console.log('beat tracking OK (128 BPM, 82 BPM, 156 BPM, tempo drift + intro + breakdown)');
