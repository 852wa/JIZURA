/* ============================================================
   JIZURA — After Effects CEP panel bridge
   Runs only inside the AE panel (window.__adobe_cep__). Adds "build the comp in AE",
   "use the song / markers of the selected AE layer", native save dialogs and external links.
   Talks to ../jsx/host.jsx (JZCEP.*) with evalScript; every host call returns JSON.
   ============================================================ */
(() => {
'use strict';
const CEP = window.__adobe_cep__;
if (!CEP) return;
const J = window.J, S = J.ui, UI = J.uiApi || {};
const $ = id => document.getElementById(id);
document.documentElement.classList.add('cep');

// Node.js (enabled in the manifest): cep_node in CEP 8+, or a plain require in mixed context
const nodeReq = (window.cep_node && window.cep_node.require) || (typeof window.require === 'function' ? window.require : null);
const fs = nodeReq ? nodeReq('fs') : null, os = nodeReq ? nodeReq('os') : null, pathM = nodeReq ? nodeReq('path') : null;
const NodeBuffer = (window.cep_node && window.cep_node.Buffer) || (typeof window.Buffer === 'function' ? window.Buffer : null);

const ev = code => new Promise(res => { try { CEP.evalScript(code, r => res(r)); } catch (e) { res('EvalScript error.'); } });
const parse = r => { try { const o = JSON.parse(r); return o && typeof o === 'object' ? o : { ok: false, error: String(r) }; } catch (e) { return { ok: false, error: String(r || 'no answer') }; } };
const toast = m => { try { UI.toast ? UI.toast(m) : console.log(m); } catch (e) {} };
function extRoot() {
  let p = '';
  try { p = decodeURI(CEP.getSystemPath('extension')); } catch (e) {}
  p = p.replace(/^file:\/\//, '');
  if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);      // Windows: /C:/… -> C:/…
  return p;
}

// ---------------- connection to AE ----------------
let ready = false, connecting = null, aeAudio = null;
function status(m, bad) { document.querySelectorAll('.ae-status').forEach(el => { el.textContent = m; el.classList.toggle('bad', !!bad); }); }
function connect() {
  if (ready) return Promise.resolve(true);
  if (connecting) return connecting;
  connecting = (async () => {
    status('After Effects に接続中…（初回は数秒かかります）');
    const root = extRoot();
    if ((await ev('typeof JZCEP')) !== 'object' && root) await ev('$.evalFile(File(' + JSON.stringify(root + '/jsx/host.jsx') + '))');
    const r = parse(await ev('JZCEP.init(' + JSON.stringify(root) + ')'));
    ready = !!r.ok;
    status(ready ? `After Effects ${String(r.app || '').split('x')[0]} に接続しました` : 'After Effects に接続できませんでした: ' + r.error, !ready);
    connecting = null;
    return ready;
  })();
  return connecting;
}

// ---------------- build the comp ----------------
// The host builds in short steps (JZCEP.step): After Effects gets control back between them, so long songs
// no longer freeze it into "not responding", the panel shows progress, and the build can be stopped.
let building = false, cancelReq = false;
const STEP_MS = 1200;
async function buildInAE() {
  if (building) return;
  if (!(await connect())) { toast('After Effects に接続できませんでした'); return; }
  building = true; cancelReq = false; setBusy(true);
  try {
    UI.pause && UI.pause();
    const range = UI.exportRange ? UI.exportRange() : null, R = range && UI.exportRangeLines ? UI.exportRangeLines() : null;
    const plan = J.planForAE(S.plan, S.project, range), txt = JSON.stringify(plan);
    if (!plan.cuts.length) { status('選んだ範囲にカットがありません', true); return; }
    const useAudio = aeAudio && (!$('aeAudioIn') || $('aeAudioIn').checked);
    const aid = useAudio ? (aeAudio.id | 0) : 0;
    const light = [...document.querySelectorAll('.ae-light')].some(el => el.checked);
    const replace = [...document.querySelectorAll('.ae-replace')].some(el => el.checked);
    const what = R ? `${R.from + 1}${R.to > R.from ? '–' + (R.to + 1) : ''}行目・` : '';
    status(`コンポを作成中…（${what}${plan.cuts.length} カット）`);
    await new Promise(r => setTimeout(r, 30));              // let the status paint before AE starts
    let r;
    if (fs && os && pathM) {
      const p = pathM.join(os.tmpdir(), 'jizura_plan_' + Date.now() + '.json');
      fs.writeFileSync(p, txt, 'utf8');
      r = parse(await ev('JZCEP.startFromFile(' + JSON.stringify(p) + ',' + aid + ',' + light + ',' + replace + ')'));
    } else {
      r = parse(await ev('JZCEP.startFromString(' + JSON.stringify(encodeURIComponent(txt)) + ',' + aid + ',' + light + ',' + replace + ')'));
    }
    if (r.ok && !r.done && typeof r.total === 'number') {
      // step until done; a short pause between steps lets After Effects redraw and answer the OS
      const t0 = performance.now();
      for (;;) {
        if (cancelReq) { await ev('JZCEP.cancel()'); cancelReq = false; }
        r = parse(await ev('JZCEP.step(' + STEP_MS + ')'));
        if (!r.ok || r.done) break;
        const k = r.phase === 'cuts' ? r.cuts / Math.max(1, r.total) * 0.9 : 0.9 + 0.1 * (r.eventsDone || 0) / Math.max(1, r.events || 1);
        const el = (performance.now() - t0) / 1000, left = k > 0.03 ? el / k - el : null;
        status(`コンポを作成中… ${Math.round(k * 100)}%（${r.phase === 'cuts' ? `${r.cuts} / ${r.total} カット` : '効果を追加中'}${left != null ? `・残り約 ${Math.max(1, Math.round(left))} 秒` : ''}）`);
        progress(k);
        await new Promise(res => setTimeout(res, 40));
      }
    }
    if (r.ok) {
      let m = r.cancelled ? `中止しました：「${r.name}」は ${r.cuts} / ${r.total} カットまでです` : `「${r.name}」を作成しました（${what}${r.cuts} カット・${(+r.secs).toFixed(1)} 秒${r.audio ? '・曲入り' : ''}）`;
      if (r.fallbacks > 0) m += ` / 近い表現で置換 ${r.fallbacks} 箇所`;
      if (r.notesTotal > 0) m += ` / 注意 ${r.notesTotal} 件`;
      if (r.missingFonts && r.missingFonts.length) m += ` / この PC に無い書体（${r.missingFonts.join('・')}）は近い書体で作りました。Google Fonts から入れて AE を再起動すると、同じ書体になります`;
      if (r.fontCheck === false) m += ' / この AE（2024 より前）では書体の有無を確認できないため、スクリプト版パネルの「フォント」タブの書体（未設定なら游ゴシック・游明朝）で作りました';
      status(m); toast(r.cancelled ? '作成を中止しました' : 'After Effects にコンポを作成しました');
      if (r.notes && r.notes.length) console.warn('JIZURA AE notes', r.notes);
    } else { status('作成できませんでした: ' + r.error, true); toast('作成できませんでした'); }
  } catch (e) { status('作成できませんでした: ' + (e && e.message ? e.message : e), true); }
  finally { building = false; setBusy(false); progress(null); }
}
function cancelBuild() { if (building) { cancelReq = true; status('中止しています…（作成済みのカットで仕上げます）'); } }
async function patchCutInAE() {
  if (building) return;
  if (!(await connect())) { toast('After Effects に接続できませんでした'); return; }
  building = true; setBusy(true);
  try {
    UI.pause && UI.pause();
    const range = UI.exportRange ? UI.exportRange() : null;
    const plan = J.planForAE(S.plan, S.project, range), cuts = plan.cuts || [];
    if (!cuts.length) { status('選んだ範囲にカットがありません', true); return; }
    if (plan.range && ((S.t || 0) < plan.range.t0 - 1e-3 || (S.t || 0) > plan.range.t1 + 1e-3)) {
      status('再生位置が書き出す範囲の外にあります', true); toast('再生位置が書き出す範囲の外にあります'); return;
    }
    const relT = (S.t || 0) - (+plan.audioOffset || 0);
    let ci = cuts.findIndex(c => relT >= c.start - 1e-4 && relT < c.end);
    if (ci < 0) { for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i].start <= relT) { ci = i; break; } }
    if (ci < 0) ci = 0;
    if (!(ci >= 0 && ci < cuts.length)) { status('この位置に更新できるカットがありません', true); return; }
    const light = [...document.querySelectorAll('.ae-light')].some(el => el.checked);
    const txt = JSON.stringify(plan);
    status(`カット #${ci + 1} を更新中…`);
    await new Promise(r => setTimeout(r, 20));
    let r;
    if (fs && os && pathM) {
      const p = pathM.join(os.tmpdir(), 'jizura_patch_' + Date.now() + '.json');
      fs.writeFileSync(p, txt, 'utf8');
      r = parse(await ev('JZCEP.patchCutFromFile(' + JSON.stringify(p) + ',' + ci + ',' + light + ')'));
    } else {
      r = parse(await ev('JZCEP.patchCutFromString(' + JSON.stringify(encodeURIComponent(txt)) + ',' + ci + ',' + light + ')'));
    }
    if (r.ok) {
      let m = `「${r.name}」のカット #${r.cut}（${r.layer}）を更新しました（${(+r.secs).toFixed(1)} 秒）`;
      if (r.fallbacks > 0) m += ` / 近い表現で置換 ${r.fallbacks} 箇所`;
      if (r.notesTotal > 0) m += ` / 注意 ${r.notesTotal} 件`;
      if (r.missingFonts && r.missingFonts.length) m += ` / この PC に無い書体（${r.missingFonts.join('・')}）は近い書体で作りました。Google Fonts から入れて AE を再起動すると、同じ書体になります`;
      if (r.fontCheck === false) m += ' / この AE（2024 より前）では書体の有無を確認できないため、スクリプト版パネルの「フォント」タブの書体（未設定なら游ゴシック・游明朝）で作りました';
      status(m); toast('今のカットを更新しました');
      if (r.notes && r.notes.length) console.warn('JIZURA AE notes', r.notes);
    } else {
      status('更新できませんでした: ' + r.error, true); toast(r.error || '更新できませんでした');
    }
  } catch (e) { status('更新できませんでした: ' + (e && e.message ? e.message : e), true); }
  finally { building = false; setBusy(false); }
}
function progress(k) {
  document.querySelectorAll('.ae-prog').forEach(el => { el.hidden = k == null; const b = el.querySelector('i'); if (b) b.style.width = Math.round((k || 0) * 100) + '%'; });
}
function setBusy(b) {
  document.querySelectorAll('.ae-build,.ae-patch').forEach(el => { el.disabled = b; });
  document.querySelectorAll('.ae-cancel').forEach(el => { el.hidden = !b; });
}
async function diagnose() {
  if (!(await connect())) return;
  status('診断中…（数十秒かかることがあります）');
  await new Promise(r => setTimeout(r, 30));
  const r = parse(await ev('JZCEP.diagnose()'));
  if (!r.ok) { status(r.error, true); toast(r.error); return; }
  status(`診断：エクスプレッション ${r.expressions} 個のうちエラー ${r.errors} 個${r.partial ? '（途中まで）' : ''}` + (r.path ? ` / レポート: ${r.path}` : ' / レポートを保存できませんでした（AE の環境設定「スクリプトによるファイルへの書き込み…を許可」をオンに）'));
}

