// ================================================================ build a composition from a plan
function jzEventsArr(plan, type, t0, t1) {
    var out = [], ev = plan.events || [];
    for (var i = 0; i < ev.length; i++) {
        var e = ev[i]; if (e.type !== type) continue;
        if (t0 != null && (e.t < t0 - 0.7 || e.t > t1 + 0.1)) continue;
        out.push('[' + jzN(e.t) + ',' + jzN(e.amp || 1) + ',' + jzN(Math.max(e.dur || 0, 1 / 24)) + ']');
    }
    return '[' + out.join(',') + ']';
}

// Structure of the generated project:
//   main comp  ── base background (first scheme) ─ one WRAPPER precomp per cut ─ effect-event layers ─ HUD ─ JZ FX ─ flash ─ vignette
//   wrapper    ── scheme background + radial lift ─ paper ─ background graphic ─ ghost B ─ ghost A ─ content ─ "JZ Camera" null
//   content    ── the layout's text / shape layers + decor (built by the registry entries)
// Cut-to-cut transitions work on neighbouring wrapper layers in the main comp.
// jzBuildStart returns a job that builds the comp step by step: job.step(ms) works for about ms milliseconds and returns,
// so the CEP panel / ScriptUI can hand control back to After Effects between steps (long songs: no "not responding").
// job.phase: 'cuts' -> 'trans' -> 'events' -> 'done'; job.done / job.total = cuts built; job.cancelled = true skips the rest and finishes what exists.
// Build one cut's wrapper precomp (background + optional paper/bg graphic + content/stage + ghosts + camera null).
// Shared by full builds (jzBuildStart) and single-cut live patching in CEP (jzPatchCut).
function jzBuildCutWrapper(plan, ci, folder, opt, W, H, fps) {
    opt = opt || {};
    var cuts = plan.cuts || [], cut = cuts[ci];
    if (!cut || !(cut.end > cut.start)) return null;
    var st = plan.style, fx = plan.fx || {}, roles = opt.roles || JZ_ROLE_DEFAULT, schemes = st.schemes;
    var FXV = { motion: fx.motion == null ? 0.7 : fx.motion, glitch: fx.glitch == null ? 0.5 : fx.glitch, decor: fx.decor == null ? 0.5 : fx.decor, texture: fx.texture == null ? 0.6 : fx.texture, chroma: fx.chroma == null ? 0.7 : fx.chroma };
    var ghostAmt = FXV.chroma * (st.ghost == null ? 1 : st.ghost);
    var paperAmt = (st.texture && st.texture.paper) || 0;
    var LIGHT = !!opt.light;
    var KEY = (plan.keyBg === 'green' || plan.keyBg === 'black') ? plan.keyBg : null;
    if (KEY) paperAmt = 0;
    var u = H / 1080, lagA = 0.8 / 24, lagB = 1.6 / 24;
    var sc = schemes[(cut.scheme || 0) % schemes.length] || schemes[0];

    function buildContent(c, T, CW, CH, cu, label, cdur) {
        if (plan.beats && plan.beats.length) c._beats = plan.beats;
        var pc = app.project.items.addComp(label + ' text', CW, CH, 1, cdur, fps);
        if (folder) pc.parentFolder = folder;
        var ctx = { comp: pc, W: CW, H: CH, u: cu, sc: sc, st: st, fx: FXV, cut: c, P: c.params || {}, roles: roles, plan: plan };
        var bb = null, lk = jzFallback('layout', c.layout, 'center');
        if (lk !== c.layout) { ctx.P = JZ_REG.layout[lk].plan ? JZ_REG.layout[lk].plan(new JzRng(jzHash(c.seed, 31)), { text: c.text, n: jzCount(c.text), W: CW, H: CH, dur: c.dur }, st) : {}; }
        try { bb = JZ_REG.layout[lk].build(ctx); }
        catch (e) { jzWarn('cut ' + (ci + 1) + ' ' + lk + ': ' + e.toString() + (e.line ? ' (line ' + e.line + ')' : '')); }
        try { jzDecorate(ctx, bb); } catch (e2) { jzWarn('decor: ' + e2.toString()); }
        var CL = T.layers.add(pc); CL.name = 'content'; CL.startTime = 0;
        var content = [CL];
        if (ghostAmt > 0.02 && opt.ghosts !== false && !LIGHT) {
            // layers marked with jzNoGhost() stay out of the ghosts: feed them from a copy of the content comp with those layers off
            var gsrc = null, li;
            for (li = 1; li <= pc.numLayers; li++) if (jzIsNoGhost(pc.layer(li))) { gsrc = pc; break; }
            if (gsrc) {
                try {
                    gsrc = pc.duplicate(); gsrc.name = label + ' ghost'; if (folder) gsrc.parentFolder = folder;
                    jzTidyComp(gsrc, true);          // drop the main-pass-only layers (keeps what the ghosted layers still need)
                } catch (eg) { gsrc = null; jzWarn('ghost copy: ' + eg.toString()); }
            }
            var ghosts = [['B', lagB, [-3.4, -1.3], sc.ghostB], ['A', lagA, [3.2, 1.9], sc.ghostA]];
            for (var g = 0; g < ghosts.length; g++) {
                var G = gsrc ? T.layers.add(gsrc) : CL.duplicate();
                G.name = 'ghost ' + ghosts[g][0];
                G.startTime = ghosts[g][1]; G.inPoint = 0; G.outPoint = cdur;
                G.moveAfter(CL);
                var tint = jzEffect(G, 'ADBE Tint', 'JZ Ghost Colour');
                jzEP(tint, 1, jzHex(ghosts[g][3])); jzEP(tint, 2, jzHex(ghosts[g][3])); jzEP(tint, 3, 100);
                if (jzLum(sc.bg) > 0.55) G.blendingMode = BlendingMode.MULTIPLY;
                var off = ghosts[g][2];
                jzSetExpr(jzXf(G, 'ADBE Position'), 'var T0=' + jzN(c.start) + ',ev=' + jzEventsArr(plan, 'chroma', c.start, c.end) + ';var s=1;for(var i=0;i<ev.length;i++){var dt=(time+T0-ev[i][0])*24;if(dt>=0&&dt<14)s+=ev[i][1]*Math.pow(0.55,dt);}' +
                    'var k=' + jzN(ghostAmt * u) + '*s;[value[0]+' + off[0] + '*k,value[1]+' + off[1] + '*k]');
                content.push(G);
            }
        }
        // camera: a null at the comp centre (identity transform) that carries the content and its ghosts
        var nul = T.layers.addNull(cdur); nul.name = 'JZ Camera';
        jzXf(nul, 'ADBE Anchor Point').setValue([CW / 2, CH / 2]); jzXf(nul, 'ADBE Position').setValue([CW / 2, CH / 2]);
        for (var q = 0; q < content.length; q++) content[q].parent = nul;
        var ck = jzFallback('cam', c.cam || 'push', 'push');
        var camP = c.camP || {};
        if (ck !== (c.cam || 'push')) camP = JZ_REG.cam[ck].plan ? JZ_REG.cam[ck].plan(new JzRng(jzHash(c.seed, 37)), st) : {};
        try { JZ_REG.cam[ck].apply({ ctx: ctx, comp: T, nul: nul, content: content, P: camP, W: CW, H: CH, u: cu, cut: c, fx: FXV, sc: sc }, camP); }
        catch (e4) { jzWarn('cam ' + ck + ': ' + e4.toString() + (e4.line ? ' (line ' + e4.line + ')' : '')); }
        return CL;
    }

    cut.dur = cut.end - cut.start;
    var label = jzPad(ci + 1, 3) + ' ' + String(cut.text || cut.layout).substr(0, 16);
    var cdur = Math.max(cut.dur, 1 / fps) + 1.0;
    var wc = app.project.items.addComp(label, W, H, 1, cdur, fps);
    if (folder) wc.parentFolder = folder;
    var bgL = wc.layers.addSolid(jzHex(sc.bg), 'JZ BG', W, H, 1, cdur);
    if (!KEY) jzBgLift(bgL, sc, W, H);
    if (paperAmt > 0.05 && FXV.texture > 0.05 && !LIGHT) {
        var pp = wc.layers.addSolid([0.5, 0.5, 0.5], 'JZ Paper', W, H, 1, cdur);
        var pn = jzEffect(pp, 'ADBE Fractal Noise', 'JZ Paper Noise'); jzEP(pn, 4, 60);
        // the browser's paper is a faint fibre texture: keep the overlay light, fainter still on dark schemes
        pp.blendingMode = BlendingMode.OVERLAY; jzXf(pp, 'ADBE Opacity').setValue((jzLum(sc.bg) < 0.4 ? 6 : 12) * paperAmt);
    }
    var bk = !KEY && cut.bg && cut.bg !== 'none' ? jzFallback('bg', cut.bg, null) : null;
    if (bk) {
        var bctx = { comp: wc, W: W, H: H, u: u, sc: sc, st: st, fx: FXV, cut: cut, plan: plan, P: cut.bgP || {} };
        try { JZ_REG.bg[bk].build(bctx, bctx.P); } catch (e3) { jzWarn('bg ' + bk + ': ' + e3.toString() + (e3.line ? ' (line ' + e3.line + ')' : '')); }
    }
    // 中央を空ける: the cut lives in its side band, its companion (the other side) in the other band
    var parts = [[cut, plan.centerFree && cut.zone ? cut.zone : null]];
    if (plan.centerFree && cut.companion && cut.companion.zone) parts.push([cut.companion, cut.companion.zone]);
    var mainStage = null, mainContent = null;
    for (var pi = 0; pi < parts.length; pi++) {
        var c = parts[pi][0], Z = parts[pi][1];
        c.dur = c.end - c.start;
        var CW = Z ? Z.w : W, CH = Z ? Z.h : H, cu = Z ? CH / 1080 : u, T = wc;
        if (Z) { T = app.project.items.addComp(label + (pi ? ' side' : ' stage'), CW, CH, 1, cdur, fps); if (folder) T.parentFolder = folder; }
        var CL = buildContent(c, T, CW, CH, cu, label + (pi ? ' side' : ''), cdur);
        if (Z) { var SL = wc.layers.add(T); SL.name = (pi ? 'side (' : 'stage (') + (Z.side || 'side') + ')'; SL.startTime = Math.max(0, c.start - cut.start); jzXf(SL, 'ADBE Position').setValue([Z.x + CW / 2, Z.y + CH / 2]); }
        if (!pi) { mainStage = Z ? T : null; mainContent = CL; }
    }
    return { cut: cut, comp: wc, sc: sc, stage: mainStage, content: mainContent };
}

