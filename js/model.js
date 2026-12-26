// Project model: pure data + math, no DOM. Tested by test/model.test.js.
// All times are seconds. A clip plays `srcDur` seconds of its source, starting at `in`.
// "progress" p = seconds of source already played (0..srcDur), independent of direction.

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const MIN_DUR = 1 / 30;

export const BASE = { x: 0, y: 0, scale: 1, rot: 0, opacity: 1, vol: 1 };
export const ADJ = { exposure: 0, brightness: 0, contrast: 0, saturation: 0, temp: 0, tint: 0, highlights: 0, shadows: 0, fade: 0, sharpen: 0, vignette: 0, grain: 0, whites: 0, blacks: 0, vibrance: 0 };

export function newProject(name = 'Neues Projekt') {
  return {
    id: uid(), name, created: Date.now(), updated: Date.now(), w: 1920, h: 1080, ratio: 'auto', fps: 30,
    bg: { type: 'color', color: '#000000' }, magnet: true, snap: true, link: true, markers: [],
    tracks: [{ id: uid(), type: 'main', clips: [] }],
  };
}

export function newClip(kind, o = {}) {
  return {
    id: uid(), kind, start: 0, in: 0, srcDur: 3, speed: 1, curve: null, range: [0, 1], reverse: false, keepPitch: true,
    ...BASE, kf: {}, fadeIn: 0, fadeOut: 0, muted: false, flipH: false, flipV: false, crop: { l: 0, t: 0, r: 0, b: 0 },
    blend: 'normal', mask: { type: 'none', x: 0, y: 0, w: 0.5, h: 0.5, rot: 0, feather: 0.05, round: 0, invert: false },
    chroma: { on: false, mode: 'color', color: '#00ff00', sim: 0.3, smooth: 0.1, spill: 0.5 },
    adj: { ...ADJ }, filter: { id: 'none', amt: 1 }, lut: null, hsl: null, curves: null, wheels: null, sec: null, fx: { id: 'none', amt: 0.6, spd: 0.5, twist: 0.5 },
    anim: { in: { id: 'none', dur: 0.5 }, out: { id: 'none', dur: 0.5 }, loop: { id: 'none', dur: 1 } }, trans: null, denoise: 0, matte: null, stab: null, flow: 'off', ...o,
  };
}

// ---------- speed curves ----------
const smooth = (u) => u * u * (3 - 2 * u);

/** Speed at normalized position x of the curve; points are [x, speed], eased in between (in log space). */
export function curveSpeed(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1];
    if (x <= x1) return Math.exp(Math.log(y0) + (Math.log(y1) - Math.log(y0)) * smooth((x - x0) / Math.max(1e-9, x1 - x0)));
  }
  return points[points.length - 1][1];
}

const N = 512;
const tables = new WeakMap();
/** Cumulative timeline time at N+1 equally spaced progress positions. */
function table(c) {
  const key = c.srcDur + '|' + c.range + '|' + JSON.stringify(c.curve);
  const hit = tables.get(c);
  if (hit && hit.key === key) return hit.t;
  const t = new Float64Array(N + 1), h = c.srcDur / N, [a, b] = c.range;
  const inv = (i) => 1 / curveSpeed(c.curve, a + (b - a) * i / N);
  for (let i = 1; i <= N; i++) t[i] = t[i - 1] + h * (inv(i - 1) + 4 * inv(i - 0.5) + inv(i)) / 6;
  tables.set(c, { key, t });
  return t;
}

export const dur = (c) => (c.curve ? table(c)[N] : c.srcDur / c.speed);
export const end = (c) => c.start + dur(c);

/** Local timeline time -> progress. Extrapolates past the ends so trims can extend a clip. */
export function progressAt(c, u) {
  if (!c.curve) return u * c.speed;
  const t = table(c), h = c.srcDur / N;
  if (u <= 0) return u * curveSpeed(c.curve, c.range[0]);
  if (u >= t[N]) return c.srcDur + (u - t[N]) * curveSpeed(c.curve, c.range[1]);
  let lo = 0, hi = N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= u) lo = m; else hi = m; }
  return (lo + (u - t[lo]) / (t[hi] - t[lo])) * h;
}

