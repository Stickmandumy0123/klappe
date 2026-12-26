// App state, undo, saving and every editing command. UI modules only call into here.
import * as M from './model.js';
import * as S from './store.js';
import { media, importFile, addDerived, grabFrame, covers } from './media.js';
import { synth } from './audio.js';
import { parseCube } from './color.js';

export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false)); return e;
}
export function icon(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', 'vendor/icons.svg#' + n); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; }

export const app = { p: null, sel: new Set(), trans: null, player: null, pps: 60, clip: null, undo: [], redo: [], ui: {} };
export const cur = () => { const id = [...app.sel].at(-1), f = id && M.findClip(app.p, id); return f ? f.clip : null; };
export const local = (c) => M.clamp(app.player.t - c.start, 0, M.dur(c));
export const wide = () => innerWidth >= 900;

let toastT; export function toast(msg, bad, ms = bad ? 7000 : 2600) { const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, ms); }

// ---------- change handling ----------
let saveT, liveKey = null;
export function changed(o = {}) {
  for (const id of [...app.sel]) if (!M.findClip(app.p, id)) app.sel.delete(id);
  if (app.trans && !M.findClip(app.p, app.trans)?.clip.trans) app.trans = null;
  app.ui.timeline?.(); if (!o.live) app.ui.panels?.(); app.ui.gizmo?.();
  const D = M.projectDur(app.p); if (app.player.t > D) { app.player.t = D; app.player.onTime(D); }
  if (app.player.playing && !o.live) app.player.seek(app.player.t); else { app.player.onTime(app.player.t); app.player.refresh(); }
  clearTimeout(saveT); saveT = setTimeout(persist, 600);
}
const snap = () => structuredClone(app.p);
function push() { app.undo.push(snap()); if (app.undo.length > 120) app.undo.shift(); app.redo = []; }
export function commit(fn) { liveKey = null; push(); const r = M.edit(app.p, fn); changed(); return r; }
/** Continuous edits (sliders, drags): one undo step per gesture. */
export function live(key, fn) { if (liveKey !== key) { push(); liveKey = key; } M.edit(app.p, fn); changed({ live: true }); }
export function liveEnd() { if (liveKey === null) return; liveKey = null; changed(); }
/** Imports and the project name are not undo steps: keep them, or undo would drop media that sweep() then deletes for good. */
function travel(from, to) { if (!from.length) return; to.push(snap()); const { media: m = [], name } = app.p, p = from.pop(); p.media = [...new Set([...(p.media || []), ...m])]; p.name = name; app.p = p; liveKey = null; changed(); app.ui.media?.(); }
export const undo = () => travel(app.undo, app.redo), redo = () => travel(app.redo, app.undo);
export async function persist() {
  if (!app.p) return; clearTimeout(saveT); const p = app.p;
  p.media = [...new Set([...(p.media || []), ...M.allClips(p).flatMap((c) => [c.mediaId, c.lut?.id, c.matte?.id, c.stab?.id])].filter(Boolean))];
  if (M.projectDur(p) && !app.player.playing) try { const c = h('canvas', { width: 800, height: Math.round((800 * p.h) / p.w) }); c.getContext('2d').drawImage(app.player.r.canvas, 0, 0, c.width, c.height); p.thumb = c.toDataURL('image/jpeg', 0.7); } catch { /* keep the old one */ }
  try { await S.save('projects', structuredClone(p)); } catch (e) { toast('Speichern hat nicht geklappt: Der Speicher dieses Geräts ist voll.', true); console.error(e); }
}

