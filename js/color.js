// Color math shared by the renderer and the inspector: curves, wheels, auto correction, matching, scopes.
import { clamp } from './model.js';

export const HUES = [['Rot', 0], ['Orange', 30], ['Gelb', 60], ['Grün', 120], ['Aqua', 180], ['Blau', 225], ['Lila', 270], ['Magenta', 315]];
export const newHsl = () => HUES.map(() => [0, 0, 0]);
export const newCurves = () => ({ m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]], hs: [], hh: [], hl: [], ls: [] });
export const newWheels = () => ({ s: [0, 0, 0], m: [0, 0, 0], h: [0, 0, 0] });
export const newSec = () => ({ on: false, show: false, h: 120, hw: 40, s0: 0.15, s1: 1, l0: 0, l1: 1, soft: 0.25, hue: 0, sat: 0, lum: 0, temp: 0, tint: 0 });

/** Monotone cubic through sorted points, so curves never overshoot. */
export function spline(pts, n = 256) {
  const o = new Float32Array(n), k = pts.length;
  if (k === 1) return o.fill(pts[0][1]);
  const d = [], m = [];
  for (let i = 0; i < k - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / Math.max(1e-6, pts[i + 1][0] - pts[i][0]));
  m.push(d[0]); for (let i = 1; i < k - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i])); m.push(d[k - 2]);
  for (let i = 0, j = 0; i < n; i++) {
    const x = i / (n - 1);
    if (x <= pts[0][0]) { o[i] = pts[0][1]; continue; } if (x >= pts[k - 1][0]) { o[i] = pts[k - 1][1]; continue; }
    while (x > pts[j + 1][0]) j++;
    const h = pts[j + 1][0] - pts[j][0], t = (x - pts[j][0]) / h, t2 = t * t, t3 = t2 * t;
    o[i] = (2 * t3 - 3 * t2 + 1) * pts[j][1] + (t3 - 2 * t2 + t) * h * m[j] + (3 * t2 - 2 * t3) * pts[j + 1][1] + (t3 - t2) * h * m[j + 1];
  }
  return o;
}
/** Hue curves wrap around; empty = flat. Values are 0..1 with 0.5 = unchanged. */
export function hueSpline(pts, wrap = true) {
  if (!pts.length) return new Float32Array(256).fill(0.5);
  if (!wrap) return spline(pts);
  return spline([...pts.map(([x, y]) => [x - 1, y]), ...pts, ...pts.map(([x, y]) => [x + 1, y])]);
}
/** 256x2 RGBA: row 0 = RGB curves, row 1 = hue/hue, hue/sat, hue/lum, lum/sat. */
export function curveTexture(cv) {
  const d = new Uint8Array(256 * 2 * 4), M = spline(cv.m), ch = [cv.r, cv.g, cv.b].map((p) => spline(p)), H = [hueSpline(cv.hh), hueSpline(cv.hs), hueSpline(cv.hl), hueSpline(cv.ls, false)];
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(255 * clamp(M[Math.round(clamp(ch[c][i], 0, 1) * 255)], 0, 1));
    d[i * 4 + 3] = 255;
    for (let c = 0; c < 4; c++) d[1024 + i * 4 + c] = Math.round(255 * clamp(H[c][i], 0, 1));
  }
  return d;
}
/** Wheel [x, y, lum] -> rgb offset. The angle is the hue (red at 0°, counter-clockwise), the distance the strength. */
export function wheelRgb([x, y, l], k) {
  const r = Math.min(1, Math.hypot(x, y)), a = Math.atan2(y, x), c = [0, 1, 2].map((i) => Math.cos(a - (i * 2 * Math.PI) / 3) * r * k);
  return c.map((v) => v + l);
}

const LUM = [0.2126, 0.7152, 0.0722];
/** Statistics of an RGBA pixel buffer. */
export function stats(px) {
  const h = new Uint32Array(256), sum = [0, 0, 0], sq = [0, 0, 0]; let sat = 0; const n = px.length / 4;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2]; h[Math.round(LUM[0] * r + LUM[1] * g + LUM[2] * b)]++;
    [r, g, b].forEach((v, c) => { sum[c] += v; sq[c] += v * v; }); const mx = Math.max(r, g, b); sat += mx ? (mx - Math.min(r, g, b)) / mx : 0;
  }
  const pct = (q) => { let a = 0; for (let i = 0; i < 256; i++) { a += h[i]; if (a >= q * n) return i / 255; } return 1; };
  const mean = sum.map((s) => s / n / 255), sd = sq.map((s, c) => Math.sqrt(Math.max(0, s / n / 65025 - mean[c] ** 2)));
  return { mean, sd, sat: sat / n, lo: pct(0.01), mid: pct(0.5), hi: pct(0.99) };
}
/** Auto correction: neutralise the cast, stretch the range, centre the mid tones. */
export function auto(s) {
  const [r, g, b] = s.mean, avg = (r + g + b) / 3, range = Math.max(0.2, s.hi - s.lo);
  return { temp: clamp((b - r) / (avg * 0.9 + 0.05), -0.5, 0.5) * 0.7, tint: clamp((g - avg) / (avg + 0.05) * 2.5, -0.5, 0.5) * 0.7, contrast: clamp((0.92 / range - 1) * 0.6, -0.2, 0.45), exposure: clamp(Math.log2(0.44 / Math.max(0.08, s.mid)) / 1.6, -0.5, 0.6) * 0.6, whites: clamp(0.96 - s.hi, -0.3, 0.4), blacks: clamp(0.03 - s.lo, -0.4, 0.3), saturation: s.sat < 0.25 ? 0.12 : 0 };
}
/** Match: per-channel curves that move this picture's mean and spread onto the reference. */
export function match(from, to) {
  const c = newCurves();
  ['r', 'g', 'b'].forEach((k, i) => { const g = clamp(to.sd[i] / Math.max(0.02, from.sd[i]), 0.5, 2), f = (x) => clamp((x - from.mean[i]) * g + to.mean[i], 0, 1); c[k] = [0, 0.25, 0.5, 0.75, 1].map((x) => [x, f(x)]); });
  return c;
}

