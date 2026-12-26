// Timeline: rendering, scrolling, zooming, dragging, trimming. Desktop: moving playhead. Phone: playhead stays centred.
import * as M from './model.js';
import { app, h, icon, $, commit, select, selectTrans, live, liveEnd, changed, trimTo, wide, splitHere, trimHere, del, undo, redo, freeze, duplicate, marker, patch, voice, cur, addMedia, addFiles, setTrans } from './app.js';
import { media, PEAKS } from './media.js';
import { FX, FILTERS } from './looks.js';

const HEAD = 84, H = { main: 64, overlay: 48, audio: 44, text: 30, fx: 30 };
let sc, rows, headEl, snapEl, pad = 0, raf = 0, drag = null, mute = false, pinch = null, abort = null;
const x2t = (x) => Math.max(0, (x - pad) / app.pps), t2x = (t) => pad + t * app.pps;
const evT = (e) => { const r = sc.getBoundingClientRect(); return x2t(e.clientX - r.left + sc.scrollLeft); };

export function initTimeline() {
  sc = $('#scroll'); rows = $('#rows');
  sc.addEventListener('scroll', () => { paintSoon(); if (!wide() && !mute && !pinch && !app.player.playing && !drag) app.player.seek(sc.scrollLeft / app.pps); });
  sc.addEventListener('pointerdown', down);
  sc.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(app.pps * Math.exp(-e.deltaY * 0.01), evT(e), e.clientX); }, { passive: false });
  sc.addEventListener('contextmenu', (e) => e.preventDefault());
  // Two fingers zoom. Every step rebuilds the rows, and touch events keep going to the element that was touched first
  // even after it left the page. So listen on those elements, not on the timeline.
  const pinchMove = (e) => { if (e.touches.length !== 2) return; if (e.cancelable) e.preventDefault(); const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x = (a.clientX + b.clientX) / 2; if (pinch && d !== pinch) zoom((app.pps * d) / pinch, wide() ? evT({ clientX: x }) : app.player.t, wide() ? x : null); pinch = d; };
  const pinchEnd = (e) => { if (e.touches.length < 2) requestAnimationFrame(() => { pinch = null; }); };
  sc.addEventListener('touchmove', (e) => { if (e.touches.length === 2 && e.cancelable) e.preventDefault(); }, { passive: false });
  sc.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return; abort?.(); const [a, b] = e.touches; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    for (const { target: el } of e.touches) { el.addEventListener('touchmove', pinchMove, { passive: false }); el.addEventListener('touchend', pinchEnd); el.addEventListener('touchcancel', pinchEnd); }
  }, { passive: true });
  sc.addEventListener('dragover', (e) => e.preventDefault());
  sc.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); addFiles(e.dataTransfer.files, { toTimeline: true }); });
  new ResizeObserver(() => { if (app.p) render(); }).observe(sc);
  tools();
}
export function zoom(pps, t = app.player.t, clientX = null) {
  pps = M.clamp(pps, 2, 600); const left = sc.getBoundingClientRect().left, x = clientX == null ? (wide() ? t2x(t) - sc.scrollLeft : pad) : clientX - left;
  app.pps = pps; mute = true; render(); sc.scrollLeft = t2x(t) - x; requestAnimationFrame(() => { mute = false; }); // the scroll event comes later
  const z = $('#zoom'); if (z) z.value = Math.log(pps);
}
export function zoomFit() { const D = M.projectDur(app.p) || 10; zoom((sc.clientWidth - HEAD - 60) / D, 0); sc.scrollLeft = 0; }

