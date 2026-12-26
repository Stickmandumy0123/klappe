// Catalogues shown in the library: filters, effects, transitions, animations, fonts, text styles, stickers.
export const FILTERS = [
  ['none', 'Original', {}],
  ['klar', 'Klar', { contrast: 0.14, saturation: 0.12, sharpen: 0.35, highlights: -0.1 }],
  ['gold', 'Abendgold', { temp: 0.45, contrast: 0.08, saturation: 0.1, shadows: 0.1, hi: [0.07, 0.03, -0.05] }],
  ['nord', 'Nordlicht', { temp: -0.4, contrast: 0.12, saturation: -0.12, sh: [-0.03, 0.02, 0.06] }],
  ['kino', 'Kino', { contrast: 0.18, saturation: 0.02, sh: [-0.05, 0.02, 0.06], hi: [0.07, 0.02, -0.06] }],
  ['film', 'Analog', { fade: 0.35, saturation: -0.1, temp: 0.12, grain: 0.25, hi: [0.03, 0.02, -0.03] }],
  ['staub', 'Wüste', { temp: 0.3, saturation: -0.3, contrast: 0.1, fade: 0.2, sh: [0.03, 0.01, -0.02] }],
  ['wald', 'Wald', { tint: -0.3, saturation: 0.05, contrast: 0.08, shadows: -0.1, sh: [-0.02, 0.02, 0.0] }],
  ['rosa', 'Rosé', { tint: 0.35, brightness: 0.08, fade: 0.2, hi: [0.05, -0.01, 0.03] }],
  ['nacht', 'Nacht', { exposure: -0.3, temp: -0.5, contrast: 0.2, sh: [-0.02, 0.0, 0.08] }],
  ['pop', 'Knallig', { saturation: 0.5, contrast: 0.15, brightness: 0.03 }],
  ['sw', 'Schwarzweiß', { saturation: -1, contrast: 0.15 }],
  ['noir', 'Noir', { saturation: -1, contrast: 0.5, vignette: 0.5, grain: 0.2 }],
  ['sepia', 'Sepia', { saturation: -0.85, temp: 0.2, fade: 0.15, sh: [0.05, 0.02, -0.03], hi: [0.08, 0.03, -0.08] }],
];
export const FX = [
  ['none', 'Ohne'], ['blur', 'Unschärfe'], ['rgb', 'RGB-Versatz'], ['glitch', 'Störung'], ['shake', 'Wackeln'], ['zoom', 'Zoom-Puls'], ['vhs', 'VHS'],
  ['pixel', 'Pixel'], ['mirror', 'Spiegelung'], ['kalei', 'Kaleidoskop'], ['edge', 'Neonkanten'], ['strobe', 'Blitz'], ['leak', 'Lichteinfall'], ['fish', 'Fischauge'], ['bars', 'Kinobalken'], ['wave', 'Wellen'],
  ['glow', 'Leuchten'], ['dirblur', 'Bewegungsunschärfe'], ['zoomblur', 'Zoom-Unschärfe'], ['spinblur', 'Drehunschärfe'], ['poster', 'Tontrennung'], ['solar', 'Solarisieren'], ['invert', 'Negativ'], ['twirl', 'Strudel'], ['turb', 'Turbulenz'], ['clone', 'Vervielfachen'], ['rays', 'Lichtstrahlen'], ['flicker', 'Flackern'], ['sweep', 'Lichtstreifen'], ['emboss', 'Relief'], ['ripple', 'Wasserringe'],
];
export const TRANS = [
  ['fade', 'Überblenden'], ['black', 'Schwarzblende'], ['white', 'Weißblende'], ['left', 'Schub links'], ['right', 'Schub rechts'], ['up', 'Schub oben'], ['down', 'Schub unten'],
  ['cover', 'Drüberschieben'], ['wipe', 'Wischen'], ['circle', 'Kreis'], ['zoom', 'Hineinzoomen'], ['spin', 'Drehen'], ['blur', 'Weich'], ['glitch', 'Störung'], ['pixel', 'Pixel'], ['bars', 'Streifen'],
  ['whip', 'Reißschwenk'], ['clock', 'Uhr'], ['luma', 'Helligkeit'], ['flash', 'Lichtblitz'], ['slice', 'Scheiben'], ['stretch', 'Dehnen'],
];
export const ANIMS = {
  in: [['none', 'Ohne'], ['fade', 'Einblenden'], ['zoomin', 'Heranzoomen'], ['zoomout', 'Herauszoomen'], ['left', 'Von links'], ['right', 'Von rechts'], ['up', 'Von unten'], ['down', 'Von oben'], ['pop', 'Aufspringen'], ['spin', 'Eindrehen'], ['wipe', 'Aufwischen'], ['type', 'Schreibmaschine']],
  out: [['none', 'Ohne'], ['fade', 'Ausblenden'], ['zoomin', 'Verkleinern'], ['zoomout', 'Vergrößern'], ['left', 'Nach links'], ['right', 'Nach rechts'], ['up', 'Nach unten'], ['down', 'Nach oben'], ['pop', 'Wegspringen'], ['spin', 'Ausdrehen'], ['wipe', 'Zuwischen'], ['type', 'Löschen']],
  loop: [['none', 'Ohne'], ['pulse', 'Pulsieren'], ['swing', 'Pendeln'], ['shake', 'Zittern'], ['float', 'Schweben'], ['blink', 'Blinken'], ['turn', 'Drehen']],
};
export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiplizieren'], ['screen', 'Negativ multiplizieren'], ['overlay', 'Überlagern'], ['darken', 'Abdunkeln'], ['lighten', 'Aufhellen'], ['softlight', 'Weiches Licht'], ['hardlight', 'Hartes Licht'], ['dodge', 'Farbig abwedeln'], ['burn', 'Farbig nachbelichten'], ['add', 'Addieren'], ['difference', 'Differenz']];
export const MASKS = [['none', 'Ohne'], ['linear', 'Linie'], ['mirror', 'Band'], ['circle', 'Kreis'], ['rect', 'Rechteck'], ['heart', 'Herz'], ['star', 'Stern']];
export const CURVES = [
  ['montage', 'Montage', [[0, 1], [0.25, 6], [0.5, 0.6], [0.75, 6], [1, 1]]], ['held', 'Heldenmoment', [[0, 5], [0.35, 5], [0.5, 0.4], [0.65, 0.4], [0.8, 5], [1, 5]]],
  ['treffer', 'Treffer', [[0, 4], [0.45, 4], [0.55, 0.3], [1, 1]]], ['rein', 'Sprung hinein', [[0, 6], [0.4, 3], [0.6, 1], [1, 1]]],
  ['raus', 'Sprung hinaus', [[0, 1], [0.4, 1], [0.6, 3], [1, 6]]], ['eigene', 'Eigene', [[0, 1], [0.25, 1], [0.5, 1], [0.75, 1], [1, 1]]],
];
export const FONTS = [['Figtree', 'Figtree'], ['Montserrat', 'Montserrat'], ['Anton', 'Anton'], ['Bebas Neue', 'Bebas Neue'], ['Playfair Display', 'Playfair'], ['Pacifico', 'Pacifico'], ['Permanent Marker', 'Marker'], ['Vazirmatn', 'Vazirmatn (دری)'], ['Lalezar', 'Lalezar (لاله‌زار)']];
export const TEXT = { str: 'Text eingeben', font: 'Montserrat', size: 90, color: '#ffffff', bold: true, italic: false, align: 'center', stroke: '#000000', strokeW: 0, shadow: 0.35, bgOn: false, bg: '#000000', bgA: 0.8, ls: 0, lh: 1.15, upper: false };
export const TEXT_STYLES = [
  ['Standard', {}],
  ['Kontur', { font: 'Anton', bold: false, size: 110, strokeW: 10, shadow: 0, upper: true }],
  ['Gelb auf Schwarz', { font: 'Anton', bold: false, size: 104, color: '#ffd932', strokeW: 9, upper: true }],
  ['Balken', { font: 'Montserrat', size: 64, bgOn: true, bg: '#ffffff', bgA: 1, color: '#111111', shadow: 0 }],
  ['Untertitel', { font: 'Figtree', size: 52, bgOn: true, bgA: 0.62, shadow: 0, bold: true }],
  ['Kino', { font: 'Playfair Display', bold: false, size: 84, ls: 6 }],
  ['Plakat', { font: 'Bebas Neue', bold: false, size: 170, lh: 0.95, upper: true }],
  ['Handschrift', { font: 'Pacifico', bold: false, size: 104, color: '#fff3df' }],
  ['Marker', { font: 'Permanent Marker', bold: false, size: 92, color: '#ff5c39', strokeW: 6, stroke: '#ffffff' }],
  ['Dari', { font: 'Vazirmatn', size: 88, str: 'متن خود را بنویسید' }],
  ['Dari Titel', { font: 'Lalezar', bold: false, size: 130, color: '#ffd932', strokeW: 8, str: 'عنوان' }],
  ['Leuchten', { font: 'Montserrat', size: 96, color: '#eafff4', stroke: '#19c37d', strokeW: 5, shadow: 1 }],
];
export const EMOJI = [...'😂❤️🔥👀😍😭👏🎉💯✨😎🤯🥳😱👍🙏💪👑⭐⚡💥💸🎬🎵📍🚀🌹🌙☀️🌊🦅🐆'].reduce((a, c) => { if (c === '\ufe0f') a[a.length - 1] += c; else a.push(c); return a; }, []);
export const SHAPES = ['arrow', 'line', 'circle', 'ring', 'square', 'frame', 'star', 'heart', 'burst', 'bubble', 'check', 'cross'];