// ---------------- song / markers from the AE timeline ----------------
async function useAEAudio() {
  if (!(await connect())) return;
  const r = parse(await ev('JZCEP.selectedAudio()'));
  if (!r.ok) { toast(r.error); status(r.error, true); return; }
  if (!fs) { toast('このパネルでは曲ファイルを直接読めません。「曲を読み込む」から選んでください'); return; }
  try {
    const buf = fs.readFileSync(r.path), u8 = new Uint8Array(buf.length); u8.set(buf);
    const ok = UI.loadAudioFile ? await UI.loadAudioFile(new File([u8], r.name)) : false;
    if (ok) {
      aeAudio = { id: r.id, name: r.name, start: r.start };
      document.querySelectorAll('.ae-audio-row').forEach(el => { el.hidden = false; });
      document.querySelectorAll('.ae-audio-name').forEach(el => { el.textContent = r.name; });
      toast(`AE の「${r.name}」で拍を合わせました`);
    } else toast('この曲ファイルは読み込めませんでした（wav / mp3 / m4a などを使ってください）');
  } catch (e) { toast('曲ファイルを読めませんでした: ' + e.message); }
}
async function useAEMarkers() {
  if (!(await connect())) return;
  const r = parse(await ev('JZCEP.markers(' + (aeAudio ? (aeAudio.id | 0) : 0) + ')'));
  if (!r.ok) { toast(r.error); status(r.error, true); return; }
  const n = S.plan.lines.length, lt = {};
  r.times.slice(0, n).forEach((t, i) => { lt[i] = +(+t).toFixed(3); });
  S.project.timing.lineTimes = lt;
  UI.replan && UI.replan(); UI.syncUI && UI.syncUI(); UI.flushSave && UI.flushSave();
  toast(`${r.source === 'layer' ? 'レイヤー' : 'コンポ'}のマーカー ${Object.keys(lt).length} 個を行の開始時刻にしました` + (r.times.length < n ? `（残り ${n - r.times.length} 行は自動）` : ''));
}

