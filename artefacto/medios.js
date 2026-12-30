// Lectura de vídeos y audios en el navegador (WebCodecs, a través de Mediabunny).
import * as MB from './lib/mediabunny.min.mjs';
import { registerAacEncoder } from './lib/mediabunny-aac-encoder.min.mjs';

export { MB };
export const even = (v) => Math.max(2, 2 * Math.round(v / 2));
const HEVC = 'Este navegador no puede abrir este vídeo. Suele pasar con vídeos de iPhone en formato HEVC. Ábrelo en Chrome o en la aplicación de Claude, o usa el editor instalado en tu ordenador.';

/** Codificador de sonido AAC: el del navegador si lo tiene, o uno incluido en la página. */
let aac = null;
export const audioCodec = () => (aac ??= (async () => { if (!(await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192e3 }).catch(() => false))) registerAacEncoder(); return 'aac'; })());
export async function videoCodec(width, height, bitrate) {
  const c = await MB.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate });
  if (!c) throw new Error('Este navegador no puede crear vídeos. Ábrelo en Chrome o en la aplicación de Claude.');
  return c;
}
export const inputOf = (blob) => new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });

export async function probe(blob) {
  const input = inputOf(blob);
  let v, a;
  try { v = await input.getPrimaryVideoTrack(); a = await input.getPrimaryAudioTrack(); } catch { throw new Error('No reconozco este archivo como vídeo, imagen o audio'); }
  if (!v && !a) throw new Error('No reconozco este archivo como vídeo, imagen o audio');
  if (v && !(await v.canDecode())) throw new Error(HEVC);
  if (!v && !(await a.canDecode())) throw new Error('Este navegador no puede abrir este audio. Prueba con MP3 o WAV.');
  const heard = !!a && (await a.canDecode());
  const dur = await (v || a).computeDuration(), st = v && (await v.computePacketStats(120));
  return { input, v, a: heard ? a : null, mute: !!a && !heard, dur, w: v ? await v.getDisplayWidth() : 0, h: v ? await v.getDisplayHeight() : 0, fps: st ? st.averagePacketRate : 0, hdr: v ? await v.hasHighDynamicRange() : false };
}

const jpg = (cv, q = 0.8) => cv.convertToBlob({ type: 'image/jpeg', quality: q });
/** Tira de miniaturas de la línea de tiempo y portada. */
export async function pictures(v, dur, w, h, n) {
  const tw = Math.round((48 * w) / h), strip = new OffscreenCanvas(tw * n, 48), sx = strip.getContext('2d');
  const k = 240 / h, thumb = new OffscreenCanvas(Math.round(w * k), 240), tx = thumb.getContext('2d');
  const sink = new MB.CanvasSink(v, { width: even(w * k), height: 240, fit: 'fill', poolSize: 2 });
  const ts = Array.from({ length: n }, (_, i) => Math.min(dur - 0.05, ((i + 0.5) * dur) / n)), pick = Math.min(n - 1, Math.floor((Math.min(dur / 3, 2) / dur) * n));
  let i = 0;
  for await (const f of sink.canvasesAtTimestamps(ts)) {
    if (f) { sx.drawImage(f.canvas, i * tw, 0, tw, 48); if (i === pick) tx.drawImage(f.canvas, 0, 0, thumb.width, 240); }
    i++;
  }
  return { strip: await jpg(strip, 0.7), thumb: await jpg(thumb) };
}

/** Nivel del sonido cada 10 ms, en decibelios positivos (0 = máximo, 96 = silencio). */
export async function levels(a, dur, onP) {
  const n = Math.ceil(dur * 100) + 1, mx = new Float32Array(n);
  for await (const { buffer: b, timestamp: t } of new MB.AudioBufferSink(a).buffers()) {
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c), r = b.sampleRate; for (let i = 0; i < d.length; i++) { const k = ((t + i / r) * 100) | 0; if (k >= 0 && k < n) { const x = d[i] < 0 ? -d[i] : d[i]; if (x > mx[k]) mx[k] = x; } } }
    onP?.(t / dur);
  }
  return Array.from(mx, (x) => (x > 1.6e-5 ? Math.min(96, Math.max(0, Math.round(-20 * Math.log10(x)))) : 96));
}
export const wave = (lv) => { const o = []; for (let i = 0; i < lv.length; i += 5) o.push(Math.round(100 * 10 ** (-Math.min(...lv.slice(i, i + 5)) / 20))); return o; };
export function silencesOf(lv, dur, { db = -35, min = 0.4 } = {}) {
  const out = []; let a = -1;
  for (let i = 0; i <= lv.length; i++) { const q = i < lv.length && lv[i] > -db; if (q && a < 0) a = i; if (!q && a >= 0) { const e = Math.min(dur, i / 100); if (e - a / 100 >= min) out.push([a / 100, e]); a = -1; } }
  return out;
}

/** Trozo de sonido [s, e) como AudioBuffer a la frecuencia del archivo. */
export async function sound(a, s, e) {
  const r = await a.getSampleRate(), ch = Math.min(2, await a.getNumberOfChannels()), n = Math.max(1, Math.round((e - s) * r));
  const out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: r });
  for await (const { buffer: b, timestamp: t } of new MB.AudioBufferSink(a).buffers(Math.max(0, s), e)) {
    const o = Math.round((t - s) * r), from = Math.max(0, -o), cnt = Math.min(b.length - from, n - Math.max(0, o)); if (cnt <= 0) continue;
    for (let c = 0; c < ch; c++) out.getChannelData(c).set(b.getChannelData(Math.min(c, b.numberOfChannels - 1)).subarray(from, from + cnt), Math.max(0, o));
  }
  return out;
}
export async function mono16(a, s, e) {
  const b = await sound(a, s, e), n = Math.max(1, Math.round((e - s) * 16000)), c = new OfflineAudioContext(1, n, 16000), q = c.createBufferSource();
  q.buffer = b; q.connect(c.destination); q.start(); return (await c.startRendering()).getChannelData(0);
}

/** Copia ligera: para previsualizar sin tirones, abrir el proyecto en otro equipo y que Claude vea el clip. */
export const LIGHT_MAX = 31e6;
export async function light(blob, info, onP, signal) {
  const s = Math.min(1, 540 / Math.min(info.w || 540, info.h || 540)), ab = 96e3;
  const vb = Math.min(1.6e6, Math.max(350e3, ((LIGHT_MAX * 0.9) * 8) / info.dur - ab));
  const out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
  await audioCodec();
  const w = even(info.w * s), h = even(info.h * s), codec = info.w ? await videoCodec(w, h, vb) : null;
  const c = await MB.Conversion.init({ input: inputOf(blob), output: out, tracks: 'primary', showWarnings: false,
    video: info.w ? { width: w, height: h, fit: 'fill', codec, bitrate: vb, frameRate: Math.min(30, info.fps || 30), keyFrameInterval: 0.5, forceTranscode: true, allowRotationMetadata: false } : { discard: true },
    audio: { codec: 'aac', bitrate: ab, numberOfChannels: 2, sampleRate: 48000, forceTranscode: true } });
  if (!c.isValid) throw new Error('No se ha podido crear la copia ligera');
  c.onProgress = onP; signal?.addEventListener('abort', () => c.cancel()); await c.execute();
  return new Blob([out.target.buffer], { type: 'video/mp4' });
}