function tools() {
  const b = (i, label, fn, key, cls) => h('button', { class: 'tb ' + (cls || ''), title: key ? `${label} (${key})` : label, 'aria-label': label, onclick: fn }, icon(i));
  $('#tl').append(h('div', { class: 'mob zooms' }, b('zoom-out', 'Timeline verkleinern', () => zoom(app.pps / 1.6)), b('zoom-in', 'Timeline vergrößern', () => zoom(app.pps * 1.6))));
  const tog = (i, label, key) => h('button', { class: 'tb tog', id: 'tg-' + key, title: label, 'aria-label': label, onclick: () => { commit((p) => { p[key] = !p[key]; }); } }, icon(i));
  const mic = b('mic', 'Stimme aufnehmen', () => voice((on) => mic.classList.toggle('rec', on)));
  $('#tools').replaceChildren(
    b('undo-2', 'Rückgängig', undo, '⌘Z'), b('redo-2', 'Wiederholen', redo, '⇧⌘Z'), h('i', { class: 'sep' }),
    b('scissors', 'Teilen', splitHere, 'S'), b('align-start-vertical', 'Links abschneiden', () => trimHere('l'), 'Q'), b('align-end-vertical', 'Rechts abschneiden', () => trimHere('r'), 'W'), b('trash-2', 'Löschen', del, 'Entf'), h('i', { class: 'sep' }),
    b('snowflake', 'Standbild einfügen', freeze), b('rewind', 'Rückwärts abspielen', () => patch((c) => { c.reverse = !c.reverse; })), b('flip-horizontal-2', 'Spiegeln', () => patch((c) => { c.flipH = !c.flipH; })), b('rotate-cw', 'Um 90° drehen', () => patch((c) => { c.rot = (c.rot + 90) % 360; })), b('copy', 'Duplizieren', duplicate, '⌘D'), b('bookmark', 'Marker', marker, 'M'),
    h('span', { class: 'grow' }), mic, tog('magnet', 'Hauptspur-Magnet: Lücken schließen sich', 'magnet'), tog('align-horizontal-justify-center', 'Einrasten', 'snap'), tog('link-2', 'Text und Overlays wandern mit der Hauptspur mit', 'link'), h('i', { class: 'sep' }),
    b('zoom-out', 'Verkleinern', () => zoom(app.pps / 1.4), '−'), h('input', { id: 'zoom', type: 'range', min: Math.log(2), max: Math.log(600), step: 0.01, value: Math.log(app.pps), 'aria-label': 'Zoom der Timeline', oninput: (e) => zoom(Math.exp(+e.target.value)) }), b('zoom-in', 'Vergrößern', () => zoom(app.pps * 1.4), '+'), b('maximize-2', 'Alles zeigen', zoomFit, '⇧Z'));
}

