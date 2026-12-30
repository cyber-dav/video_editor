// Importar clips: medidas, copia ligera para previsualizar, tira de miniaturas y onda de sonido.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ff, run, FFPROBE, mediaPath, projDir, readJson, writeJson } from './lib.js';
import { uid } from '../shared/model.js';

const IMG = /\.(png|jpe?g|webp|gif|bmp)$/i;

export async function probe(file) {
  const { out } = await run(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = j.streams.find((s) => s.codec_type === 'audio');
  let w = v?.width || 0, h = v?.height || 0;
  const rot = Math.abs(Number(v?.side_data_list?.find((s) => 'rotation' in s)?.rotation ?? v?.tags?.rotate ?? 0));
  if (rot % 180 === 90) [w, h] = [h, w];
  const [n, d] = (v?.avg_frame_rate || '0/1').split('/').map(Number);
  return {
    dur: Number(v?.duration || j.format.duration || a?.duration || 0), w, h, fps: d ? n / d : 0,
    hasVideo: !!v, hasAudio: !!a, codec: v?.codec_name,
    hdr: ['arib-std-b67', 'smpte2084'].includes(v?.color_transfer), space: v?.color_space || '',
  };
}

/** Los vídeos HDR del iPhone salen lavados si no se convierten a color normal. */
export const HDR = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

export async function importMedia(pid, file, original) {
  const src = mediaPath(pid, file);
  const base = { id: uid(), name: original || file, file };
  if (IMG.test(file)) {
    const i = await probe(src);
    return { ...base, type: 'image', w: i.w, h: i.h, dur: 0, hasAudio: false, thumb: file };
  }
  const i = await probe(src);
  if (!i.hasVideo && !i.hasAudio) throw new Error('No reconozco este archivo como vídeo, imagen o audio');
  const m = { ...base, type: i.hasVideo ? 'video' : 'audio', dur: i.dur, w: i.w, h: i.h, fps: i.fps, hasAudio: i.hasAudio, hdr: i.hdr, space: i.space };
  const jobs = [];
  if (i.hasVideo) {
    m.proxy = `${m.id}.previa.mp4`;
    m.strip = `${m.id}.tira.jpg`;
    m.thumb = `${m.id}.mini.jpg`;
    m.stripN = Math.min(60, Math.max(1, Math.ceil(i.dur)));
    const s = Math.min(1, 720 / Math.min(i.w, i.h));
    const pw = 2 * Math.round((i.w * s) / 2), ph = 2 * Math.round((i.h * s) / 2);
    const vf = `${i.hdr ? `${HDR},` : ''}scale=${pw}:${ph},setsar=1`;
    jobs.push((async () => {
      await ff(['-v', 'error', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24',
        '-g', '10', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart', mediaPath(pid, m.proxy)]);
      const px = mediaPath(pid, m.proxy);
      const tw = Math.round((48 * i.w) / i.h);
      m.stripW = tw;
      await ff(['-v', 'error', '-i', px, '-vf', `fps=${m.stripN / i.dur},scale=${tw}:48,tile=${m.stripN}x1`, '-frames:v', '1', '-update', '1', mediaPath(pid, m.strip)]);
      await ff(['-v', 'error', '-ss', String(Math.min(i.dur / 3, 2)), '-i', px, '-vf', 'scale=-2:240', '-frames:v', '1', '-update', '1', mediaPath(pid, m.thumb)]);
    })());
  }
  if (i.hasAudio) {
    jobs.push((async () => { // onda: 20 valores por segundo
      const { out } = await ff(['-v', 'error', '-i', src, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
      const pk = [];
      for (let o = 0; o + 400 <= out.length; o += 400) {
        let mx = 0;
        for (let k = 0; k < 400; k += 4) mx = Math.max(mx, Math.abs(out.readInt16LE(o + k)));
        pk.push(Math.round((mx / 32768) * 100));
      }
      m.peaks = `${m.id}.onda.json`;
      await writeJson(mediaPath(pid, m.peaks), pk);
    })());
  }
  await Promise.all(jobs);
  return m;
}

/** Silencios de un archivo: [[inicio, fin], ...] */
export async function silences(pid, m, { db = -35, min = 0.4 } = {}) {
  if (!m.hasAudio) return [];
  const { err } = await ff(['-i', mediaPath(pid, m.file), '-map', '0:a:0', '-af', `silencedetect=n=${db}dB:d=${min}`, '-f', 'null', '-']);
  const s = [...err.matchAll(/silence_start: ([-\d.]+)/g)].map((x) => Math.max(0, +x[1]));
  const e = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((x) => +x[1]);
  return s.map((a, i) => [a, e[i] ?? m.dur]);
}

export const wordsFile = (pid, mid) => path.join(projDir(pid), 'textos', `${mid}.json`);
export async function transcripts(p) {
  const out = {};
  for (const id of Object.keys(p.media)) { const w = await readJson(wordsFile(p.id, id), null); if (w) out[id] = w; }
  return out;
}
export async function removeMediaFiles(pid, m) {
  for (const f of [m.file, m.proxy, m.strip, m.thumb, m.peaks]) if (f) await fsp.rm(mediaPath(pid, f), { force: true });
}
