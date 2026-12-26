// The slow tools: cut-out, captions, stabiliser, tracking. All of them run on this device.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, CanvasSink } from 'mediabunny';
import * as M from './model.js';
import { app, h, commit, cur, job, keepDerived, toast, $ } from './app.js';
import { media, Readers } from './media.js';
import { Renderer, seekAll } from './render.js';
import { Mixer, RATE } from './audio.js';
import { TEXT, TEXT_STYLES } from './looks.js';
import { ID, Tracker, apply, corners, follow, grey, pyramid, similarity, thin } from './motion.js';

// ---------- worker ----------
let worker = null, no = 0; const wait = new Map();
function ask(J, msg, onLoad) {
  if (!worker) {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: d }) => { const w = wait.get(d.id); if (!w) return; if (d.load) return w.load?.(...d.load); wait.delete(d.id); d.err ? w.no(new Error(friendly(d.err))) : w.ok(d.ok); };
    worker.onerror = () => { for (const w of wait.values()) w.no(new Error('Die KI konnte nicht starten. Lade die Seite neu.')); wait.clear(); worker = null; };
  }
  J.cancel = (why) => { for (const w of wait.values()) w.no(why); wait.clear(); worker?.terminate(); worker = null; };
  return new Promise((ok, no_) => { const id = ++no; wait.set(id, { ok, no: no_, load: onLoad }); worker.postMessage({ id, ...msg }); });
}
const friendly = (e) => (/fetch|network|load failed/i.test(e) ? 'Das KI-Modell konnte nicht geladen werden. Beim ersten Mal brauchst du Internet.' : /memory|alloc/i.test(e) ? 'Der Speicher reicht nicht. Schließ andere Tabs oder nimm einen kürzeren Clip.' : (console.error('KI', e), 'Die KI kommt mit diesem Gerät nicht zurecht. Lade die Seite neu und versuch es noch einmal.'));
const loading = (J) => (a, b) => { if (!J.off) J.step(b ? a / b : null, `KI-Modell wird einmalig geladen, ${Math.round(b / 1e6)} MB`); };
const pause = () => new Promise((r) => setTimeout(r));
/** The part of the source a clip shows, with a little room for trimming. */
const span = (c, m) => [Math.max(0, c.in - 0.5), Math.min(m.dur, c.in + c.srcDur + 0.5)];

// ---------- cut out people ----------
export async function cutout() {
  const c = cur(), m = media.get(c.mediaId), id = await job('Person wird freigestellt', async (J) => {
    const k = Math.sqrt((672 * 384) / (m.w * m.h)), w = Math.max(64, Math.round((m.w * k) / 32) * 32), H = Math.max(64, Math.round((m.h * k) / 32) * 32);
    const cv = h('canvas', { width: w, height: H }), g = cv.getContext('2d', { willReadFrequently: true }), outC = h('canvas', { width: w, height: H }), og = outC.getContext('2d'), im = og.createImageData(w, H); im.data.fill(255);
    const out = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() }), src = new CanvasSource(outC, { codec: 'avc', bitrate: 5e6, keyFrameInterval: 1 }); out.addVideoTrack(src); await out.start();
    const mask = (pic) => { g.drawImage(pic, 0, 0, w, H); return ask(J, { job: 'matte', px: g.getImageData(0, 0, w, H).data, w, h: H }, loading(J)); };
    const put = async (f, t) => { for (let i = 0; i < f.a.length; i++) im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = f.a[i]; og.putImageData(im, 0, 0); await src.add(f.t - t, Math.max(0.001, f.d)); };
    let a = 0, b = 0;
    try {
      J.step(null);
      if (m.kind === 'image') await put({ a: await mask(m.bitmap), t: 0, d: 0.1 }, 0);
      else {
        [a, b] = span(c, m); let first = null, q = []; const began = performance.now();
        for await (const f of new CanvasSink(m.vt, { width: w, height: H, fit: 'fill', poolSize: 1 }).canvases(a, b)) {
          first ??= f.timestamp; q.push({ a: await mask(f.canvas), t: f.timestamp, d: f.duration });
          if (q.length === 3) { steadyMask(...q); await put(q.shift(), first); }
          const p = (f.timestamp - a) / (b - a), left = ((performance.now() - began) / 1000) * (1 / Math.max(p, 1e-3) - 1); J.step(p, p > 0.04 ? `Person wird freigestellt, noch ${left < 90 ? Math.ceil(left) + ' s' : Math.ceil(left / 60) + ' min'}` : undefined);
        }
        if (first === null) throw new Error('Aus diesem Clip konnte kein Bild gelesen werden.'); for (const f of q) await put(f, first); a = first;
      }
      await out.finalize();
    } catch (e) { await out.cancel().catch(() => {}); throw e; }
    return keepDerived({ kind: 'matte', a, b, blob: new Blob([out.target.buffer], { type: 'video/mp4' }) });
  });
  if (id) write(c.id, (x) => { x.matte = { id, edge: 0, ...(x.kind === 'image' && { at: 0 }) }; x.chroma.on = false; });
}
/** A spot that jumps for a single frame is a mistake of the model, not movement. */
function steadyMask(p, c, n) { for (let i = 0; i < c.a.length; i++) { const x = p.a[i], y = c.a[i], z = n.a[i]; if (Math.abs(x - z) < 26 && Math.abs(y - x) > 26 && Math.abs(y - z) > 26) c.a[i] = (x + z) >> 1; } }
function write(id, fn) { if (M.findClip(app.p, id)) commit((p) => fn(M.findClip(p, id).clip)); }