export function render() {
  const p = app.p; if (!p || !sc) return;
  const w = sc.clientWidth, D = M.projectDur(p); pad = wide() ? HEAD + 14 : Math.round(w / 2);
  for (const k of ['magnet', 'snap', 'link']) $('#tg-' + k)?.classList.toggle('on', p[k]);
  const width = wide() ? Math.max(w, t2x(D) + w * 0.5) : t2x(D) + w / 2, order = [...p.tracks].reverse().sort((a, b) => (a.type === 'audio') - (b.type === 'audio'));
  const list = order.map((t) => row(p, t));
  headEl = h('div', { id: 'playhead' }, h('span')); snapEl = h('div', { id: 'snapline', hidden: true });
  const ruler = h('div', { id: 'ruler' }, h('canvas')), marks = p.markers.map((m) => h('button', { class: 'mark', style: `left:${t2x(m)}px`, 'aria-label': 'Zum Marker springen', onclick: () => app.player.seek(m) }));
  rows.style.width = width + 'px'; rows.replaceChildren(ruler, ...marks, h('div', { class: 'spring' }), ...list, h('div', { class: 'spring' }), snapEl, headEl);
  if (!M.allClips(p).length) rows.append(h('button', { class: 'drop', style: `left:${wide() ? HEAD + 12 : pad + 8}px`, onclick: () => $('#file').click() }, icon('plus'), 'Video hinzufügen oder hier ablegen'));
  playhead(); paint();
}
const LABEL = { main: 'Hauptspur', overlay: 'Overlay', audio: 'Ton', text: 'Text', fx: 'Effekt' }, TI = { main: 'film', overlay: 'layers', audio: 'music', text: 'type', fx: 'sparkles' };
function row(p, t) {
  const b = (k, on, off, l) => h('button', { class: t[k] ? 'on' : '', 'aria-label': l, title: l, onclick: (e) => { e.stopPropagation(); commit(() => { t[k] = !t[k]; }); } }, icon(t[k] ? on : off));
  const el = h('div', { class: 'row r-' + t.type + (t.hidden || (t.type === 'audio' && t.muted) ? ' off' : ''), style: `height:${H[t.type]}px` }, wide() && h('div', { class: 'rh', title: LABEL[t.type] }, h('span', { class: 'rt' }, icon(TI[t.type])), b('locked', 'lock', 'lock-open', 'Spur sperren'), t.type !== 'audio' && b('hidden', 'eye-off', 'eye', 'Spur ausblenden'), ['main', 'overlay', 'audio'].includes(t.type) && b('muted', 'volume-x', 'volume-2', 'Spur stumm')));
  el.dataset.track = t.id;
  t.clips.forEach((c, i) => {
    el.append(clipEl(c, t));
    const n = t.clips[i + 1]; if (t.type === 'main' && n && M.end(c) >= n.start - 1e-3 && (c.trans || !(app.sel.has(c.id) || app.sel.has(n.id)))) { /* no plus under the trim handles */ const len = M.transLen(c, n); el.append(h('button', { class: 'tr' + (c.trans ? ' set' : '') + (app.trans === c.id ? ' sel' : ''), style: `left:${t2x(n.start + len / 2)}px`, 'aria-label': c.trans ? 'Übergang bearbeiten' : 'Übergang hinzufügen', onclick: (e) => { e.stopPropagation(); if (!c.trans) setTrans(c.id, { id: 'fade' }); selectTrans(c.id); } }, icon(c.trans ? 'blend' : 'plus'))); }
  });
  return el;
}
function clipEl(c, t) {
  const sel = app.sel.has(c.id), D = M.dur(c), m = media.get(c.mediaId), name = c.kind === 'text' ? c.text.str : c.kind === 'fx' ? (FX.find((f) => f[0] === c.fx.id && f[0] !== 'none') || FILTERS.find((f) => f[0] === c.filter.id && f[0] !== 'none') || [0, 'Anpassung'])[1] : c.kind === 'sticker' ? (c.sticker.type === 'emoji' ? c.sticker.v : 'Form') : c.name;
  const tags = [c.speed !== 1 && !c.curve && c.speed.toLocaleString('de', { maximumFractionDigits: 2 }) + '×', c.curve && 'Kurve', c.reverse && 'Rückwärts'].filter(Boolean).join(' · ');
  const el = h('div', { class: `clip k-${c.kind}${sel ? ' sel' : ''}${c.mediaId && !m ? ' lost' : ''}`, style: `left:${t2x(c.start)}px;width:${Math.max(4, D * app.pps - 1)}px` }, h('canvas'), h('span', { class: 'cn' }, name, tags && h('b', {}, tags), c.kind === 'video' && c.muted && icon('volume-x')), sel && !t.locked && [h('i', { class: 'hd l' }), h('i', { class: 'hd r' })]);
  el.dataset.clip = c.id;
  if (sel) { const ts = new Map(); for (const k in c.kf) for (const f of c.kf[k]) if (f.t >= -1e-3 && f.t <= D + 1e-3) ts.set(f.t.toFixed(2), f.t); for (const u of ts.values()) el.append(h('button', { class: 'kfd', style: `left:${u * app.pps}px`, 'aria-label': 'Zum Keyframe', onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); app.player.seek(c.start + u); } })); }
  return el;
}