function jzCollectSubComps(rootComp) {
    var out = [], seen = {}, todo = [rootComp], C, i, L;
    while (todo.length) {
        C = todo.pop();
        if (!C || seen[C.id]) continue;
        seen[C.id] = true;
        out.push(C);
        for (i = 1; i <= C.numLayers; i++) {
            L = C.layer(i);
            try { if (L.source && (L.source instanceof CompItem)) todo.push(L.source); } catch (e) {}
        }
    }
    return out;
}

// Replace only cut ci's wrapper precomp inside an existing JIZURA main comp (fast live iteration from the CEP panel).
function jzPatchCut(comp, folder, plan, ci, opt) {
    opt = opt || {};
    try { if (app.project && app.project.expressionEngine === 'extendscript') app.project.expressionEngine = 'javascript-1.0'; } catch (ee) {}
    JZLOG = []; JZ_FALLBACKS = 0; JZ_FALLBACK_KEYS = []; JZ_FONT_MISSING = {}; JZ_FONT_NOAPI = false;
    var cuts = (plan && plan.cuts) || [];
    if (!comp || !(ci >= 0 && ci < cuts.length)) return { ok: false, reason: 'range' };
    var cut = cuts[ci];
    if (!(cut.end > cut.start)) return { ok: false, reason: 'empty' };
    jzSetLang(plan.lang || (typeof jzDetectLang === 'function' ? jzDetectLang(plan) : 'ja'));
    var validCuts = 0;
    for (var vi = 0; vi < cuts.length; vi++) if (cuts[vi] && cuts[vi].end > cuts[vi].start) validCuts++;
    var tag = 'JZ_CUT_' + ci + ';', pref = jzPad(ci + 1, 3) + ' ';
    var WL = null, taggedTotal = 0, prefixTotal = 0, i, L, cm, nm;
    for (i = 1; i <= comp.numLayers; i++) {
        L = comp.layer(i);
        var isCompSrc = false;
        try { isCompSrc = !!(L.source && (L.source instanceof CompItem)); } catch (e0) { isCompSrc = false; }
        if (!isCompSrc) continue;
        nm = String(L.name || '');
        if (nm.indexOf('JZ ') === 0) continue;
        cm = ''; try { cm = String(L.comment || ''); } catch (e1) { cm = ''; }
        if (cm.indexOf('JZ_CUT_') >= 0) {
            taggedTotal++;
            if (!WL && cm.indexOf(tag) >= 0) WL = L;
        }
        if (/^\d\d\d /.test(nm)) {
            prefixTotal++;
            if (!WL && cm.indexOf('JZ_CUT_') < 0 && nm.indexOf(pref) === 0) WL = L;
        }
    }
    var knownCount = taggedTotal > 0 ? taggedTotal : prefixTotal;
    if (knownCount > 0 && knownCount !== validCuts) return { ok: false, reason: 'count', compCuts: knownCount, planCuts: validCuts };
    if (!WL) return { ok: false, reason: 'missing' };
    var ext = 0;
    if (ci + 1 < cuts.length) {
        var nxt = cuts[ci + 1], tk = nxt.trans ? jzFallback('trans', nxt.trans, null) : null;
        if (tk && Math.abs(cut.end - nxt.start) <= 0.06) {
            var nxtDur = Math.max(0.1, (nxt.end - nxt.start) * 0.6);
            ext = jzClamp(nxt.transDur || jzMeta('trans', tk).dur || 0.35, 0.08, nxtDur);
        }
    }
    var oldWc = WL.source;
    if (Math.abs(WL.startTime - cut.start) > 0.02 || Math.abs(WL.outPoint - Math.min(WL.startTime + oldWc.duration, cut.end + ext)) > 0.04) {
        return { ok: false, reason: 'timing' };
    }
    if (!folder) { try { folder = oldWc.parentFolder || null; } catch (ef) { folder = null; } }
    var oldTree = jzCollectSubComps(oldWc);
    var built = jzBuildCutWrapper(plan, ci, folder, opt, comp.width, comp.height, comp.frameRate);
    if (!built) return { ok: false, reason: 'build' };
    var newWc = built.comp;

    var newName = (jzPad(ci + 1, 3) + ' ' + (cut.text || '')).substr(0, 24);
    for (i = 1; i <= comp.numLayers; i++) {
        L = comp.layer(i);
        var same = false;
        try { same = !!(L.source && (L.source === oldWc || L.source.id === oldWc.id)); } catch (es) { same = false; }
        if (!same) continue;
        var st0 = L.startTime, ip0 = L.inPoint, op0 = L.outPoint;
        L.replaceSource(newWc, false);
        if (L === WL) {
            L.startTime = cut.start;
            L.inPoint = cut.start;
            L.outPoint = Math.min(cut.start + newWc.duration, cut.end + ext);
            L.name = newName;
            try { L.comment = tag; } catch (ec) {}
        } else {
            L.startTime = st0;
            L.inPoint = ip0;
            L.outPoint = Math.min(st0 + newWc.duration, op0);
        }
    }
    if (!opt.light && plan.events && plan.events.length) {
        var fx0 = plan.fx || {}, FXV0 = { motion: fx0.motion == null ? 0.7 : fx0.motion, glitch: fx0.glitch == null ? 0.5 : fx0.glitch, decor: fx0.decor == null ? 0.5 : fx0.decor, texture: fx0.texture == null ? 0.6 : fx0.texture, chroma: fx0.chroma == null ? 0.7 : fx0.chroma };
        var wEntry = { cut: built.cut, layer: WL, comp: newWc, sc: built.sc, stage: built.stage, content: built.content };
        var fctx0 = { comp: comp, W: comp.width, H: comp.height, u: comp.height / 1080, st: plan.style, fx: FXV0, plan: plan, fps: comp.frameRate, wraps: [wEntry] };
        var IN_WRAP_FX = { rgbSplit: 1, xrLongShadow: 1, xrCrossFringe: 1 };
        for (var ei = 0; ei < plan.events.length; ei++) {
            var ev0 = plan.events[ei], fk0 = jzFallback('fx', ev0.type, null);
            if (!fk0 || !IN_WRAP_FX[fk0] || !JZ_REG.fx[fk0]) continue;
            if (ev0.t + Math.max(ev0.dur || 0, 1 / 24) < cut.start - 0.05 || ev0.t > cut.end + 0.05) continue;
            var eObj = { t: ev0.t, type: fk0, amp: ev0.amp || 1, dur: Math.max(ev0.dur || 0, 1 / 24), seed: jzHash(ev0.t, ev0.type) % 100000, sc: built.sc };
            try { JZ_REG.fx[fk0].build(fctx0, eObj); } catch (efx) { jzWarn('fx ' + fk0 + ': ' + efx.toString()); }
        }
    }
    try { jzTidyTree(newWc); } catch (et) { jzWarn('tidy: ' + et.toString()); }
    for (i = 0; i < oldTree.length; i++) {
        if (oldTree[i] !== newWc) { try { oldTree[i].remove(); } catch (er) {} }
    }
    try { comp.time = cut.start + Math.min(0.35, (cut.end - cut.start) * 0.45); comp.openInViewer(); } catch (evw) {}
    return { ok: true, comp: comp, folder: folder, layerName: WL.name };
}

