// Reading media: import, thumbnails, waveforms, frame-accurate video readers, PCM access.
import { Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink } from 'mediabunny';
import { uid, srcAt } from './model.js';

/** Runtime media, by id: { id, name, kind, blob, dur, w, h, fps, hasAudio, input, vt, at, thumbs, peaks, bitmap } */
export const media = new Map();
export const PEAKS = 50; // waveform values per second

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

export async function importFile(blob, name = blob.name || 'Medium', id = uid(), onUpdate = () => {}) {
  const m = { id, name, blob, thumbs: [], peaks: null, hasAudio: false };
  const looksImage = blob.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|heic|heif|svg)$/i.test(name);
  if (looksImage) {
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { bmp = await viaImg(blob); }
    const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height)), c = canvasOf(bmp.width * k, bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    Object.assign(m, { kind: 'image', dur: Infinity, w: c.width, h: c.height, bitmap: c });
    const th = canvasOf(c.width * 72 / c.height, 72); th.getContext('2d').drawImage(c, 0, 0, th.width, th.height);
    m.thumbs = [{ t: 0, c: th }];
    media.set(id, m); return m;
  }
  m.input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  if (!(await m.input.canRead())) throw new Error(`„${name}“ hat ein Format, das der Browser nicht lesen kann. Nimm MP4, MOV, WebM, MP3, WAV oder M4A.`);
  m.vt = await m.input.getPrimaryVideoTrack();
  m.at = await m.input.getPrimaryAudioTrack();
  if (m.vt && !(await m.vt.canDecode())) throw new Error(`„${name}“ nutzt den Video-Codec ${await m.vt.getCodec() || 'unbekannt'}, den dieses Gerät nicht abspielen kann. Wandle es in H.264 oder HEVC um.`);
  if (m.at && !(await m.at.canDecode())) { m.at = null; m.audioLost = true; }
  if (!m.vt && !m.at) throw new Error(`In „${name}“ steckt kein lesbares Bild und kein lesbarer Ton.`);
  m.kind = m.vt ? 'video' : 'audio';
  m.hasAudio = !!m.at;
  m.dur = await m.input.computeDuration([m.vt || m.at]);
  if (m.vt) {
    [m.w, m.h] = [await m.vt.getDisplayWidth(), await m.vt.getDisplayHeight()];
    m.fps = await guessFps(m.vt);
  }
  media.set(id, m);
  decorate(m, onUpdate);
  return m;
}

function viaImg(blob) {
  return new Promise((ok, no) => {
    const im = new Image(), url = URL.createObjectURL(blob);
    im.onload = () => { im.width ||= 1024; im.height ||= 1024; ok(im); URL.revokeObjectURL(url); };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error('Dieses Bild kann der Browser nicht öffnen.')); };
    im.src = url;
  });
}

async function guessFps(vt) {
  try { const { bestGuessFrameRate: f } = await vt.computeFrameRateMetrics({ targetPacketCount: 90 }); if (f > 1) return f; } catch { /* keep the default */ }
  return 30;
}

/** Thumbnails and waveform, in the background. */
async function decorate(m, onUpdate) {
  try {
    if (m.vt) {
      const step = Math.max(0.5, m.dur / 120), times = [];
      for (let t = 0; t < m.dur; t += step) times.push(t);
      const sink = new CanvasSink(m.vt, { height: 72, width: Math.max(2, Math.round(m.w * 72 / m.h)), fit: 'fill' });
      let i = 0;
      for await (const r of sink.canvasesAtTimestamps(times)) {
        const t = times[i++]; if (!r) continue;
        const c = canvasOf(r.canvas.width, r.canvas.height); c.getContext('2d').drawImage(r.canvas, 0, 0);
        m.thumbs.push({ t, c });
        if (m.thumbs.length === 1 || m.thumbs.length % 15 === 0) onUpdate(m);
      }
      onUpdate(m);
    }
    if (m.at) {
      const pk = new Float32Array(Math.ceil((m.dur + 1) * PEAKS));
      for await (const { buffer, timestamp } of new AudioBufferSink(m.at).buffers()) {
        const d = buffer.getChannelData(0), k = PEAKS / buffer.sampleRate, o = timestamp * PEAKS;
        for (let i = 0; i < d.length; i += 4) { const j = (o + i * k) | 0, v = Math.abs(d[i]); if (v > pk[j]) pk[j] = v; }
      }
      m.peaks = pk; onUpdate(m);
    }
  } catch (e) { console.warn('Vorschau für', m.name, e); }
}