/** Progress -> local timeline time (inverse of progressAt). */
export function timeAt(c, p) {
  if (!c.curve) return p / c.speed;
  const t = table(c), h = c.srcDur / N;
  if (p <= 0) return p / curveSpeed(c.curve, c.range[0]);
  if (p >= c.srcDur) return t[N] + (p - c.srcDur) / curveSpeed(c.curve, c.range[1]);
  const i = Math.min(N - 1, Math.floor(p / h));
  return t[i] + (t[i + 1] - t[i]) * (p / h - i);
}

export const srcFromProgress = (c, p) => (c.reverse ? c.in + c.srcDur - p : c.in + p);
export const srcAt = (c, u) => srcFromProgress(c, progressAt(c, u));

/** Cut or extend a clip to the progress interval [p0, p1]. Keyframes keep their place on the picture. */
export function subClip(c, p0, p1) {
  const n = structuredClone(c), t0 = timeAt(c, p0);
  n.in = c.reverse ? c.in + c.srcDur - p1 : c.in + p0;
  n.srcDur = p1 - p0;
  const [a, b] = c.range, k = (b - a) / c.srcDur;
  n.range = [a + k * p0, a + k * p1];
  for (const key in n.kf) for (const f of n.kf[key]) f.t -= t0;
  return n;
}

// ---------- keyframes ----------
export const EASE = {
  linear: (u) => u, in: (u) => u * u * u, out: (u) => 1 - (1 - u) ** 3,
  inout: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (2 - 2 * u) ** 3 / 2), hold: () => 0,
};
export function valueAt(c, prop, u) {
  const k = c.kf[prop];
  if (!k || !k.length) return c[prop];
  if (u <= k[0].t) return k[0].v;
  for (let i = 1; i < k.length; i++) if (u < k[i].t) {
    const a = k[i - 1], b = k[i];
    return a.v + (b.v - a.v) * (EASE[a.e] || EASE.linear)((u - a.t) / (b.t - a.t));
  }
  return k[k.length - 1].v;
}
export const KF_EPS = 0.02;
export const keyAt = (c, prop, u) => (c.kf[prop] || []).find((f) => Math.abs(f.t - u) < KF_EPS);
export function setKey(c, prop, u, v) {
  const hit = keyAt(c, prop, u);
  if (hit) { hit.v = v; return; }
  (c.kf[prop] ||= []).push({ t: u, v, e: 'linear' });
  c.kf[prop].sort((a, b) => a.t - b.t);
}
export function removeKey(c, prop, u) {
  const last = valueAt(c, prop, u);
  c.kf[prop] = (c.kf[prop] || []).filter((f) => Math.abs(f.t - u) >= KF_EPS);
  if (!c.kf[prop].length) { delete c.kf[prop]; c[prop] = last; }
}
/** Set a property the way the inspector does: writes a keyframe as soon as the property is animated. */
export function setProp(c, prop, v, u) {
  if (c.kf[prop]?.length) setKey(c, prop, clamp(u, 0, dur(c)), v); else c[prop] = v;
}

/** Change speed (number or curve) and stretch keyframes with the clip. */
export function setSpeed(c, { speed = c.speed, curve = null }) {
  const old = structuredClone(c);
  c.speed = clamp(speed, 0.1, 100); c.curve = curve; c.range = [0, 1];
  for (const key in c.kf) for (const f of c.kf[key]) f.t = timeAt(c, progressAt(old, f.t));
}

// ---------- project queries ----------
export const mainTrack = (p) => p.tracks.find((t) => t.type === 'main');
export const allClips = (p) => p.tracks.flatMap((t) => t.clips);
export const findClip = (p, id) => { for (const track of p.tracks) { const clip = track.clips.find((c) => c.id === id); if (clip) return { track, clip }; } return null; };
export const projectDur = (p) => allClips(p).reduce((m, c) => Math.max(m, end(c)), 0);
export const trackTypeFor = (kind) => ({ audio: 'audio', text: 'text', sticker: 'text', fx: 'fx' }[kind] || 'overlay');
export const sortTrack = (t) => t.clips.sort((a, b) => a.start - b.start);

