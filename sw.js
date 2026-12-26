// Network first so updates arrive at once, cache as fallback so the app opens offline.
// The big AI runtime (vendor/ai) is stored on first use and then served from the cache. Bump AI when those files change.
const C = 'klappe-3', AI = 'klappe-ai-1', FILES = ['./','css/app.css','icon-180.png','icon-512.png','icon.svg','index.html','js/ai-worker.js','js/ai.js','js/app.js','js/audio.js','js/color.js','js/export.js','js/flow.js','js/looks.js','js/main.js','js/media.js','js/model.js','js/motion.js','js/panels.js','js/player.js','js/render.js','js/shaders.js','js/store.js','js/templates.js','js/text.js','js/timeline.js','manifest.webmanifest','vendor/aac-encoder.mjs','vendor/fonts/anton.woff2','vendor/fonts/bebas.woff2','vendor/fonts/figtree.woff2','vendor/fonts/lalezar-ar.woff2','vendor/fonts/lalezar.woff2','vendor/fonts/marker.woff2','vendor/fonts/montserrat-500.woff2','vendor/fonts/montserrat.woff2','vendor/fonts/pacifico.woff2','vendor/fonts/playfair-400.woff2','vendor/fonts/playfair.woff2','vendor/fonts/vazirmatn-700.woff2','vendor/fonts/vazirmatn-ar-700.woff2','vendor/fonts/vazirmatn-ar.woff2','vendor/fonts/vazirmatn.woff2','vendor/icons.svg','vendor/mediabunny.mjs'];
const keep = async (name, req, r) => { if (r.status === 200) (await caches.open(name)).put(req, r.clone()).catch(() => {}); return r; };
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('klappe-') && n !== C && n !== AI).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/vendor/ai/')) e.respondWith(caches.open(AI).then((c) => c.match(e.request)).then((hit) => hit || fetch(e.request).then((r) => keep(AI, e.request, r))));
  else e.respondWith(fetch(e.request).then((r) => keep(C, e.request, r)).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
