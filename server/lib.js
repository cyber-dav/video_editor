// Rutas, ficheros y FFmpeg.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import ffprobe from '@ffprobe-installer/ffprobe';
import { newProject, uid } from '../shared/model.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.EDITOR_DATOS || path.join(ROOT, 'datos');
export const MODELS = process.env.EDITOR_MODELOS || path.join(ROOT, '.modelos');
export const PROJECTS = path.join(DATA, 'proyectos');
export const STYLES = path.join(DATA, 'estilos');
export const FFMPEG = ffmpegPath;
export const FFPROBE = ffprobe.path;
for (const d of [PROJECTS, STYLES]) fs.mkdirSync(d, { recursive: true });

export const safeId = (id) => {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id || '')) throw new HttpError(400, 'Identificador no válido');
  return id;
};
export class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
export const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || uid();
export const safeName = (s) => path.basename(String(s).replace(/\\/g, '/')).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120) || 'archivo';

export async function readJson(f, def) {
  try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT' && def !== undefined) return def; throw e; }
}
/** Escritura atómica: un corte de luz no deja el proyecto a medias. */
export async function writeJson(f, v) {
  await fsp.mkdir(path.dirname(f), { recursive: true });
  const tmp = `${f}.${uid()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(v, null, 1));
  for (let i = 0; ; i++) { // en Windows el antivirus puede bloquear el fichero un instante
    try { return await fsp.rename(tmp, f); } catch (e) { if (i > 8) throw e; await new Promise((r) => setTimeout(r, 60)); }
  }
}

export function run(bin, args, { onErr, signal } = {}) {
  return new Promise((ok, ko) => {
    const p = spawn(bin, args, { signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = []; let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err = (err + d).slice(-200000); onErr?.(String(d)); });
    p.on('error', ko);
    p.on('close', (c) => (c === 0 ? ok({ out: Buffer.concat(out), err }) : ko(new Error(err.trim().split('\n').slice(-4).join('\n') || `código ${c}`))));
  });
}
export const ff = (args, o) => run(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], o);

// ---------- proyectos ----------
export const projDir = (id) => path.join(PROJECTS, safeId(id));
export const projFile = (id) => path.join(projDir(id), 'proyecto.json');
export async function loadProject(id) {
  try { return await readJson(projFile(id)); } catch (e) { if (e.code === 'ENOENT') throw new HttpError(404, 'Ese proyecto no existe'); throw e; }
}
/** baseRev: si se indica y el disco va por delante, no se pisa el trabajo ajeno. */
export async function saveProject(p, baseRev) {
  const cur = await readJson(projFile(p.id), null);
  if (cur && baseRev !== undefined && cur.rev !== baseRev) throw new HttpError(409, 'El proyecto ha cambiado en otro sitio');
  p.rev = (cur?.rev || 0) + 1;
  p.updated = Date.now();
  await writeJson(projFile(p.id), p);
  return p;
}
export async function createProject(name, format) {
  const p = newProject(name, format);
  p.id = `${slug(name).slice(0, 30)}-${p.id.slice(0, 5)}`;
  await fsp.mkdir(path.join(projDir(p.id), 'medios'), { recursive: true });
  return saveProject(p);
}
export async function listProjects() {
  const out = [];
  for (const d of await fsp.readdir(PROJECTS)) {
    const p = await readJson(path.join(PROJECTS, d, 'proyecto.json'), null).catch(() => null);
    if (p) out.push({ id: p.id, name: p.name, client: p.client, format: p.format, updated: p.updated, dur: p.main.reduce((a, c) => a + c.dur / c.speed, 0), thumb: Object.values(p.media).find((m) => m.thumb)?.thumb });
  }
  return out.sort((a, b) => b.updated - a.updated);
}
export const mediaPath = (pid, file) => path.join(projDir(pid), 'medios', safeName(file));
export const uidTmp = () => `${process.pid}-${uid()}`;
