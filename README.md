# Klappe

Videoschnitt im Browser, für Mac, iPad und Handy. Videos und Projekte bleiben auf dem Gerät (IndexedDB), es gibt keinen Server.

**Auf dem iPad installieren:** Seite in Safari öffnen, Teilen, „Zum Home-Bildschirm“. Projekte liegen dann in dieser App. Wird das Icon gelöscht, sind sie weg.

## Entwicklung
Kein Build-Schritt: `python3 -m http.server 8360` im Ordner starten.
- `js/model.js` Zeitrechnung und Schnitt, `render.js` + `shaders.js` Bild, `audio.js` Ton, `export.js` MP4
- `node --test test/*.test.js` prüft die Rechnung. `test/media/gen.py` erzeugt Testclips, `test/browser.js` prüft Vorschau und Export Bild für Bild.
- Nach neuen Icons oder Updates: `npm install && sh scripts/vendor.sh`

Fremde Teile in `vendor/`: Mediabunny und AAC-Encoder (MPL-2.0), Lucide-Icons (ISC), Schriften (SIL OFL 1.1).