// ---------------- UI ----------------
function btn(id, text, cls, fn) { const b = document.createElement('button'); b.id = id; b.textContent = text; if (cls) b.className = cls; b.addEventListener('click', fn); return b; }
function inject() {
  // header: "AE用に書き出し" (JSON) -> build right here (+ single-cut live patch)
  const hb = $('btnAE');
  if (hb) {
    const nb = hb.cloneNode(true); hb.replaceWith(nb);
    nb.textContent = 'AEでコンポを生成'; nb.title = '今の構成で After Effects にコンポを作ります'; nb.classList.add('ae-build');
    nb.addEventListener('click', buildInAE);
    const pb = btn('btnAEPatch', '今のカットを更新', 'ghost ae-patch', patchCutInAE);
    pb.title = '今の再生位置にある1カットだけを After Effects 側で差し替えます（カット数が同じとき・1秒未満）';
    nb.after(pb);
  }
  // song & timing: take them from the AE timeline
  const tim = $('audioFile') && $('audioFile').closest('.row');
  if (tim) {
    const row = document.createElement('div'); row.className = 'row wrap ae-row';
    row.append(btn('aeAudio', 'AEで選択中の曲', 'small', useAEAudio), btn('aeMarkers', 'AEのマーカーを行頭に', 'small', useAEMarkers));
    row.querySelector('#aeAudio').title = 'AE で選択している曲のレイヤーを読み込み、拍に合わせます（コンポを作るときにその曲も入ります）';
    row.querySelector('#aeMarkers').title = '選択レイヤー（無ければコンポ）のマーカーを、各行の開始時刻にします';
    tim.after(row);
  }
  $('audioFile') && $('audioFile').addEventListener('change', () => { aeAudio = null; document.querySelectorAll('.ae-audio-row').forEach(el => { el.hidden = true; }); });
  const replaceRow = '<label class="row ae-replace-row" title="前回このパネルで作ったコンポと cuts フォルダを消してから作り直します（プロジェクトパネルに古いコンポが増えません）"><input type="checkbox" class="ae-replace"><span>前のコンポを上書き</span></label>';
  // easy mode export: AE first
  const eMP4 = $('eMP4');
  if (eMP4) {
    eMP4.classList.remove('primary');
    const box = document.createElement('div'); box.className = 'ae-box';
    box.innerHTML = '<div class="outbtns"></div><label class="row ae-audio-row" hidden><input type="checkbox" class="ae-audio-in" checked><span>曲（<span class="ae-audio-name"></span>）をコンポに入れる</span></label>' + replaceRow + '<label class="row ae-light-row" title="色ズレの複製・紙の質感・グロー・粒子・一部の画面効果を省いて、After Effects での再生を軽くします（長い曲におすすめ）"><input type="checkbox" class="ae-light"><span>軽量（AE での再生を軽く）</span></label><div class="ae-prog" hidden><i></i></div><p class="note ae-status">—</p>';
    const ep = btn('eAEPatch', '今のカットだけ更新', 'small ae-patch', patchCutInAE);
    ep.title = '今の再生位置にある1カットだけを After Effects 側で差し替えます（カット数が同じとき・1秒未満）';
    box.querySelector('.outbtns').append(btn('eAEBuild', 'After Effects にコンポを作る', 'primary ae-build', buildInAE), ep, btn('eAECancel', '中止', 'small ae-cancel', cancelBuild));
    eMP4.closest('.outbtns').before(box);
  }
  // pro mode: an After Effects block at the top of the output tab
  const pane = document.querySelector('[data-pane="out"]');
  if (pane) {
    const box = document.createElement('div'); box.className = 'ae-box';
    box.innerHTML = '<h3>After Effects</h3><div class="outbtns"></div><label class="row ae-audio-row" hidden><input id="aeAudioIn" type="checkbox" class="ae-audio-in" checked><span>曲（<span class="ae-audio-name"></span>）をコンポに入れる</span></label>' + replaceRow + '<label class="row ae-light-row" title="色ズレの複製・紙の質感・グロー・粒子・一部の画面効果を省いて、After Effects での再生を軽くします（長い曲におすすめ）"><input type="checkbox" class="ae-light"><span>軽量（AE での再生を軽く）</span></label><div class="ae-prog" hidden><i></i></div><p class="note ae-status">—</p><h3>動画・画像</h3>';
    const pp = btn('aePatch', '今のカットだけ更新', 'small ae-patch', patchCutInAE);
    pp.title = '今の再生位置にある1カットだけを After Effects 側で差し替えます（カット数が同じとき・1秒未満）';
    box.querySelector('.outbtns').append(btn('aeBuild', 'AEでコンポを生成', 'primary ae-build', buildInAE), pp, btn('aeCancel', '中止', 'small ae-cancel', cancelBuild), btn('aeDiag', '診断レポートを保存', 'small', diagnose));
    box.querySelector('#aeDiag').title = '最後に作ったコンポを調べて JIZURA_report.txt を保存します（うまく作れないときに送ってください）';
    pane.prepend(box);
    const m = $('btnMP4'); m && m.classList.remove('primary');
  }
  // keep the two "include the song" checkboxes in step
  document.querySelectorAll('.ae-cancel').forEach(el => { el.hidden = true; el.title = '作成を止めます（そこまでのカットでコンポを仕上げます）'; });
  // keep the two 軽量 and 上書き checkboxes in step (remembered in this browser)
  let lightOn = false, replaceOn = false;
  try { lightOn = localStorage.getItem('jizura.aeLight') === '1'; replaceOn = localStorage.getItem('jizura.aeReplace') === '1'; } catch (e) {}
  document.querySelectorAll('.ae-light').forEach(cb => { cb.checked = lightOn; cb.addEventListener('change', () => { document.querySelectorAll('.ae-light').forEach(o => { o.checked = cb.checked; }); try { localStorage.setItem('jizura.aeLight', cb.checked ? '1' : '0'); } catch (e) {} }); });
  document.querySelectorAll('.ae-replace').forEach(cb => { cb.checked = replaceOn; cb.addEventListener('change', () => { document.querySelectorAll('.ae-replace').forEach(o => { o.checked = cb.checked; }); try { localStorage.setItem('jizura.aeReplace', cb.checked ? '1' : '0'); } catch (e) {} }); });
  document.querySelectorAll('.ae-audio-in').forEach(cb => cb.addEventListener('change', () => { document.querySelectorAll('.ae-audio-in').forEach(o => { o.checked = cb.checked; }); }));
  const style = document.createElement('style');
  style.textContent = '.ae-row{margin-top:8px;gap:6px}.ae-box{margin-bottom:12px}.ae-box h3{margin:0 0 8px}.ae-status{margin-top:8px}.ae-status.bad{color:#ff8a80;border-left-color:#ff8a80}.ae-prog{height:4px;background:rgba(255,255,255,.12);border-radius:2px;margin-top:8px;overflow:hidden}.ae-prog i{display:block;height:100%;width:0;background:var(--accent,#7cf);transition:width .3s}';
  document.head.appendChild(style);
}