/** Overlap (= running transition length) between main clip i and i+1. */
export function transLen(a, b) {
  if (!a?.trans || !b) return 0;
  return clamp(a.trans.dur, 0, Math.min(dur(a), dur(b)) / 2);
}

/** Close all gaps on the main track; transitions overlap their neighbours. */
export function pack(p) {
  const cs = mainTrack(p).clips;
  let t = 0;
  cs.forEach((c, i) => {
    if (i) t = p.magnet ? end(cs[i - 1]) - transLen(cs[i - 1], c) : Math.max(c.start, end(cs[i - 1]) - transLen(cs[i - 1], c));
    else if (!p.magnet) t = Math.max(0, c.start);
    c.start = t;
  });
}

/** Run an edit; with linking on, clips above/below follow the main clip they sit on. */
export function edit(p, fn) {
  const m0 = mainTrack(p).clips.map((c) => ({ id: c.id, a: c.start, b: end(c) }));
  const others = p.tracks.filter((t) => t.type !== 'main').flatMap((t) => t.clips.map((c) => ({ id: c.id, s: c.start, anchor: m0.find((m) => c.start >= m.a - 1e-6 && c.start < m.b - 1e-6) })));
  const r = fn(p);
  if (!p.magnet) sortTrack(mainTrack(p));
  pack(p);
  if (p.link) for (const o of others) {
    if (!o.anchor) continue;
    const now = findClip(p, o.id), m = findClip(p, o.anchor.id);
    if (now && m && m.track.type === 'main' && now.clip.start === o.s) now.clip.start = Math.max(0, o.s + m.clip.start - o.anchor.a);
  }
  settle(p);
  p.tracks = p.tracks.filter((t) => t.type === 'main' || t.clips.length);
  p.updated = Date.now();
  return r;
}

/** Following a main clip may push clips into each other: move the later one to a free track. */
function settle(p) {
  for (const t of [...p.tracks]) {
    if (t.type === 'main') continue;
    sortTrack(t);
    for (let i = 1; i < t.clips.length; i++) if (t.clips[i].start < end(t.clips[i - 1]) - 1e-4) {
      const [c] = t.clips.splice(i--, 1);
      place(p, c, null, p.tracks.indexOf(t));
    }
  }
}

export const isFree = (t, s, e, skip) => t.clips.every((c) => skip?.has(c.id) || end(c) <= s + 1e-4 || c.start >= e - 1e-4);

/** Put a clip on `track` if it fits, else on the first free track of its type, else on a new one. */
export function place(p, c, track = null, near = -1) {
  const type = trackTypeFor(c.kind), s = c.start, e = end(c);
  let t = track && track.type === type && !track.locked && isFree(track, s, e) ? track : null;
  t ||= p.tracks.find((k) => k.type === type && !k.locked && isFree(k, s, e));
  if (!t) {
    t = { id: uid(), type, clips: [] };
    // Order in the array = stacking order, bottom first: audio | main | overlay | fx | text
    const rank = { audio: 0, main: 1, overlay: 2, fx: 3, text: 4 };
    let i = p.tracks.findIndex((k) => rank[k.type] > rank[type]);
    if (i < 0) i = p.tracks.length;
    p.tracks.splice(i, 0, t);
  }
  t.clips.push(c); sortTrack(t);
  return t;
}

export function insertMain(p, c, t) {
  const cs = mainTrack(p).clips;
  if (!p.magnet) { c.start = t; cs.push(c); sortTrack(mainTrack(p)); return; }
  let i = cs.findIndex((k) => t < (k.start + end(k)) / 2);
  if (i < 0) i = cs.length;
  if (i > 0) cs[i - 1].trans = null;
  cs.splice(i, 0, c);
}

