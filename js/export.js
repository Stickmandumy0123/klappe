// Frame-by-frame export. Nothing is dropped: every output frame waits for its exact source frame.
import { Output, Mp4OutputFormat, StreamTarget, BufferTarget, CanvasSource, AudioBufferSource, canEncodeAudio, getFirstEncodableVideoCodec } from 'mediabunny';
import { projectDur, allClips } from './model.js';
import { Readers, media } from './media.js';
import { Renderer, seekAll } from './render.js';
import { Mixer, RATE } from './audio.js';
import { loadFonts } from './text.js';

export const bitrateFor = (w, h, fps, q) => Math.round(w * h * fps * { klein: 0.05, normal: 0.1, hoch: 0.18 }[q] * (w * h > 4e6 ? 0.7 : 1));

/** opts: { height, fps, quality, codec, signal, onProgress } -> { blob, w, h, frames, audio } */
export async function exportVideo(p, { short, fps, quality = 'normal', codec = 'avc', signal = {}, onProgress = () => {} }) {
  p = structuredClone(p);
  const D = projectDur(p), k = short / Math.min(p.w, p.h), even = (x) => Math.max(2, Math.round(x / 2) * 2), w = even(p.w * k), h = even(p.h * k);
  if (!D) throw new Error('Die Timeline ist leer.');
  const bitrate = bitrateFor(w, h, fps, quality);
  const vc = await getFirstEncodableVideoCodec([codec, 'avc', 'hevc', 'vp9', 'av1'], { width: w, height: h, bitrate });
  if (!vc) throw new Error(`Dieses Gerät kann ${w} × ${h} nicht kodieren. Wähle eine kleinere Auflösung.`);
  await loadFonts(allClips(p));
  const canvas = document.createElement('canvas'), r = new Renderer(canvas), readers = new Readers(Math.max(w, h) * 1.5); r.resize(w, h);
  const sink = await tmpFile(), out = new Output({ format: new Mp4OutputFormat({ fastStart: sink ? false : 'in-memory' }), target: sink ? new StreamTarget(sink.stream, { chunked: true }) : new BufferTarget() });
  const vs = new CanvasSource(canvas, { codec: vc, bitrate, keyFrameInterval: 2 }); out.addVideoTrack(vs, { frameRate: fps });
  const hasAudio = p.tracks.some((t) => !t.muted && t.clips.some((c) => !c.muted && media.get(c.mediaId)?.hasAudio)); let as = null, ac = null;
  if (hasAudio) {
    if (!(await canEncodeAudio('aac', { sampleRate: RATE, numberOfChannels: 2 }))) (await import('./../vendor/aac-encoder.mjs')).registerAacEncoder();
    ac = 'aac'; as = new AudioBufferSource({ codec: ac, bitrate: 192000 }); out.addAudioTrack(as);
  }
  const frames = Math.max(1, Math.round(D * fps)), total = Math.round((frames / fps) * RATE), mixer = new Mixer(p); let pos = 0;
  const audioTo = async (t) => { while (as && pos < total && pos < t * RATE) { const n = Math.min(RATE / 2, total - pos), [L, R] = await mixer.mix(pos, n), b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE }); b.copyToChannel(L, 0); b.copyToChannel(R, 1); await as.add(b); pos += n; } };
  try {
    await out.start(); const began = performance.now();
    for (let i = 0; i < frames; i++) {
      if (signal.cancel) throw new DOMException('Abgebrochen', 'AbortError');
      const t = i / fps; await audioTo(t + 0.5); await seekAll(p, t, readers); r.draw(p, t, readers);
      if (r.gl.isContextLost()) throw new Error('Der Grafikspeicher ist voll. Wähle eine kleinere Auflösung.');
      await vs.add(t, 1 / fps);
      if (i % 5 === 0) { onProgress((i + 1) / frames, ((performance.now() - began) / (i + 1)) * (frames - i - 1) / 1000); await new Promise((ok) => setTimeout(ok)); }
    }
    await audioTo(Infinity); await out.finalize(); onProgress(1, 0);
    const blob = sink ? new Blob([await sink.file()], { type: 'video/mp4' }) : new Blob([out.target.buffer], { type: 'video/mp4' });
    return { blob, w, h, frames, codec: vc, audio: ac };
  } catch (e) { await out.cancel().catch(() => {}); throw e; } finally { readers.close(); r.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

/** Write straight to disk where the browser allows it, so long videos do not fill the memory. */
async function tmpFile() {
  try {
    const dir = await navigator.storage.getDirectory(), f = await dir.getFileHandle('export.mp4', { create: true });
    if (!f.createWritable) return null;
    return { stream: await f.createWritable(), file: () => f.getFile() };
  } catch { return null; }
}
