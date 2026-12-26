import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';

const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const ramp = [[0, 1], [0.4, 8], [0.6, 0.3], [1, 2]];
const proj = (...ds) => { const p = M.newProject(); M.edit(p, () => ds.forEach((d) => M.mainTrack(p).clips.push(M.newClip('video', { srcDur: d, in: 5 })))); return p; };

test('constant speed', () => { const c = M.newClip('video', { srcDur: 10, speed: 2, in: 3 }); near(M.dur(c), 5); near(M.srcAt(c, 1), 5); c.reverse = true; near(M.srcAt(c, 0), 13); near(M.srcAt(c, 5), 3); });

test('curve: inverse mapping and constant curve', () => {
  const c = M.newClip('video', { srcDur: 10, curve: ramp });
  for (let u = 0; u < M.dur(c); u += 0.1) near(M.timeAt(c, M.progressAt(c, u)), u, 1e-9);
  near(M.dur(M.newClip('video', { srcDur: 10, curve: [[0, 2], [1, 2]] })), 5, 1e-9);
});

for (const reverse of [false, true]) for (const curve of [null, ramp]) test(`split shows the same source frames (reverse=${reverse}, curve=${!!curve})`, () => {
  const p = proj(10), c = M.mainTrack(p).clips[0]; Object.assign(c, { reverse, curve, speed: 1.5 });
  c.kf.x = [{ t: 0.5, v: 0, e: 'linear' }, { t: 3, v: 1, e: 'linear' }];
  const before = structuredClone(c), at = M.dur(c) * 0.37;
  M.edit(p, () => M.split(p, c.id, at));
  const [a, b] = M.mainTrack(p).clips;
  near(M.dur(a) + M.dur(b), M.dur(before));
  for (let t = 0.01; t < M.dur(before); t += 0.13) { const k = t < b.start ? a : b; near(M.srcAt(k, t - k.start), M.srcAt(before, t), 5e-3); near(M.valueAt(k, 'x', t - k.start), M.valueAt(before, 'x', t), 5e-3); }
});

test('magnetic main track closes gaps, linked text follows', () => {
  const p = proj(4, 3, 5), cs = M.mainTrack(p).clips;
  const tx = M.newClip('text', { start: 8 }); M.edit(p, () => M.place(p, tx));
  M.edit(p, () => M.removeClips(p, new Set([cs[1].id])));
  near(M.mainTrack(p).clips[1].start, 4); near(tx.start, 5); near(M.projectDur(p), 9);
});

test('transition overlaps and is capped at half a clip', () => {
  const p = proj(4, 3); M.edit(p, () => { M.mainTrack(p).clips[0].trans = { id: 'fade', dur: 1 }; });
  near(M.projectDur(p), 6);
  M.edit(p, () => { M.mainTrack(p).clips[0].trans.dur = 9; }); near(M.projectDur(p), 5.5);
});

test('trim respects the media and can extend again', () => {
  const p = proj(4); const id = M.mainTrack(p).clips[0].id, c = () => M.mainTrack(p).clips[0];
  M.edit(p, () => M.trim(p, id, 'l', 1, 10)); near(c().in, 6); near(M.dur(c()), 3); near(c().start, 0);
  M.edit(p, () => M.trim(p, id, 'l', -99, 10)); near(c().in, 0); near(M.dur(c()), 9);
  M.edit(p, () => M.trim(p, id, 'r', 99, 10)); near(M.dur(c()), 10);
});

test('no overlaps on normal tracks', () => {
  const p = M.newProject(); M.edit(p, () => { for (const s of [0, 1, 2, 5]) M.place(p, M.newClip('text', { start: s })); });
  for (const t of p.tracks) t.clips.forEach((c, i) => i && assert.ok(c.start >= M.end(t.clips[i - 1]) - 1e-4));
  assert.equal(p.tracks.at(-1).type, 'text');
});

test('speed change keeps keyframes on the picture', () => {
  const c = M.newClip('video', { srcDur: 10 }); M.setKey(c, 'scale', 4, 2); M.setSpeed(c, { speed: 2 }); near(c.kf.scale[0].t, 2);
  M.setSpeed(c, { curve: ramp }); near(M.progressAt(c, c.kf.scale[0].t), 4);
});

test('timecode', () => { assert.equal(M.timecode(61.5, 30), '00:01:01:15'); assert.equal(M.timecode(0.9999, 30), '00:00:01:00'); });
test('caption lines: keep split words together, break at full stops, pauses and length', () => {
  const w = (text, t0, t1) => ({ text, t0, t1 }), l = M.lines([w(' J', 0, 0.2), w("'adore", 0.2, 0.6), w(' ça.', 0.6, 1), w(' Oui', 1.1, 1.4), w(' non', 3, 3.3), w(' abcdefghij', 3.3, 3.6), w(' klmnopqrst', 3.6, 4)], 16);
  assert.deepEqual(l.map((x) => x.str), ["J'adore ça.", 'Oui', 'non abcdefghij', 'klmnopqrst']); for (let i = 1; i < l.length; i++) assert.ok(l[i].t0 >= l[i - 1].t1);
});
