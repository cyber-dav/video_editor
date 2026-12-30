// Acciones de alto nivel, compartidas por el editor y la línea de comandos.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ff, HttpError, mediaPath, readJson, safeId, safeName, slug, STYLES, writeJson } from './lib.js';
import { importMedia, probe, silences, transcripts, HDR } from './media.js';
import { transcribe } from './transcribe.js';
import { autoEdit, fullStyle } from '../shared/auto.js';

export const styleDir = (id) => path.join(STYLES, safeId(id));
export async function listStyles() {
  const out = [];
  for (const d of (await fsp.readdir(STYLES)).sort()) { const s = await readJson(path.join(STYLES, d, 'estilo.json'), null); if (s) out.push(fullStyle(s)); }
  return out;
}
export async function loadStyle(id) {
  const s = await readJson(path.join(styleDir(id), 'estilo.json'), null);
  if (!s) throw new HttpError(404, 'Ese estilo no existe');
  return fullStyle(s);
}
export async function saveStyle(s) { await writeJson(path.join(styleDir(s.id), 'estilo.json'), s); return s; }
export async function createStyle(name, base = {}) {
  const used = new Set(await fsp.readdir(STYLES));
  let id = slug(name);
  for (let i = 2; used.has(id); i++) id = `${slug(name)}-${i}`;
  return saveStyle(fullStyle({ ...base, id, name, refs: [] }));
}

async function styleAsset(p, style, kind) {
  const f = style[kind]?.file;
  if (!f) return null;
  const key = `estilo:${style.id}:${f}`;
  const have = Object.values(p.media).find((m) => m.from === key);
  if (have) return have;
  const file = `${style.id}-${safeName(f)}`;
  await fsp.copyFile(path.join(styleDir(style.id), safeName(f)), mediaPath(p.id, file));
  const m = { ...(await importMedia(p.id, file, f)), from: key };
  p.media[m.id] = m;
  return m;
}

/** Prepara lo necesario (voz, silencios, logo, música) y monta el proyecto con el estilo. */
export async function montar(p, style, { title = '', title2 = '', cta, only = null, onProgress = () => {} } = {}) {
  if (!p.main.length) throw new HttpError(400, 'Añade primero algún clip a la línea de tiempo');
  const used = [...new Set(p.main.map((c) => c.media))].map((id) => p.media[id]).filter((m) => m?.type === 'video' && m.hasAudio);
  const sil = {};
  for (const [i, m] of used.entries()) {
    await transcribe(p.id, m, { onProgress: (msg, x) => onProgress(`${msg} (${i + 1} de ${used.length})`, x) });
    sil[m.id] = await silences(p.id, m, { min: style.cuts.maxPause });
  }
  onProgress('Montando con el estilo', 1);
  const assets = { logo: await styleAsset(p, style, 'logo'), music: await styleAsset(p, style, 'music') };
  return autoEdit(p, style, { transcripts: await transcripts(p), silences: sil, title, title2, cta, assets, only });
}

// ---------- vídeos de referencia ----------
function palette(px) {
  const b = new Map();
  for (let i = 0; i < px.length; i += 4) {
    const k = ((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5);
    const e = b.get(k) || [0, 0, 0, 0];
    e[0]++; e[1] += px[i]; e[2] += px[i + 1]; e[3] += px[i + 2]; b.set(k, e);
  }
  return [...b.values()].sort((x, y) => y[0] - x[0]).slice(0, 6).map(([n, r, g, bl]) => `#${[r, g, bl].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`);
}

/** Mide un vídeo terminado: formato, ritmo de cortes, sonido y colores. Deja una hoja de fotogramas. */
export async function analyzeReference(style, file, name) {
  const dir = path.join(styleDir(style.id), 'referencias');
  const src = path.join(dir, safeName(file));
  const i = await probe(src);
  if (!i.hasVideo) throw new HttpError(400, 'La referencia tiene que ser un vídeo');
  const pre = i.hdr ? `${HDR},` : '';
  const { err } = await ff(['-i', src, '-an', '-vf', `${pre}scale=320:-2,select='gt(scene,0.28)',showinfo`, '-f', 'null', '-']);
  const cuts = [...err.matchAll(/pts_time:([\d.]+)/g)].map((m) => +(+m[1]).toFixed(2)).filter((t, k, a) => !k || t - a[k - 1] > 0.2);
  let lufs = null;
  if (i.hasAudio) {
    const r = await ff(['-i', src, '-vn', '-af', 'ebur128', '-f', 'null', '-']);
    const m = [...r.err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1);
    lufs = m ? +m[1] : null;
  }
  const n = 24, sheet = `${path.parse(safeName(file)).name}.hoja.jpg`;
  await ff(['-v', 'error', '-i', src, '-vf', `${pre}fps=${n / Math.max(1, i.dur)},scale=270:-2,tile=6x4:padding=6`, '-frames:v', '1', '-update', '1', path.join(dir, sheet)]);
  const im = await loadImage(path.join(dir, sheet));
  const cv = createCanvas(160, 160); cv.getContext('2d').drawImage(im, 0, 0, 160, 160);
  const r = i.w / i.h;
  const format = r > 1.3 ? '16:9' : r > 0.92 ? '1:1' : r > 0.68 ? '4:5' : '9:16';
  const ref = { file: safeName(file), name: name || file, dur: +i.dur.toFixed(1), format, cuts, shot: +(i.dur / (cuts.length + 1)).toFixed(2), lufs, colors: palette(cv.getContext('2d').getImageData(0, 0, 160, 160).data), sheet };
  style.refs = [...style.refs.filter((x) => x.file !== ref.file), ref];
  // lo medible pasa directamente al estilo; textos y tipografías se deciden mirando la hoja
  const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const shot = med(style.refs.map((x) => x.shot));
  style.format = med(style.refs.map((x) => x.format));
  style.cuts.brollMax = +Math.min(6, Math.max(0.6, shot)).toFixed(1);
  style.zoom.every = +Math.min(8, Math.max(1.2, shot)).toFixed(1);
  await saveStyle(style);
  return ref;
}