const EPS = 0.002; // container timestamps are rounded, look a hair ahead

/** Always converges on the newest requested source time; `cur` is the frame visible at that time. */
class ForwardReader {
  constructor(m, maxSide) { this.sink = makeSink(m, maxSide, 4); this.cur = null; this.next = undefined; this.ver = 0; }
  seek(t) { this.target = t + EPS; this.busy ||= this.pump().finally(() => { this.busy = null; if (!this.dead && this.target !== this.done) return this.seek(this.target - EPS); }); return this.busy; }
  restart(t) { this.it?.return(); this.it = this.sink.canvases(Math.max(0, t)); this.next = undefined; this.fresh = true; }
  async pump() {
    for (;;) {
      const t = this.done = this.target;
      if (this.dead) return;
      if (!this.it || (this.cur && !this.atStart && t < this.cur.timestamp)) this.restart(t);
      if (this.next === undefined) this.next = (await this.it.next()).value ?? null;
      if (this.dead) return;
      if (this.next && !this.fresh && this.next.timestamp < t - 1.5) { this.restart(t); continue; } // far jump: seek instead of decoding through
      if (this.next && (this.fresh || this.next.timestamp <= t)) {
        this.atStart = this.fresh && this.next.timestamp > t; // asked before the first frame: hold it
        this.cur = this.next; this.next = undefined; this.fresh = false; this.ver++;
        continue;
      }
      if (this.fresh) { this.fresh = false; this.cur = (await this.sink.getCanvas(t)) || this.cur; this.ver++; } // asked past the end: hold the last frame
      if (this.target === t) return;
    }
  }
  close() { this.dead = true; this.it?.return(); this.cur = null; }
}

/** Backwards playback: decode short windows forward, show them backwards. */
class ReverseReader {
  constructor(m, maxSide) { this.sink = makeSink(m, maxSide, 0); this.win = maxSide > 1300 ? 0.2 : 0.4; this.parts = new Map(); this.cur = null; this.ver = 0; }
  load(i) {
    if (i < 0) return null;
    if (!this.parts.has(i)) this.parts.set(i, (async () => {
      const a = [];
      for await (const f of this.sink.canvases(i * this.win, (i + 1) * this.win)) a.push(f);
      if (!a.length) { const f = await this.sink.getCanvas(i * this.win); if (f) a.push(f); }
      return a;
    })());
    return this.parts.get(i);
  }
  async seek(t) {
    t = Math.max(0, t) + EPS; this.target = t;
    const i = Math.floor(t / this.win);
    for (const k of this.parts.keys()) if (k > i + 1 || k < i - 1) this.parts.delete(k);
    const a = await this.load(i); this.load(i - 1);
    if (this.dead || this.target !== t) return;
    const f = a.findLast((x) => x.timestamp <= t) || a[0];
    if (f && f !== this.cur) { this.cur = f; this.ver++; }
  }
  close() { this.dead = true; this.parts.clear(); this.cur = null; }
}

function makeSink(m, maxSide, poolSize) {
  const k = Math.min(1, maxSide / Math.max(m.w, m.h));
  return new CanvasSink(m.vt, { width: Math.max(2, Math.round(m.w * k)), height: Math.max(2, Math.round(m.h * k)), fit: 'fill', poolSize });
}

