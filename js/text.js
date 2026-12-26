// Draws text, emoji and shapes into canvases that the renderer uses as textures.
import { TEXT } from './looks.js';
import { clamp } from './model.js';

const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;
export const isRtl = (s) => RTL.test(s);
const fontCss = (s, px) => `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${px}px "${s.font}", Vazirmatn, "Apple Color Emoji", sans-serif`;
const ready = new Set();
export const onFont = { cb: () => {} };

function ensureFont(s) {
  const key = s.font + s.bold + isRtl(s.str);
  if (ready.has(key)) return;
  ready.add(key);
  Promise.all([document.fonts.load(fontCss(s, 40), s.str), document.fonts.load(`${s.bold ? 700 : 400} 40px Vazirmatn`, s.str)]).then(() => { cache.clear(); onFont.cb(); });
}
/** Wait until every font used by these clips is loaded (before an export). */
export const loadFonts = (clips) => Promise.all(clips.filter((c) => c.text).map((c) => { const s = { ...TEXT, ...c.text }; return document.fonts.load(fontCss(s, 40), s.str); })).then(() => cache.clear());

const cache = new Map();
const mk = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.ceil(w)), height: Math.max(2, Math.ceil(h)) });
let measure;

/** -> { c: canvas, w, h } where w/h are the size in project pixels. `show` limits visible characters. */
export function drawGraphic(clip, pw, ph, scale, show = Infinity) {
  const q = clamp(Math.ceil(scale * 2) / 2, 0.5, 4), key = JSON.stringify([clip.text, clip.sticker, pw, ph, q, Number.isFinite(show) ? show : -1]);
  let r = cache.get(key);
  if (r) { cache.delete(key); cache.set(key, r); return r; }
  r = clip.sticker ? sticker(clip.sticker, Math.min(pw, ph) * 0.28, q) : text({ ...TEXT, ...clip.text }, pw, ph, q, show);
  r.key = key; cache.set(key, r);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return r;
}

function text(s, pw, ph, q, show) {
  ensureFont(s);
  measure ||= mk(2, 2).getContext('2d');
  const u = Math.min(pw, ph) / 1080, px = s.size * u, x = measure, rtl = isRtl(s.str);
  x.font = fontCss(s, px); if ('letterSpacing' in x) x.letterSpacing = rtl ? '0px' : `${s.ls * u}px`;
  const max = pw * 0.92, lines = [];
  for (const par of (s.upper ? s.str.toLocaleUpperCase('de') : s.str).split('\n')) {
    let l = '';
    for (const w of par.split(/(?<=\s)/)) { if (l && x.measureText((l + w).trimEnd()).width > max) { lines.push(l); l = w; } else l += w; }
    lines.push(l);
  }
  const lh = px * s.lh, w = Math.max(px * 0.3, ...lines.map((l) => x.measureText(l).width)), pad = px * 0.35 + s.strokeW * u + s.shadow * px * 0.25;
  const W = w + pad * 2, H = lh * lines.length + pad * 2;
  q = Math.min(q, 4096 / Math.max(W, H));
  const c = mk(W * q, H * q), g = c.getContext('2d'); g.scale(q, q);
  g.font = x.font; if ('letterSpacing' in g) g.letterSpacing = x.letterSpacing;
  g.textBaseline = 'middle'; g.direction = rtl ? 'rtl' : 'ltr'; g.lineJoin = 'round';
  const al = s.align, tx = al === 'left' ? pad : al === 'right' ? W - pad : W / 2; g.textAlign = al;
  if (s.bgOn) { g.globalAlpha = s.bgA; g.fillStyle = s.bg; g.beginPath(); g.roundRect(pad - px * 0.28, pad - px * 0.1, w + px * 0.56, lh * lines.length + px * 0.2, px * 0.16); g.fill(); g.globalAlpha = 1; }
  let left = show;
  lines.forEach((l, i) => {
    const vis = [...l].slice(0, Math.max(0, left)).join(''); left -= [...l].length; if (!vis) return;
    // while typing, letters stay where they will end up
    let X = tx; if (vis !== l && al !== (rtl ? 'right' : 'left')) { const full = g.measureText(l).width, part = g.measureText(vis).width, d = al === 'center' ? (full - part) / 2 : full - part; X += rtl ? d : -d; }
    const y = pad + lh * (i + 0.5) + px * 0.04;
    const sh = (on) => { g.shadowColor = on ? `rgba(0,0,0,${Math.min(0.85, s.shadow)})` : 'transparent'; g.shadowBlur = px * 0.22 * s.shadow * q; g.shadowOffsetY = px * 0.06 * s.shadow * q; };
    if (s.strokeW) { sh(s.shadow); g.strokeStyle = s.stroke; g.lineWidth = s.strokeW * u * 2; g.strokeText(vis, X, y); }
    sh(s.shadow && !s.strokeW); g.fillStyle = s.color; g.fillText(vis, X, y); sh(0);
  });
  return { c, w: W, h: H };
}

