// Preview: the audio clock drives time, the newest decoded frames are drawn on every display refresh.
import { projectDur, clamp } from './model.js';
import { Readers, media } from './media.js';
import { Renderer, seekAll, needed } from './render.js';
import { Mixer, RATE } from './audio.js';

const CHUNK = RATE / 4; // 250 ms
export class Player {
  constructor(canvas, getProject) {
    this.r = new Renderer(canvas); this.get = getProject; this.t = 0; this.playing = false; this.q = 960; this.readers = new Readers(this.q); this.onTime = () => {}; this.onState = () => {};
    this.r.onRestore = () => this.refresh();
  }
  setQuality(q) { this.q = q; this.readers.close(); this.readers = new Readers(q); this.fit(); this.refresh(); }
  fit() { const p = this.get(), k = Math.min(1, this.q / Math.max(p.w, p.h)); this.r.resize(p.w * k, p.h * k); }
  draw() { this.r.draw(this.get(), this.t, this.readers); }
  /** Show time t exactly. Fast scrubbing collapses to the newest request. */
  seek(t, silent) {
    const was = this.playing; if (was) this.pause();
    this.t = clamp(t, 0, projectDur(this.get())); if (!silent) this.onTime(this.t);
    this.refresh(); if (was) this.play();
  }
  refresh() { this.dirty = true; this.work ||= this.loop().finally(() => { this.work = null; if (this.dirty && !this.playing) return this.refresh(); }); return this.work; }
  async loop() {
    while (this.dirty) {
      this.dirty = false; const p = this.get(), D = projectDur(p), t = Math.min(this.t, Math.max(0, D - 1e-3));
      this.fit(); if (this.playing) return;
      try { await seekAll(p, t, this.readers); } catch (e) { console.warn('Bild', e); }
      if (!this.playing) this.r.draw(p, t, this.readers);
    }
  }
  async play() {
    const p = this.get(), D = projectDur(p); if (this.playing || !D) return;
    this.ctx ||= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); await this.ctx.resume();
    if (this.t >= D - 0.03) this.t = 0;
    const run = this.run = Symbol(); this.playing = true; this.onState(true);
    const mixer = new Mixer(p), gain = this.gain = this.ctx.createGain(); gain.connect(this.ctx.destination);
    let pos = Math.round(this.t * RATE); const from = this.t, stop = Math.ceil(D * RATE);
    const next = async () => { const n = Math.min(CHUNK, stop - pos); const [l, r] = await mixer.mix(pos, n); pos += n; const b = this.ctx.createBuffer(2, n, RATE); b.copyToChannel(l, 0); b.copyToChannel(r, 1); return b; };
    let first;
    try { first = await next(); await seekAll(p, from, this.readers, false); } catch (e) { console.error(e); this.pause(); return; }
    if (this.run !== run) return;
    let at = this.ctx.currentTime + 0.05; const t0 = at;
    const push = (b) => { const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(gain); if (at < this.ctx.currentTime) { this.late = (this.late || 0) + 1; const o = this.ctx.currentTime - at; if (o < b.duration) s.start(0, o); } else s.start(at); at += b.duration; };
    push(first);
    (async () => { while (this.run === run && pos < stop) { if (at - this.ctx.currentTime > 0.9) { await new Promise((r) => setTimeout(r, 80)); continue; } const b = await next(); if (this.run === run) push(b); } })().catch((e) => console.error('Ton', e));
    const lat = Math.min(0.3, this.ctx.outputLatency || 0);
    const tick = () => {
      if (this.run !== run) return;
      const P = this.get(); this.t = clamp(from + this.ctx.currentTime - t0 - lat, from, D);
      if (this.t >= D - 1e-3) { this.pause(); this.t = D; this.onTime(D); return; }
      const near = needed(P, this.t, 1); this.readers.keep(new Set(near.map((c) => c.id)));
      for (const c of near) this.readers.seek(c, Math.max(0, this.t - c.start))?.catch((e) => console.warn(e));
      this.draw(); this.onTime(this.t); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  pause() {
    if (!this.playing) return; this.playing = false; this.run = null; this.onState(false);
    if (this.gain) { const g = this.gain; g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.008); setTimeout(() => g.disconnect(), 80); }
    this.refresh();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
}
export { media };
