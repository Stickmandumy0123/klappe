// Accuracy test, run inside the page: (await import('/test/browser.js')).run()
// The clips from test/media/gen.py carry their frame number as a bar code.
const { app, A, M, exportVideo } = window.klappe;
export const file = async (n) => new File([await (await fetch('test/media/' + n)).blob()], n, { type: 'video/mp4' });
const readCode = (px, w, h) => { let n = 0; const y = Math.floor(h * 0.18); for (let b = 0; b < 10; b++) { const i = (y * w + Math.floor(((b + 0.5) * w) / 10)) * 4; if (px[i] > 128) n |= 1 << b; } return n; };
function shown() { const r = app.player.r, gl = r.gl, o = new Uint8Array(r.W * r.H * 4), f = new Uint8Array(o.length); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, r.W, r.H, gl.RGBA, gl.UNSIGNED_BYTE, o); for (let y = 0; y < r.H; y++) f.set(o.subarray(y * r.W * 4, (y + 1) * r.W * 4), (r.H - 1 - y) * r.W * 4); return readCode(f, r.W, r.H); }
const want = (c, t, fps, n) => M.clamp(Math.floor(M.srcAt(c, t - c.start) * fps + 0.06), 0, n - 1);
export async function fresh(...names) { const p = M.newProject('Test'); await A.openProject(p); await A.addFiles(await Promise.all(names.map(file)), { toTimeline: false }); for (const m of p.media) { app.player.t = 1e9; A.addMedia(klappe.media(m)); } }
export async function run() {
  const res = {}, FPS = { 'a.mp4': [30, 300], 'b.mp4': [60, 360] };
  const check = async (name, times) => { let bad = 0, ex = []; for (const t of times) { app.player.t = t; await app.player.refresh(); const cs = M.mainTrack(app.p).clips, c = cs.find((k) => t >= k.start && t < M.end(k)); const w = want(c, t, ...FPS[c.name]), g = shown(); if (w !== g) { bad++; if (ex.length < 6) ex.push([+t.toFixed(3), w, g]); } } res[name] = `${times.length - bad}/${times.length}` + (bad ? ' ' + JSON.stringify(ex) : ''); };
  const seq = (n, step, o = 0.004) => Array.from({ length: n }, (_, i) => o + i * step), rnd = (n, d) => Array.from({ length: n }, () => Math.random() * (d - 0.01));
  await fresh('a.mp4', 'b.mp4'); const main = () => M.mainTrack(app.p).clips;
  res.size = [app.p.w, app.p.h, app.p.fps, M.projectDur(app.p)].join(' ');
  await check('der Reihe nach', seq(60, 1 / 30)); await check('Sprünge', rnd(40, 15.9));
  app.player.t = 3.3; await app.player.refresh(); A.select(main()[0].id); A.splitHere(); await check('nach Teilen', [...rnd(15, 15.9), 3.29, 3.31]);
  A.commit(() => { main()[1].reverse = true; }); await check('rückwärts', seq(40, 0.1, 3.35));
  A.commit(() => M.setSpeed(main()[0], { curve: [[0, 1], [0.3, 6], [0.6, 0.3], [1, 1]] })); await check('Tempo-Kurve', seq(40, M.dur(main()[0]) / 41));
  A.commit(() => { main()[2].speed = 2; }); 
  const t0 = performance.now(), r = await exportVideo(app.p, { short: 360, fps: 30, quality: 'hoch' }); res.export = `${r.frames} Bilder, ${r.codec}/${r.audio}, ${(r.frames / ((performance.now() - t0) / 1000)).toFixed(0)} Bilder/s, ${(r.blob.size / 1e6).toFixed(2)} MB`;
  const { importFile, Readers } = await import('/js/media.js'), m = await importFile(new File([r.blob], 'out.mp4', { type: 'video/mp4' })), rd = new Readers(640), cl = M.newClip('video', { mediaId: m.id, srcDur: m.dur }), cv = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), g = cv.getContext('2d', { willReadFrequently: true }); let bad = 0; const ex = [];
  for (let i = 0; i < r.frames; i++) { const t = i / 30; await rd.seek(cl, t); g.drawImage(rd.get(cl).cur.canvas, 0, 0, 640, 360); const got = readCode(g.getImageData(0, 0, 640, 360).data, 640, 360), c = main().find((k) => t >= k.start - 1e-6 && t < M.end(k) - 1e-6), w = want(c, t, ...FPS[c.name]); if (w !== got) { bad++; if (ex.length < 8) ex.push([i, w, got]); } }
  res['Export Bild für Bild'] = `${r.frames - bad}/${r.frames} ` + (bad ? JSON.stringify(ex) : ''); res.dur = m.dur + ' soll ' + M.projectDur(app.p).toFixed(3); window.lastExport = r.blob; return res;
}
/** Beeps sit at whole source seconds; returns where the mixer plays them. */
export async function audio() {
  const { Mixer, RATE } = await import('/js/audio.js'), out = {}; await fresh('a.mp4'); const c = M.mainTrack(app.p).clips[0];
  for (const [n, f] of [['normal', () => {}], ['2x', () => M.setSpeed(c, { speed: 2 })], ['0.5x', () => M.setSpeed(c, { speed: 0.5 })], ['Kurve', () => M.setSpeed(c, { curve: [[0, 1], [0.5, 3], [1, 0.5]] })]]) {
    f(); const mx = new Mixer(app.p), D = Math.floor(M.dur(c) * RATE), all = new Float32Array(D); for (let i = 0; i < D; i += 12000) all.set((await mx.mix(i, Math.min(12000, D - i)))[0], i);
    const hits = []; let q = -1e9; for (let i = 0; i < D; i++) if (Math.abs(all[i]) > 0.12) { if (i - q > RATE * 0.12) hits.push(i / RATE); q = i; }
    const exp = Array.from({ length: 10 }, (_, k) => M.timeAt(c, k)).filter((t) => t < M.dur(c) - 0.05), err = exp.map((t) => Math.min(...hits.map((x) => Math.abs(x - t)))); out[n] = `größter Versatz ${(Math.max(...err) * 1000).toFixed(0)} ms, ${hits.length} Pieptöne`;
  }
  await A.openProject(M.newProject('Ton')); const [m] = await A.addFiles([new File([await (await fetch('test/media/tone.m4a')).blob()], 'tone.m4a', { type: 'audio/mp4' })]), k = A.addMedia(m);
  for (const sp of [1, 0.5, 2]) { M.setSpeed(k, { speed: sp }); const mx = new Mixer(app.p), a = (await mx.mix(RATE, RATE))[0]; let z = 0, jump = 0; for (let i = 1; i < a.length; i++) { if (a[i - 1] < 0 && a[i] >= 0) z++; jump = Math.max(jump, Math.abs(a[i] - a[i - 1])); } out['440 Hz bei ' + sp + 'x'] = z + ' Hz, größter Sprung ' + jump.toFixed(3); }
  return out;
}