// ---------- stabiliser ----------
export async function stabilise() {
  const c = cur(), m = media.get(c.mediaId), id = await job('Wackeln wird gemessen', async (J) => {
    const [a, b] = span(c, m), k = 480 / Math.max(m.w, m.h), w = Math.round(m.w * k), H = Math.round(m.h * k), g = h('canvas', { width: w, height: H }).getContext('2d', { willReadFrequently: true }), ts = [], steps = []; let last = null;
    for await (const f of new CanvasSink(m.vt, { width: w, height: H, fit: 'fill', poolSize: 1 }).canvases(a, b)) {
      g.drawImage(f.canvas, 0, 0); const im = grey(g.getImageData(0, 0, w, H).data, w, H), P = pyramid(im); let s = ID;
      if (last) { const r = similarity(...follow(last.P, P, corners(last.im))); if (r && r.n >= 12) { const [A, B, x, y] = r.m; s = [A, B, (A * w / 2 - B * H / 2 + x - w / 2) / H, (B * w / 2 + A * H / 2 + y - H / 2) / H]; } } // around the centre; a hard cut counts as "no movement"
      ts.push(f.timestamp); steps.push(s); last = { im, P }; J.step((f.timestamp - a) / (b - a)); await pause();
    }
    if (ts.length < 3) throw new Error('Der Clip ist zu kurz zum Stabilisieren.');
    return keepDerived({ kind: 'stab', a: ts[0], b, data: { ts, steps, fps: (ts.length - 1) / (ts.at(-1) - ts[0]), asp: m.w / m.h } });
  });
  if (id) write(c.id, (x) => { x.stab = { id, amt: x.stab?.amt ?? 0.5 }; });
}

