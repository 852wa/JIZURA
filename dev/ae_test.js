// Build JIZURA_AE.jsx comps on the emulated AE object model (dev/aeom.js) and report problems.
//   node dev/ae_test.js [plan_ae.json | folder ...]
// Checks: every style x several seeds through the panel's own planner (with and without 追加分 / 和風),
// and any JSON plans exported by the browser app.
const fs = require('fs'), vm = require('vm'), path = require('path');
const AEOM = require('./aeom');
const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'JIZURA_AE.jsx'), 'utf8').replace(/\r\n/g, '\n').replace(/^#target.*\n/, '')
  .replace(/jzUI\(thisObj\);\s*\}\)\(this\);\s*$/, 'thisObj.__jz = { jzMakePlan: jzMakePlan, jzBuild: jzBuild, jzBuildStart: jzBuildStart, jzPatchCut: jzPatchCut, jzBeatOnsets: jzBeatOnsets, jzParseJSON: jzParseJSON, JZ_ROLE_DEFAULT: JZ_ROLE_DEFAULT, log: function () { return JZLOG; }, JZ_DATA: JZ_DATA, JZ_REG: JZ_REG, jzOrder: jzOrder, jzChunk: jzChunk, jzMoodEnabled: jzMoodEnabled, fallbacks: function () { return JZ_FALLBACKS; } };\n})(this);');
