// Wires everything together: home screen, player, on-canvas handles, export dialog, shortcuts.
import * as M from './model.js';
import * as S from './store.js';
import * as A from './app.js';
import { app, h, icon, $, cur, local, select, toast, wide, live, liveEnd } from './app.js';
import { Player } from './player.js';
import { initTimeline, render as timeline, playhead, zoom, zoomFit } from './timeline.js';
import { closeSheet, panels, library, mediaChanged, follow, addText } from './panels.js';
import { layout, activeMain, activeOn } from './render.js';
import { exportVideo, bitrateFor } from './export.js';
import { onFont } from './text.js';
import { media } from './media.js';

const btn = (i, l, fn, cls = 'tb') => h('button', { class: cls, title: l, 'aria-label': l, onclick: fn }, icon(i));
try { app.player = new Player($('#screen'), () => app.p); } catch (e) { document.body.replaceChildren(h('p', { class: 'fatal' }, e.message)); throw e; }
const pl = app.player; onFont.cb = () => { if (app.p) { pl.refresh(); gizmo(); } };

// ---------- top bar and transport ----------
const name = h('input', { id: 'pname', 'aria-label': 'Projektname', spellcheck: false, onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); }, onchange: () => { app.p.name = name.value.trim() || 'Neues Projekt'; A.persist(); } });
$('#top').append(btn('chevron-left', 'Zu den Projekten', A.closeProject), name, h('button', { class: 'btn pri', onclick: exportDialog }, icon('share'), 'Export'));
const time = h('b'), total = h('span'), play = btn('play', 'Abspielen (Leertaste)', () => pl.toggle(), 'tb play');
$('#transport').append(h('div', { class: 'tc' }, time, total), h('div', { class: 'mid' }, btn('skip-back', 'Zum Anfang', () => pl.seek(0)), btn('step-back', 'Ein Bild zurück', () => step(-1)), play, btn('step-forward', 'Ein Bild vor', () => step(1))), h('div', { class: 'rgt' },
  h('span', { class: 'mob' }, btn('undo-2', 'Rückgängig', A.undo), btn('redo-2', 'Wiederholen', A.redo)),
  h('select', { class: 'q', 'aria-label': 'Vorschauqualität', title: 'Nur für die Vorschau, der Export bleibt voll', onchange: (e) => pl.setQuality(+e.target.value) }, [[640, 'Schnell'], [960, 'Normal'], [1920, 'Voll']].map(([v, l]) => h('option', { value: v, selected: v === 960 }, l))), btn('maximize', 'Vollbild', () => { const s = $('#stage'); document.fullscreenElement ? document.exitFullscreen() : (s.requestFullscreen || s.webkitRequestFullscreen)?.call(s); })));
const step = (n) => pl.seek((Math.round(pl.t * app.p.fps) + n) / app.p.fps);
pl.onTime = (t) => { if (!app.p) return; time.textContent = M.timecode(t, app.p.fps); total.textContent = M.timecode(M.projectDur(app.p), app.p.fps); playhead(); if (!pl.playing) gizmo(); follow(); };
pl.onState = (on) => { play.firstChild.firstChild.setAttribute('href', 'vendor/icons.svg#' + (on ? 'pause' : 'play')); play.setAttribute('aria-label', on ? 'Anhalten' : 'Abspielen'); $('#gizmo').hidden = on; if (!on) gizmo(); };