// ---------- media ----------
export const bin = () => (app.p.media || []).map((id) => media.get(id)).filter((m) => m && !['matte', 'stab'].includes(m.kind));
export async function addFiles(files, { toTimeline = false } = {}) {
  const out = [], bad = [], p = app.p, open = () => app.p?.id === p.id; files = [...files]; let at = app.player.t; // several files line up one after the other
  for (const [i, f] of files.entries()) {
    if (!open()) return out;
    toast(files.length > 1 ? `Importiere ${i + 1} von ${files.length} …` : 'Wird importiert …', false, 60000);
    try {
      if (/\.cube$/i.test(f.name)) { out.push(await addLut(f)); continue; }
      const m = await importFile(f, f.name, M.uid(), () => app.ui.media?.()); if (!open()) return out;
      (app.p.media ||= []).push(m.id); out.push(m);
      if (m.audioLost) bad.push(`Der Ton von „${m.name}“ hat ein Format, das dieses Gerät nicht lesen kann.`);
      S.save('media', { id: m.id, name: m.name, blob: f }).catch(() => toast('Zu wenig Speicher: Dieses Medium ist nach dem Neuladen weg.', true));
      if (toTimeline) { const c = addMedia(m, { t: at }); if (m.kind !== 'audio') at = M.end(c); }
    } catch (e) { bad.push(e.name === 'NotReadableError' ? `„${f.name}“ konnte nicht gelesen werden. Lade die Datei zuerst ganz auf das Gerät.` : e.message); console.warn(e); }
  }
  if (!open()) return out;
  if (bad.length) toast(bad.join(' '), true); else toast(out.length === 1 ? 'Importiert' : `${out.length} Dateien importiert`);
  navigator.storage?.persist?.(); app.ui.media?.(); persist(); return out;
}
async function addLut(f) { const l = parseCube(await f.text()), m = { id: M.uid(), name: f.name.replace(/\.cube$/i, ''), kind: 'lut', ...l }; media.set(m.id, m); (app.p.media ||= []).push(m.id); await S.save('media', { id: m.id, name: f.name, blob: f }); return m; }
export const addLutFile = addLut;
async function restore(id) { if (media.has(id)) return; const r = await S.load('media', id); if (!r) return; try { if (r.derived) await addDerived(id, r.derived); else if (/\.cube$/i.test(r.name)) media.set(id, { id, name: r.name.replace(/\.cube$/i, ''), kind: 'lut', ...parseCube(await r.blob.text()) }); else await importFile(r.blob, r.name, id, () => app.ui.media?.()); } catch (e) { console.warn('Medium fehlt', r.name, e); } }

function adopt(m) { // the first clip decides format and frame rate
  const p = app.p; if (M.allClips(p).length || p.ratio !== 'auto' || !m.w) return;
  const k = Math.min(1, 1080 / Math.min(m.w, m.h)), e = (x) => Math.round((x * k) / 2) * 2; [p.w, p.h] = [e(m.w), e(m.h)]; if (m.fps) p.fps = Math.min(60, Math.round(m.fps * 1000) / 1000);
}
export function clipFor(m) { return M.newClip(m.kind, { mediaId: m.id, name: m.name, srcDur: m.kind === 'image' ? 3 : m.dur }); }
/** where: undefined = CapCut's "+": pictures go to the main track, sound to an audio track */
export function addMedia(m, { t = app.player.t, overlay = false, track = null } = {}) {
  const c = clipFor(m);
  commit((p) => { adopt(m); if (m.kind === 'audio' || overlay) { c.start = t; if (overlay) c.scale = 0.6; M.place(p, c, track); } else M.insertMain(p, c, t); });
  select(c.id); return c;
}
export function addClip(kind, o = {}, t = app.player.t) { const c = M.newClip(kind, { start: t, srcDur: 3, ...o }); commit((p) => M.place(p, c)); select(c.id); return c; }
export async function addSound(id) { const [m] = await addFiles([synth(id)]); if (m) addMedia(m); }

/** Store an analysis result with the project. */
export async function keepDerived(d) { const id = M.uid(); await addDerived(id, d); (app.p.media ||= []).push(id); await S.save('media', { id, name: d.kind, derived: d }).catch(() => toast('Zu wenig Speicher: Das Ergebnis ist nach dem Neuladen weg.', true)); return id; }
/** Analysis of a clip that is still valid for the part it shows. */
export const fits = (c, k) => { const d = c[k] && media.get(c[k].id); return !!d && (c[k].at != null || c.kind === 'image' || (covers(d, c.in) && covers(d, c.in + c.srcDur))); };

// ---------- long jobs (analysis, models): one at a time, with progress and cancel ----------
const STOP = Symbol('stop');
export async function job(label, fn) {
  if (app.job) return toast('Warte, bis die laufende Berechnung fertig ist.');
  const p = app.p, bar = h('progress', { max: 1 }), txt = h('span', {}, label), box = $('#job'), J = app.job = { cancel: null,
    /** k: 0..1, or null while the length is unknown */
    step(k, t = label) { if (J.off) throw STOP; txt.textContent = t; if (k == null) bar.removeAttribute('value'); else bar.value = k; },
    stop() { J.off = true; J.cancel?.(STOP); } };
  box.replaceChildren(txt, bar, h('button', { class: 'tb', title: 'Abbrechen', 'aria-label': 'Abbrechen', onclick: () => J.stop() }, icon('x'))); box.hidden = false; app.player.pause();
  try { const r = await fn(J); if (app.p !== p && !J.off && app.p?.id !== p.id) return; return r; } catch (e) { if (e !== STOP) { console.error(e); toast(e.message || 'Das hat nicht geklappt.', true); } else toast('Abgebrochen'); } finally { app.job = null; box.hidden = true; if (app.p) app.ui.panels?.(); }
}

