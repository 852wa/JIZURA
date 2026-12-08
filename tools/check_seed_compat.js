#!/usr/bin/env node
/** Deterministic seed-compatibility regression test across 1,215 style x seed x switch combinations.
 *  Ensures existing seeds keep producing the exact same cut layouts, motions, timings and schemes.
 *    node tools/check_seed_compat.js           -> verify against tools/seed_baseline.json
 *    node tools/check_seed_compat.js --update  -> regenerate tools/seed_baseline.json
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'seed_baseline.json');

function loadEngine() {
  const window = {}, J = {};
  window.J = J;
  const ctx = vm.createContext({
    window, J, Intl, console, Math, Array, String, Object, Number, Boolean, Map, Set, WeakMap, RegExp, JSON,
    Infinity, NaN, isFinite, parseInt, parseFloat, Uint8Array, Float32Array,
    performance: { now: () => 0 },
    document: { createElement: () => ({ style: {}, getContext: () => ({ measureText: s => ({ width: [...String(s)].length * 10 }) }), width: 0, height: 0 }), getElementById: () => null },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    Image: class { set src(v) {} }, Path2D: class {}, OffscreenCanvas: class { getContext() { return null; } },
    HTMLCanvasElement: class {}, AudioContext: class {},
    fetch: async () => ({ ok: true, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }),
    URL: { createObjectURL: () => '', revokeObjectURL: () => {} }, Blob: class {}, Worker: class {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    location: { href: 'http://localhost/', search: '' }, navigator: { userAgent: 'node', language: 'ja' },
    setTimeout, clearTimeout, setInterval, clearInterval,
  });
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter(n => n.endsWith('.js') && n !== '12_ui.js').sort()) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), ctx, { filename: f });
  }
  return ctx.J;
}

const J = loadEngine();
const LYRICS_JA = [
  '夜明けの色を/覚えてる',
  'ほどけた声が遠くで鳴った',
  'ねえ、まだ間に合うかな',
  '*透明*なままじゃ終われない!',
  '',
  '朝焼けのまま|asayake',
  'ねえ、まだ間に合うかな',
  'Good night, またね',
].join('\n');
const LYRICS_LRC = [
  '[00:01.00]夜明けの色を/覚えてる',
  '[00:04.20]ほどけた声が遠くで鳴った',
  '[間奏 2]',
  '[00:09.50]"See you," she whispered!',
].join('\n');

const SEEDS = [1, 42, 20260922];
const MODES = [
  { id: 'core', extra: false, wa: true, extra2: false },
  { id: 'core-nowa', extra: false, wa: false, extra2: false },
  { id: 'extra', extra: true, wa: true, extra2: false },
  { id: 'extra-nowa', extra: true, wa: false, extra2: false },
  { id: 'x2', extra: true, wa: true, extra2: true },
  { id: 'x2-only', extra: false, wa: true, extra2: true },
  { id: 'horror', extra: true, wa: true, extra2: false, horror: true },
  { id: 'horror-x2', extra: true, wa: true, extra2: true, horror: true },
  { id: 'notypo', extra: false, wa: true, extra2: false, typo: false },
  { id: 'nokinetic', extra: false, wa: true, extra2: false, kinetic: false },
  { id: 'unify', extra: true, wa: true, extra2: false, unify: true },
  { id: 'typeset', extra: true, wa: true, extra2: false, typeset: true },
  { id: 'center', extra: true, wa: true, extra2: false, centerFree: true },
  { id: 'portrait-x2', extra: true, wa: true, extra2: true, aspect: '9:16' },
  { id: 'lrc-x2', extra: true, wa: true, extra2: true, lyrics: LYRICS_LRC },
];

function digestPlan(plan) {
  const summary = plan.cuts.map(c => [
    c.line, +c.start.toFixed(4), +c.end.toFixed(4), c.text, c.layout, c.enter, c.hold, c.exit,
    +c.inDur.toFixed(4), +c.outDur.toFixed(4), c.scheme, c.bg, c.treat, c.cam, c.trans || '',
    c.morph ? +c.morph.dur.toFixed(4) : 0, !!c.kime, !!c.weightGrow, (c.decor || []).map(d => d.id).join('+'),
  ]);
  return crypto.createHash('sha256').update(JSON.stringify(summary)).digest('hex').slice(0, 16);
}

const byStyle = {};
let count = 0;
for (const style of J.STYLE_ORDER) {
  const h = crypto.createHash('sha256');
  const perMode = {};
  for (const m of MODES) {
    const mh = crypto.createHash('sha256');
    for (const seed of SEEDS) {
      const p = Object.assign(J.defaultProject(), { lyrics: LYRICS_JA, title: 'テスト', artist: 'JIZURA', style, seed }, m);
      delete p.id;
      const d = digestPlan(J.plan(p, null));
      h.update(m.id + ':' + seed + ':' + d + '\n');
      mh.update(seed + ':' + d + '\n');
      count++;
    }
    perMode[m.id] = mh.digest('hex').slice(0, 12);
  }
  byStyle[style] = { hash: h.digest('hex').slice(0, 16), modes: perMode };
}

if (process.argv.includes('--update')) {
  fs.writeFileSync(BASELINE, JSON.stringify({ plans: count, styles: byStyle }, null, 2) + '\n', 'utf8');
  console.log(`updated ${path.basename(BASELINE)} (${count} plans across ${J.STYLE_ORDER.length} styles x ${MODES.length} modes x ${SEEDS.length} seeds)`);
  process.exit(0);
}

if (!fs.existsSync(BASELINE)) {
  console.error(`Missing ${BASELINE}; run with --update to create it.`);
  process.exit(1);
}

const expected = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const diffs = [];
for (const style of J.STYLE_ORDER) {
  const exp = expected.styles && expected.styles[style];
  if (!exp) { diffs.push(`new/missing style in baseline: ${style}`); continue; }
  if (exp.hash !== byStyle[style].hash) {
    const badModes = MODES.map(m => m.id).filter(id => !exp.modes || exp.modes[id] !== byStyle[style].modes[id]);
    diffs.push(`${style}: diverged in mode(s) [${badModes.join(', ')}]`);
  }
}
if (diffs.length) {
  console.error(`SEED COMPATIBILITY FAILED (${diffs.length} style(s) diverged out of ${count} plans):`);
  diffs.forEach(d => console.error('  -', d));
  process.exit(1);
}
console.log(`seed compat OK (${count} plans verified across ${J.STYLE_ORDER.length} styles)`);
