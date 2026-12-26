// WebGL2 compositor. Preview and export run through the same code, only the resolution differs.
import { VS_LAYER, FS_LAYER, VS_FULL, FS_FX, FS_TRANS, FS_COPY, FS_BLUR } from './shaders.js';
import { ADJ, valueAt, dur, end, mainTrack, transLen, clamp, srcAt } from './model.js';
import { Flow } from './flow.js';
import { steady } from './motion.js';
import { FILTERS, FX, TRANS, BLENDS, MASKS, TEXT } from './looks.js';
import { media, covers, maskTime } from './media.js';
import { drawGraphic } from './text.js';
import { curveTexture, wheelRgb } from './color.js';

const KEYS = Object.keys(ADJ), idx = (list, id) => Math.max(0, list.findIndex((x) => x[0] === id));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const Z3 = [0, 0, 0];

/** In/out/loop animation -> offsets on top of the clip's own transform. */
export function animState(c, u, D) {
  const s = { x: 0, y: 0, s: 1, r: 0, o: 1, reveal: 1.01, chars: 1 };
  const out = (k) => 1 - (1 - k) ** 3, back = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
  const run = (id, k) => { // k: 0 = hidden, 1 = in place
    const e = out(k), h = 1 - e;
    if (id === 'none') return;
    if (id === 'type') { s.chars = Math.min(s.chars, k); return; }
    if (id === 'wipe') { s.reveal = Math.min(s.reveal, e * 1.01); return; }
    if (id === 'pop') { s.s *= Math.max(0, back(k)); s.o *= clamp(k * 5, 0, 1); return; }
    s.o *= clamp(k * 1.6, 0, 1);
    if (id === 'zoomin') s.s *= 1 - 0.4 * h; if (id === 'zoomout') s.s *= 1 + 0.5 * h;
    if (id === 'left') s.x -= 0.35 * h; if (id === 'right') s.x += 0.35 * h; if (id === 'up') s.y += 0.3 * h; if (id === 'down') s.y -= 0.3 * h;
    if (id === 'spin') { s.r -= 140 * h; s.s *= 1 - 0.6 * h; }
  };
  const a = c.anim;
  if (a.in.id !== 'none' && u < a.in.dur) run(a.in.id, clamp(u / a.in.dur, 0, 1));
  if (a.out.id !== 'none' && u > D - a.out.dur) run(a.out.id, clamp((D - u) / a.out.dur, 0, 1));
  if (a.loop.id !== 'none') {
    const w = (2 * Math.PI * u) / a.loop.dur, id = a.loop.id;
    if (id === 'pulse') s.s *= 1 + 0.07 * Math.sin(w); if (id === 'swing') s.r += 7 * Math.sin(w); if (id === 'float') s.y += 0.018 * Math.sin(w);
    if (id === 'shake') { s.x += 0.005 * Math.sin(w * 13); s.y += 0.006 * Math.cos(w * 17); } if (id === 'blink') s.o *= 0.5 + 0.5 * Math.cos(w); if (id === 'turn') s.r += (360 * u) / a.loop.dur;
  }
  return s;
}

/** Transform of a visual clip at local time u, in project pixels. */
export function layout(p, c, u) {
  let w, h, g = null;
  const D = dur(c), an = animState(c, u, D), sc = valueAt(c, 'scale', u);
  if (c.kind === 'text' || c.kind === 'sticker') {
    const n = an.chars < 1 && c.text ? Math.floor(an.chars * [...({ ...TEXT, ...c.text }).str].length) : Infinity;
    g = { scale: sc, n }; const r = drawGraphic(c, p.w, p.h, 1); [w, h] = [r.w, r.h];
  } else {
    const m = media.get(c.mediaId); if (!m) return null;
    const cw = m.w * (1 - c.crop.l - c.crop.r), ch = m.h * (1 - c.crop.t - c.crop.b), k = Math.min(p.w / cw, p.h / ch);
    [w, h] = [cw * k, ch * k];
  }
  return { w: w * sc * an.s, h: h * sc * an.s, cx: p.w * (0.5 + valueAt(c, 'x', u) + an.x), cy: p.h * (0.5 + valueAt(c, 'y', u) + an.y), rot: ((valueAt(c, 'rot', u) + an.r) * Math.PI) / 180, op: clamp(valueAt(c, 'opacity', u) * an.o, 0, 1), reveal: an.reveal, g };
}