// ---------- tracking ----------
/** Text, stickers and overlays follow something in the picture below them. */
export function track(withSize) {
  const c = cur(), t0 = app.player.t; if (t0 < c.start || t0 >= M.end(c)) return toast('Setz den Abspielkopf auf eine Stelle, an der dieser Clip zu sehen ist.');
  app.ui.area(async (box) => {
    let lost = null; const got = await job('Ziel wird verfolgt', async (J) => {
      const p = structuredClone(app.p), up = p.tracks.findIndex((t) => t.clips.some((x) => x.id === c.id)); p.tracks = p.tracks.filter((t, i) => i < up && ['main', 'overlay'].includes(t.type));
      const k = 720 / Math.max(p.w, p.h), w = Math.round(p.w * k), H = Math.round(p.h * k), r = new Renderer(document.createElement('canvas')), rd = new Readers(960), px = new Uint8Array(w * H * 4); r.resize(w, H);
      const look = async (t) => { await seekAll(p, t, rd); r.draw(p, t, rd); r.gl.readPixels(0, 0, w, H, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px); const g = grey(px, w, H), d = new Float32Array(w * H); for (let y = 0; y < H; y++) d.set(g.d.subarray((H - 1 - y) * w, (H - y) * w), y * w); return { w, h: H, d }; };
      try {
        const u0 = t0 - c.start, D = M.dur(c), B = [box[0] * w, box[1] * H, box[2] * w, box[3] * H], v = (n) => M.valueAt(c, n, u0), at = [(0.5 + v('x')) * w, (0.5 + v('y')) * H], mid = [(B[0] + B[2]) / 2, (B[1] + B[3]) / 2], first = await look(t0), fps = Math.min(60, p.fps), n = Math.ceil(D * fps), done = [];
        if (!new Tracker(first, B).ok) throw new Error('An dieser Stelle ist zu wenig Muster. Markiere etwas mit Kanten, zum Beispiel ein Gesicht oder einen Schriftzug.');
        const row = (u, m) => { const q = apply(m, withSize ? at : mid), z = Math.hypot(m[0], m[1]), s = withSize ? q : [at[0] + q[0] - mid[0], at[1] + q[1] - mid[1]]; return [u, s[0] / w - 0.5, s[1] / H - 0.5, ...(withSize ? [Math.log(z), Math.atan2(m[1], m[0])] : [])]; };
        const rows = [row(u0, ID)]; let count = 0;
        for (const dir of [1, -1]) { const T = new Tracker(first, B); for (let i = 1; ; i++) { const u = u0 + (dir * i) / fps; if (u < 0 || u > D - 1e-3) break; const m = T.feed(await look(c.start + u)); if (!m) { lost = lost === null ? c.start + u : Math.min(lost, c.start + u); break; } rows.push(row(u, m)); J.step(++count / n); await pause(); } }
        return thin(rows.sort((x, y) => x[0] - y[0]), 0.0007);
      } finally { rd.close(); r.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    });
    if (!got) return; if (got.length < 2 && lost !== null) return toast('Das Ziel geht sofort verloren. Markiere eine größere Stelle mit klaren Kanten.', true);
    const s0 = M.valueAt(c, 'scale', t0 - c.start), r0 = M.valueAt(c, 'rot', t0 - c.start), kf = (f) => got.map((r) => ({ t: r[0], v: f(r), e: 'linear' }));
    write(c.id, (x) => { x.kf.x = kf((r) => r[1]); x.kf.y = kf((r) => r[2]); if (withSize) { x.kf.scale = kf((r) => s0 * Math.exp(r[3])); x.kf.rot = kf((r) => r0 + (r[4] * 180) / Math.PI); } });
    toast(lost === null ? 'Der Clip folgt jetzt dem Ziel.' : `Bei ${M.timecode(lost, app.p.fps).slice(3)} geht das Ziel verloren. Bis dahin folgt der Clip.`);
  });
}

// ---------- captions ----------
export const LANGS = [['german', 'Deutsch'], ['english', 'Englisch'], ['persian', 'Dari / Persisch'], ['pashto', 'Paschtu'], ['turkish', 'Türkisch'], ['arabic', 'Arabisch'], ['french', 'Französisch'], ['spanish', 'Spanisch'], ['italian', 'Italienisch'], ['russian', 'Russisch'], ['ukrainian', 'Ukrainisch'], ['polish', 'Polnisch']];
/** Whole timeline as 16 kHz mono, in windows that end in the quietest spot. */
async function* speechWindows(p) {
  const D = M.projectDur(p), mix = new Mixer(p), WIN = 28; let t = 0;
  while (t < D - 0.05) {
    const n = Math.ceil(Math.min(WIN, D - t) * RATE), buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE }), at = Math.round(t * RATE); for (let i = 0; i < n; i += RATE) (await mix.mix(at + i, Math.min(RATE, n - i))).forEach((d, ch) => buf.copyToChannel(d, ch, i));
    const oc = new OfflineAudioContext(1, Math.ceil(n / 3), 16000), s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(); let x = (await oc.startRendering()).getChannelData(0), len = x.length;
    if (t + WIN < D) { let best = Infinity; for (let i = x.length - 8 * 16000; i < x.length - 4800; i += 800) { let e = 0; for (let j = 0; j < 4800; j++) e += x[i + j] ** 2; if (e < best) { best = e; len = i + 2400; } } x = x.slice(0, len); }
    let peak = 0; for (let i = 0; i + 1600 <= x.length; i += 1600) { let e = 0; for (let j = 0; j < 1600; j++) e += x[i + j] ** 2; peak = Math.max(peak, e / 1600); }
    yield { x, t, D, silent: peak < 1e-5 }; t += len / 16000;
  }
}
export async function captions(lang, size) {
  const words = await job('Sprache wird erkannt', async (J) => {
    const p = structuredClone(app.p), all = []; J.step(null, 'Ton wird vorbereitet'); if (!M.projectDur(p)) throw new Error('Leg zuerst ein Video oder eine Aufnahme mit Sprache in die Timeline.');
    for await (const w of speechWindows(p)) { J.step(w.t ? w.t / w.D : null, 'Sprache wird erkannt'); if (w.silent) continue; for (const r of await ask(J, { job: 'speech', pcm: w.x, size, lang }, loading(J))) all.push({ text: r.text, t0: w.t + r.t0, t1: w.t + Math.min(r.t1, w.x.length / 16000) }); J.step((w.t + w.x.length / 16000) / w.D, 'Sprache wird erkannt'); }
    return all.filter((r) => !/^\s*[[(♪*]/.test(r.text));
  });
  if (!words) return; const ls = M.lines(words, app.p.w > app.p.h ? 38 : 24); if (!ls.length) return toast('Ich habe keine Sprache gefunden.', true);
  const style = { ...TEXT, ...TEXT_STYLES.find((s) => s[0] === 'Untertitel')[1], ...(/persian|arabic|pashto/.test(lang) && { font: 'Vazirmatn' }) };
  const clips = ls.map((l) => M.newClip('text', { start: l.t0, srcDur: l.t1 - l.t0, y: app.p.w > app.p.h ? 0.38 : 0.28, cap: true, text: { ...style, str: l.str } }));
  commit((p) => { const old = new Set(M.allClips(p).filter((c) => c.cap).map((c) => c.id)); M.removeClips(p, old); p.tracks.push({ id: M.uid(), type: 'text', clips }); }); toast(`${clips.length} Untertitel eingefügt. Tippe einen an, um ihn zu ändern.`);
}