export function split(p, id, t) {
  const { track, clip } = findClip(p, id), u = t - clip.start;
  if (u < MIN_DUR / 2 || u > dur(clip) - MIN_DUR / 2) return null;
  const pr = progressAt(clip, u), a = subClip(clip, 0, pr), b = subClip(clip, pr, clip.srcDur);
  b.id = uid(); b.start = t; a.trans = null; a.fadeOut = 0; b.fadeIn = 0;
  a.anim.out.id = 'none'; b.anim.in.id = 'none';
  track.clips.splice(track.clips.indexOf(clip), 1, a, b);
  return b.id;
}

/** Trim one edge by moving it to timeline time t. mediaDur = Infinity for stills and text. */
export function trim(p, id, side, t, mediaDur = Infinity) {
  const { track, clip } = findClip(p, id), i = track.clips.indexOf(clip);
  const still = mediaDur === Infinity;
  const back = still ? Infinity : clip.reverse ? mediaDur - clip.in - clip.srcDur : clip.in;
  const fwd = still ? Infinity : clip.reverse ? clip.in : mediaDur - clip.in - clip.srcDur;
  const packed = track.type === 'main' && p.magnet;
  let n;
  if (side === 'l') {
    let lo = packed ? -Infinity : Math.max(0, i ? end(track.clips[i - 1]) : 0);
    const u = clamp(t, lo, end(clip) - MIN_DUR) - clip.start;
    const p0 = Math.max(-back, progressAt(clip, u)), shift = timeAt(clip, p0);
    n = subClip(clip, p0, clip.srcDur);
    if (!packed) n.start = clip.start + shift;
  } else {
    const hi = packed || !track.clips[i + 1] || (track.type === 'main' && clip.trans) ? Infinity : track.clips[i + 1].start;
    const u = clamp(t, clip.start + MIN_DUR, hi) - clip.start;
    n = subClip(clip, 0, Math.min(clip.srcDur + fwd, progressAt(clip, u)));
  }
  if (still) n.in = 0;
  track.clips[i] = n;
  return n;
}

export function removeClips(p, ids) {
  for (const t of p.tracks) {
    if (t.type === 'main') t.clips.forEach((c, i) => { if (ids.has(t.clips[i + 1]?.id)) c.trans = null; });
    t.clips = t.clips.filter((c) => !ids.has(c.id));
  }
}

/** Nearest snap point within `tol` seconds, or null. */
export function snapTo(p, times, playhead, tol, skip) {
  const pts = [0, playhead, ...p.markers];
  for (const c of allClips(p)) if (!skip.has(c.id)) pts.push(c.start, end(c));
  let best = null;
  for (const t of times) for (const s of pts) { const d = Math.abs(s - t); if (d <= tol && (!best || d < best.d)) best = { d, delta: s - t, at: s }; }
  return best;
}

export function timecode(t, fps) {
  const f = Math.max(0, Math.round(t * fps)), r = Math.round(fps), z = (n) => String(n).padStart(2, '0');
  const s = Math.floor(f / r);
  return `${z(Math.floor(s / 3600))}:${z(Math.floor(s / 60) % 60)}:${z(s % 60)}:${z(f % r)}`;
}

// ---------- captions ----------
/** Words -> short lines, broken at pauses and full stops. */
export function lines(words, max) {
  const out = []; let l = null;
  for (const w of words) {
    const t = w.text.trim(); if (!t) continue;
    const gap = /^\s/.test(w.text); // no space means the word goes on: J + 'adore
    if (l && gap && (w.t0 - l.t1 > 0.6 || l.str.length + 1 + t.length > max || w.t1 - l.t0 > 4.5 || /[.!?…؟]["“”»]?$/.test(l.str))) l = null;
    if (!l) out.push((l = { str: t, t0: w.t0, t1: w.t1 })); else { l.str += (gap ? ' ' : '') + t; l.t1 = Math.max(l.t1, w.t1); }
  }
  out.forEach((x, i) => { const n = out[i + 1]?.t0 ?? Infinity; x.t1 = Math.min(n, Math.max(x.t1, x.t0 + 0.7) + (n - x.t1 < 0.35 ? 0.35 : 0.1)); });
  return out.filter((x) => x.t1 - x.t0 > 0.05);
}