/** Camera correction of a clip at source time s: [turn+scale a, b, shift x, y] for the shader, or null. */
export function stabAt(c, s) {
  const d = c.stab && media.get(c.stab.id); s = c.stab?.at ?? s; if (!covers(d, s)) return null; const { ts, steps, fps, asp } = d.data, n = ts.length;
  d.soft ||= new Map(); let q = d.soft.get(c.stab.amt); if (!q) { if (d.soft.size > 8) d.soft.clear(); d.soft.set(c.stab.amt, (q = steady(steps, fps, c.stab.amt, asp))); }
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= s + 0.002) lo = m; else hi = m; } if (ts[hi] <= s + 0.002) lo = hi;
  const f = c.flow === 'off' || lo === hi ? 0 : clamp((s - ts[lo]) / (ts[hi] - ts[lo]), 0, 1), [x, y, t, z] = q.corr[lo].map((v, k) => v + (q.corr[hi][k] - v) * f), e = Math.exp(-z), C = Math.cos(t), S = Math.sin(t);
  return [(C * e) / q.zoom, (S * e) / q.zoom, -(C * x + S * y) * e, -(-S * x + C * y) * e, asp];
}

export const activeMain = (p, t) => { const cs = mainTrack(p).clips, i = cs.findIndex((c) => t >= c.start - 1e-6 && t < end(c) - 1e-6); return i < 0 ? [] : [cs[i], cs[i + 1] && t >= cs[i + 1].start - 1e-6 ? cs[i + 1] : null].filter(Boolean); };
export const activeOn = (tr, t) => tr.clips.find((c) => t >= c.start - 1e-6 && t < end(c) - 1e-6);

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Dieser Browser unterstützt WebGL 2 nicht. Aktualisiere Safari oder Chrome.');
    this.init();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.init(); this.onRestore?.(); });
  }
  init() {
    const gl = this.gl; this.tex = new Map(); this.size = ''; this.fb = {}; this.probe = null;
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('Shader: ' + gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); }
      gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p); const u = {};
      for (let i = 0; i < (gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    this.pr = { layer: prog(VS_LAYER, FS_LAYER), fx: prog(VS_FULL, FS_FX), trans: prog(VS_FULL, FS_TRANS), copy: prog(VS_FULL, FS_COPY), blur: prog(VS_FULL, FS_BLUR) };
    this.flow = new Flow(gl, prog, () => this.quad()); this.noLut = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, this.noLut); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); this.par(gl.TEXTURE_3D);
    this.luts = new Map(); this.noTex = gl.createTexture(); this.bind(3, this.noTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); this.par(gl.TEXTURE_2D);
  }
  par(t, f) { const gl = this.gl; for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(t, k, f || gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(t, k, gl.CLAMP_TO_EDGE); }
  resize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (this.size === w + 'x' + h) return;
    const gl = this.gl; this.size = w + 'x' + h; this.W = this.canvas.width = w; this.H = this.canvas.height = h;
    for (const f of Object.values(this.fb || {})) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.f); }
    this.fb = {}; for (const [n, a, b] of [['main', w, h], ['tmp', w, h], ['a', w, h], ['b', w, h], ['s1', 160, 90], ['s2', 160, 90]]) {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, a, b, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.par(gl.TEXTURE_2D);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); this.fb[n] = { t, f, w: a, h: b };
    }
  }
  into(f) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.f : null); gl.viewport(0, 0, f ? f.w : this.W, f ? f.h : this.H); this.cur = f; }
  bind(unit, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  use(n) { this.gl.useProgram(this.pr[n].p); return this.pr[n].u; }
  quad() { this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }
  full(n, src, set) { const u = this.use(n); this.bind(0, src.t); this.gl.uniform1i(u.uTex, 0); set?.(u); this.gl.disable(this.gl.BLEND); this.quad(); }

  upload(key, ver, source) {
    const gl = this.gl; let e = this.tex.get(key);
    if (!e) { e = { t: gl.createTexture() }; this.tex.set(key, e); this.bind(0, e.t); this.par(gl.TEXTURE_2D); }
    this.bind(0, e.t);
    if (e.ver !== ver) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); e.ver = ver; }
    e.used = this.frame; return e.t;
  }
  lut(c, u) {
    const gl = this.gl, m = c.lut && media.get(c.lut.id); let t = this.noLut;
    if (m) { t = this.luts.get(m.id); if (!t) { t = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, m.size, m.size, m.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, m.data); this.par(gl.TEXTURE_3D); this.luts.set(m.id, t); } }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, t); gl.uniform1i(u.uLut, 2); gl.uniform1f(u.uLutAmt, m ? c.lut.amt : 0); gl.uniform1f(u.uLutN, m ? m.size : 2);
  }
  grade(c, u, t) {
    const gl = this.gl, f = FILTERS.find((x) => x[0] === c.filter.id)?.[2] || {}, k = c.filter.amt;
    gl.uniform1fv(u.uAdj, KEYS.map((n) => (c.adj[n] || 0) + (f[n] || 0) * k));
    gl.uniform3fv(u.uSh, (f.sh || Z3).map((v) => v * k)); gl.uniform3fv(u.uHi, (f.hi || Z3).map((v) => v * k)); gl.uniform1f(u.uTime, t); this.lut(c, u);
    gl.uniform1i(u.uHslOn, +!!c.hsl); if (c.hsl) gl.uniform3fv(u.uHsl, c.hsl.flat());
    gl.uniform1i(u.uCurOn, +!!c.curves); gl.uniform1i(u.uCur, 3); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, c.curves ? this.curve(c) : this.noTex);
    gl.uniform1i(u.uWhOn, +!!c.wheels); if (c.wheels) { const w = c.wheels; gl.uniform3fv(u.uLift, wheelRgb([w.s[0], w.s[1], w.s[2] * 0.25], 0.16)); gl.uniform3fv(u.uGam, wheelRgb([w.m[0], w.m[1], w.m[2] * 0.6], 0.35).map((v) => Math.max(0.2, 1 + v))); gl.uniform3fv(u.uGain, wheelRgb([w.h[0], w.h[1], w.h[2] * 0.4], 0.28).map((v) => 1 + v)); }
    const x = c.sec; gl.uniform1i(u.uSecOn, +!!x?.on); if (x?.on) gl.uniform1fv(u.uSec, [+x.show, x.h, x.hw, x.s0, x.s1, x.l0, x.l1, x.soft, x.hue, x.sat, x.lum, x.temp, x.tint, 0]);
  }

  curve(c) {
    const gl = this.gl, key = 'c' + c.id, ver = JSON.stringify(c.curves); let e = this.tex.get(key);
    if (!e) { e = { t: gl.createTexture() }; this.tex.set(key, e); }
    this.bind(3, e.t);
    if (e.ver !== ver) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTexture(c.curves)); this.par(gl.TEXTURE_2D); e.ver = ver; }
    e.used = this.frame; return e.t;
  }
  /** Small copy of the finished picture for scopes, auto colour and matching. */
  pixels(w = 192, h = 108) {
    const gl = this.gl; this.probe ||= (() => { const t = gl.createTexture(); this.bind(0, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.par(gl.TEXTURE_2D); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; })();
    const o = new Uint8Array(w * h * 4); this.into(this.probe); this.full('copy', this.fb.main); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); this.into(null); return o;
  }

  layer(p, c, t, readers, cover = false) {
    const u = t - c.start, L = layout(p, c, u); if (!L || (L.op <= 0 && !cover)) return;
    const gl = this.gl, k = this.W / p.w; let tex, tw, th, pre = true;
    if (L.g) { const r = drawGraphic(c, p.w, p.h, L.g.scale * k, L.g.n); tex = this.upload('g' + c.id, r.key, r.c); tw = r.c.width; th = r.c.height; } else {
      const m = media.get(c.mediaId);
      if (m.kind === 'image') { tex = this.upload('i' + m.id, 1, m.bitmap); tw = m.w; th = m.h; } else {
        const r = readers.get(c); if (!r?.cur) return; pre = false;
        tex = this.upload('v' + c.id, (r.uid ||= Math.random()) + ':' + r.ver, r.cur.canvas); tw = r.cur.canvas.width; th = r.cur.canvas.height;
        if (c.flow !== 'off' && !cover) tex = this.between(c, r, u, tex, tw, th);
      }
    }
    const mk = !cover && c.matte && readers.mask(c), mf = mk && covers(mk.m, maskTime(c, srcAt(c, u)) + mk.m.a) && mk.cur, mt = mf ? this.upload('~' + c.id, (mk.uid ||= Math.random()) + ':' + mk.ver, mf.canvas) : this.noTex;
    const tgt = this.cur; let { w, h, cx, cy, rot, op } = L, W = p.w, H = p.h;
    if (cover) { const s = Math.max(p.w / w, p.h / h) * 1.05; w *= s; h *= s; cx = W / 2; cy = H / 2; rot = 0; op = 1; }
    const bl = cover ? 0 : idx(BLENDS, c.blend);
    if (bl) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, tgt.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fb.tmp.f); gl.blitFramebuffer(0, 0, this.W, this.H, 0, 0, this.W, this.H, gl.COLOR_BUFFER_BIT, gl.NEAREST); this.into(tgt); }
    const q = this.use('layer'), s = cover ? 1 : k;
    if (cover) { W = p.w; H = p.h; }
    this.bind(1, this.fb.tmp.t); this.bind(0, tex); gl.uniform1i(q.uTex, 0); gl.uniform1i(q.uDst, 1);
    gl.uniform2f(q.uRes, W * s, H * s); gl.uniform2f(q.uSize, w * s, h * s); gl.uniform2f(q.uCenter, cx * s, cy * s); gl.uniform1f(q.uRot, rot);
    gl.uniform4f(q.uCrop, c.crop.l, c.crop.t, c.crop.r, c.crop.b); gl.uniform2f(q.uFlip, +c.flipH, +c.flipV); gl.uniform2f(q.uTexel, 1 / tw, 1 / th);
    gl.uniform1f(q.uOp, op); gl.uniform1f(q.uReveal, cover ? 2 : L.reveal); gl.uniform1i(q.uBlend, bl); gl.uniform1i(q.uPremul, +pre);
    const m = c.mask; gl.uniform1i(q.uMask, cover ? 0 : idx(MASKS, m.type)); gl.uniform4f(q.uMRect, m.x, m.y, m.w, m.h); gl.uniform4f(q.uMOpt, (m.rot * Math.PI) / 180, m.feather, m.round, +m.invert);
    const ch = c.chroma; gl.uniform4f(q.uKey, ...rgb(ch.color), ch.on && !cover ? ch.sim : -1); gl.uniform3f(q.uKey2, ch.smooth, ch.spill, { black: 1, white: 2 }[ch.mode] || 0);
    this.bind(4, mt); gl.uniform1i(q.uMat, 4); gl.uniform2f(q.uMatP, +!!mf, c.matte?.edge || 0); const sb = c.stab && stabAt(c, srcAt(c, u)); gl.uniform1f(q.uAsp, sb ? sb[4] : 0); if (sb) gl.uniform4f(q.uStab, ...sb.slice(0, 4));
    this.grade(c, q, t);
    if (bl) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    this.quad();
  }
  /** Slow motion: the picture between two source frames. */
  between(c, r, u, tex, w, h) {
    const a = r.cur, b = r.after, gap = b ? b.timestamp - a.timestamp : 0, s = gap > 0 && gap < 0.25 ? (srcAt(c, u) - a.timestamp) / gap : 0; if (s < 0.02 || s > 1.001 || !this.flow.ok) return tex;
    const tgt = this.cur, key = r.uid + ':' + a.timestamp, nx = this.upload('+' + c.id, key, b.canvas), out = this.flow.tween(c.id, key, tex, nx, w, h, Math.min(1, s), c.flow === 'flow'); this.into(tgt); return out;
  }
  scene(p, c, t, readers, f) {
    const gl = this.gl;
    if (p.bg.type === 'blur' && c && c.kind !== 'text') {
      this.into(this.fb.s1); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.layer(p, c, t, readers, true);
      for (let i = 0; i < 2; i++) { this.into(this.fb.s2); this.full('blur', this.fb.s1, (u) => gl.uniform2f(u.uDir, 1 / 160, 0)); this.into(this.fb.s1); this.full('blur', this.fb.s2, (u) => gl.uniform2f(u.uDir, 0, 1 / 90)); }
      this.into(f); this.full('copy', this.fb.s1);
    } else { this.into(f); gl.clearColor(...rgb(p.bg.color), 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (c) this.layer(p, c, t, readers);
  }
  draw(p, t, readers) {
    const gl = this.gl; if (gl.isContextLost()) return;
    this.frame = (this.frame || 0) + 1;
    const F = this.fb, main = mainTrack(p), [a, b] = main.hidden ? [] : activeMain(p, t);
    if (b) {
      this.scene(p, a, t, readers, F.a); this.scene(p, b, t, readers, F.b); this.into(F.main); this.bind(1, F.b.t);
      this.full('trans', F.a, (u) => { gl.uniform1i(u.uB, 1); gl.uniform2f(u.uRes, this.W, this.H); gl.uniform1i(u.uId, idx(TRANS, a.trans?.id)); gl.uniform1f(u.uP, clamp((t - b.start) / Math.max(1e-6, transLen(a, b)), 0, 1)); });
    } else this.scene(p, a, t, readers, F.main);
    for (const tr of p.tracks) {
      if (tr.type === 'main' || tr.type === 'audio' || tr.hidden) continue;
      const c = activeOn(tr, t); if (!c) continue;
      if (c.kind === 'fx') {
        const u0 = t - c.start; this.into(F.tmp); this.full('copy', F.main); this.into(F.main);
        this.full('fx', F.tmp, (u) => { gl.uniform2f(u.uRes, this.W, this.H); gl.uniform1i(u.uFx, idx(FX, c.fx.id)); gl.uniform1f(u.uAmt, c.fx.amt); gl.uniform1f(u.uSpd, c.fx.spd); gl.uniform1f(u.uTw, c.fx.twist); gl.uniform1f(u.uMix, clamp(valueAt(c, 'opacity', u0) * animState(c, u0, dur(c)).o, 0, 1)); this.grade(c, u, u0); });
      } else this.layer(p, c, t, readers);
    }
    this.into(null); this.full('copy', F.main);
    if (this.frame % 120 === 0) for (const [k, e] of this.tex) if (e.used < this.frame - 240) { gl.deleteTexture(e.t); this.tex.delete(k); }
    if (this.frame % 120 === 0) this.flow.keep((id) => this.tex.has('+' + id));
  }
}

/** Every clip whose picture is needed around time t. */
export function needed(p, t, ahead = 0) {
  const out = [];
  for (const tr of p.tracks) if (tr.type === 'main' || tr.type === 'overlay') for (const c of tr.clips) if ((c.kind === 'video' || c.matte) && t >= c.start - ahead - 1e-6 && t < end(c)) out.push(c);
  return out;
}
export async function seekAll(p, t, readers, keep = true) {
  const cs = needed(p, t); if (keep) readers.keep(new Set(cs.map((c) => c.id)));
  await Promise.all(cs.map((c) => readers.seek(c, t - c.start)));
}
