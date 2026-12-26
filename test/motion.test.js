import test from 'node:test'; import assert from 'node:assert/strict';
import { Tracker, apply, corners, follow, pyramid, similarity, steady, thin } from '../js/motion.js';
// a smooth random texture that can be sampled anywhere, so the true motion is known exactly
const waves = Array.from({ length: 40 }, (_, i) => { const r = (k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }; const f = 0.02 * 20 ** r(1), a = r(2) * 6.283; return [Math.cos(a) * f, Math.sin(a) * f, r(3) * 6.283, (0.6 + r(4)) / Math.sqrt(f) * 3]; });
const tex = (x, y) => waves.reduce((s, [u, v, p, a]) => s + a * Math.sin(u * x + v * y + p), 128);
const W = 320, H = 180;
const pic = (m) => { const [a, b, tx, ty] = m, z = a * a + b * b, d = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = x - tx, v = y - ty; d[y * W + x] = tex((a * u + b * v) / z, (-b * u + a * v) / z); } return { w: W, h: H, d }; };
const mot = (s, deg, x, y) => { const t = (deg * Math.PI) / 180; return [s * Math.cos(t), s * Math.sin(t), x, y]; };
const off = (m, n) => Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map((p) => { const a = apply(m, p), b = apply(n, p); return Math.hypot(a[0] - b[0], a[1] - b[1]); }));
test('finds shift, turn and zoom between two pictures', () => { for (const m of [mot(1, 0, 3.4, -2.2), mot(1, 0, 24, 11), mot(1.03, 1.5, -6, 4)]) { const A = pic([1, 0, 0, 0]), r = similarity(...follow(pyramid(A), pyramid(pic(m)), corners(A))); assert.ok(r && off(r.m, m) < 0.25, JSON.stringify([m, r?.m])); } });
test('tracker does not drift over 60 pictures', () => { const T = new Tracker(pic([1, 0, 0, 0]), [120, 60, 200, 120]); let worst = 0; for (let i = 1; i <= 60; i++) { const m = mot(1 + i * 0.005, i * 0.3, i * 0.9, -i * 0.4), g = T.feed(pic(m)); assert.ok(g, 'lost at ' + i); const a = apply(g, [160, 90]), b = apply(m, [160, 90]); worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); } assert.ok(worst < 0.8, 'off by ' + worst); });
test('tracker reports a lost object', () => { const T = new Tracker(pic([1, 0, 0, 0]), [120, 60, 200, 120]); assert.equal(T.feed({ w: W, h: H, d: new Float32Array(W * H).fill(90) }), null); });
test('steady removes shake, keeps the pan and hides the edges', () => {
  const n = 120, cam = (i) => [i * 0.004 + 0.012 * Math.sin(i * 1.9), 0.01 * Math.cos(i * 2.3)], steps = Array.from({ length: n }, (_, i) => { const a = cam(i), b = cam(Math.max(0, i - 1)); return [1, 0, a[0] - b[0], a[1] - b[1]]; }), { corr, zoom } = steady(steps, 30, 0.5, 16 / 9);
  const rough = (f) => { let s = 0; for (let i = 21; i < n - 20; i++) s += Math.abs(f(i + 1) - 2 * f(i) + f(i - 1)); return s; }; assert.ok(rough((i) => cam(i)[0] + corr[i][0]) < rough((i) => cam(i)[0]) * 0.05); assert.ok(zoom > 1 && zoom < 1.12, 'zoom ' + zoom);
  assert.ok(Math.abs(corr[60][0] + cam(60)[0] - 60 * 0.004) < 0.004);
});
test('thin keeps the shape', () => { const p = Array.from({ length: 100 }, (_, i) => [i, i < 50 ? i : 50]), t = thin(p, 0.01); assert.equal(t.length, 3); });
