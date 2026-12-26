// One mixer for preview and export, so both sound the same.
import { dur, end, progressAt, valueAt, mainTrack, transLen, clamp } from './model.js';
import { media, readPcm } from './media.js';

export const RATE = 48000;
const HOP = 960, WIN = 1920, SEEK = 480; // 20 ms hop, 40 ms window, ±10 ms search
const hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));

/** samples of the clip in playing order, starting at progress p */
async function pull(c, m, p, n) {
  const a = [m, c.reverse ? c.in + c.srcDur - p : c.in + p, n, c.reverse ? -1 : 1, RATE], dry = await readPcm(...a); if (!c.denoise) return dry;
  const wet = await readPcm(...a, true), k = c.denoise; return dry.map((d, ch) => d.map((v, i) => v * (1 - k) + wet[ch][i] * k));
}

/** WSOLA time stretch: follows any speed curve and keeps the pitch. */
class Stretch {
  constructor(c, m) { this.c = c; this.m = m; }
  async read(from, n) { // from, n: clip-local output samples
    if (this.pos !== from) { this.pos = from; this.k = Math.floor(from / HOP) - 1; this.nat = null; this.tail = null; this.buf = [[], []]; this.bufAt = null; this.out = null; }
    const res = [new Float32Array(n), new Float32Array(n)];
    let done = 0;
    while (done < n) {
      if (!this.out || this.pos >= this.outAt + HOP) await this.grain(Math.ceil((n - done) / HOP) + 1);
      const o = this.pos - this.outAt, len = Math.min(HOP - o, n - done);
      if (o < 0) throw new Error('stretch order');
      for (let ch = 0; ch < 2; ch++) res[ch].set(this.out[ch].subarray(o, o + len), done);
      done += len; this.pos += len;
    }
    return res;
  }
  async fetch(a, n) { // progress samples a..a+n from a read-ahead buffer
    if (this.bufAt === null || a < this.bufAt || a + n > this.bufAt + this.buf[0].length) {
      this.bufAt = a - SEEK; this.buf = await pull(this.c, this.m, this.bufAt / RATE, n + SEEK * 2 + RATE / 2);
    }
    const o = a - this.bufAt;
    return this.buf.map((b) => b.subarray(o, o + n));
  }
  async grain() {
    // window centred on the output time, so the sound stays in step with the picture
    const target = Math.round(progressAt(this.c, (this.k * HOP + HOP) / RATE) * RATE) - HOP;
    let at = target;
    if (this.nat !== null) {
      const ref = this.ref, s = await this.fetch(target - SEEK, WIN + SEEK * 2);
      let best = -Infinity;
      for (let d = 0; d <= SEEK * 2; d += 4) {
        let xy = 0, yy = 1e-6;
        for (let i = 0; i < HOP; i += 6) { const y = s[0][d + i] + s[1][d + i]; xy += ref[i] * y; yy += y * y; }
        const v = xy / Math.sqrt(yy); if (v > best) { best = v; at = target - SEEK + d; }
      }
    }
    const g = await this.fetch(at, WIN + HOP);
    const cur = [0, 1].map((ch) => { const o = new Float32Array(WIN); for (let i = 0; i < WIN; i++) o[i] = g[ch][i] * hann[i]; return o; });
    this.ref = Float32Array.from({ length: HOP }, (_, i) => g[0][HOP + i] + g[1][HOP + i]); this.nat = at + HOP;
    const start = this.k * HOP; this.k++;
    if (this.tail) { this.out = cur.map((o, ch) => { const r = new Float32Array(HOP); for (let i = 0; i < HOP; i++) r[i] = o[i] + this.tail[ch][i]; return r; }); this.outAt = start; }
    this.tail = cur.map((o) => o.slice(HOP));
    if (!this.out) return this.grain();
  }
}

