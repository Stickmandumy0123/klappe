// Motion analysis: pure math, no DOM. Tested by test/motion.test.js.
// Pictures are { w, h, d: Float32Array } in grey 0..255. A motion is [a, b, tx, ty]: x' = a*x - b*y + tx, y' = b*x + a*y + ty.

export const ID = [1, 0, 0, 0];
export const apply = ([a, b, x, y], [px, py]) => [a * px - b * py + x, b * px + a * py + y];
/** first p, then q */
export const chain = (p, q) => { const [x, y] = apply(q, [p[2], p[3]]); return [q[0] * p[0] - q[1] * p[1], q[1] * p[0] + q[0] * p[1], x, y]; };

export function grey(rgba, w, h) { const d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114; return { w, h, d }; }
function half({ w, h, d }) {
  const W = w >> 1, H = h >> 1, o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * 2 * w + x * 2; o[y * W + x] = (d[i] + d[i + 1] + d[i + w] + d[i + w + 1]) / 4; }
  return { w: W, h: H, d: o };
}
export function pyramid(im) { const p = [im]; while (p.length < 5 && Math.min(p.at(-1).w, p.at(-1).h) >= 48) p.push(half(p.at(-1))); return p; }

/** Well-textured points, the best one per grid cell. box = [x0, y0, x1, y1] */
export function corners({ w, h, d }, box = [0, 0, w, h], want = 180) {
  const x0 = Math.max(4, Math.floor(box[0])), y0 = Math.max(4, Math.floor(box[1])), x1 = Math.min(w - 5, Math.ceil(box[2])), y1 = Math.min(h - 5, Math.ceil(box[3]));
  if (x1 - x0 < 4 || y1 - y0 < 4) return [];
  const cell = Math.max(5, Math.sqrt(((x1 - x0) * (y1 - y0)) / want)), found = [];
  for (let cy = y0; cy < y1; cy += cell) for (let cx = x0; cx < x1; cx += cell) {
    let best = 0, at = null;
    for (let y = Math.ceil(cy); y < Math.min(y1, cy + cell); y += 2) for (let x = Math.ceil(cx); x < Math.min(x1, cx + cell); x += 2) {
      let xx = 0, xy = 0, yy = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = (y + j) * w + x + i, gx = d[k + 1] - d[k - 1], gy = d[k + w] - d[k - w]; xx += gx * gx; xy += gx * gy; yy += gy * gy; }
      const e = (xx + yy) / 2 - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy); if (e > best) { best = e; at = [x, y]; }
    }
    if (at) found.push({ p: at, e: best });
  }
  const min = Math.max(150, 0.01 * found.reduce((m, f) => Math.max(m, f.e), 0));
  return found.filter((f) => f.e > min).map((f) => f.p);
}