// ---------- selection and editing ----------
export function select(id, add) { if (!add) app.sel.clear(); app.trans = null; if (id) add && app.sel.has(id) ? app.sel.delete(id) : app.sel.add(id); app.ui.timeline?.(); app.ui.panels?.(); app.ui.gizmo?.(); }
export function selectTrans(id) { app.sel.clear(); app.trans = id; app.ui.timeline(); app.ui.panels('trans'); app.ui.gizmo(); }
const mediaDur = (c) => (c.kind === 'video' || c.kind === 'audio' ? media.get(c.mediaId)?.dur ?? c.in + c.srcDur : Infinity);
export const trimTo = (p, id, side, t) => M.trim(p, id, side, t, mediaDur(M.findClip(p, id).clip));
const under = () => { const t = app.player.t, hit = (c) => t > c.start + 0.01 && t < M.end(c) - 0.01, s = [...app.sel].map((i) => M.findClip(app.p, i)?.clip).filter((c) => c && hit(c)); return s.length ? s : M.mainTrack(app.p).clips.filter(hit).slice(-1); };
export function splitHere() { const cs = under(); if (!cs.length) return toast('Setze den Abspielkopf auf einen Clip, um ihn zu teilen.'); let last; const t = app.player.t; commit((p) => { for (const c of cs) last = M.split(p, c.id, t) || last; }); if (last) select(last); }
export function trimHere(side) { const cs = under(); if (!cs.length) return toast('Setze den Abspielkopf auf einen Clip.'); const t = app.player.t, st = cs[0].start; commit((p) => cs.forEach((c) => trimTo(p, c.id, side, t))); if (side === 'l' && app.p.magnet) app.player.seek(st); }
export function del() { if (app.trans) return setTrans(app.trans, null); if (!app.sel.size) return toast('Wähle zuerst einen Clip aus.'); const ids = new Set(app.sel); commit((p) => M.removeClips(p, ids)); }
export function copy() { app.clip = [...app.sel].map((i) => M.findClip(app.p, i)?.clip).filter(Boolean).map((c) => structuredClone(c)); if (app.clip.length) toast('Kopiert'); }
export function paste() { if (!app.clip?.length) return; const t0 = Math.min(...app.clip.map((c) => c.start)), ids = []; commit((p) => { for (const o of app.clip) { const c = structuredClone(o); c.id = M.uid(); c.trans = null; c.start = app.player.t + o.start - t0; ids.push(c.id); M.place(p, c); } }); app.sel = new Set(ids); changed(); }
export function duplicate() { const ids = [...app.sel], out = []; if (!ids.length) return; commit((p) => { for (const id of ids) { const { track, clip } = M.findClip(p, id), c = structuredClone(clip); c.id = M.uid(); c.trans = null; out.push(c.id); if (track.type === 'main') track.clips.splice(track.clips.indexOf(clip) + 1, 0, c), (c.start = M.end(clip)); else { c.start = M.end(clip); M.place(p, c, track); } } }); app.sel = new Set(out); changed(); }
export function patch(fn) { const ids = [...app.sel]; if (!ids.length) return toast('Wähle zuerst einen Clip aus.'); commit((p) => ids.forEach((i) => fn(M.findClip(p, i).clip))); }
export function setTrans(id, tr) { commit((p) => { const { track, clip } = M.findClip(p, id), n = track.clips[track.clips.indexOf(clip) + 1]; clip.trans = tr && { dur: clip.trans?.dur ?? 0.5, ...tr }; if (n && !p.magnet && tr) n.start = M.end(clip) - M.transLen(clip, n); }); if (tr) { app.trans = id; app.ui.timeline(); app.ui.panels(); } }
export function addTransHere(id) { const cs = M.mainTrack(app.p).clips; if (cs.length < 2) return toast('Übergänge brauchen zwei Clips hintereinander in der Hauptspur.'); let i = app.trans ? cs.findIndex((c) => c.id === app.trans) : -1; if (i < 0) { const t = app.player.t; i = cs.slice(0, -1).reduce((b, c, k) => (Math.abs(M.end(c) - t) < Math.abs(M.end(cs[b]) - t) ? k : b), 0); } setTrans(cs[i].id, { id }); const a = cs[i]; app.player.seek(Math.max(0, M.end(a) - a.trans.dur - 0.4)); app.player.play(); }
export async function freeze() {
  const c = under().find((x) => x.kind === 'video'); if (!c) return toast('Setze den Abspielkopf auf ein Video.');
  const t = app.player.t, m = media.get(c.mediaId), blob = await grabFrame(m, M.srcAt(c, t - c.start)), im = await importFile(new File([blob], 'Standbild.jpg', { type: 'image/jpeg' })); app.p.media.push(im.id); S.save('media', { id: im.id, name: im.name, blob });
  const id = M.uid(); commit((p) => { const { track } = M.findClip(p, c.id), b = M.split(p, c.id, t), s = structuredClone(M.findClip(p, c.id).clip); Object.assign(s, { id, kind: 'image', mediaId: im.id, name: 'Standbild', in: 0, srcDur: 3, speed: 1, curve: null, range: [0, 1], reverse: false, start: t, trans: null, flow: 'off' }); if (s.stab) s.stab.at = M.srcAt(c, t - c.start); if (s.matte) s.matte.at = Math.max(0, M.srcAt(c, t - c.start) - media.get(s.matte.id).a); for (const k in s.kf) { s[k] = M.valueAt(s, k, t - c.start); } s.kf = {}; if (track.type === 'main') track.clips.splice(track.clips.findIndex((x) => x.id === b), 0, s); else M.place(p, s); }); select(id);
}
export function detach() { const c = cur(); if (!c || c.kind !== 'video' || !media.get(c.mediaId)?.hasAudio) return toast('Dieser Clip hat keinen Ton.'); const a = structuredClone(c); Object.assign(a, { id: M.uid(), kind: 'audio', trans: null, name: 'Ton: ' + c.name }); commit((p) => { M.findClip(p, c.id).clip.muted = true; M.place(p, a); }); select(a.id); }
export function marker() { const t = app.player.t; commit((p) => { const i = p.markers.findIndex((x) => Math.abs(x - t) < 0.05); if (i >= 0) p.markers.splice(i, 1); else p.markers.push(t); }); }
export function toMain() { const c = cur(), f = c && M.findClip(app.p, c.id); if (!f || !['video', 'image'].includes(c.kind)) return; const up = f.track.type === 'main'; commit((p) => { const { track, clip } = M.findClip(p, c.id); const i = track.clips.indexOf(clip); if (up && i) track.clips[i - 1].trans = null; track.clips.splice(i, 1); clip.trans = null; up ? M.place(p, clip) : M.insertMain(p, clip, clip.start); }); }

