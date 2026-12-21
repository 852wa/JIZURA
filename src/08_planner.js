/* ============================================================
   JIZURA — planner: lyrics -> lines -> chunks -> timed cuts + events
   ============================================================ */
(() => {
'use strict';

J.SAMPLE_LYRICS = `夜明けの色を/覚えてる
ほどけた声が遠くで鳴った
ねえ、まだ間に合うかな
*透明*なままじゃ終われない!`;

J.defaultProject = () => ({
  version: 1,
  timingOrder: 2,                 // lyric lines keep their written order around LRC-tagged lines (v0.10)
  themeId: null,                  // おまかせのテーマ (J.THEMES key) — only おまかせ reads it
  title: '', artist: '',
  lyrics: J.SAMPLE_LYRICS,
  style: 'noir', mood: null,
  extra: false,                   // random picks may use the parts added after the first version (追加分)
  wa: true,                       // …and the 和風 motifs (提灯・障子・家紋…) — applied after 'extra'
  horror: false,                  // parts sets (independent of 'extra'): ホラー (also enables the ホラー mood)
  typo: true,                     // 文字PV系 typographic parts
  kinetic: true,                  // キネティック parts
  extra2: false,                  // 追加分2: the parts added in v0.12 (themed ones also need their own set's switch)
  lang: 'auto',                   // 歌詞の言語: 'auto' | 'ja' | 'zh-Hant' | 'zh-Hans' | 'ko' — picks the faces each font key is drawn with
  keyBg: 'off',                   // 合成用の背景: 'off' | 'green' (グリーンバック) | 'black' (ブラックバック)
  unify: false,                   // 統一感: part palettes, repeats shown the same way, キメ, モーフ, 太さ
  typeset: false,                 // 文字整列: kana tracking, small particles / big first character, Latin sizing, 0.2 s lead, restraint
  centerDir: 'tb',                // 中央を空ける on tall frames: 'tb' = top / bottom, 'lr' = left / right
  centerFree: false,              // 中央を空ける: lay the cuts out in side bands (left / right or top / bottom) around a character
  seed: 20260922,
  aspect: '16:9', res: 1080, fps: 24,
  fx: { motion: 0.7, glitch: 0.55, chroma: 0.7, decor: 0.5, density: 0.55, texture: 0.6, flash: true, onTwos: true, koma: 12, hud: 'auto', bgSwitch: 0.35, hideNo: false, hideTime: false },
  enabled: Object.fromEntries(J.GROUP_KEYS.map(g => [g, Object.fromEntries(J.order(g).map(k => [k, true]))])),
  timing: { bpm: 0, offset: 0.4, snap: true, tail: 0.9, lastDur: 0, tailFixed: false, lineTimes: {}, lineScale: 1 },
  fadeOut: { video: 0, audio: 0 },
  overrides: {},
  locks: { tech: {}, params: {} },   // groups and values Randomize / Shuffle must not change (UI side only)
  colors: { enabled: false },
  fonts: {},
});

/* the original (After Effects-implemented) sets, captured before any expression pack registers */
J.CORE_ORDER = { layout: J.LAYOUT_ORDER.slice(), enter: J.ENTER_ORDER.slice(), exit: J.EXIT_ORDER.slice(), hold: J.HOLD_ORDER.slice(), decor: J.DECOR_ORDER.slice() };

/* animation step length: 'koma' = drawings per second on a 24fps timebase (12 = on twos, 8 = on threes, 0 = every output frame) */
J.komaOf = fx => (fx.koma != null ? +fx.koma : (fx.onTwos === false ? 0 : 12));
J.stepDur = (fx, fps) => { const k = J.komaOf(fx); return k > 0 ? 1 / k : 1 / (fps || 24); };

/* ---------------- lyric parsing ---------------- */
J.parseLyrics = (raw) => {
  const lines = []; const meta = {};
  let pendingGap = false;
  const rows = String(raw || '').replace(/\r/g, '').split('\n');
  for (let ri = 0; ri < rows.length; ri++) {
    const s0 = rows[ri].trim();
    if (!s0) { if (lines.length) pendingGap = true; continue; }
    if (s0.startsWith('#')) continue;
    const mm = s0.match(/^\[(ti|ar|al|by|offset):(.*)\]$/i);
    if (mm) { meta[mm[1].toLowerCase()] = mm[2].trim(); continue; }
    let s = s0; const times = [];
    let m;
    while ((m = s.match(/^\[(\d+):(\d+(?:[.:]\d+)?)\]/))) { times.push(+m[1] * 60 + parseFloat(m[2].replace(':', '.'))); s = s.slice(m[0].length); }
    s = s.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').trim();      // word time tags of enhanced LRC are not lyrics
    // 間奏: [間奏] / [間奏 8] (8 seconds) — also [interlude] [inst] [间奏] [간주]; no lyrics, only background and decorations
    const im = s.match(/^\[\s*(間奏|间奏|interlude|instrumental|inst|간주)(?:\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:s|sec|秒|초)?)?\s*\]$/i);
    if (im) {
      const base = { text: '', interlude: true, secs: im[2] ? parseFloat(im[2]) : null, note: null, impact: false, emph: [], manual: null, gapBefore: pendingGap, src: ri };
      pendingGap = false;
      if (times.length) times.forEach(t => lines.push(Object.assign({}, base, { lrc: t })));
      else lines.push(Object.assign({}, base, { lrc: null }));
      continue;
    }
    let note = null;
    const bar = s.indexOf('|');
    if (bar >= 0) { note = s.slice(bar + 1).trim() || null; s = s.slice(0, bar).trim(); }
    let impact = false;
    if (/[!！]$/.test(s) && s.length > 1 && /!$/.test(s)) { impact = true; s = s.slice(0, -1).trim(); }
    const emph = [];
    s = s.replace(/\*([^*]+)\*/g, (_, w) => { emph.push(w); return w; });
    let manual = null;
    if (s.includes('/')) {
      manual = s.split('/').map(x => x.trim()).filter(Boolean);
      const latin = manual.some(x => /[A-Za-z]/.test(x));
      s = manual.join(latin ? ' ' : '');
    }
    if (!s) continue;
    const base = { text: s, note, impact, emph, manual, gapBefore: pendingGap, src: ri };
    pendingGap = false;
    if (times.length) times.forEach(t => lines.push(Object.assign({}, base, { lrc: t })));
    else lines.push(Object.assign({}, base, { lrc: null }));
  }
  // LRC: order by time. A line without a tag (an interlude, a line added by hand) stays right after the line it
  // follows in the text — it used to be moved to the very end.
  if (lines.some(l => l.lrc != null)) {
    let key = -1, k = 0;
    lines.forEach(l => { if (l.lrc != null) { key = l.lrc; k = 0; l._key = l.lrc; } else l._key = key + 1e-6 * ++k; });
    lines.sort((a, b) => a._key - b._key);
    lines.forEach(l => { delete l._key; });
  }
  return { lines, meta };
};
/* lyric text edited: old line index -> new line index (null: the line is gone). Lines with the same words are matched first;
   between them the changed lines pair up in order, so rewording a line keeps what was set for it. null = nothing moves */
J.mapLines = (before, after) => {
  const key = l => (l.interlude ? '\u0001' : l.text), a = J.parseLyrics(before).lines.map(key), b = J.parseLyrics(after).lines.map(key);
  const n = a.length, m = b.length, map = new Array(n).fill(null);
  let p = 0; while (p < n && p < m && a[p] === b[p]) { map[p] = p; p++; }
  let q = 0; while (q < n - p && q < m - p && a[n - 1 - q] === b[m - 1 - q]) { map[n - 1 - q] = m - 1 - q; q++; }
  const N = n - p - q, M = m - p - q;
  if (N && M) {
    const pair = (i0, i1, j0, j1) => { for (let k = 0; i0 + k < i1 && j0 + k < j1; k++) map[p + i0 + k] = p + j0 + k; };
    if (N === M || N * M > 4e6) pair(0, N, 0, M);
    else {
      const L = Array.from({ length: N + 1 }, () => new Uint16Array(M + 1));      // longest common subsequence of the middle
      for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) L[i][j] = a[p + i] === b[p + j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      let i = 0, j = 0, i0 = 0, j0 = 0;
      while (i < N && j < M) {
        if (a[p + i] === b[p + j]) { pair(i0, i, j0, j); map[p + i] = p + j; i++; j++; i0 = i; j0 = j; }
        else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
      }
      pair(i0, N, j0, M);
    }
  }
  return n === m && map.every((v, k) => v === k) ? null : map;
};
/* the order the lyric lines had before v0.10 (untagged lines last) — used once to move saved per-line settings of old projects */
J.parseOrderV1 = (raw) => {
  const p = J.parseLyrics(raw), lines = p.lines.slice();
  if (!lines.some(l => l.lrc != null) || lines.every(l => l.lrc != null)) return null;
  const byRow = lines.map((l, i) => ({ l, i }));
  const old = byRow.slice().sort((a, b) => ((a.l.lrc ?? 1e9) - (b.l.lrc ?? 1e9)) || (a.l.src - b.l.src));
  return old.map(x => x.i);          // old index -> new index
};

/* ---------------- chunking (bunsetsu-ish) ---------------- */
const segmenters = {};   // one per lyric language (J.segLocale: ja / zh-Hant / zh-Hans / ko)
const segmenterOf = () => {
  if (typeof Intl === 'undefined' || !Intl.Segmenter) return null;
  const loc = J.segLocale ? J.segLocale() : 'ja';
  if (!(loc in segmenters)) { try { segmenters[loc] = new Intl.Segmenter(loc, { granularity: 'word' }); } catch (e) { segmenters[loc] = null; } }
  return segmenters[loc];
};
const segType = s => {
  if (/^\s+$/.test(s)) return 'S';
  if ([...s].every(c => J.isPunct(c))) return 'P';
  if ([...s].some(c => J.isKanji(c))) return 'K';
  if ([...s].every(c => J.isHira(c) || c === 'ー')) return 'H';
  if ([...s].every(c => J.isKata(c) || c === 'ー')) return 'T';
  if (/[A-Za-z0-9]/.test(s)) return 'L';
  return 'O';
};
J.segments = (text) => {
  const segmenter = segmenterOf();
  if (segmenter) return [...segmenter.segment(text)].map(x => x.segment);
  const out = []; let cur = '', ct = '';
  for (const c of text) {
    const t = segType(c);
    if (cur && t !== ct && !(ct === 'K' && t === 'H')) { out.push(cur); cur = ''; }
    cur += c; ct = t;
  }
  if (cur) out.push(cur);
  return out;
};
/* Latin / Hangul helpers: words are joined with a space, except right after a dash (never- + ending → never-ending) */
const WORDCH = /[A-Za-z\u00c0-\u024f0-9\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/;
J.isWordLike = t => /^[A-Za-z\u00c0-\u024f0-9\uac00-\ud7af'’.,!?‐–—-]+$/.test(t) && WORDCH.test(t);
J.joinWords = arr => {
  const latin = /[A-Za-z]/.test(arr.join('')), HG = /[\uac00-\ud7af]/;
  return arr.reduce((acc, w, i) => {
    if (!i) return w;
    if (/[-‐–—]$/.test(acc)) return acc + w;
    return acc + (latin || (HG.test([...acc].pop()) && HG.test([...w][0])) ? ' ' : '') + w;
  }, '');
};
/* mostly Latin letters (English, Indonesian, Vietnamese … lyrics) */
J.isLatinText = t => { const s = String(t || '').replace(/\s/g, ''); if (!s) return false; const n = (s.match(/[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/g) || []).length; return n / [...s].length >= 0.6; };

J.chunkText = (text) => {
  const segs = J.segments(text), cs = [...text];
  // each chunk remembers whether a space came before it (sp), so words split apart are joined back with that space
  const chunks = []; let cur = null, gap = false, pos = 0;
  const close = () => { if (cur && cur.s.trim()) { chunks.push({ s: cur.s.trim(), sp: cur.sp }); gap = false; } cur = null; };
  const start = (s, k) => { cur = { s, k, hasH: k === 'H', sp: gap, open: false }; };
  for (const sg of segs) {
    const at = pos; pos += [...sg].length;
    const t = segType(sg);
    if (t === 'S') { close(); gap = true; continue; }
    if (t === 'P') {
      [...sg].forEach((c, j) => {
        // an opening bracket / quote (「 『 （ “ and a " or ' that opens a quote) starts the next chunk — it never ends one
        if (J.opensAt(cs, at + j)) { if (!(cur && cur.open)) { close(); start(c, 'P'); cur.open = true; } else cur.s += c; }
        else if (cur) cur.s += c;
        else if (chunks.length) chunks[chunks.length - 1].s += c;
        else start(c, 'P');
      });
      continue;
    }
    if (!cur) { start(sg, t); continue; }
    if (cur.open) { cur.s += sg; cur.k = t; cur.hasH = t === 'H'; cur.open = false; continue; }
    if (t === 'H') {
      const len = [...sg].length;
      if (len <= 3 || (cur.k !== 'H' && !cur.hasH) || (cur.k === 'H' && [...cur.s].length + len <= 4)) { cur.s += sg; cur.hasH = true; continue; }
      close(); start(sg, 'H'); continue;
    }
    if (t === 'K' && cur.k === 'K' && !cur.hasH && [...(cur.s + sg)].length <= 6) { cur.s += sg; continue; }
    if (t === 'T' && cur.k === 'T') { cur.s += sg; continue; }
    if (t === 'L' && cur.k === 'L') { cur.s += sg; continue; }
    close(); start(sg, t);
  }
  close();
  // split very long chunks, merge lonely single kana
  const out = [];
  for (const c of chunks) {
    const n = [...c.s].length;
    if (n > 10 && J.isWordLike(c.s)) {
      // one long Latin / Hangul word: never cut inside it — only after its dashes (never-ending → never- / ending)
      const parts = c.s.split(/(?<=[-‐–—])(?=\S)/);
      parts.forEach((x, k) => out.push({ s: x, sp: k ? false : c.sp }));
    } else if (n > 10) { J.splitLines(c.s, Math.ceil(n / Math.ceil(n / 8))).split('\n').forEach((x, k) => out.push({ s: x, sp: k ? false : c.sp })); }
    else out.push(c);
  }
  for (let i = out.length - 1; i > 0; i--) {
    const a = out[i - 1].s, b = out[i].s;
    if ([...b].length !== 1 || J.isKanji(b)) continue;
    // a lone word after a sentence break (“exactly! I know,” / “But still, I wanted”) goes with the words after it
    if (out[i].sp && WORDCH.test(b) && /[.,!?;:…”’"')\]」』）]$/.test(a) && i + 1 < out.length) { out[i + 1] = { s: b + ' ' + out[i + 1].s, sp: true }; out.splice(i, 1); continue; }
    const space = WORDCH.test(b) && !/[-‐–—]$/.test(a) && (out[i].sp || WORDCH.test([...a].pop()));
    out[i - 1] = { s: a + (space ? ' ' : '') + b, sp: out[i - 1].sp }; out.splice(i, 1);
  }
  return out.length ? out.map(c => c.s) : [text];
};

/* English lyrics: cut by short phrases, not word by word (a Japanese chunk holds about as much as 2–3 English words) */
J.phraseChunks = (words) => {
  const out = []; let cur = [], letters = 0;
  const flush = () => { if (cur.length) out.push(J.joinWords(cur)); cur = []; letters = 0; };
  for (const w of words) {
    const n = (w.match(/[A-Za-z\u00c0-\u024f0-9]/g) || []).length;
    cur.push(w); letters += n;
    if (letters >= 9 || cur.length >= 3 || /[,.;:!?]["'”’)\]」』）]*$/.test(w)) flush();
  }
  flush();
  // a lone short word at the end joins the previous phrase (a Hangul / Han character counts as two letters)
  const weight = s => s.replace(/[^A-Za-z]/g, '').length + 2 * s.replace(/[^가-힯㐀-鿿]/g, '').length;
  if (out.length >= 2 && weight(out[out.length - 1]) <= 4) { const last = out.pop(); out[out.length - 1] = J.joinWords([out[out.length - 1], last]); }
  return out.length ? out : words;
};

/* ---------------- timing ---------------- */
J.computeTiming = (project, parsed, audio) => {
  const T = project.timing || {};
  const lines = parsed.lines;
  const beat = T.bpm > 0 ? 60 / T.bpm : 0;
  // fixed times: a hand-set time (typed, tapped, dragged) wins over the LRC tag; the rest is estimated
  const fixed = lines.map((l, i) => {
    const man = T.lineTimes && T.lineTimes[i] != null ? +T.lineTimes[i] : null;
    if (man != null && isFinite(man)) return Math.max(0, man);
    return l.lrc != null && isFinite(l.lrc) ? l.lrc : null;
  });
  // a fixed time may not go back past an earlier one (the saved value itself is left alone)
  let lastFix = -Infinity;
  for (let i = 0; i < fixed.length; i++) if (fixed[i] != null) { if (fixed[i] < lastFix + 0.05) fixed[i] = lastFix + 0.05; lastFix = fixed[i]; }
  const natural = i => {         // estimated length of line i
    const n = [...lines[i].text].length, L = lines[i];
    let d = L.interlude ? (L.secs > 0 ? L.secs : 4) : J.clamp(0.8 + n * 0.17, 1.3, 5.2) * (T.lineScale || 1);
    if (beat && !(L.interlude && L.secs > 0)) d = Math.max(2, Math.round(d / beat)) * beat;
    return d;
  };
  const gapOf = i => (i > 0 && i < lines.length && lines[i].gapBefore ? (beat ? beat * 2 : 0.8) : 0);
  const starts = new Array(lines.length);
  let i = 0, t = T.offset ?? 0.4;
  if (fixed.length && fixed[0] != null) t = fixed[0];
  while (i < lines.length) {
    if (fixed[i] != null) { starts[i] = fixed[i]; t = fixed[i]; i++; continue; }
    // a run of estimated lines [i, j) between the previous start and the next fixed time (if any)
    let j = i; while (j < lines.length && fixed[j] == null) j++;
    if (i === 0 && j < lines.length && t >= fixed[j]) t = 0;
    const from = i > 0 ? starts[i - 1] : t;
    // chained the same way as before (so plans without fixed times stay exactly the same)
    for (let k = i; k < j; k++) starts[k] = k > 0 ? starts[k - 1] + natural(k - 1) + gapOf(k) : t;
    if (j < lines.length) {
      // they must all start before the next fixed time: squeeze them into the room there is
      const room = fixed[j] - from, need = starts[j - 1] + natural(j - 1) + gapOf(j) - from;
      if (need > room) {
        const f = room > 0 ? room / need : 0;
        for (let k = i; k < j; k++) starts[k] = from + (starts[k] - from) * f;
      }
    }
    i = j;
  }
  const ends = starts.map((s, i) => {
    if (i < starts.length - 1) return Math.max(s + 0.35, starts[i + 1]);
    if (T.lastDur > 0 && isFinite(+T.lastDur)) return s + Math.max(0.35, +T.lastDur);
    const n = [...lines[i].text].length, L = lines[i];
    let d = L.interlude ? (L.secs > 0 ? L.secs : 4) : J.clamp(0.8 + n * 0.17, 1.5, 5.2) * (T.lineScale || 1);
    if (beat && !(L.interlude && L.secs > 0)) d = Math.max(2, Math.round(d / beat)) * beat;
    return s + d;
  });
  const tail = T.tail != null && isFinite(+T.tail) ? Math.max(0, +T.tail) : 0.9;
  let duration = (ends.length ? ends[ends.length - 1] : 3) + tail;
  if (audio && audio.duration && T.useAudioLength !== false && !T.tailFixed) duration = Math.max(audio.duration, ends.length ? ends[ends.length - 1] + 0.2 : 1);
  return { starts, ends, duration };
};

/* ---------------- planning ---------------- */
const wkey = (obj, k, d = 1) => (obj && obj[k] != null ? obj[k] : d);

function cutTechOf(ov, k) {
  const t = (ov.cutTech && (ov.cutTech[k] || ov.cutTech[String(k)])) || {};
  const fromLay = ov.cutLayouts && (ov.cutLayouts[k] || ov.cutLayouts[String(k)]);
  return fromLay && !t.layout ? Object.assign({}, t, { layout: fromLay }) : t;
}

J.plan = (project, audio) => {
  const st = J.resolveStyle(project);
  const fx = Object.assign({}, J.defaultProject().fx, project.fx || {});
  const parsed = J.parseLyrics(project.lyrics);
  const title = project.title || parsed.meta.ti || '';
  const artist = project.artist || parsed.meta.ar || '';
  const tm = J.computeTiming(project, parsed, audio);
  // 文字整列: the lyrics appear 0.2 s before the voice (reading ahead feels in time)
  if (project.typeset) {
    const LEAD = 0.2;
    tm.starts = tm.starts.map(t => Math.max(0, t - LEAD));
    tm.ends = tm.ends.map((t, i) => Math.max(tm.starts[i] + 0.3, t - LEAD));
  }
  const [W, H] = J.designSize(project.aspect);
  // enabled map: anything not explicitly switched off is on (new pack entries appear enabled in old projects);
  // then the 追加分 / 和風 switches decide what random picks may use (a per-line override still works)
  const en = {};
  for (const g of J.GROUP_KEYS) { en[g] = {}; const src = (project.enabled || {})[g] || {}; for (const k of J.order(g)) en[g][k] = src[k] !== false && (!J.randomOk || J.randomOk(project, g, k)); }
  // 中央を空ける (キャラクター用): every cut is laid out in a side band — left / right on wide frames, top / bottom on tall
  // ones — alternating line by line; the centre keeps only the full-frame background and screen effects
  const zones = project.centerFree ? J.sideZones(W, H, project.centerDir) : null;
  // the lyric of every cut is split in two: the first half in band 0 (left / top), the second in band 1 (right / bottom)
  const zoneOf = () => (zones ? Object.assign({}, zones[0]) : null);
  if (zones && en.bg) en.bg.bigChar = false;               // the one background that draws the lyric itself (big, centred)
  const plan = {
    version: 1, generator: 'JIZURA', appVersion: '@VERSION@', title, artist, W, H, fps: project.fps || 24,
    duration: tm.duration, styleKey: project.style, style: st, fx, seed: project.seed,
    lines: [], cuts: [], events: [], beats: audio && audio.beats ? audio.beats.slice() : [],
    hud: fx.hud === 'on' ? true : fx.hud === 'off' ? false : !!st.hud,
    keyBg: J.keyMode ? J.keyMode(project) : null,   // 'green' | 'black' | null — 合成用の背景
    centerFree: !!zones, zones,
    typeset: !!project.typeset, unify: !!project.unify,
    fadeOut: { video: Math.max(0, +((project.fadeOut && project.fadeOut.video) || 0)), audio: Math.max(0, +((project.fadeOut && project.fadeOut.audio) || 0)) },
    lang: J.resolveLang ? J.resolveLang(project) : 'ja',   // 歌詞の言語 (auto → detected)
  };
  if (J.setLang) J.setLang(plan.lang);                     // chunking + measuring below use this language
  if (J.setTypeset) J.setTypeset(plan.typeset);
  const beats = plan.beats;
  const snap = (t) => {
    if (!beats.length || !(project.timing && project.timing.snap)) return t;
    let lo = 0, hi = beats.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (beats[mid] < t) lo = mid + 1; else hi = mid; }
    let best = t, bd = 0.13;
    for (const k of [lo - 1, lo]) if (k >= 0 && k < beats.length && Math.abs(beats[k] - t) < bd) { bd = Math.abs(beats[k] - t); best = beats[k]; }
    return best;
  };
  const history = [], bgHistory = [], fxHistory = [];
  let schemeIdx = 0;
  const nSchemes = st.schemes.length;
  const addEvent = (t, type, amp, dur) => plan.events.push({ t, type, amp, dur });
  const evOwner = new WeakMap(); Object.defineProperty(plan, 'evOwner', { value: evOwner });

  // title card (supports isolated reroll & lock via project.overrides.title without shifting any lyric line)
  const firstStart = tm.starts.length ? tm.starts[0] : 0;
  if (title && firstStart >= 1.1) {
    const tov = (project.overrides && project.overrides.title) || {};
    const tSnap = tov.lock && tov.lockedCut ? tov.lockedCut : (!tov.lock && tov.keptCut ? tov.keptCut : null);
    if (tSnap) {
      plan.cuts.push(makeCut({ text: title, note: artist, lineText: title, line: -1, start: 0.1, end: firstStart - 0.04, layout: 'title',
        enter: J.ENTER[tSnap.enter] ? tSnap.enter : 'blur', exit: J.EXIT[tSnap.exit] ? tSnap.exit : 'blur', hold: J.HOLD[tSnap.hold] ? tSnap.hold : 'still',
        params: tSnap.params || J.LAYOUTS.title.plan(J.rng(J.h(project.seed, 999)), {}, st),
        decor: (tSnap.decor || []).filter(d => J.DECOR[d.id]), cam: J.CAMERA[tSnap.cam] ? tSnap.cam : 'push', camP: tSnap.camP || {},
        scheme: (tSnap.scheme | 0) % Math.max(1, nSchemes), seed: tSnap.seed || J.h(project.seed, 999, 1) }));
    } else if ((tov.reroll | 0) > 0) {
      const trng = J.rng(J.h(project.seed, 999, tov.reroll | 0, 77));
      const tCam = trng.pick(['push', 'dollyIn', 'pullOut', 'floatNoise'].filter(k => J.CAMERA[k]));
      plan.cuts.push(makeCut({ text: title, note: artist, lineText: title, line: -1, start: 0.1, end: firstStart - 0.04, layout: 'title',
        enter: trng.pick(['blur', 'type', 'wipe', 'assemble', 'zoom', 'pop'].filter(k => J.ENTER[k])),
        exit: trng.pick(['blur', 'drift', 'wipe', 'shrink'].filter(k => J.EXIT[k])),
        hold: trng.pick(['still', 'drift', 'breathe'].filter(k => J.HOLD[k])),
        params: J.LAYOUTS.title.plan(trng, {}, st),
        decor: trng.chance(0.45) ? pickDecor(trng, st, en, fx, 'title', []) : [],
        cam: tCam || 'push', camP: tCam && J.CAMERA[tCam].plan ? J.CAMERA[tCam].plan(trng, st) : {},
        scheme: nSchemes > 1 ? trng.int(0, nSchemes - 1) : 0, seed: J.h(project.seed, 999, tov.reroll | 0, 1) }));
    } else {
      const rng = J.rng(J.h(project.seed, 999));
      plan.cuts.push(makeCut({ text: title, note: artist, lineText: title, line: -1, start: 0.1, end: firstStart - 0.04, layout: 'title', enter: rng.pick(['blur', 'type', 'wipe', 'assemble']), exit: rng.pick(['blur', 'drift', 'wipe']), hold: 'still', params: J.LAYOUTS.title.plan(rng, {}, st), decor: [], scheme: 0, seed: J.h(project.seed, 999, 1) }));
    }
  }

  // 統一感: sections, repeated lines, キメ lines and the per-section palettes (see makeUnify below)
  const U = plan.unify ? makeUnify(parsed.lines, { st, en, fx, history, lang: plan.lang, seed: project.seed }) : null;
  parsed.lines.forEach((ln, li) => {
    const s = tm.starts[li], e = tm.ends[li];
    const ov = (project.overrides || {})[li] || {};
    const baseSeed = J.h(project.seed, li + 1, ov.seed | 0);
    if (ln.interlude) {                                    // [間奏]: background, decorations and screen effects only
      const iSnap = ov.lock && ov.lockedInter ? ov.lockedInter : (!ov.lock && ov.keptInter ? ov.keptInter : null);
      const iReroll = !ov.lock && !iSnap && (ov.reroll | 0) > 0;
      const iSeed = iReroll ? J.h(project.seed, li + 1, ov.reroll | 0, 992) : baseSeed;
      plan.lines.push({ index: li, src: ln.src, lrc: ln.lrc, text: '', interlude: true, secs: ln.secs, gapBefore: !!ln.gapBefore, start: s, end: e, visEnd: e, note: null, impact: false, emph: [], chunks: [], seed: iSeed });
      const runInter = (seedVal, snapObj, localRoll) => {
        const rng = J.rng(seedVal);
        const dur = e - s, showTitle = dur >= 6 && !!(title || artist);
        let bg = ov.bg && J.BG[ov.bg] ? ov.bg : pickBg(rng, st, en, fx, bgHistory); bgHistory.push(bg);
        let decor = Array.isArray(ov.decor) ? ov.decor.filter(id => J.DECOR[id]).map(id => decorParams(rng, id)) : pickDecor(rng, st, en, Object.assign({}, fx, { decor: Math.max(0.6, fx.decor) }), 'interlude', history);
        let bgP = J.BG[bg] && J.BG[bg].plan ? J.BG[bg].plan(rng, st) : {};
        let sch = localRoll && nSchemes > 1 ? rng.int(0, nSchemes - 1) : schemeIdx;
        let cam = localRoll ? pickCam(rng, st, en, fx, J.LAYOUTS.interlude, false, history) : 'push';
        let camP = cam !== 'push' && J.CAMERA[cam] && J.CAMERA[cam].plan ? J.CAMERA[cam].plan(rng, st) : {};
        let cSeed = J.h(seedVal, 405);
        if (snapObj) {
          bg = snapObj.bg && J.BG[snapObj.bg] ? snapObj.bg : 'none'; bgP = snapObj.bgP || {};
          decor = (snapObj.decor || []).filter(d => J.DECOR[d.id]);
          sch = (snapObj.scheme | 0) % Math.max(1, nSchemes);
          cam = snapObj.cam && J.CAMERA[snapObj.cam] ? snapObj.cam : 'push'; camP = snapObj.camP || {};
          cSeed = snapObj.seed || cSeed;
        }
        const icut = makeCut({ text: '', lineText: '', line: li, start: s, end: e, layout: 'interlude', enter: 'blur', exit: 'blur', hold: 'still', inDur: 0.4, outDur: 0.4,
          params: { variant: 'quiet', showTitle, titleText: showTitle ? [title, artist].filter(Boolean).join('  /  ') : '' }, decor,
          scheme: sch, seed: cSeed, bg, bgP, cam, camP });
        plan.cuts.push(icut);
        const evM = plan.events.length;
        if (snapObj && Array.isArray(snapObj.events)) {
          for (const ev of snapObj.events) plan.events.push({ t: s + ev.dt, type: ev.type, amp: ev.amp, dur: ev.dur });
        } else {
          if (en.fx == null || en.fx.chroma !== false) addEvent(s, 'chroma', 1 + fx.chroma, 0.25);
          for (let t = s + 1.2; t < e - 0.8; t += J.clamp(dur / 4, 1.6, 3.2)) {
            const pick = pickFx(rng, st, en, fx, false, fxHistory, 'mid');
            if (pick) { const D2 = J.FXE[pick]; addEvent(t, pick, (D2.amp || 1) * 0.6, (D2.dur || 3) / 24); fxHistory.push(pick); }
          }
        }
        for (let q = evM; q < plan.events.length; q++) evOwner.set(plan.events[q], icut);
      };
      if (!iSnap && !iReroll) {
        runInter(baseSeed, null, false);
      } else {
        const bgSaved = bgHistory.slice(), fxSaved = fxHistory.slice(), cM = plan.cuts.length, eM = plan.events.length;
        runInter(baseSeed, null, false);
        const bgPost = bgHistory.slice(), fxPost = fxHistory.slice();
        plan.cuts.length = cM; plan.events.length = eM;
        bgHistory.length = 0; bgHistory.push(...bgSaved);
        fxHistory.length = 0; fxHistory.push(...fxSaved);
        runInter(iSeed, iSnap, iReroll);
        bgHistory.length = 0; bgHistory.push(...bgPost);
        fxHistory.length = 0; fxHistory.push(...fxPost);
      }
      return;
    }
    const n = [...ln.text.replace(/\s+/g, '')].length;
    const visEnd = Math.min(e, s + Math.max(3.6, n * 0.5 + 1.2));
    const D = visEnd - s;
    const validSnap = arr => Array.isArray(arr) && arr.length && arr.every(c => c && typeof c.utext === 'string' && ln.text.includes(c.utext.trim()) && J.LAYOUTS[c.layout]);
    const snapCuts = ov.lock && validSnap(ov.lockedCuts) ? ov.lockedCuts : (!ov.lock && validSnap(ov.keptCuts) ? ov.keptCuts : null);
    const hasLocalReroll = !ov.lock && !snapCuts && (ov.reroll | 0) > 0;
    const activeSeed = snapCuts && ov.lockedSeed != null ? ov.lockedSeed : hasLocalReroll ? J.h(project.seed, li + 1, ov.reroll | 0, 991) : baseSeed;
    plan.lines.push({ index: li, src: ln.src, lrc: ln.lrc, text: ln.text, gapBefore: !!ln.gapBefore, start: s, end: e, visEnd, note: ln.note, impact: ln.impact, emph: ln.emph, chunks: null, seed: activeSeed });
    const chunks = ln.manual || (plan.lang === 'en' ? J.phraseChunks(J.chunkText(ln.text)) : J.chunkText(ln.text));
    plan.lines[li].chunks = chunks;
    const L = J.lerp(1.3, 0.5, fx.density);
    let nC = Math.round(D / L);
    const maxC = chunks.length + (chunks.length >= 2 && D > 2.0 ? 1 : 0);
    nC = J.clamp(nC, 1, Math.max(1, maxC));
    const ovAny = Object.keys(ov).some(k2 => !['lock', 'lockedSeed', 'lockedCuts', 'keptCuts', 'seed', 'reroll', 'cutTech', 'cutLayouts', 'cutQuiet', 'cutTime'].includes(k2));
    const kime = !!(U && U.kime.has(li) && !ov.cuts);
    if (ov.single || kime) nC = 1;
    if (zones) nC = Math.max(1, Math.min(nC, Math.floor(chunks.length / 2)));   // 中央を空ける: each cut is split in two, so keep ≥ 2 words per cut
    // カット数の指定 (per line): exactly that many cuts — chunks are split further when the line has fewer
    const fixedN = ov.cuts > 0 ? Math.min(12, ov.cuts | 0) : 0;
    let chunks2 = chunks;
    if (fixedN) { nC = fixedN; chunks2 = splitToCount(chunks, fixedN); }
    // groups of chunks
    let groups;
    const nG = Math.min(nC, chunks2.length);
    if (nG <= 1) groups = [ln.text];
    else groups = partition(chunks2, nG).map(g => J.joinWords(g));
    const recap = !fixedN && nC > groups.length && groups.length >= 2;
    const baseUnits = groups.map(g => ({ text: g, w: [...g].length + 1.6 }));
    if (recap) baseUnits.push({ text: ln.text, w: (baseUnits.reduce((a, u) => a + u.w, 0) / baseUnits.length) * 1.25, recap: true });

    const unitsFromSpecs = specs => {
      const u2 = specs.map(c => ({ text: c.utext, w: [...c.utext].length + 1.6, recap: !!c.recap }));
      const non = u2.filter(x => !x.recap);
      if (non.length && u2.some(x => x.recap)) {
        const rw = (non.reduce((a, u) => a + u.w, 0) / non.length) * 1.25;
        u2.forEach(x => { if (x.recap) x.w = rw; });
      }
      return u2;
    };
    const runLinePass = (lineSeed, lockSpecs, isLocalReroll, baseCrossJoin) => {
      const rng = J.rng(lineSeed);
      const units = lockSpecs ? unitsFromSpecs(lockSpecs) : baseUnits;
      const tot = units.reduce((a, u) => a + u.w, 0);
      let acc = s; const bounds = [s];
      units.forEach((u, k) => { acc += D * u.w / tot; bounds.push(k === units.length - 1 ? visEnd : acc); });
      for (let k = 1; k < bounds.length - 1; k++) bounds[k] = J.clamp(snap(bounds[k]), bounds[k - 1] + 0.22, bounds[k + 1] - 0.22);
      // カットの開始時刻 (詳細モード): seconds from the line start, set by hand or by tapping — kept in order, 0.22 s apart
      if (ov.cutTime && typeof ov.cutTime === 'object') {
        const nb = bounds.length - 1;
        for (let k = 1; k < nb; k++) { const d = +ov.cutTime[k]; if (ov.cutTime[k] != null && isFinite(d)) bounds[k] = J.clamp(s + d, s + 0.22 * k, visEnd - 0.22 * (nb - k)); }
        for (let k = 1; k < nb; k++) if (bounds[k] < bounds[k - 1] + 0.22) bounds[k] = bounds[k - 1] + 0.22;
        for (let k = nb - 1; k >= 1; k--) if (bounds[k] > bounds[k + 1] - 0.22) bounds[k] = bounds[k + 1] - 0.22;
      }
      // scheme per line
      if (nSchemes > 1 && li > 0 && (U && !isLocalReroll ? U.sectionStart(li) && rng.chance(0.25 + fx.bgSwitch) : rng.chance(fx.bgSwitch * (ln.impact ? 1.8 : 1)))) schemeIdx = (schemeIdx + 1 + rng.int(0, nSchemes - 2)) % nSchemes;
      // background graphic: chosen per line, occasionally re-rolled per cut
      let lineBg = ov.bg && J.BG[ov.bg] ? ov.bg : pickBg(rng, st, en, fx, bgHistory);
      bgHistory.push(lineBg);
      let lineBgP = J.BG[lineBg] && J.BG[lineBg].plan ? J.BG[lineBg].plan(rng, st) : {};
      let firstCrossJoin = null;
      units.forEach((u, k) => {
        const cs = bounds[k], ce = bounds[k + 1], dur = ce - cs;
        const halves = zones ? splitHalf(u.text, plan.lang) : null;               // 中央を空ける: 「花が」｜「咲いた」
        const txt = halves ? halves[0] : u.text;
        const nn = Math.max(...(halves || [u.text]).map(t => [...t.replace(/\s+/g, '')].length));
        const emph = kime || ln.impact && (k === 0 || u.recap) || ln.emph.some(w => u.text.includes(w));
        const Z = zoneOf(li), LW = Z ? Z.w : W, LH = Z ? Z.h : H;       // the frame this cut is laid out in
        const UU = U && !ovAny && !isLocalReroll ? U : null;            // per-line settings & local reroll win over 統一感
        const tech = cutTechOf(ov, k);                                  // このカットだけの指定
        let layout = ov.layout && J.LAYOUTS[ov.layout] ? ov.layout : pickLayout(rng, st, en, nn, dur, history, emph, u.recap, LH > LW);
        if (UU) layout = UU.layout(li, layout, { nn, dur, emph, kime, rng, portrait: LH > LW, recap: u.recap });
        let enter = ov.enter && J.ENTER[ov.enter] ? ov.enter : pickEnter(rng, st, en, layout, dur, history, emph, nn);
        let exit = ov.exit && J.EXIT[ov.exit] ? ov.exit : pickExit(rng, st, en, layout, dur, k === units.length - 1, history);
        let hold = ov.hold && J.HOLD[ov.hold] ? ov.hold : pickHold(rng, en, fx, history);
        let weightGrow = false;
        if (UU) {
          enter = UU.enter(li, enter, { layout, dur, emph, kime, rng, nn });
          exit = UU.exit(li, exit, { layout, dur, kime, rng });
          hold = UU.hold(li, hold, { kime, rng });
          weightGrow = UU.weightGrow({ kime, nn, rng, dur });
          if (weightGrow) enter = UU.softEnter(enter, rng);
        }
        const durs = (en2, ex2) => {
          let a = J.clamp(dur * 0.36, 0.12, 0.6);
          if (en2 === 'type') a = J.clamp(nn * 0.055 + 0.1, 0.15, dur * 0.65);
          if (en2 === 'assemble') a = J.clamp(dur * 0.45, 0.22, 0.75);
          if (J.ENTER[en2] && J.ENTER[en2].inDur) a = J.ENTER[en2].inDur(dur, nn);
          if (en2 === 'cut') a = 0.12;
          let b = ex2 === 'cut' ? 0 : J.clamp(dur * 0.3, 0.14, 0.55);
          if (['explode', 'fall', 'drift'].includes(ex2)) b = J.clamp(dur * 0.38, 0.25, 0.7);
          if (J.EXIT[ex2] && J.EXIT[ex2].outDur) b = J.EXIT[ex2].outDur(dur, nn);
          if (a + b > dur * 0.92) { const f = dur * 0.92 / (a + b); a *= f; b *= f; }
          return [a, b];
        };
        let [inDur, outDur] = durs(enter, exit);
        let sch = schemeIdx;
        if ((!U || isLocalReroll) && nSchemes > 1 && k > 0 && rng.chance(0.12 * fx.bgSwitch)) sch = (schemeIdx + 1) % nSchemes;
        let LD = J.LAYOUTS[layout];
        let params = LD.plan(rng, { text: txt, n: nn, W: LW, H: LH, dur }, st);
        let decor = Array.isArray(ov.decor) ? ov.decor.filter(id => J.DECOR[id]).map(id => decorParams(rng, id)) : pickDecor(rng, st, en, fx, layout, history);
        let treat = ov.treat && J.TREAT[ov.treat] ? ov.treat : pickTreat(rng, st, en, fx, LD, emph, history);
        if (UU) { decor = UU.decor(li, decor, { layout, kime, rng }); treat = UU.treat(li, treat, { kime, rng, LD }); }
        let treatP = J.TREAT[treat].plan ? J.TREAT[treat].plan(rng, st) : {};
        if (!ov.bg && k > 0 && (!U || isLocalReroll) && rng.chance(0.18 * fx.bgSwitch + 0.04)) { lineBg = pickBg(rng, st, en, fx, bgHistory); lineBgP = J.BG[lineBg].plan ? J.BG[lineBg].plan(rng, st) : {}; }
        let bg = LD.busy && !(J.BG[lineBg] && J.BG[lineBg].subtle) ? 'none' : lineBg;
        let cam = ov.cam && J.CAMERA[ov.cam] ? ov.cam : pickCam(rng, st, en, fx, LD, emph, history);
        if (UU) cam = UU.cam(li, cam, { kime, emph, rng });
        let camP = J.CAMERA[cam].plan ? J.CAMERA[cam].plan(rng, st) : {};
        let cutSeed = J.h(lineSeed, k, 17);
        // 統一感: a line that comes back (サビ etc.) is shown exactly as the first time
        const again = UU ? UU.again(li, k, txt) : null;
        if (again) {
          ({ layout, enter, exit, hold, params, decor, treat, treatP, cam, camP, weightGrow } = again);
          sch = again.scheme; cutSeed = again.seed; LD = J.LAYOUTS[layout];
          if (again.bg && again.bg !== 'none') { bg = again.bg; lineBgP = again.bgP; lineBg = bg; }
          [inDur, outDur] = durs(enter, exit);
        }
        const LS = lockSpecs ? lockSpecs[k] : null;
        if (LS) {
          ({ layout, enter, exit, hold, params, decor, treat, treatP, cam, camP } = LS);
          if (!J.ENTER[enter]) enter = 'blur'; if (!J.EXIT[exit]) exit = 'blur'; if (!J.HOLD[hold]) hold = 'still';
          if (!J.TREAT[treat]) { treat = 'none'; treatP = {}; } if (!J.CAMERA[cam]) { cam = 'push'; camP = {}; }
          decor = (decor || []).filter(d => J.DECOR[d.id]);
          weightGrow = !!LS.weightGrow; sch = LS.scheme | 0; cutSeed = LS.seed; LD = J.LAYOUTS[layout];
          bg = LS.bg && J.BG[LS.bg] ? LS.bg : 'none'; if (bg !== 'none') { lineBg = bg; lineBgP = LS.bgP || {}; }
          inDur = LS.inDur; outDur = LS.outDur;
        }
        // このカットだけの指定: applied on top of the draw with its own random stream, so changing one cut never
        // shifts the other cuts (history below keeps what was drawn, as if nothing had been changed here)
        const drawn = { layout, enter, exit, hold, treat, cam, decor: decor.map(d => d.id) };
        let techBgP = null;
        if (tech.layout && J.LAYOUTS[tech.layout] && !J.LAYOUTS[tech.layout].special) {
          layout = tech.layout; LD = J.LAYOUTS[layout];
          try { params = LD.plan(J.rng(J.h(lineSeed, k, 91)), { text: txt, n: nn, W: LW, H: LH, dur }, st); } catch (e) {}
        }
        if (tech.enter && J.ENTER[tech.enter]) enter = tech.enter;
        if (tech.exit && J.EXIT[tech.exit]) exit = tech.exit;
        if (tech.hold && J.HOLD[tech.hold]) hold = tech.hold;
        if (tech.decor !== undefined) {
          if (!tech.decor || tech.decor === 'none' || !J.DECOR[tech.decor]) decor = [];
          else decor = [decorParams(J.rng(J.h(lineSeed, k, 92)), tech.decor)];
        }
        if (tech.treat && J.TREAT[tech.treat]) {
          treat = tech.treat;
          treatP = J.TREAT[treat].plan ? J.TREAT[treat].plan(J.rng(J.h(lineSeed, k, 93)), st) : {};
        }
        if (tech.bg && J.BG[tech.bg]) {
          bg = tech.bg;
          techBgP = J.BG[bg].plan ? J.BG[bg].plan(J.rng(J.h(lineSeed, k, 94)), st) : {};
        }
        if (tech.cam && J.CAMERA[tech.cam]) {
          cam = tech.cam;
          camP = J.CAMERA[cam].plan ? J.CAMERA[cam].plan(J.rng(J.h(lineSeed, k, 95)), st) : {};
        }
        if (tech.enter || tech.exit) {               // keep the (locked) durations unless the motions changed
          const [i2, o2] = durs(enter, exit);
          if (tech.enter && J.ENTER[tech.enter]) inDur = i2;
          if (tech.exit && J.EXIT[tech.exit]) outDur = o2;
        }
        // cut-to-cut transition (replaces the previous cut's exit and this cut's entrance)
        const prevCut = plan.cuts[plan.cuts.length - 1];
        const setPrevExit = (ex, od) => { if (!prevCut) return; prevCut.exit = ex; prevCut.outDur = od; if (prevCut.companion) { prevCut.companion.exit = ex; prevCut.companion.outDur = od; } };
        let trans = null, transP = {}, transDur = 0, morph = null;
        const joinSaved = { enter, inDur, prevExit: prevCut && prevCut.exit, prevOut: prevCut && prevCut.outDur };
        // Always consume the base transition draw first so locking/unlocking the previous line never shifts rng or history;
        // if the previous line is locked with its own (non-'cut') exit, undo the join right after recording drawn.trans.
        const prevOv = prevCut && prevCut.line !== li ? ((project.overrides || {})[prevCut.line] || {}) : null;
        const prevLockedOther = !!(prevOv && !LS && (prevOv.lock || Array.isArray(prevOv.keptCuts)));
        const canTrans = prevCut && Math.abs(prevCut.end - cs) < 0.06 && prevCut.layout !== 'interlude' && dur > 0.5;
        // 統一感: モーフ — the next part of the same line grows out of this one (shared characters glide, the rest melts)
        if (LS) {                                       // locked: the same join as before, when the cuts still touch
          if (canTrans && LS.morph) { morph = { dur: LS.morph.dur }; setPrevExit('cut', 0); }
          else if (canTrans && LS.trans && J.TRANS[LS.trans]) { trans = LS.trans; transP = LS.transP || {}; transDur = LS.transDur; setPrevExit('cut', 0); }
        } else if (canTrans && UU && k > 0 && !kime && (again ? again.morph : rng.chance(u.recap ? 0.85 : 0.4))) {
          morph = { dur: J.clamp(dur * 0.45, 0.28, 0.6) };
          enter = 'cut'; inDur = 0.12; setPrevExit('cut', 0);
        } else if (canTrans && again && !ov.trans) {    // 統一感: a repeated line joins its cuts the same way as the first time
          if (again.trans && J.TRANS[again.trans]) {
            trans = again.trans; transP = again.transP || {}; transDur = again.transDur;
            enter = 'cut'; inDur = 0.12; setPrevExit('cut', 0);
          }
        } else if (canTrans) {
          trans = ov.trans && J.TRANS[ov.trans] ? ov.trans : pickTrans(rng, st, en, fx, emph, history);
          if (trans && UU) trans = UU.trans(li, trans, { rng });
          if (trans) {
            const TD = J.TRANS[trans];
            transDur = J.clamp(TD.dur || 0.35, 0.12, Math.min(0.6, dur * 0.45));
            transP = TD.plan ? TD.plan(rng, st) : {};
            enter = 'cut'; inDur = 0.12;
            setPrevExit('cut', 0);
          }
        }
        drawn.trans = trans;
        if (!LS && prevLockedOther && joinSaved.prevExit !== 'cut' && !tech.trans) {
          if (trans || morph) { enter = joinSaved.enter; inDur = joinSaved.inDur; setPrevExit(joinSaved.prevExit, joinSaved.prevOut); }
          trans = null; transP = {}; transDur = 0; morph = null;
        }
        if (isLocalReroll && k === 0 && prevCut && prevCut.line !== li && tech.trans === undefined) {
          // Local reroll of line li must not alter line li-1's exit: match whether the base draw joined across this boundary
          if (!baseCrossJoin) {
            if (trans || morph) { enter = joinSaved.enter; inDur = joinSaved.inDur; setPrevExit(joinSaved.prevExit, joinSaved.prevOut); }
            trans = null; transP = {}; transDur = 0; morph = null;
          } else if (!trans && !morph) {
            trans = baseCrossJoin.trans; transP = baseCrossJoin.transP; transDur = baseCrossJoin.transDur; morph = baseCrossJoin.morph;
            enter = 'cut'; inDur = 0.12; setPrevExit('cut', 0);
          }
        }
        if (tech.trans === 'none') {                  // このカットだけ「つなぎなし」: undo the join
          if (trans || morph) { enter = joinSaved.enter; inDur = joinSaved.inDur; setPrevExit(joinSaved.prevExit, joinSaved.prevOut); }
          trans = null; transP = {}; transDur = 0; morph = null;
        } else if (tech.trans && J.TRANS[tech.trans] && canTrans) {
          morph = null;
          trans = tech.trans;
          const TD = J.TRANS[trans];
          transDur = J.clamp(TD.dur || 0.35, 0.12, Math.min(0.6, dur * 0.45));
          transP = TD.plan ? TD.plan(J.rng(J.h(lineSeed, k, 96)), st) : {};
        }
        if (trans && canTrans) {
          enter = 'cut'; inDur = 0.12;
          setPrevExit('cut', 0);
        }
        if (k === 0 && prevCut && prevCut.line !== li && (trans || morph)) firstCrossJoin = { trans, transP, transDur, morph };
        const cut = makeCut({ text: txt, lineText: ln.text, note: ln.note, line: li, start: cs, end: ce, layout, enter, exit, hold, inDur, outDur, params, decor, scheme: sch, seed: cutSeed, emph, recap: !!u.recap, words: J.chunkText(txt), stagger: LS && LS.stagger != null ? LS.stagger : rng.range(0.025, 0.06),
          treat, treatP, bg, bgP: techBgP || (bg === lineBg ? lineBgP : {}), cam, camP, trans, transP, transDur, zone: Z, utext: u.text });
        if ((kime && !isLocalReroll) || (LS && LS.kime)) cut.kime = true;
        if (weightGrow) cut.weightGrow = true;
        if (morph) cut.morph = morph;
        if (UU) UU.remember(li, k, txt, cut);
        if (zones) splitCut(cut, halves, zones, st, dur, LS);
        // 文字整列: effects don't pile up — one decoration, no text treatment on top of it
        if (plan.typeset) { cut.decor = cut.decor.slice(0, 1); if (cut.decor.length && cut.treat !== 'none') { cut.treat = 'none'; cut.treatP = {}; } }
        plan.cuts.push(cut);
        const evMark = plan.events.length;
        // history = what the draw gave (with the usual join), so a per-cut pick never shifts the later cuts
        const hist = { layout, enter, exit, hold, treat, cam, trans, decor: decor.map(d => d.id) };
        for (const g of Object.keys(hist)) if (tech[g] !== undefined && drawn[g] !== undefined) hist[g] = g === 'enter' && drawn.trans ? 'cut' : drawn[g];
        history.push(hist);
        // events at cut start — durations are on a 24fps timebase so every output rate looks the same
        const g = fx.glitch * (st.glitchBoost || 1);
        const fxOn = k2 => en.fx == null || en.fx[k2] !== false;
        const F = 1 / 24;
        if (fxOn('chroma')) addEvent(cs, 'chroma', 1.4 + rng.range(0, 2) * fx.chroma + (emph ? 2.5 : 0), 0.25);
        if (fxOn('slice') && rng.chance(g * 0.5 + (emph ? 0.3 : 0))) addEvent(cs, 'slice', 0.6 + rng.range(0, 0.8) * g + (emph ? 0.5 : 0), rng.pick([2, 3, 4]) * F);
        if (fxOn('block') && rng.chance(g * 0.22)) addEvent(cs + rng.range(0, 0.05), 'block', 0.5 + g, rng.pick([2, 4]) * F);
        if (fxOn('shake') && (emph || rng.chance(fx.motion * 0.18))) addEvent(cs, 'shake', (emph ? 1 : 0.5) * fx.motion, 0.3);
        if (fxOn('flash') && fx.flash && (ln.impact && k === 0 || (kime && !isLocalReroll))) addEvent(cs, 'flash', 1, 3 * F);
        if (kime && !isLocalReroll) {                // キメ: a hard accent where the line lands
          if (fxOn('zoom')) addEvent(cs, 'zoom', 1.1, 0.25);
          if (fxOn('shake')) addEvent(cs + 0.04, 'shake', 1.1 * Math.max(0.5, fx.motion), 0.35);
        }
        if (fxOn('invert') && rng.chance(0.035 * g)) addEvent(cs, 'invert', 1, 2 * F);
        if (fxOn('zoom') && (emph && rng.chance(0.6) || rng.chance(0.06 * fx.motion))) addEvent(cs, 'zoom', 0.7 + 0.5 * fx.motion, 0.22);
        if (fxOn('mosaic') && rng.chance(0.04 * g)) addEvent(cs, 'mosaic', 1, 3 * F);
        if (fxOn('slice') && dur > 0.8 && rng.chance(g * 0.4)) addEvent(cs + rng.range(0.35, 0.8) * dur, 'slice', 0.4 + g * 0.4, 2 * F);
        // the newer effect library: at most one per cut boundary (plus rare mid-cut accents)
        if (plan.cuts.length > 1 || k > 0 || li > 0) {
          const pick = pickFx(rng, st, en, fx, emph, fxHistory, 'edge');
          if (pick) { const D2 = J.FXE[pick]; const d = (D2.dur || 4) * F; addEvent(cs - (D2.pre ? D2.pre * F : 0), pick, (D2.amp || 1) * (0.7 + 0.5 * g + (emph ? 0.3 : 0)), d); fxHistory.push(pick); }
        }
        if (dur > 1.1) { const pick = pickFx(rng, st, en, fx, emph, fxHistory, 'mid'); if (pick) { const D2 = J.FXE[pick]; addEvent(cs + rng.range(0.4, 0.75) * dur, pick, (D2.amp || 1) * (0.5 + 0.4 * g), (D2.dur || 3) * F); } }
        if (LS && Array.isArray(LS.events)) { plan.events.splice(evMark); for (const e of LS.events) plan.events.push({ t: cs + e.dt, type: e.type, amp: e.amp, dur: e.dur }); }
        // 文字整列: at most one screen effect per cut besides the colour split (the キメ line keeps its accents)
        if (plan.typeset && !cut.kime && !LS) {
          const mine = plan.events.splice(evMark);
          let extra = 0;
          for (const e of mine) if (e.type === 'chroma' || e.type === 'shake' && emph || extra++ < 1) plan.events.push(e);
        }
        for (let q = evMark; q < plan.events.length; q++) evOwner.set(plan.events[q], cut);   // which cut each accent came from (for ロック)
      });
      // interlude in long gaps
      const nextStart = li < parsed.lines.length - 1 ? tm.starts[li + 1] : null;
      if (nextStart != null && nextStart - visEnd > 1.3 && !parsed.lines[li + 1].interlude) {
        const r2 = J.rng(J.h(baseSeed, 404));
        plan.cuts.push(makeCut({ text: title || '', lineText: '', line: li, start: visEnd, end: nextStart, layout: 'interlude', enter: 'blur', exit: 'blur', hold: 'still', inDur: 0.3, outDur: 0.3, params: J.LAYOUTS.interlude.plan(r2), decor: pickDecor(r2, st, en, Object.assign({}, fx, { decor: 1 }), 'interlude'), scheme: schemeIdx, seed: J.h(baseSeed, 405) }));
      }
      return firstCrossJoin;
    };

    if (!snapCuts && !hasLocalReroll) {
      runLinePass(baseSeed, null, false, null);
    } else {
      const saveState = () => ({ schemeIdx, history: history.slice(), bgHistory: bgHistory.slice(), fxHistory: fxHistory.slice(), u: U ? U.snap() : null });
      const loadState = st2 => {
        schemeIdx = st2.schemeIdx;
        history.length = 0; history.push(...st2.history);
        bgHistory.length = 0; bgHistory.push(...st2.bgHistory);
        fxHistory.length = 0; fxHistory.push(...st2.fxHistory);
        if (U && st2.u) U.restore(st2.u);
      };
      const cutMark = plan.cuts.length, evMark0 = plan.events.length;
      const prevC = cutMark ? plan.cuts[cutMark - 1] : null;
      const prevSaved = prevC ? { exit: prevC.exit, outDur: prevC.outDur } : null;
      const pre = saveState();
      const baseJoin = runLinePass(baseSeed, null, false, null);
      const post = saveState();
      plan.cuts.length = cutMark; plan.events.length = evMark0;
      if (prevC) { prevC.exit = prevSaved.exit; prevC.outDur = prevSaved.outDur; if (prevC.companion) { prevC.companion.exit = prevSaved.exit; prevC.companion.outDur = prevSaved.outDur; } }
      loadState(pre);
      runLinePass(activeSeed, snapCuts, hasLocalReroll, baseJoin);
      loadState(post);
    }
  });
  plan.cuts.sort((a, b) => a.start - b.start);
  plan.cuts.forEach((c, i) => {
    c.index = i;
    if (!zones || c.zone) return;
    if (c.layout === 'interlude') { c.params = Object.assign({}, c.params, { showTitle: false }); return; }   // no lyric: the whole frame
    c.zone = zoneOf(c.line);
  });
  plan.events.sort((a, b) => a.t - b.t);
  plan.energy = audio && audio.energy ? audio.energy : null;
  plan.energyRate = audio && audio.energyRate ? audio.energyRate : 0;
  return plan;
};

/* ---------- 統一感 (unify): the conventions of a hand-made lyric video ----------
   · each part (a block between blank lines) keeps a small palette of layouts / motions / camera / decorations,
     so the part reads as one idea; a new part may bring a new palette and colour scheme
   · a line that comes back (サビ) is shown exactly as it was the first time
   · directional moves alternate (left ↔ right, up ↔ down), strong moves are kept for the lines that matter
   · キメ: lines ending in ! — or, when none is marked, the first line of a part that repeats — get one big cut
   · モーフ between the parts of a line, and 太さ (thin → bold) now and then */
const DIR_PAIRS = { enter: [['slideL', 'slideR'], ['riseMask', 'dropMask'], ['trackIn', 'trackOut'], ['flipX', 'flipY']],
  exit: [['slideOutL', 'slideOutR'], ['sinkMask', 'riseOut'], ['flipOutX', 'flipOutY']],
  cam: [['panL', 'panR'], ['tiltUp', 'tiltDown'], ['dollyIn', 'pullOut']] };
const STRONG = { enter: ['bounceBig', 'whip', 'spin', 'slingshot', 'crumple', 'stamp', 'zoom', 'glitchIn', 'scramble', 'spiralIn', 'rollIn', 'shuffle', 'windBlown', 'matrixRain', 'stopMotion', 'splitFlap'],
  cam: ['earthquake', 'shakeHard', 'crashZoom', 'barrelRoll', 'whipIn', 'snapPan', 'vertigo', 'roll', 'spiralIn', 'jelly', 'bounce', 'beatPunch', 'stepZoom'] };
const KIME = { layout: ['huge', 'huge', 'huge', 'columnsBig', 'columnsBig', 'halftoneBig', 'center'], enter: ['stamp', 'zoom', 'bounceBig', 'overexpose', 'slingshot', 'blur'],
  exit: ['zoomThrough', 'blur', 'shrink', 'zoomFar'], hold: ['still', 'pulse', 'heartbeat'], cam: ['beatPunch', 'crashZoom', 'dollyIn', 'push'] };
const SOFT_ENTER = ['blur', 'fadeStagger', 'trackIn', 'blurStagger', 'cut'];
function makeUnify(lines, C) {
  const { st, en, fx, history } = C;
  const norm = t => String(t || '').replace(/[\s、。，．,.!！?？…・「」『』（）()"'“”‘’~〜ー―-]/g, '');
  // sections
  const sec = [], starts = new Set([0]);
  let si = 0;
  lines.forEach((ln, i) => { if (i > 0 && (ln.gapBefore || ln.interlude || lines[i - 1].interlude)) { si++; starts.add(i); } sec.push(si); });
  // repeats
  const first = new Map(), repeatOf = [], count = new Map();
  lines.forEach((ln, i) => { const k = norm(ln.text); if (ln.interlude || k.length < 2) { repeatOf.push(null); return; } count.set(k, (count.get(k) || 0) + 1); if (first.has(k)) repeatOf.push(first.get(k)); else { first.set(k, i); repeatOf.push(null); } });
  // キメ
  const kime = new Set();
  lines.forEach((ln, i) => { if (ln.impact && !ln.interlude) kime.add(i); });
  if (!kime.size) lines.forEach((ln, i) => { if (starts.has(i) && !ln.interlude && (count.get(norm(ln.text)) || 0) >= 2) kime.add(i); });
  const ok = (g, k) => !!(k && en[g] && en[g][k] !== false && (g === 'layout' ? J.LAYOUTS[k] : g === 'enter' ? J.ENTER[k] : g === 'exit' ? J.EXIT[k] : g === 'hold' ? J.HOLD[k] : g === 'cam' ? J.CAMERA[k] : g === 'treat' ? J.TREAT[k] : g === 'trans' ? J.TRANS[k] : null));
  const pals = new Map(), last = new Map();
  const pal = i => { const s2 = sec[i]; if (!pals.has(s2)) pals.set(s2, { layout: [], enter: [], exit: [], hold: [], cam: [], decor: [], treat: [], trans: [] }); return pals.get(s2); };
  // keep up to max distinct picks per part; once full, mostly reuse them
  const sticky = (i, g, v, max, rng, fits = () => true, reuse = 0.85) => {
    const P = pal(i)[g];
    if (P.length >= max && rng.chance(reuse)) { const pool = P.filter(k => ok(g, k) && fits(k)); if (pool.length) return rng.pick(pool); }
    if (!P.includes(v) && P.length < max) P.push(v);
    return v;
  };
  // alternate directions within a part
  const alternate = (i, g, v) => {
    const key = sec[i] + ':' + g, prev = last.get(key);
    for (const pr of DIR_PAIRS[g] || []) {
      const j = pr.indexOf(v);
      if (j >= 0 && prev && pr.includes(prev)) { const w = pr[1 - pr.indexOf(prev)]; if (ok(g, w)) v = w; }
    }
    last.set(key, v);
    return v;
  };
  const strongRun = new Map();                 // was the previous cut of this part strong?
  const calm = (i, g, v, emph, repick, rng) => {
    const key = sec[i] + ':' + g;
    if (!emph && STRONG[g] && STRONG[g].includes(v) && (strongRun.get(key) || rng.chance(0.55))) {
      for (let t = 0; t < 4; t++) { const w = repick(); if (!STRONG[g].includes(w)) { v = w; break; } }
    }
    strongRun.set(key, !!(STRONG[g] && STRONG[g].includes(v)));
    return v;
  };
  const kimePick = (g, v, rng, fits = () => true) => { const pool = KIME[g].filter(k => ok(g, k) && fits(k)); return pool.length ? rng.pick(pool) : v; };
  const specs = new Map();
  return {
    kime,
    sectionStart: i => starts.has(i),
    layout(i, v, o) {
      const fits = k => J.LAYOUTS[k] && J.LAYOUTS[k].fits(o.nn) && (!o.portrait || J.LAYOUTS[k].portrait !== 0);
      if (o.kime) return kimePick('layout', v, o.rng, k => J.LAYOUTS[k].fits(o.nn));
      return sticky(i, 'layout', v, 3, o.rng, fits, 0.9);
    },
    enter(i, v, o) {
      if (o.kime) return kimePick('enter', v, o.rng);
      v = sticky(i, 'enter', v, 2, o.rng);
      v = calm(i, 'enter', v, o.emph, () => pickEnter(o.rng, st, en, o.layout, o.dur, history, false, o.nn), o.rng);
      return alternate(i, 'enter', v);
    },
    exit(i, v, o) { if (o.kime) return kimePick('exit', v, o.rng); return alternate(i, 'exit', sticky(i, 'exit', v, 2, o.rng)); },
    hold(i, v, o) { if (o.kime) return kimePick('hold', v, o.rng); return sticky(i, 'hold', v, 1, o.rng); },
    cam(i, v, o) {
      if (o.kime) return kimePick('cam', v, o.rng);
      v = sticky(i, 'cam', v, 2, o.rng);
      v = calm(i, 'cam', v, o.emph, () => pickCam(o.rng, st, en, fx, J.LAYOUTS.center, false, history), o.rng);
      return alternate(i, 'cam', v);
    },
    decor(i, list, o) {
      if (o.kime) return [];
      const P = pal(i).decor;
      if (P.length >= 2 && o.rng.chance(0.8)) { const id = o.rng.pick(P); return J.DECOR[id] ? [decorParams(o.rng, id)] : list; }
      for (const d of list) if (!P.includes(d.id) && P.length < 2) P.push(d.id);
      return list;
    },
    treat(i, v, o) { if (o.kime) return 'none'; return sticky(i, 'treat', v, 1, o.rng, () => true, 0.75); },
    trans(i, v, o) { return sticky(i, 'trans', v, 2, o.rng); },
    weightGrow(o) { if (!/^(ja|en)$/.test(C.lang || 'ja') || o.nn > 16 || o.dur < 0.7) return false; return o.rng.chance(o.kime ? 0.45 : 0.14); },
    softEnter(v, rng) { const pool = SOFT_ENTER.filter(k => ok('enter', k)); return pool.length ? rng.pick(pool) : v; },
    again(i, k, txt) { const f = repeatOf[i]; if (f == null) return null; const sp = (specs.get(f) || [])[k]; return sp && sp.text === txt ? sp : null; },
    remember(i, k, txt, cut) {
      if (!specs.has(i)) specs.set(i, []);
      specs.get(i)[k] = { text: txt, layout: cut.layout, enter: cut.enter, exit: cut.exit, hold: cut.hold, params: cut.params, decor: cut.decor, treat: cut.treat, treatP: cut.treatP,
        cam: cut.cam, camP: cut.camP, scheme: cut.scheme, seed: cut.seed, bg: cut.bg, bgP: cut.bgP, weightGrow: !!cut.weightGrow, morph: !!cut.morph,
        trans: cut.trans || null, transP: cut.transP, transDur: cut.transDur };
    },
    snap() {
      const p = new Map(); for (const [k, v] of pals) p.set(k, Object.fromEntries(Object.entries(v).map(([g, a]) => [g, a.slice()])));
      const sp = new Map(); for (const [k, v] of specs) sp.set(k, v.slice());
      return { pals: p, last: new Map(last), strongRun: new Map(strongRun), specs: sp };
    },
    restore(S2) {
      pals.clear(); for (const [k, v] of S2.pals) pals.set(k, Object.fromEntries(Object.entries(v).map(([g, a]) => [g, a.slice()])));
      last.clear(); for (const [k, v] of S2.last) last.set(k, v);
      strongRun.clear(); for (const [k, v] of S2.strongRun) strongRun.set(k, v);
      specs.clear(); for (const [k, v] of S2.specs) specs.set(k, v.slice());
    },
  };
}

/* 中央を空ける: one scene, the lyric split in two — 「花が」 in the left (top) band, 「咲いた」 in the right (bottom) one.
   Both halves use the same layout, motion, decorations and camera (the same random draws), so it reads as one picture
   with the centre left for the character; the second half follows a beat later. */
function splitHalf(text, lang) {
  const t = String(text || '').trim();
  const n = [...t.replace(/\s+/g, '')].length;
  // between words, as near the middle as possible (「花が」｜「咲いた」, "Good night," | "see you tomorrow")
  const words = (lang === 'en' ? J.phraseChunks(J.chunkText(t)) : J.chunkText(t)).map(w => String(w));
  if (words.length >= 2) {
    const L = w => [...w.replace(/\s+/g, '')].length, total = words.reduce((a2, w) => a2 + L(w), 0);
    let acc = 0, best = 1, bd = 1e9;
    for (let k = 1; k < words.length; k++) { acc += L(words[k - 1]); const d = Math.abs(acc - total / 2); if (d < bd) { bd = d; best = k; } }
    const sep = /[A-Za-z]/.test(t) ? ' ' : '';
    return [words.slice(0, best).join(sep).trim(), words.slice(best).join(sep).trim()];
  }
  // one word: short ones (and single English words) stand on both sides; longer ones split near the middle
  if (n <= 3 || /^[A-Za-z0-9'’-]+$/.test(t)) return [t, t];
  const two = splitToCount([t], 2);
  if (two.length < 2) return [t, t];
  let a = two[0].trim(), b = two.slice(1).join('').trim();
  // a half never starts with a particle, punctuation or a small kana: 「夜明けの色を」｜「覚えてる」, not 「…色」｜「を…」
  for (let g = 0; g < 3 && b.length > 1 && HEAD_BAD.test(b[0]); g++) { a += b[0]; b = b.slice(1); }
  return [a, b];
}
const HEAD_BAD = /[、。，．,.!?！？…・ーっッゃゅょャュョぁぃぅぇぉァィゥェォをがはにでとのへもやよね」』）)]/;
function splitCut(cut, halves, zones, st, dur, LS) {
  const LD = J.LAYOUTS[cut.layout], seed = J.h(cut.seed, 23);
  const planFor = (text, z) => LD.plan(J.rng(seed), { text, n: [...text.replace(/\s+/g, '')].length, W: z.w, H: z.h, dur }, st);
  cut.text = halves[0]; cut.lineText = halves[0]; cut.words = J.chunkText(halves[0]); cut.zone = Object.assign({}, zones[0]);
  cut.params = LS && LS.params && LS.twinParams ? LS.params : planFor(halves[0], zones[0]);   // a locked line keeps its own
  const delay = Math.min(0.12, dur * 0.08);
  const twin = Object.assign({}, cut, { text: halves[1], lineText: halves[1], words: J.chunkText(halves[1]), zone: Object.assign({}, zones[1]), params: LS && LS.twinParams ? LS.twinParams : planFor(halves[1], zones[1]),
    start: cut.start + delay, bg: 'none', bgP: {}, companion: true, trans: null, transP: {}, transDur: 0, morph: cut.morph });
  twin.dur = twin.end - twin.start;
  delete twin.companion_; cut.companion = twin;
}

/* ロック: what a line shows, so it can be kept as it is (stored in project.overrides[line].lockedCuts) */
J.lineSnapshot = (plan, li) => {
  const cuts = plan.cuts.filter(c => c.line === li && c.utext != null);
  if (!cuts.length) return null;
  const S = JSON.parse(JSON.stringify(cuts.map(c => ({ utext: c.utext, layout: c.layout, enter: c.enter, exit: c.exit, hold: c.hold, inDur: c.inDur, outDur: c.outDur, stagger: c.stagger,
    params: c.params, decor: c.decor, treat: c.treat, treatP: c.treatP, bg: c.bg, bgP: c.bgP, cam: c.cam, camP: c.camP, scheme: c.scheme, seed: c.seed,
    trans: c.trans, transP: c.transP, transDur: c.transDur, morph: c.morph || null, weightGrow: !!c.weightGrow, kime: !!c.kime, recap: !!c.recap, twinParams: c.companion ? c.companion.params : null, events: [] }))));
  // each accent belongs to the cut it plays in (the ones just before a cut start belong to that cut)
  for (const e of plan.events) {
    // an accent belongs to the cut that made it — also one that plays after the line ends (an exit accent)
    const own = plan.evOwner && plan.evOwner.get(e);
    if (own) { const k = cuts.indexOf(own); if (k >= 0) S[k].events.push({ dt: +(e.t - cuts[k].start).toFixed(4), type: e.type, amp: e.amp, dur: e.dur }); continue; }
    let k = -1;
    // [start − 0.25, next start − 0.25): an accent just before the following cut belongs to that cut
    for (let j = 0; j < cuts.length; j++) { const until = j < cuts.length - 1 ? cuts[j + 1].start - 0.25 : cuts[j].end - 0.3; if (e.t >= cuts[j].start - 0.25 && e.t < until) k = j; }
    if (k >= 0) S[k].events.push({ dt: +(e.t - cuts[k].start).toFixed(4), type: e.type, amp: e.amp, dur: e.dur });
  }
  return S;
};
J.titleSnapshot = (plan) => {
  const c = plan.cuts.find(x => x.layout === 'title' && x.line === -1);
  if (!c) return null;
  return JSON.parse(JSON.stringify({ enter: c.enter, exit: c.exit, hold: c.hold, params: c.params, decor: c.decor, cam: c.cam, camP: c.camP, scheme: c.scheme, seed: c.seed }));
};
J.interludeSnapshot = (plan, li) => {
  const c = plan.cuts.find(x => x.layout === 'interlude' && x.line === li);
  if (!c) return null;
  const evs = [];
  for (const e of plan.events) if (plan.evOwner && plan.evOwner.get(e) === c) evs.push({ dt: +(e.t - c.start).toFixed(4), type: e.type, amp: e.amp, dur: e.dur });
  return JSON.parse(JSON.stringify({ bg: c.bg, bgP: c.bgP, decor: c.decor, cam: c.cam, camP: c.camP, scheme: c.scheme, seed: c.seed, events: evs }));
};

/* side bands for 中央を空ける: [a, b] in design pixels. Wide frames: left / right thirds (a little narrower on 21:9);
   tall frames: top / bottom; square-ish frames count as wide. */
J.sideZones = (W, H, dir) => {
  if (H > W * 1.1 && dir === 'lr') { const w = Math.round(W * 0.34); return [{ x: 0, y: 0, w, h: H, side: 'left' }, { x: W - w, y: 0, w, h: H, side: 'right' }]; }   // 縦長で左右に分ける
  if (H > W * 1.1) { const h = Math.round(H * 0.33); return [{ x: 0, y: 0, w: W, h, side: 'top' }, { x: 0, y: H - h, w: W, h, side: 'bottom' }]; }
  const w = Math.round(W * (W / H > 2 ? 0.3 : 0.36));
  return [{ x: 0, y: 0, w, h: H, side: 'left' }, { x: W - w, y: 0, w, h: H, side: 'right' }];
};

function makeCut(o) {
  const c = Object.assign({ hold: 'still', inDur: 0.3, outDur: 0.25, stagger: 0.04, decor: [], params: {}, scheme: 0, emph: false, words: [], note: null, treat: 'none', treatP: {}, bg: 'none', bgP: {}, cam: 'push', camP: {} }, o);
  c.dur = c.end - c.start;
  return c;
}
/* split chunks until there are at least n pieces (longest first: words for Latin text, characters otherwise) */
function splitToCount(chunks, n) {
  const out = chunks.slice();
  let guard = 0;
  while (out.length < n && guard++ < 64) {
    let bi = -1, bl = 1;
    out.forEach((c, i) => { const l = /\s/.test(c.trim()) ? c.trim().split(/\s+/).length : [...c].length; if (l > bl) { bl = l; bi = i; } });
    if (bi < 0) break;
    const c = out[bi].trim();
    let a, b;
    if (/\s/.test(c)) { const w = c.split(/\s+/), h = Math.ceil(w.length / 2); a = w.slice(0, h).join(' '); b = w.slice(h).join(' '); }
    else {
      // at a word boundary nearest the middle when there is one (夜明け|の), else between characters
      const ch = [...c], segs = J.segments ? J.segments(c) : [];
      let cut = Math.ceil(ch.length / 2);
      if (segs.length > 1) { let acc = 0, best = -1, bd = 1e9; for (let k = 0; k < segs.length - 1; k++) { acc += [...segs[k]].length; const d = Math.abs(acc - ch.length / 2); if (d < bd) { bd = d; best = acc; } } if (best > 0) cut = best; }
      a = ch.slice(0, cut).join(''); b = ch.slice(cut).join('');
    }
    out.splice(bi, 1, a, b);
  }
  return out;
}
function partition(chunks, k) {
  const lens = chunks.map(c => [...c].length + 1);
  const tot = lens.reduce((a, b) => a + b, 0), target = tot / k;
  const groups = []; let cur = [], acc = 0, remainingGroups = k;
  chunks.forEach((c, i) => {
    const remainingChunks = chunks.length - i;
    if (cur.length && (acc + lens[i] / 2 > target || remainingChunks < remainingGroups) && groups.length < k - 1) { groups.push(cur); cur = []; acc = 0; remainingGroups--; }
    cur.push(c); acc += lens[i];
  });
  if (cur.length) groups.push(cur);
  return groups;
}
function novelty(history, key, val) {
  let w = 1;
  for (let i = history.length - 1, d = 0; i >= 0 && d < 6; i--, d++) if (history[i][key] === val) w *= d < 2 ? 0.2 : 0.6;
  return w;
}
const PORTRAIT_W = { vcols: 1.9, condensed: 1.3, huge: 1.3, center: 1.2, stack: 1.1, mixed: 0.7, marquee: 0.6, wave: 0.6, diag: 0.8, type: 0.8, gloss: 0.5 };
function pickLayout(rng, st, en, n, dur, history, emph, recap, portrait) {
  const cands = [];
  for (const k of J.LAYOUT_ORDER) {
    const L = J.LAYOUTS[k];
    if (!en.layout[k] || !L.fits(n)) continue;
    let w = wkey(st.bias.layout, k, L.w ?? 1) * novelty(history, 'layout', k);
    if (portrait) w *= L.portrait != null ? L.portrait : wkey(PORTRAIT_W, k, 1);
    if (emph && L.emph) w *= L.emph;
    if (emph && ['huge', 'center', 'tile', 'marquee', 'condensed'].includes(k)) w *= 2;
    if (recap && ['center', 'stack', 'marquee', 'tile', 'mixed', 'type', 'gloss'].includes(k)) w *= 1.8;
    if (dur < 0.5 && ['wave', 'ring', 'labels', 'gloss', 'type', 'tile'].includes(k)) w *= 0.3;
    if (dur < 0.5 && ['center', 'huge', 'condensed', 'vcols'].includes(k)) w *= 1.4;
    cands.push([k, w]);
  }
  if (!cands.length) return 'center';
  return rng.wpick(cands);
}
const LAYOUT_ENTER = {
  type: { type: 4, scramble: 1.5 }, ring: { pop: 2, spin: 2, cut: 1, assemble: 0.4, slice: 0.2, wipe: 0.2 }, labels: { cut: 3, pop: 1 },
  wave: { pop: 1.5, drop: 1.5, blur: 1, slice: 0.3 }, tile: { assemble: 1.3, slice: 1.4, zoom: 1.4 }, huge: { zoom: 1.5, wipe: 1.5, slice: 1.4, stretch: 1.3, type: 0.2 },
  mixed: { pop: 1.6, drop: 1.6, spin: 1.3 }, scatter: { pop: 1.5, spin: 1.5, drop: 1.2, assemble: 1.3 }, vcols: { assemble: 1.8, type: 1.2 }, pill: { wipe: 1.8, type: 1.2 },
};
function pickEnter(rng, st, en, layout, dur, history, emph, n) {
  const cands = [];
  for (const k of J.ENTER_ORDER) {
    if (!en.enter[k]) continue;
    const D = J.ENTER[k]; if (!D) continue;
    const LD = J.LAYOUTS[layout] || {};
    let w = wkey(st.bias.enter, k, D.w ?? 1) * novelty(history, 'enter', k) * wkey(LAYOUT_ENTER[layout] || LD.enterBias, k, 1);
    if (D.minDur && dur < D.minDur) w *= 0.15;
    if (D.maxChars && n > D.maxChars) w *= 0.2;
    if (k === 'cut') w *= 0.5;
    if (dur < 0.45 && ['type', 'assemble', 'drop', 'spin', 'pop', 'flicker'].includes(k)) w *= 0.25;
    if (dur < 0.45 && ['cut', 'slice', 'zoom', 'stretch'].includes(k)) w *= 1.8;
    if (k === 'type' && n > 18) w *= 0.3;
    if (emph && ['zoom', 'assemble', 'slice'].includes(k)) w *= 1.8;
    cands.push([k, w]);
  }
  return cands.length ? rng.wpick(cands) : 'cut';
}
function pickExit(rng, st, en, layout, dur, lastOfLine, history) {
  const cands = [];
  for (const k of J.EXIT_ORDER) {
    if (!en.exit[k]) continue;
    const D = J.EXIT[k]; if (!D) continue;
    let w = wkey(st.bias.exit, k, D.w ?? 1) * novelty(history, 'exit', k);
    if (D.minDur && dur < D.minDur) w *= 0.15;
    if (k === 'cut') w *= dur < 0.6 ? 4 : lastOfLine ? 1.2 : 2.2;
    if (dur < 0.6 && k !== 'cut') w *= 0.4;
    if (['labels', 'ring', 'tile'].includes(layout) && ['explode', 'fall', 'drift'].includes(k)) w *= 0.3;
    cands.push([k, w]);
  }
  return cands.length ? rng.wpick(cands) : 'cut';
}
const HOLD_W = { still: 1, jitter: 1.2, drift: 1, breathe: 0.7, wave: 0.4, glitchtick: 0.9 };
function pickHold(rng, en, fx, history) {
  const cands = J.HOLD_ORDER.filter(k => en.hold[k] !== false && J.HOLD[k]).map(k => {
    const D = J.HOLD[k];
    let w = HOLD_W[k] != null ? HOLD_W[k] : (D.w ?? 0.8);
    if (k === 'jitter' || (D.tags && D.tags.includes('glitch'))) w *= 0.4 + fx.motion;
    if (k === 'glitchtick') w *= fx.glitch;
    return [k, w * novelty(history, 'hold', k)];
  });
  return cands.length ? rng.wpick(cands) : 'still';
}
function decorParams(rng, k) {
  return { id: k, seed: rng.int(1, 1e9), n: rng.int(1, 3) + (k === 'shapes' ? 3 : 0) + (k === 'sparks' ? 4 : 0), right: rng.chance(0.5), low: rng.chance(0.5), accent: rng.chance(0.4), corner: rng.chance(0.5), big: rng.chance(0.4), mode: rng.pick(['count', 'index']), from: rng.int(0, 20), to: rng.int(30, 999), v: rng.int(0, 5), r: rng() };
}
function pickDecor(rng, st, en, fx, layout, history = []) {
  const count = Math.round(fx.decor * 2.8 * rng.range(0.45, 1.15));
  const recent = new Set(history.slice(-2).flatMap(h => h.decor || []));
  const LD = J.LAYOUTS[layout] || {};
  const cands = J.DECOR_ORDER.filter(k => en.decor[k] && J.DECOR[k] && !(LD.busy && J.DECOR[k].layer === 'back' && !J.DECOR[k].subtle))
    .map(k => [k, wkey(st.decor, k, J.DECOR[k].w != null ? J.DECOR[k].w * 0.5 : 0.35) * (recent.has(k) ? 0.35 : 1)]);
  const out = [];
  for (let i = 0; i < count && cands.length; i++) {
    const k = rng.wpick(cands);
    cands.splice(cands.findIndex(c => c[0] === k), 1);
    out.push(decorParams(rng, k));
  }
  return out;
}
// text treatment: plain most of the time; the "decor" slider raises how often a treatment is used
function pickTreat(rng, st, en, fx, LD, emph, history) {
  if (LD.treat === false) return 'none';
  if (!rng.chance(0.18 + 0.42 * (fx.decor ?? 0.5) + (emph ? 0.15 : 0))) return 'none';
  const cands = J.TREAT_ORDER.filter(k => k !== 'none' && en.treat && en.treat[k] !== false && J.TREAT[k] && (LD.treat !== 'safe' || J.TREAT[k].safe))
    .map(k => [k, wkey(st.bias && st.bias.treat, k, J.TREAT[k].w ?? 1) * novelty(history, 'treat', k)]);
  return cands.length ? rng.wpick(cands) : 'none';
}
function pickBg(rng, st, en, fx, bgHist) {
  if (!rng.chance(0.2 + 0.35 * (fx.decor ?? 0.5) + 0.2 * (fx.bgSwitch ?? 0.35))) return 'none';
  const last = bgHist.slice(-3);
  const cands = J.BG_ORDER.filter(k => k !== 'none' && en.bg && en.bg[k] !== false && J.BG[k])
    .map(k => [k, wkey(st.bias && st.bias.bg, k, J.BG[k].w ?? 1) * (last.includes(k) ? 0.25 : 1)]);
  return cands.length ? rng.wpick(cands) : 'none';
}
function pickCam(rng, st, en, fx, LD, emph, history) {
  const cands = J.CAMERA_ORDER.filter(k => en.cam && en.cam[k] !== false && J.CAMERA[k]).map(k => {
    const D = J.CAMERA[k];
    let w = wkey(st.bias && st.bias.cam, k, D.w ?? 1) * novelty(history, 'cam', k);
    if (D.strong) w *= 0.25 + 0.9 * (fx.motion ?? 0.7) + (emph ? 0.6 : 0);
    if (LD.cam === false && k !== 'push') w *= 0.05;
    return [k, w];
  });
  return cands.length ? rng.wpick(cands) : 'push';
}
function pickTrans(rng, st, en, fx, emph, history) {
  if (!J.TRANS_ORDER.length) return null;
  if (!rng.chance(0.1 + 0.22 * (fx.motion ?? 0.7) + (emph ? 0.08 : 0))) return null;
  const cands = J.TRANS_ORDER.filter(k => en.trans && en.trans[k] !== false && J.TRANS[k])
    .map(k => [k, wkey(st.bias && st.bias.trans, k, J.TRANS[k].w ?? 1) * novelty(history, 'trans', k)]);
  return cands.length ? rng.wpick(cands) : null;
}
// kind 'edge' = transition at a cut boundary, 'mid' = accent in the middle of a cut
function pickFx(rng, st, en, fx, emph, fxHist, kind) {
  const g = fx.glitch ?? 0.55;
  const p = kind === 'edge' ? 0.12 + 0.38 * g + 0.12 * (fx.motion ?? 0.7) + (emph ? 0.15 : 0) : 0.05 + 0.2 * g;
  if (!rng.chance(p)) return null;
  const last = fxHist.slice(-3);
  const cands = J.FXE_ORDER.filter(k => { const D = J.FXE[k]; return D && !D.builtin && en.fx && en.fx[k] !== false && (kind === 'edge' ? D.edge !== false : D.mid); })
    .map(k => { const D = J.FXE[k]; let w = wkey(st.bias && st.bias.fx, k, D.w ?? 1) * (last.includes(k) ? 0.2 : 1); if (D.glitchy) w *= 0.3 + g * 1.4; return [k, w]; });
  return cands.length ? rng.wpick(cands) : null;
}

/* one-cut (or two-cut, for transitions) plan used by the 手法 tab thumbnails */
J.previewPlan = (project, group, key) => {
  const enUI = typeof document !== 'undefined' && document.documentElement && document.documentElement.lang === 'en';
  const st = J.resolveStyle(project);
  const fx = Object.assign({}, J.defaultProject().fx, project.fx || {}, {
    glitch: group === 'fx' ? 0.85 : 0,
    chroma: group === 'fx' ? 0.9 : 0.22,
    flash: false, hud: 'off', texture: 0.3, bgSwitch: 0, motion: 0.75,
    decor: group === 'decor' ? 1 : 0,
  });
  const [W, H] = J.designSize(project.aspect || '16:9');
  const rng = J.rng(J.h(J.sid(String(group) + ':' + String(key)), 11, 22));
  let text = enUI ? 'Lyric' : '字面';
  if (group === 'layout') {
    const L0 = J.LAYOUTS[key];
    const n2 = [...text.replace(/\s+/g, '')].length;
    if (L0 && L0.fits && !L0.fits(n2)) text = enUI ? 'color of dawn' : '夜明けの色を';
    if (L0 && L0.fits && !L0.fits([...text.replace(/\s+/g, '')].length)) text = enUI ? 'I remember the color of dawn' : '夜明けの色を覚えてる';
  }
  const nn = [...text.replace(/\s+/g, '')].length;
  const dur = 2.4;
  let layout = group === 'layout' ? key : 'center';
  if (!J.LAYOUTS[layout] || J.LAYOUTS[layout].special) layout = 'center';
  let enter = group === 'enter' ? key : 'cut';
  let exit = group === 'exit' ? key : 'cut';
  let hold = group === 'hold' ? key : 'still';
  if (!J.ENTER[enter]) enter = 'cut';
  if (!J.EXIT[exit]) exit = 'cut';
  if (!J.HOLD[hold]) hold = 'still';
  if (group === 'layout' || group === 'decor' || group === 'treat' || group === 'bg') {
    if (enter === 'cut' && J.ENTER.pop) enter = 'pop';
    if (hold === 'still' && J.HOLD.breathe) hold = 'breathe';
    else if (hold === 'still' && J.HOLD.drift) hold = 'drift';
  }
  const LD = J.LAYOUTS[layout];
  let params = {};
  try { params = LD.plan(rng, { text, n: nn, W, H, dur }, st) || {}; } catch (e) { params = {}; }
  let inDur = enter === 'cut' ? 0.12 : 0.5;
  if (J.ENTER[enter] && J.ENTER[enter].inDur) try { inDur = J.ENTER[enter].inDur(dur, nn); } catch (e) {}
  let outDur = exit === 'cut' ? 0 : 0.5;
  if (J.EXIT[exit] && J.EXIT[exit].outDur) try { outDur = J.EXIT[exit].outDur(dur, nn); } catch (e) {}
  if (inDur + outDur > dur * 0.85) { const f = dur * 0.85 / Math.max(0.2, inDur + outDur); inDur *= f; outDur *= f; }
  const decor = (group === 'decor' && J.DECOR[key]) ? [decorParams(rng, key)] : [];
  let treat = group === 'treat' ? key : 'none';
  if (!J.TREAT[treat]) treat = 'none';
  const treatP = (J.TREAT[treat] && J.TREAT[treat].plan) ? (J.TREAT[treat].plan(rng, st) || {}) : {};
  let bg = group === 'bg' ? key : 'none';
  if (!J.BG[bg]) bg = 'none';
  const bgP = (J.BG[bg] && J.BG[bg].plan) ? (J.BG[bg].plan(rng, st) || {}) : {};
  let cam = group === 'cam' ? key : 'push';
  if (!J.CAMERA[cam]) cam = 'push';
  const camP = (J.CAMERA[cam] && J.CAMERA[cam].plan) ? (J.CAMERA[cam].plan(rng, st) || {}) : {};
  const events = [];
  if (group === 'fx' && J.FXE[key]) {
    const D2 = J.FXE[key];
    events.push({ t: 0.04, type: key, amp: (D2.amp || 1.15) * 1.2, dur: ((D2.dur || 6) / 24) });
  }
  const cuts = [];
  if (group === 'trans' && J.TRANS[key]) {
    const TD = J.TRANS[key];
    const transDur = J.clamp(TD.dur || 0.35, 0.18, 0.7);
    const transP = TD.plan ? (TD.plan(rng, st) || {}) : {};
    const tA = enUI ? 'BEFORE' : '前のカット';
    const tB = enUI ? 'AFTER' : '字面';
    let pA = {}, pB = {};
    try { pA = J.LAYOUTS.center.plan(rng, { text: tA, n: [...tA].length, W, H, dur: 1.2 }, st) || {}; } catch (e) {}
    try { pB = J.LAYOUTS.center.plan(rng, { text: tB, n: [...tB].length, W, H, dur: 1.2 }, st) || {}; } catch (e) {}
    cuts.push(makeCut({ text: tA, lineText: tA, line: 0, start: 0, end: 1.2, layout: 'center', enter: 'cut', exit: 'cut', hold: 'still', inDur: 0.12, outDur: 0, params: pA, decor: [], scheme: 0, seed: 1, words: J.chunkText(tA) }));
    cuts.push(makeCut({ text: tB, lineText: tB, line: 1, start: 1.2, end: 2.4, layout: 'center', enter: 'cut', exit: 'cut', hold: 'still', inDur: 0.12, outDur: 0, params: pB, decor: [], scheme: Math.min(1, st.schemes.length - 1), seed: 2, words: J.chunkText(tB), trans: key, transP, transDur }));
  } else {
    cuts.push(makeCut({
      text, lineText: text, line: 0, start: 0, end: dur, layout, enter, exit, hold, inDur, outDur,
      params, decor, scheme: 0, seed: J.h(J.sid(String(key)), 9), words: J.chunkText(text),
      treat, treatP, bg, bgP, cam, camP, stagger: 0.04,
    }));
  }
  cuts.forEach((c, i) => { c.index = i; });
  return {
    version: 1, generator: 'JIZURA-preview', title: '', artist: '', W, H, fps: 24,
    duration: cuts[cuts.length - 1].end, styleKey: project.style, style: st, fx,
    lines: [], cuts, events, beats: [], hud: false, keyBg: null,
  };
};

J.designSize = (aspect) => {
  if (aspect === '9:16') return [1080, 1920];
  if (aspect === '1:1') return [1440, 1440];
  if (aspect === '4:5') return [1440, 1800];
  if (aspect === '21:9') return [2520, 1080];
  if (aspect === '4:3') return [1440, 1080];
  if (aspect === '3:4') return [1080, 1440];
  return [1920, 1080];
};
J.outputSize = (project) => {
  const [W, H] = J.designSize(project.aspect);
  const k = (project.res || 1080) / Math.min(W, H);
  return [Math.round(W * k / 2) * 2, Math.round(H * k / 2) * 2];
};
})();