const R = 7, SIDE = 2 * R + 1, tpl = new Float32Array(SIDE * SIDE), gX = new Float32Array(SIDE * SIDE), gY = new Float32Array(SIDE * SIDE);
/** Bilinear value, clamped at the border. */
const at = ({ w, h, d }, x, y) => { x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y; const i = x | 0, j = y | 0, f = x - i, g = y - j, k = j * w + i; return (d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + w] * (1 - f) + d[k + w + 1] * f) * g; };
/** Pyramidal Lucas-Kanade: where did point p of picture A go in picture B? null when lost. */
function lk(A, B, p, guess) {
  let dx = guess[0] - p[0], dy = guess[1] - p[1], err = 0; const top = A.length - 1; dx /= 2 ** top; dy /= 2 ** top;
  for (let l = top; l >= 0; l--) {
    const a = A[l], b = B[l], k = 2 ** l, x = (p[0] + 0.5) / k - 0.5, y = (p[1] + 0.5) / k - 0.5; let xx = 1e-3, xy = 0, yy = 1e-3;
    for (let j = -R, n = 0; j <= R; j++) for (let i = -R; i <= R; i++, n++) { tpl[n] = at(a, x + i, y + j); const gx = gX[n] = (at(a, x + i + 1, y + j) - at(a, x + i - 1, y + j)) / 2, gy = gY[n] = (at(a, x + i, y + j + 1) - at(a, x + i, y + j - 1)) / 2; xx += gx * gx; xy += gx * gy; yy += gy * gy; }
    const det = xx * yy - xy * xy; if (det < 1e-2) { if (!l) return null; dx *= 2; dy *= 2; continue; }
    for (let it = 0; it < 12; it++) {
      let ex = 0, ey = 0; err = 0;
      for (let j = -R, n = 0; j <= R; j++) for (let i = -R; i <= R; i++, n++) { const e = tpl[n] - at(b, x + dx + i, y + dy + j); ex += e * gX[n]; ey += e * gY[n]; err += Math.abs(e); }
      const sx = (yy * ex - xy * ey) / det, sy = (xx * ey - xy * ex) / det; dx += sx; dy += sy; if (sx * sx + sy * sy < 4e-4) break;
    }
    if (l) { dx *= 2; dy *= 2; }
  }
  const q = [p[0] + dx, p[1] + dy]; return q[0] < 0 || q[1] < 0 || q[0] >= A[0].w || q[1] >= A[0].h || !(err / SIDE / SIDE < 28) ? null : q;
}
/** Matches that also survive the way back. */
export function follow(A, B, pts, guess = (p) => p) {
  const from = [], to = [];
  for (const p of pts) { const q = lk(A, B, p, guess(p)); if (!q) continue; const r = lk(B, A, q, p); if (r && Math.hypot(r[0] - p[0], r[1] - p[1]) < 0.7) { from.push(p); to.push(q); } }
  return [from, to];
}

function fit(P, Q, idx) {
  let px = 0, py = 0, qx = 0, qy = 0; const n = idx.length;
  for (const i of idx) { px += P[i][0]; py += P[i][1]; qx += Q[i][0]; qy += Q[i][1]; } px /= n; py /= n; qx /= n; qy /= n;
  let s = 0, a = 0, b = 0; for (const i of idx) { const x = P[i][0] - px, y = P[i][1] - py, u = Q[i][0] - qx, v = Q[i][1] - qy; s += x * x + y * y; a += x * u + y * v; b += x * v - y * u; }
  if (s < 1e-6) return [1, 0, qx - px, qy - py]; a /= s; b /= s; return [a, b, qx - (a * px - b * py), qy - (b * px + a * py)];
}
/** Best shift + turn + scale through noisy matches (RANSAC, repeatable). { m, n: matches that agree } or null */
export function similarity(P, Q, tol = 1.2) {
  const n = P.length; if (n < 4) return null; let seed = 7, best = []; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 * n) | 0;
  const agree = (m) => { const o = []; for (let i = 0; i < n; i++) { const q = apply(m, P[i]); if (Math.hypot(q[0] - Q[i][0], q[1] - Q[i][1]) < tol) o.push(i); } return o; };
  for (let k = 0; k < 120; k++) { const i = rnd(), j = rnd(); if (i === j) continue; const m = fit(P, Q, [i, j]), z = Math.hypot(m[0], m[1]); if (z < 0.6 || z > 1.6) continue; const s = agree(m); if (s.length > best.length) best = s; if (best.length > n * 0.95) break; }
  if (best.length < 4) return null; let m; for (let k = 0; k < 3; k++) { m = fit(P, Q, best); const s = agree(m); if (s.length < 4) break; best = s; }
  return { m, n: best.length };
}