export class Mixer {
  constructor(project) { this.p = project; this.st = new Map(); }
  /** Mix samples [from, from+n) of the timeline at 48 kHz stereo. */
  async mix(from, n) {
    const L = new Float32Array(n), R = new Float32Array(n), t0 = from / RATE, t1 = (from + n) / RATE, jobs = [];
    const main = mainTrack(this.p).clips;
    for (const tr of this.p.tracks) {
      if (tr.muted) continue;
      for (const c of tr.clips) {
        const m = media.get(c.mediaId);
        if (!m?.hasAudio || c.muted || c.start >= t1 || end(c) <= t0) continue;
        const i = tr.type === 'main' ? main.indexOf(c) : -1;
        const xin = i > 0 ? transLen(main[i - 1], c) : 0, xout = i >= 0 ? transLen(c, main[i + 1]) : 0;
        jobs.push(this.clip(c, m, from, n, L, R, xin, xout));
      }
    }
    await Promise.all(jobs);
    for (const ch of [L, R]) for (let i = 0; i < n; i++) { const v = ch[i], a = Math.abs(v); if (a > 0.9) ch[i] = Math.sign(v) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)); }
    return [L, R];
  }
  async clip(c, m, from, n, L, R, xin, xout) {
    const s0 = Math.round(c.start * RATE), D = dur(c), len = Math.round(D * RATE);
    const a = Math.max(from, s0), b = Math.min(from + n, s0 + len), k = b - a; if (k <= 0) return;
    const u0 = a - s0; let pcm;
    if (!c.curve && c.speed === 1) pcm = await pull(c, m, u0 / RATE, k);
    else if (c.keepPitch) {
      const key = c.id + JSON.stringify([c.in, c.srcDur, c.speed, c.curve, c.range, c.reverse, c.denoise]);
      let s = this.st.get(c.id); if (!s || s.key !== key) { s = new Stretch(c, m); s.key = key; this.st.set(c.id, s); }
      pcm = await s.read(u0, k);
    } else {
      const p0 = progressAt(c, u0 / RATE), p1 = progressAt(c, (u0 + k) / RATE), src = await pull(c, m, p0, Math.ceil((p1 - p0) * RATE) + 3);
      pcm = src.map((d) => { const o = new Float32Array(k); for (let j = 0; j < k; j++) { const x = Math.max(0, (progressAt(c, (u0 + j) / RATE) - p0) * RATE), i = Math.floor(x); o[j] = d[i] + (d[i + 1] - d[i]) * (x - i) || 0; } return o; });
    }
    const gain = (u) => {
      let g = valueAt(c, 'vol', u);
      if (c.fadeIn) g *= clamp(u / c.fadeIn, 0, 1);
      if (c.fadeOut) g *= clamp((D - u) / c.fadeOut, 0, 1);
      if (xin && u < xin) g *= Math.sin((Math.PI / 2) * (u / xin));
      if (xout && u > D - xout) g *= Math.sin((Math.PI / 2) * clamp((D - u) / xout, 0, 1));
      return g;
    };
    const STEP = 128, off = a - from;
    for (let j = 0; j < k; j += STEP) {
      const g0 = gain((u0 + j) / RATE), g1 = gain((u0 + j + STEP) / RATE);
      for (let q = j; q < Math.min(k, j + STEP); q++) { const g = g0 + (g1 - g0) * (q - j) / STEP; L[off + q] += pcm[0][q] * g; R[off + q] += pcm[1][q] * g; }
    }
  }
}

// ---------- built-in sound effects, synthesised here ----------
const noise = () => Math.random() * 2 - 1;
export const SOUNDS = [
  ['whoosh', 'Whoosh', 0.7, (t, s) => { const e = Math.sin(Math.PI * t / 0.7) ** 2; s.a = (s.a || 0) + (noise() - (s.a || 0)) * (0.02 + 0.35 * e); return s.a * e * 1.4; }],
  ['pop', 'Pop', 0.14, (t, s) => { s.p = (s.p || 0) + (900 * Math.exp(-t * 22) + 180) / RATE; return Math.sin(2 * Math.PI * s.p) * Math.exp(-t * 30); }],
  ['klick', 'Klick', 0.05, (t) => (noise() * 0.5 + Math.sin(2 * Math.PI * 2600 * t)) * Math.exp(-t * 220)],
  ['boom', 'Tiefer Schlag', 1.8, (t, s) => { s.p = (s.p || 0) + (38 + 90 * Math.exp(-t * 14)) / RATE; return Math.tanh(Math.sin(2 * Math.PI * s.p) * 2.2) * Math.exp(-t * 2.6) * 0.95; }],
  ['riser', 'Riser', 2.5, (t, s) => { const x = t / 2.5; s.a = (s.a || 0) + (noise() - (s.a || 0)) * (0.01 + 0.5 * x * x); s.p = (s.p || 0) + (120 + 900 * x * x) / RATE; return (s.a * 0.7 + Math.sin(2 * Math.PI * s.p) * 0.25) * x * x; }],
  ['ding', 'Glocke', 1.6, (t) => [[1, 1], [2.76, 0.5], [5.4, 0.25]].reduce((a, [f, g]) => a + g * Math.sin(2 * Math.PI * 1050 * f * t) * Math.exp(-t * (2.5 + f)), 0) * 0.5],
  ['kamera', 'Kamera', 0.28, (t) => noise() * (Math.exp(-t * 90) + (t > 0.12 ? 0.8 * Math.exp(-(t - 0.12) * 70) : 0)) * 0.8],
  ['fehler', 'Fehler', 0.45, (t) => Math.sign(Math.sin(2 * Math.PI * (t < 0.2 ? 220 : 165) * t)) * 0.28 * (t > 0.17 && t < 0.2 ? 0 : 1) * Math.min(1, (0.45 - t) * 20)],
  ['herz', 'Herzschlag', 1, (t) => [0, 0.28].reduce((a, o) => a + (t > o ? Math.sin(2 * Math.PI * 52 * (t - o)) * Math.exp(-(t - o) * 16) : 0), 0) * 0.95],
  ['bremse', 'Tape-Stopp', 0.9, (t, s) => { const x = 1 - t / 0.9; s.p = (s.p || 0) + 330 * x * x / RATE; return Math.tanh(Math.sin(2 * Math.PI * s.p) * 3) * 0.45 * Math.min(1, x * 6); }],
];
export function synth(id) {
  const [, name, d, f] = SOUNDS.find((s) => s[0] === id), n = Math.round(d * RATE), s = {}, v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, x) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, clamp(f(i / RATE, s), -1, 1) * 32000, true);
  return new File([v.buffer], name + '.wav', { type: 'audio/wav' });
}
