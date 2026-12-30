#!/usr/bin/env node
// Línea de comandos: es la forma en la que Claude monta vídeos por ti.
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as L from './lib.js';
import * as A from './actions.js';
import { importMedia, transcripts } from './media.js';
import { transcribe } from './transcribe.js';
import { contactSheet, exportVideo } from './export.js';
import { anchor, insertClip, newClip, timelineWords, totalDur, toSrt } from '../shared/model.js';

const [cmd, ...rest] = process.argv.slice(2);
const opt = {}, pos = [];
for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) { const k = rest[i].slice(2); opt[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; } else pos.push(rest[i]); }
const say = (o) => console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 1));
const bar = (a, b) => { const [m, x] = typeof a === 'number' ? [b, a] : [a, b]; if (process.stderr.isTTY) process.stderr.write(`\r${m} ${Math.round((x || 0) * 100)}%   `); };
async function add(p, files) {
  for (const f of files) {
    let name = L.safeName(f); const e = path.parse(name);
    for (let i = 2; await fsp.stat(L.mediaPath(p.id, name)).catch(() => null); i++) name = `${e.name}-${i}${e.ext}`;
    await fsp.copyFile(f, L.mediaPath(p.id, name));
    const m = await importMedia(p.id, name, path.basename(f));
    p.media[m.id] = m;
    if (m.type !== 'audio') insertClip(p, newClip(m));
    else p.audio.push({ id: m.id + 'a', media: m.id, start: 0, in: 0, dur: m.dur, speed: 1, vol: 0.2, fadeIn: 0, fadeOut: 1 });
    say(`+ ${name}  (${m.type}, ${m.dur.toFixed(1)} s)  id=${m.id}`);
  }
}
const C = {
  async proyectos() { say(await L.listProjects()); },
  async estilos() { say((await A.listStyles()).map((s) => ({ id: s.id, name: s.name, notes: s.notes, refs: s.refs.length }))); },
  async nuevo() { const p = await L.createProject(pos[0], opt.formato || '9:16'); await add(p, pos.slice(1)); await L.saveProject(p); say(`Proyecto: ${p.id}\n${L.projFile(p.id)}`); },
  async importar() { const p = await L.loadProject(pos[0]); await add(p, pos.slice(1)); await L.saveProject(p); },
  async transcribir() {
    const p = await L.loadProject(pos[0]);
    for (const m of Object.values(p.media)) if (m.type === 'video' && m.hasAudio) await transcribe(p.id, m, { onProgress: bar });
    say(timelineWords(p, await transcripts(p)).map((w) => `${w.s.toFixed(2)}\t${w.e.toFixed(2)}\t${w.clip}\t${w.t}`).join('\n'));
  },
  async montar() { const p = await L.loadProject(pos[0]); await A.montar(p, await A.loadStyle(opt.estilo), { title: opt.titulo || '', title2: opt.titulo2 || '', cta: opt.cta, only: opt.solo ? opt.solo.split(',') : null, onProgress: bar }); await L.saveProject(p); say(`Montado: ${p.main.length} cortes, ${p.subs.length} subtítulos, ${totalDur(p).toFixed(1)} s`); },
  async texto() { const p = await L.loadProject(pos[0]); const { TEXT_DEFAULT, uid } = await import('../shared/model.js'); p.texts.push(anchor(p, { ...TEXT_DEFAULT, id: uid(), text: pos[1], start: +(opt.en || 0), dur: +(opt.dura || 3), ...(opt.estilo ? JSON.parse(opt.estilo) : {}) })); await L.saveProject(p); say('Texto añadido'); },
  async ver() { const p = await L.loadProject(pos[0]); const d = totalDur(p); const n = +(opt.n || 12); const ts = opt.t ? String(opt.t).split(',').map(Number) : Array.from({ length: n }, (_, i) => ((i + 0.5) * d) / n); const o = opt.salida || path.join(L.projDir(p.id), 'revision.png'); await contactSheet(p, ts, o); say(o); },
  async exportar() { const p = await L.loadProject(pos[0]); const o = opt.salida || path.join(L.projDir(p.id), 'exportados', `${L.slug(p.name)}-${Date.now()}.mp4`); const t = Date.now(); await exportVideo(p, o, { size: +(opt.calidad || 1080), onProgress: bar }); say(`${o}  (${((Date.now() - t) / 1000).toFixed(0)} s)`); },
  async srt() { say(toSrt(await L.loadProject(pos[0]))); },
  async estilo() { const s = await A.createStyle(pos[0]); say(path.join(A.styleDir(s.id), 'estilo.json')); },
  async referencia() {
    const s = await A.loadStyle(pos[0]); const d = path.join(A.styleDir(s.id), 'referencias'); await fsp.mkdir(d, { recursive: true });
    for (const f of pos.slice(1)) { const n = L.safeName(f); await fsp.copyFile(f, path.join(d, n)); const r = await A.analyzeReference(s, n, path.basename(f)); say(r); say(`Hoja de fotogramas: ${path.join(d, r.sheet)}`); }
  },
};
if (!C[cmd]) {
  say(`Uso: node server/cli.js <orden>
  proyectos | estilos
  estilo "Nombre del cliente"                      crea un estilo
  referencia <estilo> video1.mp4 [...]             mide vídeos terminados del cliente
  nuevo "Título" clip1.mp4 clip2.mov [--formato 9:16]
  importar <proyecto> clip.mp4 [...]
  transcribir <proyecto>                           palabras con tiempos (inicio, fin, clip, palabra)
  montar <proyecto> --estilo <estilo> [--titulo "Gancho"] [--titulo2 "segunda línea"] [--cta "Llamada final"] [--solo cuts,look,subs,extras,format]
  texto <proyecto> "Texto" --en 2 --dura 3 [--estilo '{"y":0.2}']
  ver <proyecto> [--n 12 | --t 1.5,3] [--salida x.png]   hoja de fotogramas para revisar
  exportar <proyecto> [--calidad 1080] [--salida x.mp4]
  srt <proyecto>`);
  process.exit(cmd ? 1 : 0);
}
C[cmd]().then(() => process.exit(0), (e) => { console.error(`\nError: ${e.message}`); process.exit(1); });