/** Scopes from a small RGBA buffer (bottom row first, as WebGL reads it). */
export function drawScope(cv, kind, px, w, h) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, im = g.createImageData(W, H), o = im.data;
  const add = (x, y, r, gr, b) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; o[i] = Math.min(255, o[i] + r); o[i + 1] = Math.min(255, o[i + 1] + gr); o[i + 2] = Math.min(255, o[i + 2] + b); o[i + 3] = 255; };
  if (kind === 'hist') {
    const b = [0, 1, 2].map(() => new Float32Array(256)); for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) b[c][px[i + c]]++;
    const mx = Math.max(...b.map((a) => [...a.subarray(2, 254)].reduce((m, v) => Math.max(m, v), 1)));
    for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { const v = Math.min(1, Math.sqrt(b[c][Math.floor((x * 256) / W)] / mx)) * (H - 2); for (let y = 0; y < v; y++) add(x, H - 1 - y, c === 0 ? 190 : 20, c === 1 ? 170 : 24, c === 2 ? 210 : 30); }
  } else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = px[i], gr = px[i + 1], b = px[i + 2];
    if (kind === 'wave') add((x * W) / w, (H - 1) * (1 - (LUM[0] * r + LUM[1] * gr + LUM[2] * b) / 255), 34, 44, 36);
    else if (kind === 'parade') { const p = (x * W) / w / 3; add(p, (H - 1) * (1 - r / 255), 60, 12, 12); add(W / 3 + p, (H - 1) * (1 - gr / 255), 10, 52, 14); add((2 * W) / 3 + p, (H - 1) * (1 - b / 255), 14, 26, 70); }
    else { const cb = (-0.1146 * r - 0.3854 * gr + 0.5 * b) / 255, cr = (0.5 * r - 0.4542 * gr - 0.0458 * b) / 255, S = Math.min(W, H) * 0.95; add(W / 2 + cb * S, H / 2 - cr * S, 20 + r / 5, 20 + gr / 5, 20 + b / 5); }
  }
  g.putImageData(im, 0, 0); g.globalCompositeOperation = 'lighter'; g.strokeStyle = '#ffffff24'; g.lineWidth = 1; g.beginPath();
  if (kind === 'vector') { g.arc(W / 2, H / 2, Math.min(W, H) * 0.47, 0, 7); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.beginPath(); g.strokeStyle = '#ffcf9a88'; const a = (123 * Math.PI) / 180; g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + Math.cos(a) * H * 0.47, H / 2 - Math.sin(a) * H * 0.47); /* skin tone line */ }
  else for (const q of [0.25, 0.5, 0.75]) { g.moveTo(0, H * q); g.lineTo(W, H * q); }
  g.stroke(); g.globalCompositeOperation = 'source-over';
}

/** .cube file -> { size, data } */
export function parseCube(txt) {
  let size = 0; const v = []; let lo = [0, 0, 0], hi = [1, 1, 1];
  for (const l of txt.split(/\r?\n/)) { const p = l.trim().split(/\s+/); if (p[0] === 'LUT_3D_SIZE') size = +p[1]; else if (p[0] === 'LUT_1D_SIZE') throw new Error('Das ist ein 1D-LUT. Gebraucht wird ein 3D-LUT (.cube).'); else if (p[0] === 'DOMAIN_MIN') lo = p.slice(1).map(Number); else if (p[0] === 'DOMAIN_MAX') hi = p.slice(1).map(Number); else if (/^[-+.\d]/.test(p[0]) && p.length >= 3) v.push(+p[0], +p[1], +p[2]); }
  if (size < 2 || size > 129 || v.length !== size ** 3 * 3 || v.some(Number.isNaN) || lo.some((x) => x !== 0) || hi.some((x) => x !== 1)) throw new Error('Diese LUT-Datei ist beschädigt oder hat ein ungewöhnliches Format.');
  const data = new Uint8Array(size ** 3 * 4); for (let i = 0; i < size ** 3; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(clamp(v[i * 3 + c], 0, 1) * 255); data[i * 4 + 3] = 255; }
  return { size, data };
}