// ---------- filmstrips, waveforms and ruler: only the visible part is painted ----------
const paintSoon = () => { raf ||= requestAnimationFrame(() => { raf = 0; paint(); }); };
export function paint() {
  if (!app.p) return; const L = sc.scrollLeft - 100, R = sc.scrollLeft + sc.clientWidth + 100, dpr = Math.min(2, devicePixelRatio);
  const fit = (cv, x0, x1, ht) => { cv.style.left = x0 + 'px'; cv.width = Math.max(1, (x1 - x0) * dpr); cv.height = ht * dpr; cv.style.width = x1 - x0 + 'px'; cv.style.height = ht + 'px'; const g = cv.getContext('2d'); g.scale(dpr, dpr); g.translate(-x0, 0); return g; };
  for (const el of rows.querySelectorAll('.clip')) {
    const c = M.findClip(app.p, el.dataset.clip)?.clip; if (!c) continue; const X = t2x(c.start), W = M.dur(c) * app.pps, a = Math.max(0, L - X), b = Math.min(W, R - X); if (b <= a) continue;
    const m = media.get(c.mediaId); if (!m) continue; const ht = el.clientHeight, g = fit(el.firstChild, a, b, ht), film = m.thumbs.length && c.kind !== 'audio', wh = c.kind === 'audio' ? ht : m.hasAudio && !c.muted ? 16 : 0;
    if (film) { const th = ht - (ht > 50 ? wh : 0), tw = Math.max(20, (th * m.w) / m.h); for (let x = Math.floor(a / tw) * tw; x < b; x += tw) { const s = M.srcAt(c, (x + tw / 2) / app.pps); let k = m.thumbs[0]; if (m.thumbs.length > 1) k = m.thumbs[M.clamp(Math.round(s / (m.thumbs[1].t - m.thumbs[0].t)), 0, m.thumbs.length - 1)]; g.drawImage(k.c, x, 0, tw, th); } }
    if (wh && m.peaks && (c.kind === 'audio' || ht > 50)) { g.fillStyle = c.kind === 'audio' ? '#8fe0d3' : '#a9b8f5'; const base = ht - (c.kind === 'audio' ? 2 : 0), mx = wh * (c.kind === 'audio' ? 0.62 : 1), D = M.dur(c); for (let x = Math.floor(a); x < b; x += 2) { const u = x / app.pps, i = Math.floor(M.srcAt(c, u) * PEAKS), n = Math.max(1, Math.ceil((2 / app.pps) * PEAKS * c.speed)); let v = 0; for (let k = 0; k < n; k++) v = Math.max(v, m.peaks[i + k] || 0); v *= M.valueAt(c, 'vol', u) * (c.fadeIn ? Math.min(1, u / c.fadeIn) : 1) * (c.fadeOut ? M.clamp((D - u) / c.fadeOut, 0, 1) : 1); const y = Math.max(0.5, Math.min(1, v) * mx); g.fillRect(x, base - y, 1.3, y); } }
  }
  const cv = $('#ruler canvas'); if (!cv) return; const g = fit(cv, Math.max(0, L), R, 24), step = [1 / 30, 1 / 10, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * app.pps >= 70) || 1200; g.fillStyle = '#8895b5'; g.font = '10.5px Figtree, sans-serif';
  for (let i = Math.max(0, Math.floor(x2t(L) / step)); t2x(i * step) < R; i++) { const t = i * step, x = t2x(t); g.fillRect(x, 16, 1, 8); for (let k = 1; k < 5; k++) g.fillRect(x + (k * step * app.pps) / 5, 20, 1, 4); g.fillText(step < 0.5 ? `${Math.floor(t)}:${String(Math.round((t % 1) * app.p.fps)).padStart(2, '0')}f` : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.round((t % 60) * 10) / 10).padStart(2, '0')}`, x + 4, 12); }
}
export function playhead() {
  if (!headEl) return; const t = app.player.t; headEl.style.transform = `translateX(${t2x(t)}px)`;
  if (!wide()) { if (Math.abs(sc.scrollLeft - t * app.pps) > 0.7) { mute = true; sc.scrollLeft = t * app.pps; requestAnimationFrame(() => { mute = false; }); } } else if (app.player.playing) { const x = t2x(t) - sc.scrollLeft; if (x > sc.clientWidth - 40 || x < HEAD) sc.scrollLeft = t2x(t) - HEAD - 60; }
}

// ---------- pointer ----------
function down(e) {
  if (e.button || !e.isPrimary || e.target.closest('button,.rh')) return;
  const el = e.target.closest('.clip'), touch = e.pointerType === 'touch';
  if (!el) { if (touch && !wide()) { tap(e, () => select(null)); return; } if (touch && !e.target.closest('#ruler,#playhead')) { tap(e, () => { select(null); app.player.seek(evT(e)); }); return; } if (!e.target.closest('#ruler,#playhead')) select(null); scrub(e); return; }
  const id = el.dataset.clip, f = M.findClip(app.p, id); if (!f) return;
  if (f.track.locked) return;
  if (e.target.classList.contains('hd')) return trimDrag(e, id, e.target.classList.contains('l') ? 'l' : 'r');
  if (touch && !app.sel.has(id)) { tap(e, () => select(id)); return; }
  if (!app.sel.has(id) || e.shiftKey || e.metaKey) select(id, e.shiftKey || e.metaKey);
  moveDrag(e, id, touch);
}
function tap(e, fn) { const x = e.clientX, y = e.clientY; const up = (v) => { off(); if (!pinch && Math.hypot(v.clientX - x, v.clientY - y) < 8) fn(); }, off = () => { removeEventListener('pointerup', up); removeEventListener('pointercancel', off); }; addEventListener('pointerup', up); addEventListener('pointercancel', off); }
/** Runs a drag until release; `move` gets the raw event. Escape or a cancelled touch aborts. */
function track(e, move, done) {
  e.preventDefault(); try { sc.setPointerCapture(e.pointerId); } catch { /* the target is re-rendered */ } let last = e, edge; const go = () => { move(last); };
  const mv = (v) => { if (v.pointerId === e.pointerId) { last = v; go(); } }, key = (v) => { if (v.key === 'Escape') fin(false); };
  edge = setInterval(() => { if (!wide()) return; const r = sc.getBoundingClientRect(), d = last.clientX > r.right - 30 ? 14 : last.clientX < r.left + HEAD + 10 && sc.scrollLeft > 0 ? -14 : 0; if (d) { sc.scrollLeft += d; go(); } }, 30);
  const fin = (ok) => { clearInterval(edge); abort = null; sc.removeEventListener('pointermove', mv); sc.removeEventListener('pointerup', up); sc.removeEventListener('pointercancel', no); removeEventListener('keydown', key, true); drag = null; done(ok, last); }, up = (v) => { last = v; fin(true); }, no = () => fin(false);
  sc.addEventListener('pointermove', mv); sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', no); addEventListener('keydown', key, true); drag = true; abort = no;
}
function scrub(e) { const go = (v) => app.player.seek(evT(v)); go(e); track(e, go, () => {}); }
const line = (at) => { snapEl.hidden = at == null; if (at != null) snapEl.style.left = t2x(at) + 'px'; };
const snapped = (ts, skip) => (app.p.snap ? M.snapTo(app.p, ts, app.player.t, 9 / app.pps, skip) : null);

function trimDrag(e, id, side) {
  const base = structuredClone(app.p), c0 = M.findClip(base, id).clip, x0 = evT(e), e0 = side === 'l' ? c0.start : M.end(c0), was = app.player.t; let moved = false;
  track(e, (v) => {
    let t = e0 + evT(v) - x0; if (!moved && Math.abs(t - e0) * app.pps < 3) return; moved = true;
    const s = snapped([t], new Set([id])); if (s) t += s.delta;
    live('trim' + id, (p) => { p.tracks = structuredClone(base.tracks); trimTo(p, id, side, t); });
    line(s?.at); const c = M.findClip(app.p, id).clip; app.player.t = side === 'l' ? c.start : Math.max(c.start, M.end(c) - 0.5 / app.p.fps); app.player.refresh(); app.ui.bubble?.(M.dur(c));
  }, (ok) => { app.ui.bubble?.(null); if (!moved) return; if (!ok) { app.p.tracks = base.tracks; } app.player.t = Math.min(was, M.projectDur(app.p)); liveEnd(); });
}
function moveDrag(e, id, touch) {
  const x0 = e.clientX, y0 = e.clientY, t0 = evT(e), ids = [...app.sel], cs = ids.map((i) => M.findClip(app.p, i).clip), f = M.findClip(app.p, id), D = M.dur(f.clip); let on = false, dt = 0, target = null, els = [], gap = null;
  track(e, (v) => {
    if (!on) { if (Math.hypot(v.clientX - x0, v.clientY - y0) < (touch ? 8 : 4)) return; on = true; els = ids.map((i) => rows.querySelector(`[data-clip="${i}"]`)); els.forEach((x) => x?.classList.add('drag')); gap = h('div', { class: 'gap', hidden: true }); rows.append(gap); }
    dt = Math.max(-Math.min(...cs.map((c) => c.start)), evT(v) - t0);
    const s = snapped(cs.flatMap((c) => [c.start + dt, M.end(c) + dt]), new Set(ids)); if (s) dt += s.delta;
    els.forEach((x) => { if (x) x.style.pointerEvents = 'none'; }); const under = document.elementFromPoint(v.clientX, v.clientY)?.closest('.row'); target = ids.length > 1 ? f.track : app.p.tracks.find((t) => t.id === under?.dataset.track) || 'new';
    const main = target.type === 'main' && app.p.magnet; line(main ? null : s?.at); gap.hidden = !main; if (main) { const m = target.clips.filter((c) => !ids.includes(c.id)), t = evT(v), n = m.find((c) => t < (c.start + M.end(c)) / 2), at = n ? n.start : m.length ? M.end(m.at(-1)) : 0, r = rows.querySelector(`[data-track="${target.id}"]`); gap.style.cssText = `left:${t2x(at)}px;top:${r.offsetTop}px;height:${r.offsetHeight}px`; }
    els.forEach((x) => { if (x) x.style.transform = `translate(${dt * app.pps}px,${ids.length > 1 ? 0 : v.clientY - y0}px)`; });
  }, (ok, v) => {
    line(null); gap?.remove(); if (!on) { if (!touch && !e.shiftKey && !e.metaKey && ids.length > 1) select(id); return; }
    if (!ok) return render(); const at = evT(v), visual = ['video', 'image'].includes(f.clip.kind);
    commit((p) => {
      if (ids.length > 1) { for (const i of ids) { const { track: t, clip: c } = M.findClip(p, i); if (t.type === 'main' && p.magnet) continue; c.start += dt; t.clips.splice(t.clips.indexOf(c), 1); t.type === 'main' ? M.insertMain(p, c, c.start) : M.place(p, c, t); } return; }
      const { track: from, clip: c } = M.findClip(p, id), to = target === 'new' ? null : p.tracks.find((t) => t.id === target.id), i = from.clips.indexOf(c); if (from.type === 'main') { if (i) from.clips[i - 1].trans = null; c.trans = null; }
      from.clips.splice(i, 1); c.start += dt; const mains = M.mainTrack(p).clips;
      if ((to?.type === 'main' && visual) || (from.type === 'main' && !to && !mains.length)) return M.insertMain(p, c, p.magnet ? at : c.start);
      if (!to || (to.type !== M.trackTypeFor(c.kind) && to !== from)) { if (from.type === 'main' && to && !visual) return M.insertMain(p, c, at); const hold = p.tracks.filter((t) => t.type === M.trackTypeFor(c.kind) && !t.locked); if (!to) { hold.forEach((t) => { t.locked = true; }); M.place(p, c); hold.forEach((t) => { t.locked = false; }); return; } }
      M.place(p, c, to);
    });
  });
}
/** Drag a library tile onto the timeline (mouse and pencil). */
export function tileDrag(e, make, ghost) {
  if (e.pointerType === 'touch' || e.button) return; const x0 = e.clientX, y0 = e.clientY; let g = null;
  const mv = (v) => { if (!g && Math.hypot(v.clientX - x0, v.clientY - y0) > 6) { g = ghost.cloneNode(true); g.querySelectorAll('canvas').forEach((c, i) => c.getContext('2d').drawImage(ghost.querySelectorAll('canvas')[i], 0, 0)); g.className += ' ghost'; document.body.append(g); } if (!g) return; g.style.transform = `translate(${v.clientX - 40}px,${v.clientY - 25}px)`; const r = sc.getBoundingClientRect(), inside = v.clientX > r.left && v.clientX < r.right && v.clientY > r.top && v.clientY < r.bottom; line(inside ? evT(v) : null); };
  const up = (v) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (!g) return; g.remove(); line(null); addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true }); setTimeout(() => {}, 0); const r = sc.getBoundingClientRect(); if (v.clientY < r.top || v.clientY > r.bottom || v.clientX < r.left) return; const row = document.elementFromPoint(v.clientX, v.clientY)?.closest('.row'), tr = app.p.tracks.find((t) => t.id === row?.dataset.track); make(evT(v), tr); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
