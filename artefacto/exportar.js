// Exportar a MP4 en el navegador con el mismo dibujo que la vista previa.
import { drawFrame } from './shared/render.js';
import { len, totalDur } from './shared/model.js';
import { MB, audioCodec, even, inputOf, videoCodec } from './medios.js';
import { mix } from './sonido.js';

function reader(p, c, track, main, k, extra, t0) {
  const m = p.media[c.media], W = p.width * k, H = p.height * k, fit = main && c.fit === 'cover' ? Math.max(W / m.w, H / m.h) : Math.min(W / m.w, H / m.h);
  const s = Math.min(1, fit * Math.max(1, c.scale) * (1 + Math.max(0, c.zoom || 0) / 100)), w = even(m.w * s), h = even(m.h * s), last = Math.max(0, m.dur - 0.02);
  const n = Math.ceil((len(c) + extra - (t0 - c.start)) * p.fps) + 2;
  const ts = (function* () { for (let i = 0; i < n; i++) yield Math.min(last, c.in + (t0 + i / p.fps - c.start) * c.speed); })();
  const it = new MB.CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 3 }).canvasesAtTimestamps(ts); let prev = null;
  return { async next() { const r = await it.next(); if (!r.done && r.value) prev = { img: r.value.canvas, w, h }; return prev; }, close: () => it.return?.().catch?.(() => {}) };
}
/** Fotogramas de cada clip en orden. `blobOf(media)` da el original o, si no está en este equipo, la copia ligera. */
export async function sources(p, k, blobOf) {
  const inputs = [], video = new Map(), audio = new Map(), img = new Map(), dec = new Map(), frame = new Map();
  for (const id of new Set([...p.main, ...p.overlays, ...p.audio].filter((c) => !c.hidden).map((c) => c.media))) {
    const m = p.media[id]; if (!m) continue; const b = await blobOf(m);
    if (!b) throw new Error(`Falta el archivo "${m.name}" en este equipo. Vuelve a añadirlo en Medios.`);
    if (m.type === 'image') { const i = await createImageBitmap(b); img.set(id, { img: i, w: i.width, h: i.height }); continue; }
    const inp = inputOf(b); inputs.push(inp); if (m.type === 'video') video.set(id, await inp.getPrimaryVideoTrack()); if (m.hasAudio) audio.set(id, await inp.getPrimaryAudioTrack());
  }
  const all = [...p.main.map((c, i) => { const t = p.main[i + 1]?.trans; return [c, true, t && t.type !== 'none' ? t.dur || 0 : 0]; }), ...p.overlays.filter((o) => !o.hidden).map((c) => [c, false, 0])];
  return {
    audio, get: (c) => frame.get(c.id) || null,
    async prepare(t) {
      frame.clear();
      for (const [c, main, extra] of all) {
        if (t < c.start - 1e-6 || t >= c.start + len(c) + extra) { if (dec.has(c.id)) { dec.get(c.id).close(); dec.delete(c.id); } continue; }
        if (img.has(c.media)) { frame.set(c.id, img.get(c.media)); continue; } if (!video.has(c.media)) continue;
        if (!dec.has(c.id)) dec.set(c.id, reader(p, c, video.get(c.media), main, k, extra, Math.max(t, c.start)));
        const f = await dec.get(c.id).next(); if (f) frame.set(c.id, f);
      }
    },
    close() { for (const d of dec.values()) d.close(); for (const i of inputs) i.dispose(); for (const i of img.values()) i.img.close(); },
  };
}

export async function exportVideo(p, { size = 1080, normalize = true, blobOf, onProgress, signal }) {
  const dur = totalDur(p); if (dur < 0.1) throw new Error('El proyecto está vacío: añade algún clip');
  const k = size / Math.min(p.width, p.height), W = even(p.width * k), H = even(p.height * k), check = () => { if (signal.aborted) throw new Error('Exportación cancelada'); };
  onProgress(0, 'Preparando los clips'); const src = await sources(p, k, blobOf); let out;
  try {
    const au = await mix(p, dur, src.audio, { normalize, check, onP: (x) => onProgress(x * 0.1, 'Mezclando el sonido') }), bitrate = Math.round(W * H * p.fps * 0.17);
    await audioCodec(); const codec = await videoCodec(W, H, bitrate);
    const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d', { alpha: false }), vs = new MB.CanvasSource(cv, { codec, bitrate, keyFrameInterval: 2 }), as = new MB.AudioBufferSource({ codec: 'aac', bitrate: 192e3 });
    out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
    out.addVideoTrack(vs, { frameRate: p.fps }); out.addAudioTrack(as); await out.start();
    const total = Math.max(1, Math.round(dur * p.fps));
    for (let n = 0; n < total; n++) {
      check();
      if (n % p.fps === 0) { const o = (n / p.fps) * 48000, l = Math.min(48000, au.length - o); if (l > 0) { const b = new AudioBuffer({ length: l, numberOfChannels: 2, sampleRate: 48000 }); for (const c of [0, 1]) b.copyToChannel(au.getChannelData(c).subarray(o, o + l), c); await as.add(b); } }
      const t = n / p.fps; await src.prepare(t); ctx.setTransform(W / p.width, 0, 0, H / p.height, 0, 0); drawFrame(ctx, p, t, src.get);
      await vs.add(t, 1 / p.fps); if (n % 5 === 0) onProgress(0.1 + (0.9 * n) / total, 'Creando el vídeo');
    }
    await out.finalize(); return { blob: new Blob([out.target.buffer], { type: 'video/mp4' }), codec, W, H, dur };
  } catch (e) { await out?.cancel().catch(() => {}); throw e; } finally { src.close(); }
}

/** Hoja de fotogramas del montaje, para revisarlo de un vistazo. */
export async function contactSheet(p, times, blobOf, w = 270, clean = false) {
  const k = w / p.width, h = Math.round(p.height * k), cols = Math.min(6, times.length), sheet = clean ? new OffscreenCanvas(w, h) : new OffscreenCanvas(cols * (w + 6), Math.ceil(times.length / cols) * (h + 24)), sx = sheet.getContext('2d');
  sx.fillStyle = '#111'; sx.fillRect(0, 0, sheet.width, sheet.height); const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d');
  const src = await sources(p, Math.max(k, 0.5), blobOf);
  try {
    for (const [i, t] of times.entries()) {
      await src.prepare(Infinity); await src.prepare(t); // lector nuevo que empieza justo en t
      ctx.setTransform(k, 0, 0, k, 0, 0); drawFrame(ctx, p, t, src.get); const x = (i % cols) * (w + 6), y = Math.floor(i / cols) * (h + 24);
      sx.drawImage(cv, x, y); if (clean) break; sx.fillStyle = '#fff'; sx.font = '14px Inter'; sx.fillText(`${t.toFixed(2)} s`, x + 4, y + h + 16);
    }
  } finally { src.close(); }
  return sheet.convertToBlob({ type: 'image/jpeg', quality: clean ? 0.94 : 0.8 });
}
