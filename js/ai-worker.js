// Heavy models run here, off the main thread. Nothing is uploaded: only the model files are fetched, once, and cached by the browser.
// Transformers.js is not in the repository: GitHub's secret scanner mistakes one of its class names for an API key. It is fetched once, checked against its known hash and kept for offline use.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0/dist/transformers.min.js', SHA = 'e74bd32ed4453369ebb0edcaa27f6bc6204004a949a0233cdb87b62dda8d6978';
let AutoModel, Tensor, pipeline;
async function library() {
  if (pipeline) return;
  const c = await caches.open('klappe-ai-1').catch(() => null); let r = await c?.match(LIB); const fresh = !r; r ||= await fetch(LIB); if (!r.ok) throw new Error('fetch ' + r.status);
  const b = await r.arrayBuffer(), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); if (hash !== SHA) { await c?.delete(LIB); throw new Error('library hash mismatch'); }
  if (fresh) await c?.put(LIB, new Response(b, { headers: { 'content-type': 'text/javascript' } })).catch(() => {});
  const u = URL.createObjectURL(new Blob([b], { type: 'text/javascript' })), m = await import(u); URL.revokeObjectURL(u);
  m.env.allowLocalModels = false; m.env.backends.onnx.wasm.wasmPaths = new URL('../vendor/ai/', import.meta.url).href; ({ AutoModel, Tensor, pipeline } = m);
}

const loaded = new Map();
const gpu = (async () => { try { const a = await navigator.gpu?.requestAdapter(); return a ? { f16: a.features.has('shader-f16') } : null; } catch { return null; } })();
/** Adds up the bytes of all files of one model. */
const progress = (id) => { const f = {}; return (e) => { if (e.status !== 'progress') return; f[e.file] = [e.loaded, e.total]; const s = Object.values(f).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]); postMessage({ id, load: s }); }; };

async function matteModel(id, force) {
  const g = force === 'wasm' ? null : await gpu, key = 'matte' + !!g;
  if (!loaded.has(key)) {
    const o = { revision: 'fa2fa546052fba4c08921230a26cc69a333fca12', progress_callback: progress(id) };
    const make = (device, dtype) => AutoModel.from_pretrained('Xenova/modnet', { ...o, device, dtype });
    loaded.set(key, (g ? make('webgpu', g.f16 ? 'fp16' : 'fp32').catch(() => make('wasm', 'fp32')) : make('wasm', 'fp32')).catch((e) => { loaded.delete(key); throw e; }));
  }
  return loaded.get(key);
}
const SPEECH = { base: ['onnx-community/whisper-base_timestamped', '608c49e61301901684bc36cac8f74b95ff6b5a8e'], small: ['onnx-community/whisper-small_timestamped', '65caa70f294b46e1c33ff820aae6b16d048ab818'] };
async function speechModel(id, size) {
  if (!loaded.has(size)) {
    const [name, revision] = SPEECH[size], opt = 'basic'; // the "extended" optimiser of this runtime breaks Whisper's shared weights (TransposeDQWeightsForMatMulNBits)
    loaded.set(size, pipeline('automatic-speech-recognition', name, { revision, device: 'wasm', dtype: 'q8', session_options: { graphOptimizationLevel: opt }, progress_callback: progress(id) }).catch((e) => { loaded.delete(size); throw e; }));
  }
  return loaded.get(size);
}

const JOBS = {
  /** RGBA pixels in, one alpha byte per pixel out. Sides must be multiples of 32. */
  async matte({ id, px, w, h, force }) {
    const m = await matteModel(id, force), n = w * h, f = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = px[i * 4 + c] / 127.5 - 1;
    const r = await m({ input: new Tensor('float32', f, [1, 3, h, w]) }), d = r.output.data, a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = Math.max(0, Math.min(255, d[i] * 255 + 0.5));
    return a;
  },
  /** 16 kHz mono in, [{ text, t0, t1 }] per word out. */
  async speech({ id, pcm, size, lang }) {
    const p = await speechModel(id, size), r = await p(pcm, { return_timestamps: 'word', ...(lang && { language: lang, task: 'transcribe' }) });
    return r.chunks.map((c) => ({ text: c.text, t0: c.timestamp[0], t1: c.timestamp[1] ?? c.timestamp[0] + 0.4 }));
  },
};
let line = Promise.resolve();
onmessage = ({ data }) => { line = line.then(async () => { try { await library(); postMessage({ id: data.id, ok: await JOBS[data.job](data) }); } catch (e) { postMessage({ id: data.id, err: String(e?.message || e) }); } }); };