const RATIOS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '4:3': [1440, 1080], '3:4': [1080, 1440], '21:9': [2520, 1080], '2:1': [2160, 1080] };
export const ratios = Object.keys(RATIOS);
export function setRatio(r) { commit((p) => { p.ratio = r; if (r === 'auto') { const m = media.get(M.mainTrack(p).clips[0]?.mediaId) || { w: 1920, h: 1080 }, k = 1080 / Math.min(m.w, m.h); [p.w, p.h] = [m.w, m.h].map((x) => Math.round((x * k) / 2) * 2); } else [p.w, p.h] = RATIOS[r]; }); app.ui.fit(); }

// ---------- voice-over ----------
let rec; export async function voice(onState) {
  if (rec) { rec.stop(); return; }
  let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } }); } catch { return toast('Kein Zugriff auf das Mikrofon. Erlaube es in den Browser-Einstellungen.', true); }
  const parts = [], t = app.player.t; rec = new MediaRecorder(st); rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = async () => { const type = rec.mimeType; rec = null; onState(false); app.player.pause(); st.getTracks().forEach((x) => x.stop()); const [m] = await addFiles([new File(parts, 'Aufnahme ' + new Date().toLocaleTimeString('de') + (type.includes('mp4') ? '.m4a' : '.webm'), { type })]); if (m) addMedia(m, { t }); };
  rec.start(); onState(true); if (M.projectDur(app.p) > t) app.player.play();
}

// ---------- projects ----------
export async function openProject(p) {
  app.undo = []; app.redo = []; app.sel.clear(); app.trans = null; app.p = p;
  for (const c of M.allClips(p)) { const d = M.newClip(c.kind); for (const k in d) if (!(k in c)) c[k] = d[k]; }
  $('#home').hidden = true; $('#editor').hidden = false; app.player.readers.close(); app.player.t = 0; app.ui.all(); app.player.onTime(0);
  await Promise.all((p.media || []).map(restore)); app.ui.fit(); changed(); app.ui.media?.();
  if (M.allClips(p).some((c) => c.mediaId && !media.has(c.mediaId))) toast('Einige Medien fehlen auf diesem Gerät.', true);
}
export async function closeProject() { app.job?.stop(); app.player.pause(); await app.player.refresh(); await persist(); app.p = null; $('#editor').hidden = true; $('#home').hidden = false; app.ui.home(); }