const total = { builds: 0, comps: 0, layers: 0, exprs: 0, animators: 0, effects: {}, unknown: new Set(), exprErrors: [], problems: [], warnings: [] };
// ExtendScript is ES3: run the panel in a realm without ES5+ built-ins so accidental use fails here, not in AE
const ES3_PRELUDE = `(function(){
  function del(o, list) { for (var i = 0; i < list.length; i++) delete o[list[i]]; }
  del(Array.prototype, ['forEach','map','filter','some','every','reduce','reduceRight','indexOf','lastIndexOf','find','findIndex','includes','fill','flat','flatMap','keys','values','entries','copyWithin']);
  del(Array, ['isArray','from','of']);
  del(Object, ['keys','create','defineProperty','defineProperties','getPrototypeOf','freeze','seal','assign','entries','values','getOwnPropertyNames','fromEntries']);
  del(String.prototype, ['trim','trimStart','trimEnd','trimLeft','trimRight','includes','startsWith','endsWith','repeat','padStart','padEnd','codePointAt','normalize']);
  del(Function.prototype, ['bind']); del(Date, ['now']); del(String, ['fromCodePoint']);
  del(Math, ['sign','trunc','hypot','log2','log10','cbrt']);
  del(Number, ['isFinite','isNaN','isInteger','parseFloat','parseInt']);
  this.JSON = undefined;
}).call(this);`;
function load() {
  const env = AEOM.makeEnv({ fonts: () => true });
  for (const k of ['JSON', 'Math', 'Date', 'String', 'Number', 'Array', 'Object', 'RegExp', 'Error', 'parseInt', 'parseFloat', 'isFinite', 'isNaN', 'encodeURIComponent', 'decodeURIComponent']) delete env.ctx[k];
  vm.createContext(env.ctx);
  vm.runInContext(ES3_PRELUDE, env.ctx);
  vm.runInContext(SRC, env.ctx, { filename: 'JIZURA_AE.jsx' });
  return { env, JZ: env.ctx.__jz };
}
try { require('acorn').parse(SRC, { ecmaVersion: 3 }); } catch (e) { console.log('ES3 SYNTAX ERROR', e.message, JSON.stringify(SRC.slice(e.pos - 100, e.pos + 40))); process.exit(1); }
function account(env, label, JZ) {
  AEOM.checkGeometrySkew(env);
  const s = env.stats;
  total.builds++; total.comps += s.comps; total.layers += s.layers; total.exprs += s.exprs; total.animators += s.animators;
  for (const [k, v] of Object.entries(s.effects)) total.effects[k] = (total.effects[k] || 0) + v;
  s.unknown.forEach(u => total.unknown.add(u));
  s.exprErrors.forEach(e => total.exprErrors.push(label + ': ' + e));
  s.problems.forEach(p => total.problems.push(label + ': ' + p));
  if (s.invalidRefs) total.problems.push(label + ': ' + s.invalidRefs + ' access(es) through invalid references (some swallowed by try/catch)');
  { // no hidden layers may be left over, except track mattes (After Effects keeps a matte's own video off)
    let hid = 0;
    for (const c of env.comps) c._layers.forEach((L, i) => { if (L.enabled) return; const below = c._layers[i + 1]; if (below && below.trackMatteType && below.trackMatteType !== 'none') return; hid++; });
    if (hid) total.problems.push(label + ': ' + hid + ' hidden layer(s) left in the project');
  }
  Array.from(JZ.log()).forEach(w => total.warnings.push(label + ": " + w));
}
const { JZ: J0 } = load();
const D = J0.JZ_DATA;
console.log('registered', JSON.stringify(Object.fromEntries(Object.keys(J0.JZ_REG).map(g => [g, J0.jzOrder(g).length]))));
const lyrics = '夜明けの色を/覚えてる\nほどけた声が遠くで鳴った\nねえ、まだ間に合うかな\n*透明*なままじゃ終われない!\n\n朝焼けのまま|asayake\nきっと届くよ\nGood night, またね';
const used = {}, x2Use = {};
for (const style of D.styleOrder) {
  for (const [seed, extra, wa, extra2] of [[1, false, true, false], [7, true, true, false], [42, true, false, false], [23, true, true, true]]) {
    const { env, JZ } = load();
    const o = { lyrics, title: 'テスト', artist: 'me', style, seed, fx: { motion: 0.8, glitch: 0.7, chroma: 0.7, decor: 0.8, density: 0.6, texture: 0.6, bgSwitch: 0.5, onTwos: true, flash: true, hud: true },
      width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: JZ.jzMoodEnabled(null, seed), offset: 0.4, lineScale: 1, duration: null, extra, wa, extra2 };
    let plan;
    try { plan = JZ.jzMakePlan(o); } catch (e) { total.warnings.push(`${style}/${seed}: PLAN ${e.message}`); continue; }
    plan.hud = true;
    for (const c of Array.from(plan.cuts)) for (const g of ['layout', 'enter', 'exit', 'hold', 'treat', 'bg', 'cam', 'trans']) if (c[g]) {
      used[g] = used[g] || {}; used[g][c[g]] = 1;
      const m = D.meta[g] && D.meta[g][c[g]];
      if (m && m.x2) { x2Use[extra2 ? 'on' : 'off'] = (x2Use[extra2 ? 'on' : 'off'] || 0) + 1; if (!extra2) total.problems.push(`追加分2 part ${g}.${c[g]} with the switch off`); }
    }
    try { JZ.jzBuild(plan, {}); } catch (e) { total.warnings.push(`${style}/${seed}: BUILD ${e.message}`); }
    account(env, `${style}/${seed}${extra ? '+' : ''}${wa ? '' : '-wa'}${extra2 ? '+x2' : ''}`, JZ);
  }
}
// part sets: ホラー mood with the horror switch on, and the typo / kinetic sets through the panel's own planner
const setUse = {};
for (const [mood, seed, sw] of [['horror', 3, { horror: true }], ['horror', 11, { horror: true, extra: true }], ['pop', 5, { horror: true }], ['graphic', 9, {}], ['emotional', 13, { typo: false }], ['horror', 17, { horror: true, extra2: true }], ['pop', 19, { extra2: true }], ['graphic', 29, { extra2: true, extra: true }], ['calm', 31, { extra2: true, kinetic: false }]]) {
  const { env, JZ } = load();
  const style = mood === 'horror' ? 'hrRuin' : 'noir';
  const o = Object.assign({ lyrics, title: 'テスト', artist: 'me', style, seed, fx: { motion: 0.8, glitch: 0.6, chroma: 0.6, decor: 0.8, density: 0.6, texture: 0.6, bgSwitch: 0.5, onTwos: true, flash: true, hud: false },
    width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, offset: 0.4, lineScale: 1, duration: null, wa: true }, sw);
  o.enabled = JZ.jzMoodEnabled(mood, seed, o);
  let plan;
  try { plan = JZ.jzMakePlan(o); } catch (e) { total.warnings.push(`set ${mood}/${seed}: PLAN ${e.message}`); continue; }
  for (const c of Array.from(plan.cuts)) for (const g of ['layout', 'enter', 'exit', 'hold', 'treat', 'bg', 'cam', 'trans']) {
    const m = c[g] && D.meta[g] && D.meta[g][c[g]];
    if (m && m.set) { const k = mood + ':' + m.set; setUse[k] = (setUse[k] || 0) + 1; if (m.set === 'horror' && mood !== 'horror') total.problems.push(`horror part ${c[g]} outside the horror mood`); if (m.set === 'typo' && sw.typo === false) total.problems.push(`typo part ${c[g]} with the switch off`); if (m.set === 'kinetic' && sw.kinetic === false) total.problems.push(`kinetic part ${c[g]} with the switch off`); }
    if (m && m.x2 && !sw.extra2) total.problems.push(`追加分2 part ${c[g]} with the switch off`);
    if (m && m.x2) x2Use.sets = (x2Use.sets || 0) + 1;
  }
  try { JZ.jzBuild(plan, {}); } catch (e) { total.warnings.push(`set ${mood}/${seed}: BUILD ${e.message}`); }
  account(env, `set ${mood}/${seed}`, JZ);
}
console.log('part sets used', JSON.stringify(setUse));
console.log('追加分2 parts used', JSON.stringify(x2Use));
// JSON plans from the browser app
const P = path;
const jsons = process.argv.slice(2).flatMap(p => fs.existsSync(p) && fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter(f => f.endsWith('.json')).map(f => P.join(p, f)) : [p]).filter(p => fs.existsSync(p));
let fallbacks = 0;
for (const jp of jsons) {
  const { env, JZ } = load();
  const plan = JSON.parse(fs.readFileSync(jp, 'utf8'));
  try { JZ.jzBuild(plan, {}); } catch (e) { total.warnings.push(P.basename(jp) + ': BUILD ' + e.message); }
  fallbacks += JZ.fallbacks();
  account(env, P.basename(jp), JZ);
}
// Geometry2 vs Vector Skew Axis parity (Issue #57): verify real-AE 90° axis offset on xrShearSnap, italic, xoFloorShadow, affine layouts & camera skew
{
  // 1. Matrix equivalence: Geometry2 at axis 90° matches Vector Skew at axis 0° (horizontal shear), and Geometry2 at 0° matches Vector at 90° (vertical)
  for (const [gAx, vAx] of [[90, 0], [0, 90]]) {
    const gm = AEOM.geometry2SkewMatrix(18, gAx), vm = AEOM.vectorSkewMatrix(18, vAx);
    if (Math.hypot(gm.a - vm.a, gm.b - vm.b, gm.c - vm.c, gm.d - vm.d) > 1e-9)
      total.problems.push(`skew matrix mismatch for geomAxis=${gAx} vs vecAxis=${vAx}`);
  }
  // 2. xrShearSnap: adjustment layer Transform skew axis must match the margin shape's Vector Skew Axis (hor ? 90 vs 0 : 0 vs 90)
  let sawHor = 0, sawVert = 0;
  for (let sd = 1; sd <= 24 && (!sawHor || !sawVert); sd++) {
    const { env, JZ } = load();
    const plan = JZ.jzMakePlan({ lyrics: 'テスト', title: '', artist: '', style: 'noir', seed: sd, fx: { motion: 0.8, glitch: 0.7, chroma: 0, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: true, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
    plan.events = [{ t: 0.5 + sd * 0.03, type: 'xrShearSnap', amp: 1, dur: 6 / 24 }];
    JZ.jzBuild(plan, { light: true });
    account(env, 'skew:xrShearSnap:' + sd, JZ);
    const main = env.comps[0];
    const adj = main._layers.find(l => l.name === 'JZ FX xrShearSnap');
    const shp = main._layers.find(l => l.name === 'JZ FX xrShearSnap margins');
    const gAx = adj.children.find(x => x.matchName === 'ADBE Effect Parade').children[0].children[6].value;
    const vAx = shp.children.find(x => x.matchName === 'ADBE Root Vectors Group').children[0].children.find(x => x.matchName === 'ADBE Vector Transform Group').children.find(x => x.matchName === 'ADBE Vector Skew Axis').value;
    const gm = AEOM.geometry2SkewMatrix(15, gAx), vm = AEOM.vectorSkewMatrix(15, vAx);
    if (Math.hypot(gm.a - vm.a, gm.b - vm.b, gm.c - vm.c, gm.d - vm.d) > 1e-9)
      total.problems.push(`xrShearSnap seed=${sd}: Transform axis ${gAx} does not match margin Vector axis ${vAx}`);
    if (vAx === 0) sawHor++; else sawVert++;
  }
  if (!sawHor || !sawVert) total.problems.push('xrShearSnap test did not cover both horizontal and vertical branches');
  // 3. Targeted build of horizontal-shear parts: every Geometry2 with Skew must use Skew Axis 90°
  for (const spec of [
    { label: 'treat:italic', mod: c => { c.treat = 'italic'; c.treatP = { a: 13 }; } },
    { label: 'treat:xoFloorShadow', mod: c => { c.treat = 'xoFloorShadow'; c.treatP = { k: 0.5, sk: 0.7, a: 0.8 }; } },
    { label: 'layout:hrWrongShadow', mod: c => { c.layout = 'hrWrongShadow'; c.params = { k: 1.7, turn: 0.5, dir: 1, lean: 6 }; } },
    { label: 'layout:xdSunShadow', mod: c => { c.layout = 'xdSunShadow'; c.params = { dir: 1, sun: true, style: 'fill' }; } },
    { label: 'layout:xdSkewSweep', mod: c => { c.layout = 'xdSkewSweep'; c.params = { dir: 1, K: 4, total: 40, style: 'outline' }; } },
    { label: 'layout:cube', mod: c => { c.layout = 'cube'; } },
    { label: 'layout:xbShear', mod: c => { c.layout = 'xbShear'; } },
    { label: 'cam:vertigo', mod: c => { c.cam = 'vertigo'; } },
    { label: 'cam:knShearKick', mod: c => { c.cam = 'knShearKick'; } },
  ]) {
    const { env, JZ } = load();
    const plan = JZ.jzMakePlan({ lyrics: 'ほどけた声が鳴った', title: '', artist: '', style: 'noir', seed: 5, fx: { motion: 0.8, glitch: 0, chroma: 0.7, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: true, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
    plan.events = [];
    spec.mod(plan.cuts[0]);
    JZ.jzBuild(plan, {});
    account(env, 'skew:' + spec.label, JZ);
    let checked = 0;
    for (const comp of env.comps) for (const L of comp._layers) {
      const ep = L.children.find(x => x.matchName === 'ADBE Effect Parade');
      if (!ep) continue;
      for (const fx of ep.children) if (fx.matchName === 'ADBE Geometry2') {
        const sk = fx.children[5], ax = fx.children[6];
        if (sk._v !== 0 || sk.keys.length > 0 || sk._expr) {
          checked++;
          if (ax.value !== 90) total.problems.push(`${spec.label}: ${fx.name} Skew Axis is ${ax.value}, expected 90`);
        }
      }
    }
    if (!checked) total.problems.push(`${spec.label}: expected at least one skewed ADBE Geometry2 effect`);
  }

  // 4. Kinetic beat-sync parity + single-cut live patch (jzPatchCut) + CEP host overwrite / patchCut
  {
    const { env, JZ } = load();
    // Beat-sync onset snapping
    const cEven = { start: 1.0, dur: 2.4 };
    const tsEven = Array.from(JZ.jzBeatOnsets(cEven, 3, 0.5, 0.38, 0));
    if (Math.abs(tsEven[0] - 0) > 1e-6 || Math.abs(tsEven[1] - 0.38) > 1e-6 || Math.abs(tsEven[2] - 0.76) > 1e-6)
      total.problems.push('jzBeatOnsets without beats produced unexpected onsets: ' + JSON.stringify(tsEven));
    const cBeat = { start: 1.0, dur: 2.4, _beats: [1.0, 1.32, 1.65, 2.05] };
    const tsBeat = Array.from(JZ.jzBeatOnsets(cBeat, 3, 0.5, 0.38, 0));
    if (Math.abs(tsBeat[0] - 0) > 1e-6 || Math.abs(tsBeat[1] - 0.32) > 1e-6 || Math.abs(tsBeat[2] - 0.65) > 1e-6)
      total.problems.push('jzBeatOnsets with beats did not snap to song beats: ' + JSON.stringify(tsBeat));

    // Single-cut live patch with transition copy (doors duplicates wrapper A)
    const plan = JZ.jzMakePlan({ lyrics: '最初の光が差した\n次の扉が開いた\n遠くの声が響く', title: 'Test', artist: '', style: 'noir', seed: 11, fx: { motion: 0.8, glitch: 0.2, chroma: 0.7, decor: 0.5, density: 0.5, texture: 0.4, bgSwitch: 0.3, onTwos: true, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 128, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
    if (!plan.beats || plan.beats.length < 4) total.problems.push('jzMakePlan with bpm=128 did not populate plan.beats');
    if (plan.cuts.length >= 3) {
      plan.cuts[2].start = plan.cuts[1].end;
      plan.cuts[2].trans = 'doors'; plan.cuts[2].transDur = 0.32;
    }
    const job = JZ.jzBuildStart(plan, {});
    while (!job.finished) job.step(null);
    const comp = job.comp, folder = job.folder;
    const compsBefore = env.comps.length;
    const layerCountBefore = comp.numLayers;
    const oldW1 = comp._layers.find(l => String(l.comment || '').indexOf('JZ_CUT_1;') >= 0 && l.name.indexOf('JZ ') !== 0);
    if (!oldW1) total.problems.push('jzBuildStart did not tag wrapper layer JZ_CUT_1;');
    else {
      const oldSrc = oldW1.source, oldIdx = oldW1.index;
      plan.cuts[1].layout = 'huge'; plan.cuts[1].enter = 'zoom'; plan.cuts[1].text = '差し替え後';
      const pr = JZ.jzPatchCut(comp, folder, plan, 1, {});
      if (!pr || !pr.ok) total.problems.push('jzPatchCut failed: ' + JSON.stringify(pr));
      if (comp.numLayers !== layerCountBefore) total.problems.push(`jzPatchCut changed main comp layer count (${layerCountBefore} -> ${comp.numLayers})`);
      if (oldW1.index !== oldIdx) total.problems.push(`jzPatchCut changed wrapper layer index (${oldIdx} -> ${oldW1.index})`);
      if (oldW1.source === oldSrc) total.problems.push('jzPatchCut did not replace wrapper source');
      if (env.comps.indexOf(oldSrc) >= 0) total.problems.push('jzPatchCut left old wrapper precomp in project');
      for (const L of comp._layers) if (L.source === oldSrc) total.problems.push('jzPatchCut left a transition/FX layer pointing to deleted old wrapper precomp');
      if (Math.abs(env.comps.length - compsBefore) > 3) total.problems.push(`jzPatchCut leaked precomps (${compsBefore} -> ${env.comps.length})`);
    }
    account(env, 'patchCut', JZ);

    // CEP host.jsx ES3 check + overwrite + patchCutFromString
    const hostSrc = fs.readFileSync(path.join(ROOT, 'cep', 'host.jsx'), 'utf8').replace(/\r\n/g, '\n');
    try { require('acorn').parse(hostSrc, { ecmaVersion: 3 }); }
    catch (e) { total.problems.push('cep/host.jsx ES3 syntax error: ' + e.message); }
    const { env: cenv, JZ: CJZ } = load();
    cenv.ctx.$.global = cenv.ctx;
    cenv.ctx.JZ_CORE = {
      version: 3, build: CJZ.jzBuild, start: CJZ.jzBuildStart, patchCut: CJZ.jzPatchCut,
      makePlan: CJZ.jzMakePlan, parse: CJZ.jzParseJSON, log: CJZ.log, fallbacks: CJZ.fallbacks,
      missingFonts: () => [], fontCheckUnavailable: () => false, roleDefault: CJZ.JZ_ROLE_DEFAULT, data: CJZ.JZ_DATA
    };
    vm.runInContext(hostSrc, cenv.ctx, { filename: 'cep/host.jsx' });
    const planJson = encodeURIComponent(JSON.stringify(plan));
    let r1 = JSON.parse(cenv.ctx.JZCEP.startFromString(planJson, 0, true, false));
    while (r1.ok && !r1.done) r1 = JSON.parse(cenv.ctx.JZCEP.step(5000));
    if (!r1.ok) total.problems.push('JZCEP initial build failed: ' + JSON.stringify(r1));
    const itemsAfterFirst = cenv.app.project.numItems;
    const rp = JSON.parse(cenv.ctx.JZCEP.patchCutFromString(planJson, 0, true));
    if (!rp.ok) total.problems.push('JZCEP.patchCutFromString failed: ' + JSON.stringify(rp));
    let r2 = JSON.parse(cenv.ctx.JZCEP.startFromString(planJson, 0, true, true));
    while (r2.ok && !r2.done) r2 = JSON.parse(cenv.ctx.JZCEP.step(5000));
    if (!r2.ok) total.problems.push('JZCEP overwrite build failed: ' + JSON.stringify(r2));
    if (cenv.app.project.numItems !== itemsAfterFirst)
      total.problems.push(`JZCEP overwrite leaked project items (${itemsAfterFirst} -> ${cenv.app.project.numItems})`);
    account(cenv, 'cepHost', CJZ);
  }

  // 5. Regression tests: 4K/portrait fontSize cap + scale, camP fallback NaN immunity, empty text, fade-out, jzPatchCut in-wrapper FX & timing guard
  {
    // (a) 4K & Portrait fontSize <= 1296 + overflow scale on tzDetail
    for (const [W, H] of [[3840, 2160], [2160, 3840]]) {
      const { env, JZ } = load();
      const plan = JZ.jzMakePlan({ lyrics: '夜\n光', title: '', artist: '', style: 'noir', seed: 5, fx: { motion: 0.5, glitch: 0, chroma: 0, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: false, flash: false, hud: false }, width: W, height: H, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
      plan.events = [];
      plan.cuts[0].layout = 'tzDetail'; plan.cuts[0].params = {}; plan.cuts[0].text = '夜';
      if (plan.cuts[1]) { plan.cuts[1].layout = 'huge'; plan.cuts[1].params = {}; plan.cuts[1].text = '光'; }
      JZ.jzBuild(plan, {});
      account(env, `fontSizeCap:${W}x${H}`, JZ);
      let foundDetail = false;
      for (const comp of env.comps) for (const L of comp._layers) {
        if (L.name === 'detail glyph') {
          foundDetail = true;
          const sc = L.property('ADBE Transform Group').property('ADBE Scale').value;
          if (!(sc[0] > 100 && sc[1] > 100)) total.problems.push(`tzDetail ${W}x${H}: expected detail glyph ADBE Scale > 100, got ${JSON.stringify(sc)}`);
        }
      }
      if (!foundDetail) total.problems.push(`tzDetail ${W}x${H}: detail glyph layer not found`);
    }

    // (b) Camera fallback camP & axq_p NaN immunity
    {
      const { env, JZ } = load();
      const plan = JZ.jzMakePlan({ lyrics: '最初の光\n次の扉', title: '', artist: '', style: 'noir', seed: 7, fx: { motion: 0.8, glitch: 0, chroma: 0, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: true, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
      plan.events = [];
      plan.cuts[0].cam = 'xqLeafFall'; plan.cuts[0].camP = { dir: 'L' };
      if (plan.cuts[1]) { plan.cuts[1].cam = 'unknownCamKey'; plan.cuts[1].camP = { dir: 'L' }; }
      JZ.jzBuild(plan, {});
      account(env, 'camFallbackNaN', JZ);
      const walkExpr = (prop) => {
        if (prop._expr && prop._expr.indexOf('NaN') >= 0) total.problems.push(`camFallbackNaN: NaN in expression on ${prop.name}: ${prop._expr.slice(0, 120)}`);
        for (const ch of prop.children || []) walkExpr(ch);
      };
      for (const comp of env.comps) for (const L of comp._layers) walkExpr(L);
    }

    // (c) Empty-text layout safety
    for (const lk of ['tyScaleSteps', 'tyLineFocus', 'kzInchworm']) {
      const { env, JZ } = load();
      const plan = JZ.jzMakePlan({ lyrics: 'テスト', title: '', artist: '', style: 'noir', seed: 3, fx: { motion: 0.5, glitch: 0, chroma: 0, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: false, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
      plan.events = [];
      plan.cuts[0].layout = lk; plan.cuts[0].text = ''; plan.cuts[0].params = {};
      JZ.jzBuild(plan, {});
      account(env, 'emptyText:' + lk, JZ);
    }

    // (d) Audio & Video Fade-Out on AE DOM
    {
      const { env, JZ } = load();
      const plan = JZ.jzMakePlan({ lyrics: '夜明けの色を覚えてる\nほどけた声が鳴った', title: 'Fade', artist: '', style: 'noir', seed: 9, fx: { motion: 0.5, glitch: 0, chroma: 0, decor: 0, density: 0.2, texture: 0, bgSwitch: 0, onTwos: false, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: 10, extra: true, wa: true, extra2: true });
      plan.fadeOut = { video: 1.5, audio: 1.5 };
      const audioItem = env.app.project._addFootage({ name: 's.wav', path: '/s.wav', duration: 12 });
      const comp = JZ.jzBuild(plan, { audioItem });
      account(env, 'fadeOut', JZ);
      const fo = comp._layers.find(l => l.name === 'JZ Fade Out');
      const fop = fo && fo.property('ADBE Transform Group').property('ADBE Opacity');
      if (!fop || !fop._expr || fop._expr.indexOf('u*u*(3-2*u)*100') < 0)
        total.problems.push('fadeOut: JZ Fade Out missing smoothstep expression');
      const au = comp._layers.find(l => l.source === audioItem);
      const alv = au && au.property('ADBE Audio Group') && au.property('ADBE Audio Group').property('ADBE Audio Levels');
      if (!alv || !alv._expr || alv._expr.indexOf('Math.log(u)/Math.LN10') < 0)
        total.problems.push('fadeOut: audio layer missing linear-amplitude dB expression on ADBE Audio Levels');
    }

    // (e) jzPatchCut in-wrapper FX preservation & timing-change guard
    {
      const { env, JZ } = load();
      const plan = JZ.jzMakePlan({ lyrics: '最初の光が差した\n次の扉が開いた', title: 'FxPatch', artist: '', style: 'noir', seed: 13, fx: { motion: 0.8, glitch: 0.3, chroma: 0.7, decor: 0.2, density: 0.2, texture: 0.2, bgSwitch: 0.2, onTwos: true, flash: false, hud: false }, width: 1920, height: 1080, fps: 24, bpm: 0, starts: null, enabled: null, offset: 0.4, lineScale: 1, duration: null, extra: true, wa: true, extra2: true });
      const evT = plan.cuts[0].start + Math.min(0.2, (plan.cuts[0].end - plan.cuts[0].start) * 0.25);
      plan.events = [{ t: evT, type: 'rgbSplit', amp: 1, dur: 0.25 }];
      const job = JZ.jzBuildStart(plan, {});
      while (!job.finished) job.step(null);
      const comp = job.comp, folder = job.folder;
      const pr = JZ.jzPatchCut(comp, folder, plan, 0, {});
      if (!pr || !pr.ok) total.problems.push('fxPatch: jzPatchCut failed: ' + JSON.stringify(pr));
      const w0 = comp._layers.find(l => String(l.comment || '').indexOf('JZ_CUT_0;') >= 0 && l.name.indexOf('JZ ') !== 0);
      const hasRed = w0 && w0.source._layers.some(l => l.name === 'JZ FX rgbSplit red');
      const hasCyan = w0 && w0.source._layers.some(l => l.name === 'JZ FX rgbSplit cyan');
      if (!hasRed || !hasCyan) total.problems.push('fxPatch: patched wrapper missing JZ FX rgbSplit red/cyan layers');
      const badPlan = JSON.parse(JSON.stringify(plan));
      badPlan.cuts[0].end += 0.5;
      const prBad = JZ.jzPatchCut(comp, folder, badPlan, 0, {});
      if (!prBad || prBad.ok || prBad.reason !== 'timing') total.problems.push('fxPatch: expected {ok:false, reason:"timing"}, got ' + JSON.stringify(prBad));
      // Also check CEP host returns ok:false with rebuild message
      const hostSrc = fs.readFileSync(path.join(ROOT, 'cep', 'host.jsx'), 'utf8').replace(/\r\n/g, '\n');
      env.ctx.$.global = env.ctx;
      env.ctx.JZ_CORE = {
        version: 3, build: JZ.jzBuild, start: JZ.jzBuildStart, patchCut: JZ.jzPatchCut,
        makePlan: JZ.jzMakePlan, parse: JZ.jzParseJSON, log: JZ.log, fallbacks: JZ.fallbacks,
        missingFonts: () => [], fontCheckUnavailable: () => false, roleDefault: JZ.JZ_ROLE_DEFAULT, data: JZ.JZ_DATA
      };
      vm.runInContext(hostSrc, env.ctx, { filename: 'cep/host.jsx' });
      env.app.project.activeItem = comp;
      const rHost = JSON.parse(env.ctx.JZCEP.patchCutFromString(encodeURIComponent(JSON.stringify(badPlan)), 0, false));
      if (rHost.ok || String(rHost.error || '').indexOf('コンポを生成') < 0)
        total.problems.push('fxPatch: expected JZCEP.patchCutFromString to reject timing change with rebuild message, got ' + JSON.stringify(rHost));
      account(env, 'fxPatch', JZ);
    }
  }
}
console.log('builds', total.builds, 'comps', total.comps, 'layers', total.layers, 'animators', total.animators, 'expressions', total.exprs, jsons.length ? '| json plans ' + jsons.length + ' (fallbacks ' + fallbacks + ')' : '');
console.log('effects', JSON.stringify(total.effects));
console.log('used', JSON.stringify(Object.fromEntries(Object.entries(used).map(([g, o]) => [g, Object.keys(o).length]))));
console.log('unknown matchNames', [...total.unknown]);
console.log('expr syntax errors', total.exprErrors.length); total.exprErrors.slice(0, 5).forEach(e => console.log('  ', e));
console.log('problems', total.problems.length); [...new Set(total.problems.map(w => w.replace(/^[^:]+: /, '')))].slice(0, 12).forEach(w => console.log('  ', w));
console.log('warnings', total.warnings.length); [...new Set(total.warnings.map(w => w.replace(/^[^:]+: /, '')))].slice(0, 20).forEach(w => console.log('  ', w));
if (total.unknown.size || total.exprErrors.length || total.problems.length || total.warnings.length) process.exit(1);
