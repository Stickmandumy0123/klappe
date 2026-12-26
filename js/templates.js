// Own templates: each one sets format, look, cuts, transitions and titles on the clips already in the main track.
import * as M from './model.js';
import { app, commit, toast } from './app.js';
import { TEXT } from './looks.js';

export const TEMPLATES = [
  { name: 'Kinofilm', sample: 'Kinofilm', desc: 'Breite Balken, warme Lichter, ruhige Blenden', filter: 'kino', trans: ['fade', 1], fx: { id: 'bars', amt: 0.65 }, title: { font: 'Playfair Display', bold: false, size: 100, ls: 10 }, anim: ['fade', 'fade'] },
  { name: 'Schneller Reel', sample: 'SCHAU HIN', desc: 'Hochformat, Clips mit 1,5 s, harte Zooms', ratio: '9:16', fill: true, cut: 1.5, filter: 'pop', trans: ['zoom', 0.3], hit: 'zoom', title: { font: 'Anton', bold: false, size: 150, strokeW: 10, shadow: 0, upper: true, color: '#ffd932' }, anim: ['pop', 'zoomin'] },
  { name: 'Erinnerung', sample: 'Damals', desc: 'Analogfilm mit Lichteinfall und Handschrift', filter: 'film', trans: ['luma', 0.9], fx: { id: 'leak', amt: 0.45 }, title: { font: 'Pacifico', bold: false, size: 130, color: '#fff3df' }, anim: ['fade', 'fade'] },
  { name: 'VHS 1994', sample: 'PLAY', desc: 'Kassettenlook mit Bildstörungen', filter: 'staub', trans: ['glitch', 0.4], fx: { id: 'vhs', amt: 0.8 }, title: { font: 'Bebas Neue', bold: false, size: 150, ls: 8 }, anim: ['type', 'fade'] },
  { name: 'Held', sample: 'LEGENDE', desc: 'Tempo-Kurve in jedem Clip, Blitz am Schnitt', filter: 'nord', curve: [[0, 3], [0.3, 3], [0.5, 0.45], [0.7, 0.45], [1, 3]], trans: ['flash', 0.4], title: { font: 'Anton', bold: false, size: 190, ls: 6, upper: true }, anim: ['zoomout', 'fade'] },
  { name: 'Interview', sample: 'Name', desc: 'Klares Bild, Namensbalken unten links', filter: 'klar', trans: ['fade', 0.4], title: { font: 'Montserrat', size: 58, bgOn: true, bg: '#ffb627', bgA: 1, color: '#17130a', shadow: 0 }, pos: [-0.27, 0.34], anim: ['left', 'left'] },
];
export function applyTemplate(t) {
  if (!M.mainTrack(app.p).clips.length) return toast('Leg zuerst mindestens einen Clip in die Hauptspur.');
  commit((p) => {
    p.tracks = p.tracks.map((k) => ({ ...k, clips: k.clips.filter((c) => !c.tpl) }));
    if (t.ratio === '9:16') { p.ratio = t.ratio; [p.w, p.h] = [1080, 1920]; p.bg.type = 'blur'; }
    const cs = M.mainTrack(p).clips;
    cs.forEach((c, i) => {
      c.filter = { id: t.filter, amt: 1 }; if (t.cut && M.dur(c) > t.cut) Object.assign(c, M.subClip(c, 0, M.progressAt(c, t.cut))); if (t.curve && c.kind === 'video') M.setSpeed(c, { curve: structuredClone(t.curve) });
      c.trans = i < cs.length - 1 ? { id: t.trans[0], dur: t.trans[1] } : null; if (t.hit) c.anim.loop = { id: 'none', dur: 1 };
    });
    M.pack(p); const D = M.projectDur({ tracks: [M.mainTrack(p)] }), add = (k, o) => M.place(p, M.newClip(k, { tpl: true, ...o }));
    if (t.fx) add('fx', { srcDur: D, fx: { spd: 0.5, twist: 0.5, ...t.fx } });
    add('text', { start: Math.min(0.2, D / 10), srcDur: Math.min(3, D * 0.8), x: t.pos?.[0] || 0, y: t.pos?.[1] || 0, text: { ...TEXT, ...t.title, str: t.name === 'Interview' ? 'Vorname Nachname' : 'Dein Titel' }, anim: { in: { id: t.anim[0], dur: 0.6 }, out: { id: t.anim[1], dur: 0.5 }, loop: { id: 'none', dur: 1 } } });
  });
  app.ui.fit(); app.player.seek(0); app.player.play();
}