/** One reader per visible clip, opened shortly before it is needed. */
export class Readers {
  constructor(maxSide) { this.maxSide = maxSide; this.map = new Map(); }
  get(c) {
    const m = media.get(c.mediaId); if (!m?.vt) return null;
    let r = this.map.get(c.id);
    if (r && r.rev !== c.reverse) { r.close(); r = null; }
    if (!r) { r = c.reverse ? new ReverseReader(m, this.maxSide) : new ForwardReader(m, this.maxSide); r.rev = c.reverse; this.map.set(c.id, r); }
    return r;
  }
  seek(c, u) { return this.get(c)?.seek(Math.min(media.get(c.mediaId).dur, srcAt(c, u))); }
  keep(ids) { for (const [id, r] of this.map) if (!ids.has(id)) { r.close(); this.map.delete(id); } }
  close() { this.keep(new Set()); }
}

/** Full-resolution still of a clip's current picture (for freeze frames). */
export async function grabFrame(m, t) {
  const r = await new CanvasSink(m.vt, { poolSize: 0 }).getCanvas(Math.max(0, t + EPS)); if (!r) return null;
  const c = canvasOf(r.canvas.width, r.canvas.height); c.getContext('2d').drawImage(r.canvas, 0, 0);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
}

// ---------- PCM ----------
const BLOCK = 2, KEEP = 24; // seconds per cached block, blocks per file
async function block(m, i) {
  m.pcm ||= new Map();
  let p = m.pcm.get(i);
  if (p) { m.pcm.delete(i); m.pcm.set(i, p); return p; }
  p = (async () => {
    m.sink ||= new AudioBufferSink(m.at);
    const sr = m.sr ||= await m.at.getSampleRate(), n = BLOCK * sr, s0 = i * n, out = [new Float32Array(n), new Float32Array(n)];
    // start a little early so the codec has settled when the block begins
    for await (const { buffer, timestamp } of m.sink.buffers(Math.max(0, i * BLOCK - 0.1), (i + 1) * BLOCK)) {
      const at = Math.round(timestamp * sr) - s0;
      for (let ch = 0; ch < 2; ch++) {
        const d = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)), from = Math.max(0, -at), to = Math.min(d.length, n - at);
        if (to > from) out[ch].set(d.subarray(from, to), at + from);
      }
    }
    return out;
  })();
  m.pcm.set(i, p);
  if (m.pcm.size > KEEP) m.pcm.delete(m.pcm.keys().next().value);
  return p;
}

/** n samples at 48 kHz starting at source time t; dir = -1 reads backwards. */
export async function readPcm(m, t, n, dir, rate) {
  const out = [new Float32Array(n), new Float32Array(n)];
  const sr = m.sr ||= await m.at.getSampleRate(), bn = BLOCK * sr, step = dir * sr / rate;
  let x0 = t * sr; if (Math.abs(step) === 1) x0 = Math.round(x0);
  const x1 = x0 + step * n, lo = Math.floor((Math.min(x0, x1) - 2) / bn), hi = Math.floor((Math.max(x0, x1) + 3) / bn), max = Math.floor(m.dur * sr / bn);
  const bl = new Map();
  await Promise.all(Array.from({ length: hi - lo + 1 }, async (_, k) => { const i = lo + k; if (i >= 0 && i <= max) bl.set(i, await block(m, i)); }));
  if (hi < max && dir > 0) block(m, hi + 1); else if (lo > 0 && dir < 0) block(m, lo - 1);
  for (let ch = 0; ch < 2; ch++) {
    const o = out[ch], at = (i) => { const b = Math.floor(i / bn), d = bl.get(b); return d ? d[ch][i - b * bn] : 0; };
    for (let j = 0; j < n; j++) {
      const x = x0 + step * j, i = Math.floor(x), f = x - i;
      if (f === 0) { o[j] = at(i); continue; }
      // ponytail: cubic resampling, swap for a windowed sinc if 44.1 kHz sources ever sound dull
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      o[j] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
  }
  return out;
}
