// Exportar a MP4 con el mismo dibujo que la vista previa.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createCanvas, GlobalFonts, ImageData, loadImage } from '@napi-rs/canvas';
import { FFMPEG, ff, ROOT, STYLES, mediaPath, uidTmp } from './lib.js';
import { HDR } from './media.js';
import { FONTS } from '../shared/fonts.js';
import { drawFrame } from '../shared/render.js';
import { len, totalDur, clamp } from '../shared/model.js';

let fontsOk = false;
export function loadFonts() {
  if (!fontsOk) for (const [name, [file, ws, it = []]] of Object.entries(FONTS)) for (const w of [...ws, ...it.map((x) => `${x}i`)]) GlobalFonts.registerFromPath(path.join(ROOT, 'web/fonts', `${file}-${w}.woff2`), name);
  fontsOk = true;
  for (const s of fs.readdirSync(STYLES)) { // tipografías propias de cada cliente
    const d = path.join(STYLES, s, 'fuentes');
    if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) { const n = path.parse(f).name; if (!GlobalFonts.has(n)) GlobalFonts.registerFromPath(path.join(d, f), n); }
  }
}

/** Lee un clip fotograma a fotograma, ya al tamaño y velocidad que hacen falta. */
class Decoder {
  constructor(p, c, main, k, extra, local) { // local: segundos de clip ya transcurridos al empezar
    const m = p.media[c.media];
    const W = p.width * k, H = p.height * k;
    const fit = main && c.fit === 'cover' ? Math.max(W / m.w, H / m.h) : Math.min(W / m.w, H / m.h);
    const s = Math.min(1, fit * Math.max(1, c.scale) * (1 + Math.max(0, c.zoom || 0) / 100));
    this.w = Math.max(2, 2 * Math.round((m.w * s) / 2));
    this.h = Math.max(2, 2 * Math.round((m.h * s) / 2));
    const mat = m.space && m.space !== 'unknown' ? '' : `:in_color_matrix=${Math.min(m.w, m.h) >= 720 ? 'bt709' : 'bt601'}`;
    const vf = [m.hdr ? HDR : null, `scale=${this.w}:${this.h}${m.hdr ? ':in_color_matrix=bt709' : mat}`, 'setsar=1', `setpts=(PTS-STARTPTS)/${c.speed}`, `fps=${p.fps}`, 'format=rgba'].filter(Boolean).join(',');
    this.p = spawn(FFMPEG, ['-v', 'error', '-nostdin', '-ss', String(Math.max(0, Math.min(c.in + local * c.speed, m.dur - 0.12))), '-t', String(Math.max(0.1, c.dur + (extra - local) * c.speed + 0.1)), '-i', mediaPath(p.id, m.file), '-map', '0:v:0', '-an', '-vf', vf, '-f', 'rawvideo', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    this.p.on('error', () => {});
    this.size = this.w * this.h * 4;
    this.it = this.frames();
    this.n = -1;
    this.cv = createCanvas(this.w, this.h);
    this.cx = this.cv.getContext('2d');
  }
  async* frames() {
    let buf = Buffer.allocUnsafe(this.size), o = 0;
    for await (const d of this.p.stdout) {
      let i = 0;
      while (i < d.length) {
        const n = Math.min(d.length - i, this.size - o);
        d.copy(buf, o, i, i + n); o += n; i += n;
        if (o === this.size) { yield buf; o = 0; }
      }
    }
  }
  async to(n) { // si el clip se acaba se queda el último fotograma
    let last = null;
    while (this.n < n && !this.done) {
      const r = await this.it.next();
      if (r.done) { this.done = true; break; }
      last = r.value; this.n++;
    }
    if (last) { this.cx.putImageData(new ImageData(new Uint8ClampedArray(last.buffer, last.byteOffset, this.size), this.w, this.h), 0, 0); this.any = true; }
    return this.any ? { img: this.cv, w: this.w, h: this.h } : null;
  }
  close() { this.p.kill('SIGKILL'); }
}

const atempo = (s) => { // atempo solo admite de 0.5 a 2 con buena calidad
  const f = [];
  while (s > 2) { f.push('atempo=2'); s /= 2; }
  while (s < 0.5) { f.push('atempo=0.5'); s *= 2; }
  if (Math.abs(s - 1) > 1e-3) f.push(`atempo=${s}`);
  return f;
};

async function mixAudio(p, dur, out, normalize, signal) {
  const items = [...p.main, ...p.overlays.filter((o) => !o.hidden), ...p.audio].filter((c) => p.media[c.media]?.hasAudio && c.vol > 0 && c.start < dur);
  const files = [...new Set(items.map((c) => c.media))];
  const args = files.flatMap((id) => ['-i', mediaPath(p.id, p.media[id].file)]);
  const f = [`anullsrc=r=48000:cl=stereo,atrim=0:${dur}[base]`];
  // cada archivo se abre una vez y se reparte entre sus trozos
  files.forEach((id, i) => { const n = items.filter((c) => c.media === id).length; f.push(`[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo,asplit=${n}${Array.from({ length: n }, (_, k) => `[s${i}_${k}]`).join('')}`); });
  // dos trozos seguidos del mismo archivo suenan de corrido: ahí no se funde
  const joins = (a, b) => a && b && a.media === b.media && a.speed === b.speed && a.vol === b.vol && Math.abs(a.in + a.dur - b.in) < 1e-3;
  const cnt = {};
  items.forEach((c, i) => {
    const fi = files.indexOf(c.media), k = (cnt[fi] = (cnt[fi] ?? -1) + 1), L = Math.min(len(c), dur - c.start);
    const mi = p.main.indexOf(c), fin = Math.max(mi > 0 && joins(p.main[mi - 1], c) ? 0 : 0.008, c.fadeIn || 0), fout = Math.max(mi >= 0 && joins(c, p.main[mi + 1]) ? 0 : 0.008, c.fadeOut || 0); // microfundidos: evitan chasquidos en los cortes
    f.push(`[s${fi}_${k}]${[`atrim=${c.in}:${c.in + c.dur}`, 'asetpts=PTS-STARTPTS', ...atempo(c.speed), `volume=${c.vol}`,
      ...(fin ? [`afade=t=in:d=${fin}`] : []), ...(fout ? [`afade=t=out:st=${Math.max(0, L - fout)}:d=${fout}`] : []), `adelay=${Math.round(c.start * 1000)}:all=1`].join(',')}[a${i}]`);
  });
  f.push(`[base]${items.map((_, i) => `[a${i}]`).join('')}amix=inputs=${items.length + 1}:normalize=0:duration=first,alimiter=limit=0.97:level=0[mix]`);
  const gf = path.join(os.tmpdir(), `filtro-${uidTmp()}.txt`);
  await fsp.writeFile(gf, f.join(';\n'));
  try { await ff(['-v', 'error', ...args, '-filter_complex_script', gf, '-map', '[mix]', '-t', String(dur), '-c:a', 'pcm_s16le', out], { signal }); } finally { await fsp.rm(gf, { force: true }); }
  if (normalize && items.length) { // volumen estándar de redes: -14 LUFS
    const { err } = await ff(['-i', out, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { signal });
    const j = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1));
    if (Number.isFinite(+j.input_i) && +j.input_i > -60) return `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`;
  }
  return 'anull';
}

function makeSources(p, k) {
  const dec = new Map(), img = new Map(), frame = new Map();
  const all = [...p.main.map((c, i) => [c, true, p.main[i + 1]?.trans?.type !== 'none' ? p.main[i + 1]?.trans?.dur || 0 : 0]), ...p.overlays.filter((o) => !o.hidden).map((c) => [c, false, 0])];
  return {
    async prepare(t) {
      frame.clear();
      for (const [c, main, extra] of all) {
        const m = p.media[c.media];
        if (!m) continue;
        if (t < c.start - 1e-6 || t >= c.start + len(c) + extra) { if (dec.has(c.id) && t > c.start) { dec.get(c.id).close(); dec.delete(c.id); } continue; }
        if (m.type === 'image') {
          if (!img.has(m.id)) { const i = await loadImage(mediaPath(p.id, m.file)); img.set(m.id, { img: i, w: i.width, h: i.height }); }
          frame.set(c.id, img.get(m.id));
        } else {
          let d = dec.get(c.id);
          if (!d) { d = new Decoder(p, c, main, k, extra, Math.max(0, t - c.start)); d.t0 = t; dec.set(c.id, d); }
          frame.set(c.id, await d.to(Math.round((t - d.t0) * p.fps)));
        }
      }
    },
    get: (c) => frame.get(c.id) || null,
    close() { for (const d of dec.values()) d.close(); },
  };
}

/** size: lado corto en píxeles (1080, 720…). */
export async function exportVideo(p, out, { size = 1080, normalize = true, onProgress = () => {}, signal } = {}) {
  loadFonts();
  const dur = totalDur(p);
  if (dur < 0.1) throw new Error('El proyecto está vacío: añade algún clip');
  const k = size / Math.min(p.width, p.height);
  const W = 2 * Math.round((p.width * k) / 2), H = 2 * Math.round((p.height * k) / 2);
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const wav = path.join(os.tmpdir(), `mezcla-${uidTmp()}.wav`);
  const src = makeSources(p, k);
  const part = out.replace(/\.mp4$/i, '') + '.parcial.mp4';
  let enc;
  try {
    onProgress(0, 'Mezclando el sonido');
    const af = await mixAudio(p, dur, wav, normalize, signal);
    enc = spawn(FFMPEG, ['-v', 'error', '-nostdin', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(p.fps), '-i', '-', '-i', wav,
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-af', af, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', part], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '', dead = false;
    enc.stderr.on('data', (d) => { err = (err + d).slice(-3000); });
    enc.stdin.on('error', () => { dead = true; });
    const closed = new Promise((r) => enc.on('close', (c) => { dead = true; r(c); }));
    const cv = createCanvas(W, H), ctx = cv.getContext('2d');
    const total = Math.max(1, Math.round(dur * p.fps));
    for (let n = 0; n < total; n++) {
      if (signal?.aborted) throw new Error('Exportación cancelada');
      if (dead) break;
      const t = n / p.fps;
      await src.prepare(t);
      ctx.setTransform(W / p.width, 0, 0, H / p.height, 0, 0);
      drawFrame(ctx, p, t, src.get);
      const b = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
      if (!enc.stdin.write(b)) await Promise.race([once(enc.stdin, 'drain'), closed]);
      if (n % 5 === 0) onProgress(n / total, 'Creando el vídeo');
    }
    enc.stdin.end();
    if (await closed) throw new Error(`No se ha podido crear el vídeo. ${err.slice(-300)}`);
    await fsp.rename(part, out);
    onProgress(1, 'Listo');
    return { out, dur, W, H };
  } finally {
    src.close();
    enc?.kill('SIGKILL');
    await fsp.rm(wav, { force: true });
    await fsp.rm(part, { force: true }).catch(() => {});
  }
}

/** Fotogramas sueltos en una hoja, para revisar el montaje de un vistazo. Sin `out` devuelve un JPG; `clean`: solo la imagen. */
export async function contactSheet(p, times, out, w = 270, clean = false) {
  loadFonts();
  const k = w / p.width, h = Math.round(p.height * k), cols = Math.min(6, times.length);
  const sheet = clean ? createCanvas(w, h) : createCanvas(cols * (w + 6), Math.ceil(times.length / cols) * (h + 24));
  const sx = sheet.getContext('2d');
  sx.fillStyle = '#111'; sx.fillRect(0, 0, sheet.width, sheet.height);
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  for (const [i, t] of times.entries()) {
    // un lector nuevo por fotograma que empieza justo en t
    const src = makeSources(p, Math.max(k, 0.5));
    await src.prepare(clamp(t, 0, totalDur(p)));
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawFrame(ctx, p, t, src.get);
    src.close();
    const x = (i % cols) * (w + 6), y = Math.floor(i / cols) * (h + 24);
    sx.drawImage(cv, x, y);
    if (clean) break;
    sx.fillStyle = '#fff'; sx.font = '14px "Inter"'; sx.fillText(`${t.toFixed(2)} s`, x + 4, y + h + 16);
  }
  if (!out) return sheet.encode('jpeg', 92);
  await fsp.writeFile(out, await sheet.encode('png'));
}