// ---------- player area ----------
function fit() { const p = app.p; if (!p) return; const v = $('#view'), k = Math.min(v.clientWidth / p.w, v.clientHeight / p.h), f = $('#frame'); f.style.width = p.w * k + 'px'; f.style.height = p.h * k + 'px'; pl.refresh(); gizmo(); }
new ResizeObserver(fit).observe($('#view'));
const kf = () => $('#frame').clientWidth / app.p.w; let dragging = false;
function gizmo() {
  const g = $('#gizmo'); if (!app.p || pl.playing || dragging === 'skip') return; const c = cur(), t = pl.t; g.replaceChildren(); g.className = '';
  if (!c || c.kind === 'fx' || c.kind === 'audio' || t < c.start - 1e-3 || t > M.end(c) + 1e-3) return; const L = layout(app.p, c, M.clamp(t - c.start, 0, M.dur(c) - 1e-4)); if (!L) return; const k = kf();
  const b = h('div', { class: 'gz', style: `width:${L.w * k}px;height:${L.h * k}px;transform:translate(${(L.cx - L.w / 2) * k}px,${(L.cy - L.h / 2) * k}px) rotate(${L.rot}rad)` }, ['nw', 'ne', 'sw', 'se'].map((q) => h('i', { class: 'c ' + q })), h('i', { class: 'r' + ((L.cy + L.h / 2) * k > g.clientHeight - 24 ? ' in' : '') }, icon('rotate-cw'))); g.append(b);
}
function hit(x, y) { const p = app.p, t = pl.t, vis = p.tracks.filter((k) => !k.hidden && !k.locked && k.type !== 'audio' && k.type !== 'fx').flatMap((k) => (k.type === 'main' ? activeMain(p, t) : [activeOn(k, t)])).filter(Boolean).reverse(); return vis.find((c) => { const L = layout(p, c, t - c.start); if (!L) return false; const dx = x - L.cx, dy = y - L.cy, s = Math.sin(-L.rot), q = Math.cos(-L.rot); return Math.abs(dx * q - dy * s) < L.w / 2 && Math.abs(dx * s + dy * q) < L.h / 2; }); }
const pts = new Map(); let pipe = null;
/** Let the user draw a box in the player; f gets [x0, y0, x1, y1] in 0..1. */
function area(f) {
  const fr = $('#frame'), box = h('div', { class: 'area-box' }); let a = null, b = null; fr.classList.add('area'); if (!wide()) closeSheet(); toast('Zieh im Player einen Rahmen um das Ziel.');
  const at = (e) => { const r = fr.getBoundingClientRect(); return [M.clamp((e.clientX - r.left) / r.width, 0, 1), M.clamp((e.clientY - r.top) / r.height, 0, 1)]; }, rect = () => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const show = () => { const [x, y, X, Y] = rect(); box.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${(X - x) * 100}%;height:${(Y - y) * 100}%`; }, stop = new AbortController(), o = { capture: true, signal: stop.signal }, end = () => { stop.abort(); box.remove(); fr.classList.remove('area'); };
  fr.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); fr.setPointerCapture(e.pointerId); a = b = at(e); fr.append(box); show(); }, o);
  fr.addEventListener('pointermove', (e) => { if (!a) return; e.stopPropagation(); b = at(e); show(); }, o);
  fr.addEventListener('pointerup', (e) => { if (!a) return; e.stopPropagation(); let r = rect(); const k = app.p.w / app.p.h; if (r[2] - r[0] < 0.02 || r[3] - r[1] < 0.02) r = [b[0] - 0.06, b[1] - 0.06 * k, b[0] + 0.06, b[1] + 0.06 * k].map((v) => M.clamp(v, 0, 1)); end(); f(r); }, o);
  addEventListener('pointerdown', (e) => { if (!fr.contains(e.target)) end(); }, o); addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); end(); } }, o);
}
$('#frame').addEventListener('pointerdown', (e) => {
  if (!app.p || e.button) return; e.preventDefault(); document.activeElement?.blur(); if (pl.playing) pl.pause(); const r = $('#frame').getBoundingClientRect(), k = kf(), pos = (v) => [(v.clientX - r.left) / k, (v.clientY - r.top) / k], [x0, y0] = pos(e);
  if (pipe) { const f = pipe; pipe = null; $('#frame').classList.remove('pipe'); const s = pickColor(x0 / app.p.w, y0 / app.p.h); f(s); return; }
  pts.set(e.pointerId, e); if (pts.size === 2) return; const handle = e.target.closest('#gizmo i'); let c = cur();
  if (!handle) { const under = hit(x0, y0), keep = c && c.id === under?.id; if (!keep) { select(under?.id || null); c = under; } }
  if (!c || !['video', 'image', 'text', 'sticker'].includes(c.kind)) { pts.clear(); return; }
  const u = local(c), a = { x: M.valueAt(c, 'x', u), y: M.valueAt(c, 'y', u), s: M.valueAt(c, 'scale', u), r: M.valueAt(c, 'rot', u) }, cx = app.p.w * (0.5 + a.x), cy = app.p.h * (0.5 + a.y), d0 = Math.hypot(x0 - cx, y0 - cy), a0 = Math.atan2(y0 - cy, x0 - cx); let moved = false, two = null; $('#frame').setPointerCapture(e.pointerId);
  const set = (o) => live('gz' + c.id, () => { const q = cur(); for (const n in o) M.setProp(q, n, o[n], u); });
  const mv = (v) => {
    if (!pts.has(v.pointerId)) return; pts.set(v.pointerId, v);
    if (pts.size >= 2) { const [p, q] = [...pts.values()].map(pos), d = Math.hypot(p[0] - q[0], p[1] - q[1]), w = Math.atan2(q[1] - p[1], q[0] - p[0]); two ||= { d, w, s: M.valueAt(cur(), 'scale', u), r: M.valueAt(cur(), 'rot', u) }; let ro = two.r + ((w - two.w) * 180) / Math.PI; if (Math.abs(ro - Math.round(ro / 90) * 90) < 4) ro = Math.round(ro / 90) * 90; set({ scale: M.clamp((two.s * d) / two.d, 0.02, 20), rot: ro }); moved = true; return; }
    if (two) return; const [x, y] = pos(v); if (!moved && Math.hypot(x - x0, y - y0) * k < 3) return; moved = true; const G = $('#gizmo');
    if (handle?.classList.contains('r')) { let ro = a.r + ((Math.atan2(y - cy, x - cx) - a0) * 180) / Math.PI; ro = ((ro + 540) % 360) - 180; const n = Math.round(ro / 45) * 45; if (Math.abs(ro - n) < 3) ro = n; set({ rot: ro }); }
    else if (handle) set({ scale: M.clamp((a.s * Math.hypot(x - cx, y - cy)) / Math.max(4, d0), 0.02, 20) });
    else { let nx = a.x + (x - x0) / app.p.w, ny = a.y + (y - y0) / app.p.h; const sx = Math.abs(nx) * app.p.w * k < 7, sy = Math.abs(ny) * app.p.h * k < 7; if (sx) nx = 0; if (sy) ny = 0; set({ x: nx, y: ny }); G.classList.toggle('vx', sx); G.classList.toggle('vy', sy); }
  };
  const up = (v) => { pts.delete(v.pointerId); if (pts.size) return; for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) $('#frame').removeEventListener(n, f); if (moved) liveEnd(); gizmo(); };
  for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) $('#frame').addEventListener(n, f);
});
$('#frame').addEventListener('dblclick', () => { if (cur()?.kind === 'text') { const t = $('#insp textarea'); t?.focus(); t?.select(); } });
/** Colour picker: reads the selected clip without its own key and grading, averaged over 5x5 pixels. */
function pickColor(x, y) { const c = cur(), keep = c && { chroma: structuredClone(c.chroma), adj: c.adj, filter: c.filter, sec: c.sec, curves: c.curves, wheels: c.wheels, hsl: c.hsl, lut: c.lut }; if (c) Object.assign(c, { adj: { ...M.ADJ }, filter: { id: 'none', amt: 0 }, sec: null, curves: null, wheels: null, hsl: null, lut: null }), (c.chroma.on = false); pl.draw(); const gl = pl.r.gl, o = new Uint8Array(100); gl.readPixels(Math.max(0, Math.round(x * pl.r.W) - 2), Math.max(0, Math.round((1 - y) * pl.r.H) - 2), 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, o); if (c) Object.assign(c, keep); pl.refresh(); return '#' + [0, 1, 2].map((i) => { let s = 0; for (let k = 0; k < 25; k++) s += o[k * 4 + i]; return Math.round(s / 25).toString(16).padStart(2, '0'); }).join(''); }

// ---------- export ----------
async function exportDialog() {
  const p = app.p; if (!M.projectDur(p)) return toast('Füge zuerst einen Clip hinzu.'); pl.pause(); await A.persist(); const d = $('#dlg'), o = { short: Math.min(1080, Math.min(p.w, p.h)) >= 1080 ? 1080 : 720, fps: [24, 25, 30, 50, 60].reduce((a, b) => (Math.abs(b - p.fps) < Math.abs(a - p.fps) ? b : a)), quality: 'normal', codec: 'avc' };
  const row = (l, k, items) => h('label', { class: 'xr' }, l, h('select', { onchange: (e) => { o[k] = typeof o[k] === 'number' ? +e.target.value : e.target.value; size(); } }, items.map(([v, t]) => h('option', { value: v, selected: v === o[k] }, t)))), est = h('p', { class: 'read' });
  const size = () => { const k = o.short / Math.min(p.w, p.h), w = Math.round(p.w * k), q = Math.round(p.h * k); est.textContent = `${w} × ${q}, etwa ${Math.max(1, Math.round((bitrateFor(w, q, o.fps, o.quality) + 192000) * M.projectDur(p) / 8e6))} MB`; }; size();
  const im = h('img', { src: p.thumb || '', alt: '' }), body = h('div', { class: 'xb' }, row('Auflösung', 'short', [[480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '2K'], [2160, '4K']]), row('Bilder pro Sekunde', 'fps', [24, 25, 30, 50, 60].map((f) => [f, String(f)])), row('Qualität', 'quality', [['klein', 'Kleine Datei'], ['normal', 'Empfohlen'], ['hoch', 'Hoch']]), row('Format', 'codec', [['avc', 'MP4 (H.264), läuft überall'], ['hevc', 'MP4 (HEVC), kleiner']]), est, h('button', { class: 'btn pri wide', onclick: run }, 'Exportieren'));
  const sig = {}; let busy = false; d.replaceChildren(h('div', { class: 'xh' }, h('h2', {}, 'Export'), btn('x', 'Schließen', () => (busy ? (sig.cancel = true) : d.close()))), h('div', { class: 'xw' }, im, body)); d.oncancel = (e) => { if (busy) { e.preventDefault(); sig.cancel = true; } }; d.showModal();
  async function run() {
    busy = true; const bar = h('progress', { max: 1, value: 0 }), tx = h('p', { class: 'read' }, 'Wird vorbereitet'); body.replaceChildren(h('p', {}, 'Lass dieses Fenster offen, bis das Video fertig ist.'), bar, tx, h('button', { class: 'btn wide', onclick: () => { sig.cancel = true; } }, 'Abbrechen')); let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
    try {
      const r = await exportVideo(p, { ...o, signal: sig, onProgress: (f, s) => { bar.value = f; tx.textContent = `${Math.floor(f * 100)} %` + (f < 1 && s > 1 ? `, noch etwa ${s > 90 ? Math.round(s / 60) + ' Minuten' : Math.ceil(s) + ' Sekunden'}` : ''); } });
      const fn = p.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() + '.mp4', f = new File([r.blob], fn, { type: 'video/mp4' }), url = URL.createObjectURL(f), v = h('video', { src: url, controls: true, playsInline: true }); im.replaceWith(v);
      const can = navigator.canShare?.({ files: [f] }) && matchMedia('(pointer:coarse)').matches; body.replaceChildren(...[h('h3', {}, 'Fertig'), h('p', { class: 'read' }, `${r.w} × ${r.h}, ${(r.blob.size / 1e6).toLocaleString('de', { maximumFractionDigits: 1 })} MB`), can && h('button', { class: 'btn pri wide', onclick: () => navigator.share({ files: [f] }).catch(() => {}) }, icon('share'), 'Teilen oder in Fotos sichern'), h('a', { class: 'btn wide' + (can ? '' : ' pri'), href: url, download: fn }, icon('download'), 'Datei sichern')].filter(Boolean)); d.onclose = () => { d.onclose = null; d.replaceChildren(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
    } catch (e) { if (e.name === 'AbortError') { d.close(); toast('Export abgebrochen'); } else { console.error(e); body.replaceChildren(h('h3', {}, 'Der Export hat nicht geklappt'), h('p', {}, e.message), h('button', { class: 'btn wide', onclick: () => { d.close(); exportDialog(); } }, 'Andere Einstellungen wählen')); } } finally { busy = false; lock?.release?.(); }
  }
}

// ---------- home ----------
async function home() {
  let ps = []; try { ps = (await S.list('projects')).sort((a, b) => b.updated - a.updated); S.sweep().catch(() => {}); } catch { toast('Dieses Gerät erlaubt keinen Speicher. Projekte gehen beim Schließen verloren (privates Fenster?).', true); }
  const card = (p) => h('article', {}, h('button', { class: 'open', onclick: () => A.openProject(p) }, p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('div', { class: 'blank' }, icon('film')), h('b', {}, p.name), h('small', {}, `${new Date(p.updated).toLocaleDateString('de', { day: 'numeric', month: 'long' })}, ${M.timecode(M.projectDur(p), p.fps).slice(3, 8).replace(/^0/, '')} min`)), h('div', { class: 'ca' }, btn('copy', p.name + ' duplizieren', async () => { await S.save('projects', { ...structuredClone(p), id: M.uid(), name: p.name + ' Kopie', updated: Date.now() }); home(); }), btn('trash-2', p.name + ' löschen', () => ask(`„${p.name}“ löschen?`, 'Das Projekt und seine Medien verschwinden von diesem Gerät. Das lässt sich nicht rückgängig machen.', 'Löschen', async () => { await S.remove('projects', p.id); home(); }))));
  const last = ps.find((p) => p.thumb && M.projectDur(p)), day = (p) => `${new Date(p.updated).toLocaleDateString('de', { day: 'numeric', month: 'long' })}, ${M.timecode(M.projectDur(p), p.fps).slice(3, 8).replace(/^0/, '')} min`;
  $('#home').replaceChildren(h('header', {}, h('img', { src: 'icon.svg', alt: '', width: 40, height: 40 }), h('h1', {}, 'Klappe')), h('div', { class: 'start' + (last ? '' : ' solo') }, last && h('button', { class: 'last', onclick: () => A.openProject(last) }, h('img', { src: last.thumb, alt: '' }), h('div', {}, h('i', {}, icon('play')), h('span', {}, h('b', {}, last.name), h('small', {}, 'Weiterschneiden, ' + day(last).split(', ')[1])))), h('button', { class: 'new', onclick: () => A.openProject(M.newProject()) }, h('b', {}, 'Neues Projekt'), h('small', {}, 'Leer anfangen'), icon('plus'))), ps.length ? h('h2', {}, 'Alle Projekte') : null, ps.length ? h('section', { class: 'projs', 'aria-label': 'Alle Projekte' }, ps.map(card)) : h('p', { class: 'hint' }, 'Deine Projekte erscheinen hier. Videos und Projekte bleiben auf diesem Gerät und werden nirgends hochgeladen.'));
}
function ask(t, m, ok, fn) { const d = $('#dlg'); d.oncancel = null; d.replaceChildren(h('div', { class: 'ask' }, h('h2', {}, t), h('p', {}, m), h('div', { class: 'two' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Behalten'), h('button', { class: 'btn danger', onclick: () => { d.close(); fn(); } }, ok)))); d.showModal(); }

// ---------- wiring ----------
Object.assign(app.ui, { area, closeSheet, timeline, panels, gizmo, fit, home, media: mediaChanged, all: () => { name.value = app.p.name; library(); panels(); fit(); timeline(); }, pipette: (f) => { pipe = f; $('#frame').classList.add('pipe'); toast('Tippe im Player auf die Farbe.'); }, bubble: (d) => { const b = $('#toast'); if (d == null) { b.className = ''; return; } b.textContent = M.timecode(d, app.p.fps).slice(3); b.className = 'on'; } });
initTimeline();
$('#file').addEventListener('change', async (e) => { const f = [...e.target.files]; e.target.value = ''; if (!f.length || !app.p) return; const empty = !M.allClips(app.p).length; if (!wide()) closeSheet(); /* phones: straight to the timeline, the library is hidden there */ await A.addFiles(f, { toTimeline: empty || !wide() }); if (empty && app.p) { pl.seek(0); zoomFit(); } });
addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false }); // Safari: two fingers zoom the timeline, never the page
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); if (app.p && e.dataTransfer.files.length) A.addFiles(e.dataTransfer.files, { toTimeline: !M.allClips(app.p).length }); });
addEventListener('paste', (e) => { if (app.p && e.clipboardData.files.length) A.addFiles(e.clipboardData.files); });
$('#split').addEventListener('pointerdown', (e) => { e.preventDefault(); const y = e.clientY, H = $('#tl').offsetHeight, mv = (v) => { $('#editor').style.setProperty('--tl', M.clamp(H + y - v.clientY, 150, innerHeight - 260) + 'px'); }; addEventListener('pointermove', mv); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => removeEventListener('pointermove', mv), { once: true }); });
let was = wide(); addEventListener('resize', () => { if (!app.p) return; if (was !== wide()) { was = wide(); library(); panels(); timeline(); } fit(); });
addEventListener('pagehide', () => { if (app.p) A.persist(); }); document.addEventListener('visibilitychange', () => { if (!app.p) return; if (document.hidden) { pl.pause(); A.persist(); } else { pl.readers.close(); pl.refresh(); } /* decoders may be gone after a break */ });
addEventListener('keydown', (e) => {
  if (!app.p || $('#dlg').open || /^(TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox')) return; const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  const go = m ? { z: () => (e.shiftKey ? A.redo() : A.undo()), y: A.redo, c: A.copy, v: A.paste, x: () => { A.copy(); A.del(); }, d: A.duplicate, b: A.splitHere, a: () => { app.sel = new Set(M.allClips(app.p).map((c) => c.id)); timeline(); panels(); }, e: exportDialog }[k]
    : { ' ': () => pl.toggle(), s: A.splitHere, q: () => A.trimHere('l'), w: () => A.trimHere('r'), delete: A.del, backspace: A.del, m: A.marker, t: () => addText(), arrowleft: () => step(e.shiftKey ? -10 : -1), arrowright: () => step(e.shiftKey ? 10 : 1), home: () => pl.seek(0), end: () => pl.seek(1e9), '+': () => zoom(app.pps * 1.4), '-': () => zoom(app.pps / 1.4), z: () => e.shiftKey && zoomFit(), escape: () => select(null), arrowup: () => jump(-1), arrowdown: () => jump(1) }[k];
  if (go) { if (e.target.type === 'range' && k.startsWith('arrow')) return; e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); go(); }
});
function jump(d) { const cuts = [...new Set([0, ...M.allClips(app.p).flatMap((c) => [c.start, M.end(c)])])].sort((a, b) => a - b), t = pl.t; pl.seek((d > 0 ? cuts.find((x) => x > t + 0.01) : cuts.findLast((x) => x < t - 0.01)) ?? t); }
home(); window.klappe = { app, A, M, exportVideo, media: (id) => media.get(id) }; // handy for tests and debugging
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline-Modus nicht verfügbar', e));
