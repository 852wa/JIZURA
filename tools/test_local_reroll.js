#!/usr/bin/env node
/** Regression for #47 (1-1, 1-2): per-line reroll (ov.reroll) and lock/unlock must not shift other lines. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function loadEngine(overridePlannerSrc) {
  const window = {}, J = {};
  window.J = J;
  const ctx = vm.createContext({
    window, J, Intl, console, Math, Array, String, Object, Number, Boolean, Map, Set, WeakMap, RegExp, JSON,
    Infinity, NaN, isFinite, parseInt, parseFloat, Uint8Array, Float32Array,
    performance: { now: () => Date.now() },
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
  const root = path.join(__dirname, '..');
  for (const f of fs.readdirSync(path.join(root, 'src')).filter(n => n.endsWith('.js') && n !== '12_ui.js').sort()) {
    const src = (f === '08_planner.js' && overridePlannerSrc) ? overridePlannerSrc : fs.readFileSync(path.join(root, 'src', f), 'utf8');
    vm.runInContext(src, ctx, { filename: f });
  }
  return ctx.J;
}

function fail(msg) { console.error('FAIL:', msg); process.exit(1); }

const J = loadEngine();
const LYRICS = [
  '夜明けの色を/覚えてる',
  'ほどけた声が遠くで鳴った',
  'ねえ、まだ間に合うかな',
  '*透明*なままじゃ終われない!',
  '',
  '朝焼けのまま|asayake',
  '[間奏 5]',
  'ねえ、まだ間に合うかな',
  'きっと届くよ',
  'Good night, またね',
].join('\n');

function cutsForLine(plan, li) {
  const cuts = plan.cuts.filter(c => c.line === li);
  const evs = [];
  for (const e of plan.events) {
    const own = plan.evOwner && plan.evOwner.get(e);
    if (own && own.line === li) evs.push({ t: +e.t.toFixed(3), type: e.type, amp: +e.amp.toFixed(4), dur: +e.dur.toFixed(4) });
  }
  return JSON.stringify({ cuts, evs });
}

for (const cfg of [
  { label: 'default', style: 'noir', unify: false, typeset: false, centerFree: false, extra: true, extra2: true },
  { label: 'unify+typeset', style: 'paper', unify: true, typeset: true, centerFree: false, extra: true, extra2: false },
  { label: 'centerFree', style: 'magenta', unify: false, typeset: false, centerFree: true, extra: true, extra2: true },
]) {
  const baseProj = Object.assign(J.defaultProject(), { lyrics: LYRICS, title: 'テスト', artist: 'JIZURA', seed: 20261208 }, cfg);
  const basePlan = J.plan(baseProj, null);
  const nLines = basePlan.lines.length;

  for (let li = 0; li < nLines; li++) {
    const isInter = !!basePlan.lines[li].interlude;
    // 1. Local reroll of line li (including [間奏]) must NEVER alter any other line j !== li
    let changedSelf = false;
    for (let r = 1; r <= 4; r++) {
      const p2 = JSON.parse(JSON.stringify(baseProj));
      p2.overrides = { [li]: { reroll: r } };
      const plan2 = J.plan(p2, null);
      for (let j = 0; j < nLines; j++) {
        if (j === li) {
          if (cutsForLine(plan2, j) !== cutsForLine(basePlan, j)) changedSelf = true;
        } else if (cutsForLine(plan2, j) !== cutsForLine(basePlan, j)) {
          fail(`${cfg.label} reroll=${r} on line ${li} mutated line ${j}`);
        }
      }
    }
    if (!changedSelf) fail(`${cfg.label} reroll on line ${li} never changed line ${li}`);

    // 2. Locking line li must change ZERO lines (including line li itself and all lines after it)
    const snap = isInter ? J.interludeSnapshot(basePlan, li) : J.lineSnapshot(basePlan, li);
    const pLock = JSON.parse(JSON.stringify(baseProj));
    pLock.overrides = { [li]: isInter ? { lock: true, lockedInter: snap } : { lock: true, lockedSeed: basePlan.lines[li].seed, lockedCuts: snap } };
    const lockPlan = J.plan(pLock, null);
    for (let j = 0; j < nLines; j++) {
      if (cutsForLine(lockPlan, j) !== cutsForLine(basePlan, j)) {
        fail(`${cfg.label} locking line ${li} mutated line ${j}`);
      }
    }

    // 3. Shuffling global seed keeps locked line li intact; unlocking with keptCuts / keptInter keeps every line intact at unlock time
    const pShuf = JSON.parse(JSON.stringify(pLock));
    pShuf.seed = 987654321;
    const shufPlan = J.plan(pShuf, null);
    const pUnlock = JSON.parse(JSON.stringify(pShuf));
    pUnlock.overrides = { [li]: isInter ? { keptInter: snap } : { keptCuts: snap } };
    const unlockPlan = J.plan(pUnlock, null);
    for (let j = 0; j < nLines; j++) {
      if (cutsForLine(unlockPlan, j) !== cutsForLine(shufPlan, j)) {
        fail(`${cfg.label} unlocking line ${li} after shuffle mutated line ${j}`);
      }
    }
  }
  // Title card reroll & lock must never alter any lyric/interlude line
  {
    const pT = Object.assign(JSON.parse(JSON.stringify(baseProj)), { timing: { offset: 1.8 } });
    const tBase = J.plan(pT, null);
    const tSnap = J.titleSnapshot(tBase);
    if (!tSnap) fail(`${cfg.label} expected title card when offset=1.8`);
    const pTRoll = JSON.parse(JSON.stringify(pT));
    pTRoll.overrides = { title: { reroll: 2 } };
    const tRollPlan = J.plan(pTRoll, null);
    for (let j = 0; j < nLines; j++) if (cutsForLine(tRollPlan, j) !== cutsForLine(tBase, j)) fail(`${cfg.label} title reroll mutated line ${j}`);
    const pTLock = JSON.parse(JSON.stringify(pT));
    pTLock.overrides = { title: { lock: true, lockedCut: tSnap } };
    pTLock.seed = 135792468;
    const tLockShuf = J.plan(pTLock, null);
    if (JSON.stringify(J.titleSnapshot(tLockShuf)) !== JSON.stringify(tSnap)) fail(`${cfg.label} title lock did not preserve title card across seed change`);
  }
}

// 4. Optional comparison against main's planner when run inside git checkout
try {
  const cp = require('child_process');
  const mainSrc = cp.execSync('git show main:src/08_planner.js', { cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const JMain = loadEngine(mainSrc);
  let checked = 0;
  for (const style of J.STYLE_ORDER) {
    for (const seed of [1, 7, 42, 20260922]) {
      for (const [extra, wa, extra2, unify] of [[false, true, false, false], [true, true, false, false], [true, true, true, false], [true, true, true, true]]) {
        const mk = E => {
          const p = Object.assign(E.defaultProject(), { lyrics: LYRICS, title: 'T', artist: 'A', style, seed, extra, wa, extra2, unify });
          return JSON.stringify(E.plan(p, null).cuts);
        };
        if (mk(J) !== mk(JMain)) fail(`seed compat mismatch vs main: style=${style} seed=${seed} extra=${extra} extra2=${extra2} unify=${unify}`);
        checked++;
      }
    }
  }
  console.log(`ok (${checked} seed-compat plans verified identical to main)`);
} catch (e) {
  console.log('ok');
}