export function shapePath(g, v, S) {
  const c = S / 2, r = S * 0.44, poly = (p) => { p.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S))); g.closePath(); };
  const star = (n, k) => poly(Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n - Math.PI / 2, d = (i % 2 ? k : 1) * 0.46; return [0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d]; }));
  g.beginPath(); let stroke = 0;
  if (v === 'arrow') poly([[0.05, 0.4], [0.56, 0.4], [0.56, 0.2], [0.95, 0.5], [0.56, 0.8], [0.56, 0.6], [0.05, 0.6]]);
  else if (v === 'line') poly([[0.04, 0.46], [0.96, 0.46], [0.96, 0.54], [0.04, 0.54]]);
  else if (v === 'circle') g.arc(c, c, r, 0, 7);
  else if (v === 'ring') { g.arc(c, c, r * 0.94, 0, 7); stroke = 0.07; }
  else if (v === 'square') g.rect(S * 0.08, S * 0.08, S * 0.84, S * 0.84);
  else if (v === 'frame') { g.rect(S * 0.1, S * 0.1, S * 0.8, S * 0.8); stroke = 0.06; }
  else if (v === 'star') star(5, 0.42);
  else if (v === 'burst') star(14, 0.76);
  else if (v === 'heart') { g.moveTo(c, S * 0.88); g.bezierCurveTo(-S * 0.18, S * 0.46, S * 0.16, -S * 0.04, c, S * 0.27); g.bezierCurveTo(S * 0.84, -S * 0.04, S * 1.18, S * 0.46, c, S * 0.88); }
  else if (v === 'bubble') { g.roundRect(S * 0.05, S * 0.14, S * 0.9, S * 0.56, S * 0.14); g.moveTo(S * 0.24, S * 0.68); g.lineTo(S * 0.2, S * 0.9); g.lineTo(S * 0.46, S * 0.68); }
  else if (v === 'check') { g.moveTo(S * 0.14, S * 0.54); g.lineTo(S * 0.4, S * 0.78); g.lineTo(S * 0.86, S * 0.24); stroke = 0.13; }
  else if (v === 'cross') { g.moveTo(S * 0.2, S * 0.2); g.lineTo(S * 0.8, S * 0.8); g.moveTo(S * 0.8, S * 0.2); g.lineTo(S * 0.2, S * 0.8); stroke = 0.13; }
  if (stroke) { g.lineWidth = S * stroke; g.lineCap = g.lineJoin = 'round'; g.stroke(); } else g.fill();
}
function sticker(s, size, q) {
  const S = Math.min(1600, size * q), c = mk(S, S), g = c.getContext('2d');
  if (s.type === 'emoji') { g.font = `${S * 0.8}px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.v, S / 2, S * 0.54); }
  else { g.fillStyle = g.strokeStyle = s.color || '#ff7a5c'; shapePath(g, s.v, S); }
  return { c, w: size, h: size };
}