// ---------------- native save dialog + external links ----------------
const origSave = J.saveFile;
J.saveFile = async (filename, data) => {
  const cfs = window.cep && window.cep.fs;
  if (!cfs || typeof cfs.showSaveDialogEx !== 'function' || !fs) return origSave(filename, data);
  let res;
  try { res = cfs.showSaveDialogEx('保存', '', [filename.split('.').pop()], filename); } catch (e) { return origSave(filename, data); }
  const p = res && res.data;
  if (!p) return 'declined';
  const blob = data instanceof Blob ? data : new Blob([data]);
  const u8 = new Uint8Array(await blob.arrayBuffer());
  fs.writeFileSync(p, NodeBuffer ? NodeBuffer.from(u8) : u8);
  toast('保存しました: ' + p);
  return 'saved';
};
document.addEventListener('click', e => {
  const a = e.target && e.target.closest ? e.target.closest('a[href^="http"]') : null;
  if (!a) return;
  e.preventDefault();
  try { window.cep.util.openURLInDefaultBrowser(a.href); } catch (err) {}
}, true);

// the app binds its own buttons on DOMContentLoaded — add ours after that
const start = () => { inject(); connect(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0)); else setTimeout(start, 0);
J.cep = { connect, buildInAE, patchCutInAE, cancelBuild, useAEAudio, useAEMarkers, diagnose, ev };
})();