function jzBuild(plan, opt) { var job = jzBuildStart(plan, opt); while (!job.finished) job.step(null); return job.comp; }
function jzBuildStart(plan, opt) {
    opt = opt || {};
    try { if (app.project && app.project.expressionEngine === 'extendscript') app.project.expressionEngine = 'javascript-1.0'; } catch (ee) {}
    JZLOG = []; JZ_FALLBACKS = 0; JZ_FALLBACK_KEYS = []; JZ_FONT_MISSING = {}; JZ_FONT_NOAPI = false;
    jzSetLang(plan.lang || (typeof jzDetectLang === 'function' ? jzDetectLang(plan) : 'ja'));   // 歌詞の言語 → faces
    var W = opt.width || plan.width || 1920, H = opt.height || plan.height || 1080, fps = plan.fps || 24, D = Math.max(1, plan.duration || 10);
    var st = plan.style, fx = plan.fx || {}, roles = opt.roles || JZ_ROLE_DEFAULT;
    var title = String(plan.title || 'lyric').substr(0, 20);
    var comp = app.project.items.addComp('JIZURA ' + title, W, H, 1, D, fps);
    // edges uncovered by glitch shifts show the scheme background (the browser redraws over the old frame) instead of black
    try { comp.bgColor = plan.keyBg ? [0, 0, 0] : jzHex(st.schemes[0].bg); } catch (eb) {}
    var folder = app.project.items.addFolder('JIZURA ' + title + ' cuts');
    var u = H / 1080;
    var schemes = st.schemes, cuts = plan.cuts || [];
    var FXV = { motion: fx.motion == null ? 0.7 : fx.motion, glitch: fx.glitch == null ? 0.5 : fx.glitch, decor: fx.decor == null ? 0.5 : fx.decor, texture: fx.texture == null ? 0.6 : fx.texture, chroma: fx.chroma == null ? 0.7 : fx.chroma };
    function schemeOf(c) { return schemes[(c.scheme || 0) % schemes.length] || schemes[0]; }
    // 軽量 (opt.light): no colour-shift ghosts, no paper noise, no bloom / grain / slice warp / zoom blur, and no screen
    // effects that duplicate the picture — plays back several times faster in After Effects
    var LIGHT = !!opt.light;
    // 合成用の背景: the plan's style is already white-on-black; no lift / paper / background graphic / vignette,
    // the finished comp is made monochrome (Tint) and — for green — screened onto #00FF00
    var KEY = (plan.keyBg === 'green' || plan.keyBg === 'black') ? plan.keyBg : null;

    // ---------- base background (visible between cuts)
    var base = comp.layers.addSolid(jzHex(schemes[0].bg), 'JZ Background', W, H, 1, D);
    if (!KEY) jzBgLift(base, schemes[0], W, H);

    // ---------- cuts
    var wraps = [];
    function buildCut(ci) {
        var cut = cuts[ci];
        if (!(cut.end > cut.start)) return;
        var built = jzBuildCutWrapper(plan, ci, folder, opt, W, H, fps);
        if (!built) return;
        var WL = comp.layers.add(built.comp);
        WL.startTime = cut.start; WL.inPoint = cut.start; WL.outPoint = cut.end;
        WL.name = (jzPad(ci + 1, 3) + ' ' + (cut.text || '')).substr(0, 24);
        try { WL.comment = 'JZ_CUT_' + ci + ';'; } catch (ec) {}
        wraps.push({ cut: cut, layer: WL, comp: built.comp, sc: built.sc, stage: built.stage, content: built.content });
    }
    function finishTrans() {
        // ---------- cut-to-cut transitions (the previous wrapper holds its last state under the new one)
        for (var wi = 1; wi < wraps.length; wi++) {
            var B = wraps[wi], A = wraps[wi - 1], tk = B.cut.trans ? jzFallback('trans', B.cut.trans, null) : null;
            if (!tk || Math.abs(A.cut.end - B.cut.start) > 0.06) continue;
            var td = jzClamp(B.cut.transDur || jzMeta('trans', tk).dur || 0.35, 0.08, Math.max(0.1, B.cut.dur * 0.6));
            A.layer.outPoint = B.cut.start + td;
            var tctx = { comp: comp, W: W, H: H, u: u, A: A.layer, B: B.layer, t0: B.cut.start, dur: td, P: B.cut.transP || {}, sc: B.sc, scPrev: A.sc, st: st, fx: FXV, cut: B.cut, prev: A.cut, fps: fps };
            try { JZ_REG.trans[tk].build(tctx); } catch (e5) { jzWarn('trans ' + tk + ': ' + e5.toString() + (e5.line ? ' (line ' + e5.line + ')' : '')); }
        }

        // ---------- HUD
        if (plan.hud && opt.hud !== false) jzHUD(comp, plan, schemes[0], roles);

        // ---------- global FX (top adjustment layer)
        var fxL = comp.layers.addSolid([1, 1, 1], 'JZ FX', W, H, 1, D); fxL.adjustmentLayer = true;
        if (fx.onTwos !== false && (fx.koma == null || fx.koma > 0)) { var pt = jzEffect(fxL, 'ADBE Posterize Time', 'JZ Koma'); jzEP(pt, 1, fx.koma > 0 ? fx.koma : 12); }
        var tr = jzEffect(fxL, 'ADBE Geometry2', 'JZ Shake');
        jzEX(tr, 2, 'var ev=' + jzEventsArr(plan, 'shake') + ';var s=0;for(var i=0;i<ev.length;i++){var dt=(time-ev[i][0])*24;if(dt>=0&&dt<14)s+=ev[i][1]*Math.pow(0.62,dt);}seedRandom(Math.floor(time*12),true);[value[0]+random(-1,1)*s*16*' + jzN(u) + ',value[1]+random(-1,1)*s*11*' + jzN(u) + ']');
        if (!LIGHT) {
        var ww = jzEffect(fxL, 'ADBE Wave Warp', 'JZ Slice Glitch');
        jzEP(ww, 1, 2); jzEP(ww, 4, 0); jzEP(ww, 5, 0); jzEP(ww, 6, 1);
        jzEX(ww, 2, 'var ev=' + jzEventsArr(plan, 'slice') + ';var h=0;for(var i=0;i<ev.length;i++){var dt=time-ev[i][0];if(dt>=0&&dt<ev[i][2])h=Math.max(h,ev[i][1]);}posterizeTime(24);seedRandom(Math.floor(time*24),true);h>0?h*thisComp.width*0.05*random(0.4,1):0');
        jzEX(ww, 3, 'posterizeTime(24);seedRandom(Math.floor(time*24)+7,true);random(thisComp.height*0.02,thisComp.height*0.12)');
        jzEX(ww, 7, 'posterizeTime(24);seedRandom(Math.floor(time*24)+11,true);random(0,360)');
        }
        var rb = LIGHT ? null : jzEffect(fxL, 'CC Radial Blur', 'JZ Zoom Hit');
        jzEX(rb, 2, 'var ev=' + jzEventsArr(plan, 'zoom') + ';var a=0;for(var i=0;i<ev.length;i++){var dt=time-ev[i][0];if(dt>=0&&dt<ev[i][2])a=Math.max(a,ev[i][1]*(1-dt/ev[i][2]));}a*30');
        var iv = jzEffect(fxL, 'ADBE Invert', 'JZ Invert Hit');
        jzEX(iv, 2, 'var ev=' + jzEventsArr(plan, 'invert') + ';var on=false;for(var i=0;i<ev.length;i++){var dt=time-ev[i][0];if(dt>=0&&dt<ev[i][2])on=true;}on?0:100');
        var glowAmt = (st.glow || 0.6) * FXV.texture;
        if (glowAmt > 0.05 && !LIGHT) { var gl = jzEffect(fxL, 'ADBE Glo2', 'JZ Bloom'); jzEP(gl, 2, 70); jzEP(gl, 3, 60 * u); jzEP(gl, 4, 0.35 * glowAmt); }
        var gr = (st.texture && st.texture.grain || 0) * FXV.texture;
        if (gr > 0.02 && !LIGHT) { var nz = jzEffect(fxL, 'ADBE Noise', 'JZ Grain'); jzEP(nz, 1, 5 * gr); jzEP(nz, 2, 0); }

    }
    var evs = plan.events || [], fctx = { comp: comp, W: W, H: H, u: u, st: st, fx: FXV, plan: plan, fps: fps, wraps: wraps };
    var HEAVY_FX = { strobe: 1, rgbSplit: 1, radialChroma: 1, echoFrames: 1, kaleido: 1, perspectiveTilt: 1,
        kzKnockSmear: 1, kzBulldoze: 1,
        // 追加分2: effects that duplicate the picture or the lyric
        xrQuadCycle: 1, xrAccordion: 1, xrLongShadow: 1, xrWaterMirror: 1, xrSwingEcho: 1, xrBandRepeat: 1, xrNested: 1, xrThumbRow: 1, xrLoupe: 1, xrCrossFringe: 1, xrTapeCrease: 1 };
    function buildEvent(ei) {
        var ev = evs[ei], fk = jzFallback('fx', ev.type, null);
        if (!fk || JZ_REG.fx[fk].builtin || (LIGHT && HEAVY_FX[fk])) return;
        var e1 = { t: ev.t, type: fk, amp: ev.amp || 1, dur: Math.max(ev.dur || 0, 1 / 24), seed: jzHash(ev.t, ev.type) % 100000, sc: schemeOf(jzCutAtTime(cuts, ev.t) || cuts[0] || { scheme: 0 }) };
        try { JZ_REG.fx[fk].build(fctx, e1); } catch (e6) { jzWarn('fx ' + fk + ': ' + e6.toString() + (e6.line ? ' (line ' + e6.line + ')' : '')); }
    }
    function finish() {
        // ---------- flash + vignette
        var fl = comp.layers.addSolid(jzHex(jzLum(schemes[0].bg) < 0.5 ? schemes[0].fg : '#ffffff'), 'JZ Flash', W, H, 1, D);
        jzSetExpr(jzXf(fl, 'ADBE Opacity'), 'var ev=' + jzEventsArr(plan, 'flash') + ';var o=0;for(var i=0;i<ev.length;i++){var dt=time-ev[i][0];if(dt>=0&&dt<ev[i][2])o=Math.max(o,Math.pow(1-dt/ev[i][2],1.5)*92);}o');
        var vg = KEY ? null : comp.layers.addSolid([0, 0, 0], 'JZ Vignette', W, H, 1, D);
        if (vg) try {
            var m = vg.property('ADBE Mask Parade').addProperty('ADBE Mask Atom');
            m.property('ADBE Mask Shape').setValue(jzCircleShape(W / 2, H / 2, Math.max(W, H) * 0.62));
            m.inverted = true; m.property('ADBE Mask Feather').setValue([H * 0.5, H * 0.5]);
            jzXf(vg, 'ADBE Scale').setValue([100, 100 * H / W * 1.6]);
        } catch (e7) { jzWarn('vignette: ' + e7.toString()); }
        if (vg) jzXf(vg, 'ADBE Opacity').setValue(32 * FXV.texture);
        if (KEY) {
            var km = comp.layers.addSolid([1, 1, 1], 'JZ Key Mono', W, H, 1, D); km.adjustmentLayer = true;
            jzEffect(km, 'ADBE Tint', 'JZ Key Mono');
            if (KEY === 'green') { var kg = comp.layers.addSolid([0, 1, 0], 'JZ Key Green', W, H, 1, D); kg.blendingMode = BlendingMode.SCREEN; }
        }
        var fv = plan.fadeOut && plan.fadeOut.video > 0 ? Math.min(D, plan.fadeOut.video) : 0;
        if (fv > 0.01) {
            var fo = comp.layers.addSolid(KEY === 'green' ? [0, 1, 0] : [0, 0, 0], 'JZ Fade Out', W, H, 1, D);
            var fv0 = Math.max(0, D - fv); fo.inPoint = fv0; fo.outPoint = D;
            jzSetExpr(jzXf(fo, 'ADBE Opacity'), 'var u=Math.max(0,Math.min(1,(time-' + jzN(fv0) + ')/' + jzN(fv) + '));u*u*(3-2*u)*100');
        }

        // no hidden leftovers anywhere in what was built (track mattes stay: After Effects keeps a matte's own video off)
        try { jzTidyTree(comp); } catch (et) { jzWarn('tidy: ' + et.toString()); }

        // audio layer (optional)
        if (opt.audioItem) {
            try {
                var au = comp.layers.add(opt.audioItem); au.startTime = opt.audioStart || 0; au.moveToEnd();
                var fa = plan.fadeOut && plan.fadeOut.audio > 0 ? Math.min(D, plan.fadeOut.audio) : 0;
                if (fa > 0.01) {
                    var alv = au.property('ADBE Audio Group') && au.property('ADBE Audio Group').property('ADBE Audio Levels');
                    if (alv) jzSetExpr(alv, 'var u=Math.max(0,Math.min(1,(' + jzN(D) + '-time)/' + jzN(fa) + ')),db=u<=0.0001?-192:20*Math.log(u)/Math.LN10;[value[0]+db,value[1]+db]');
                }
            } catch (e8) { jzWarn('audio: ' + e8.toString()); }
        }
        comp.openInViewer();
    }
    var job = { comp: comp, folder: folder, total: cuts.length, done: 0, events: evs.length, eventsDone: 0, phase: 'cuts', cancelled: false, finished: false };
    job.step = function (ms) {
        var t0 = new Date().getTime();
        function more() { return ms == null || new Date().getTime() - t0 < ms; }
        if (job.phase === 'cuts') {
            while (job.done < cuts.length && !job.cancelled) { buildCut(job.done); job.done++; if (!more()) return job; }
            job.phase = 'trans';
        }
        if (job.phase === 'trans') { finishTrans(); job.phase = 'events'; if (!more()) return job; }
        if (job.phase === 'events') {
            while (job.eventsDone < evs.length && !job.cancelled) { buildEvent(job.eventsDone); job.eventsDone++; if (!more()) return job; }
            finish(); job.phase = 'done'; job.finished = true;
        }
        return job;
    };
    return job;
}
function jzCutAtTime(cuts, t) { for (var i = cuts.length - 1; i >= 0; i--) if (t >= cuts[i].start - 1e-6 && t < cuts[i].end) return cuts[i]; return null; }
// scheme background: radial "lift" like the browser (Gradient Ramp on the solid)
function jzBgLift(L, sc, W, H) {
    var lift = jzLum(sc.bg) < 0.5 ? 0.045 : 0.1, b = jzHex(sc.bg);
    var c1 = [Math.min(1, b[0] + lift), Math.min(1, b[1] + lift), Math.min(1, b[2] + lift)];
    var ramp = jzEffect(L, 'ADBE Ramp', 'JZ BG Lift');
    jzEP(ramp, 1, [W / 2, H * 0.45]); jzEP(ramp, 2, c1); jzEP(ramp, 3, [W, H]); jzEP(ramp, 4, b); jzEP(ramp, 5, 2);
}