/** Follows one object. feed() takes picture after picture and returns the motion since the first one, or null once it is lost. */
export class Tracker {
  constructor(im, box) { this.ref = pyramid(im); this.box = box; this.base = ID; this.cur = ID; this.pts = corners(im, box, 90); }
  get ok() { return this.pts.length >= 5; }
  feed(im) {
    const B = pyramid(im), rel = this.cur, r = this.ok && similarity(...follow(this.ref, B, this.pts, (p) => apply(rel, p)), 1.5); // against the reference, so errors do not add up
    if (!r || r.n < 5 || r.n < this.pts.length * 0.2) return null;
    this.cur = r.m; const total = chain(this.base, r.m), z = Math.hypot(r.m[0], r.m[1]);
    if (z > 1.12 || z < 0.89 || Math.abs(r.m[1]) > 0.12 || r.n < this.pts.length * 0.55) { // looks different by now: take a new reference
      const c = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => apply(total, [this.box[i], this.box[j]])), xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
      const pts = corners(im, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 90); if (pts.length >= 5) { this.ref = B; this.pts = pts; this.base = total; this.cur = ID; }
    }
    return total;
  }
}

/** Camera path -> the correction per frame that makes it smooth. steps: motion from frame i-1 to i around the picture centre, in picture heights. */
export function steady(steps, fps, amt, asp) {
  const n = steps.length, path = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)]; // x, y, turn, log scale
  for (let i = 1; i < n; i++) { const [a, b, x, y] = steps[i]; [x, y, Math.atan2(b, a), Math.log(Math.hypot(a, b))].forEach((v, k) => { path[k][i] = path[k][i - 1] + v; }); }
  const MAX = 1.3; let sig = Math.max(0.05, amt * 1.6) * fps, out, zoom;
  for (let tries = 0; tries < 14; tries++, sig *= 0.75) {
    const r = Math.ceil(sig * 2.5), g = Array.from({ length: r + 1 }, (_, i) => Math.exp((-i * i) / (2 * sig * sig)));
    const soft = path.map((v) => v.map((_, i) => { let s = v[i] * g[0], t = g[0]; for (let j = 1; j <= r; j++) { const L = i - j < 0 ? 2 * v[0] - v[Math.min(n - 1, j - i)] : v[i - j], H = i + j >= n ? 2 * v[n - 1] - v[Math.max(0, 2 * n - 2 - i - j)] : v[i + j]; s += (L + H) * g[j]; t += 2 * g[j]; } return s / t; }));
    out = Array.from({ length: n }, (_, i) => path.map((v, k) => soft[k][i] - v[i])); zoom = 1;
    for (const [x, y, t, s] of out) zoom = Math.max(zoom, cover(x, y, t, Math.exp(s), asp)); if (zoom <= MAX) break;
  }
  return { corr: out, zoom: Math.min(MAX, zoom) };
}
/** Zoom that hides the edges after moving the picture by x, y, turn t, scale s. */
function cover(x, y, t, s, asp) { const c = Math.cos(t), q = Math.sin(t); let z = 1; for (const [u, v] of [[asp / 2, 0.5], [-asp / 2, 0.5], [asp / 2, -0.5], [-asp / 2, -0.5]]) { const lx = (u * c + v * q) / s, ly = (-u * q + v * c) / s, dx = (x * c + y * q) / s, dy = (-x * q + y * c) / s; z = Math.max(z, Math.abs(lx) / Math.max(0.05, asp / 2 - Math.abs(dx)), Math.abs(ly) / Math.max(0.05, 0.5 - Math.abs(dy))); } return z; }

/** Drop keyframes that lie on a straight line between their neighbours. pts: [t, ...values] */
export function thin(pts, tol) {
  const keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
  while (todo.length) { const [a, b] = todo.pop(); let w = tol, at = -1; for (let i = a + 1; i < b; i++) { const f = (pts[i][0] - pts[a][0]) / (pts[b][0] - pts[a][0]); for (let k = 1; k < pts[i].length; k++) { const e = Math.abs(pts[a][k] + (pts[b][k] - pts[a][k]) * f - pts[i][k]); if (e > w) { w = e; at = i; } } } if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); } }
  return [...keep].sort((x, y) => x - y).map((i) => pts[i]);
}
