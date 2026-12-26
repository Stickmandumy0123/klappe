// Projects and media live in IndexedDB on this device.
const open = new Promise((ok, no) => { const r = indexedDB.open('klappe', 1); r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('media', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (store, mode, fn) => { const db = await open; return new Promise((ok, no) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const save = (s, v) => tx(s, 'readwrite', (o) => o.put(v));
export const load = (s, id) => tx(s, 'readonly', (o) => o.get(id));
export const list = (s) => tx(s, 'readonly', (o) => o.getAll());
export const remove = (s, id) => tx(s, 'readwrite', (o) => o.delete(id));
/** Delete media no project uses any more. */
export async function sweep() { const used = new Set((await list('projects')).flatMap((p) => p.media || [])); const db = await open; const keys = await new Promise((ok) => { const r = db.transaction('media').objectStore('media').getAllKeys(); r.onsuccess = () => ok(r.result); }); for (const k of keys) if (!used.has(k)) await remove('media', k); }