function jzHUD(comp, plan, sc, roles) {
    var W = comp.width, H = comp.height, m = Math.round(H * 0.045), L = H * 0.035, fs = Math.max(10, H * 0.016);
    var ctx = { comp: comp, W: W, H: H, sc: sc, roles: roles, cut: { dur: plan.duration, outDur: 0.2, inDur: 0.3, seed: 1 } };
    var S = jzShapeLayer(ctx, 'HUD frame', 0, 0), g = jzGrp(S);
    jzAddPath(g, [[m, m + L], [m, m], [m + L, m]], false); jzAddPath(g, [[W - m - L, m], [W - m, m], [W - m, m + L]], false);
    jzAddPath(g, [[m, H - m - L], [m, H - m], [m + L, H - m]], false); jzAddPath(g, [[W - m - L, H - m], [W - m, H - m], [W - m, H - m - L]], false);
    jzAddStroke(g, sc.sub, 1.4, 90);
    jzText(ctx, (plan.title || 'UNTITLED') + (plan.artist ? ' / ' + plan.artist : ''), { font: 'gothic_med', size: fs, color: sc.sub, x: m + L * 0.6, y: m + L * 0.9, align: 'left', track: 0.12 });
    var rec = jzText(ctx, 'REC', { font: 'mono', size: fs, color: sc.sub, x: W - m - L * 2.2, y: m + L * 0.9, align: 'left', track: 0.1 });
    var dot = jzShapeLayer(ctx, 'REC dot', W - m - L * 2.6, m + L * 0.9), gd = jzGrp(dot); jzAddEllipse(gd, fs * 0.64, fs * 0.64); jzAddFill(gd, sc.accent);
    jzSetExpr(jzXf(dot, 'ADBE Opacity'), 'Math.floor(time*6)%2===0?100:0');
    var tc = jzText(ctx, '00:00:00:00', { font: 'mono', size: fs, color: sc.sub, x: m + L * 0.6, y: H - m - L * 0.9, align: 'left', track: 0.1 });
    try { tc.property('ADBE Text Properties').property('ADBE Text Document').expression = 'timeToTimecode(time)'; } catch (e) {}
    var starts = []; for (var i = 0; i < (plan.lines || []).length; i++) starts.push(jzN(plan.lines[i].start));
    var lc = jzText(ctx, 'LYRIC 00/00', { font: 'mono', size: fs, color: sc.sub, x: W - m - L * 0.6, y: H - m - L * 0.9, align: 'right', track: 0.1 });
    try { lc.property('ADBE Text Properties').property('ADBE Text Document').expression = 'var ls=[' + starts.join(',') + '];var n=0;for(var i=0;i<ls.length;i++)if(time>=ls[i])n=i+1;"LYRIC "+("0"+n).slice(-2)+"/"+("0"+ls.length).slice(-2)'; } catch (e2) {}
    var bar = jzShapeLayer(ctx, 'HUD progress', 0, 0), gb = jzGrp(bar);
    jzAddPath(gb, [[W * 0.3, H - m - L * 0.9], [W * 0.7, H - m - L * 0.9]], false); jzAddStroke(gb, sc.accent, 2);
    jzAddTrimPaths(gb, 'linear(time,0,thisComp.duration,0,100)');
}

// ---------------------------------------------------------------- tidy: remove hidden / main-pass-only leftovers
// index of the layer used as track matte by layer i (0 = none): AE 23+ trackMatteLayer, else the legacy "layer above"
function jzMatteIndex(C, i) {
    var L = C.layer(i);
    try { if (L.trackMatteLayer) return L.trackMatteLayer.index; } catch (e) {}
    try { if (L.trackMatteType && L.trackMatteType !== TrackMatteType.NO_TRACK_MATTE && i > 1) return i - 1; } catch (e2) {}
    return 0;
}
// ghost = the ghost copy of a content comp: also drop the jzNoGhost() layers. A dropped layer that another kept layer still needs
// stays: as a track matte it keeps its video off (After Effects' own rule for mattes); as a parent it stays on at 0 % opacity.
function jzTidyComp(C, ghost) {
    var n = C.numLayers, i, cand = [], keep = [], par = [], mat = [], changed = true, L;
    for (i = 1; i <= n; i++) {
        L = C.layer(i); par[i] = 0; mat[i] = jzMatteIndex(C, i);
        try { if (L.parent) par[i] = L.parent.index; } catch (e) {}
        var hidden = false; try { hidden = !L.enabled; } catch (e1) {}
        cand[i] = hidden || (ghost && jzIsNoGhost(L));
    }
    for (i = 1; i <= n; i++) if (cand[i] && mat[i]) cand[mat[i]] = true;      // a matte goes with the layer it cuts
    for (i = 1; i <= n; i++) keep[i] = !cand[i];
    while (changed) {
        changed = false;
        for (i = 1; i <= n; i++) if (keep[i]) {
            if (par[i] && !keep[par[i]]) { keep[par[i]] = true; changed = true; }
            if (mat[i] && !keep[mat[i]]) { keep[mat[i]] = true; changed = true; }
        }
    }
    var isMatte = [];
    for (i = 1; i <= n; i++) if (keep[i] && mat[i]) isMatte[mat[i]] = true;
    for (i = n; i >= 1; i--) {
        L = C.layer(i);
        if (!keep[i]) { try { L.remove(); } catch (e2) { jzWarn('tidy remove: ' + e2.toString()); } continue; }
        if (!cand[i] || isMatte[i]) continue;
        // kept only as a parent: visible switch on, nothing drawn
        try { L.enabled = true; var op = L.property('ADBE Transform Group').property('ADBE Opacity'); try { op.expression = ''; } catch (e3) {} op.setValue(0); } catch (e4) { jzWarn('tidy parent: ' + e4.toString()); }
    }
}
function jzTidyTree(comp) {
    var seen = {}, todo = [comp], C, i, L;
    while (todo.length) {
        C = todo.pop();
        if (!C || seen[C.id]) continue;
        seen[C.id] = true;
        jzTidyComp(C, / ghost$/.test(C.name));
        for (i = 1; i <= C.numLayers; i++) { L = C.layer(i); try { if (L.source && L.source instanceof CompItem) todo.push(L.source); } catch (e) {} }
    }
}
