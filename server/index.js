// Servidor local del editor. Solo escucha en este ordenador.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import * as L from './lib.js';
import * as A from './actions.js';
import { importMedia, removeMediaFiles, silences, transcripts } from './media.js';
import { transcribe } from './transcribe.js';
import { contactSheet, exportVideo } from './export.js';
import { toSrt } from '../shared/model.js';

const PORT = Number(process.env.PORT || 4321);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };

// ---- avisos en directo a la página ----
const clients = new Set();
const emit = (type, data) => { for (const r of clients) r.write(`data: ${JSON.stringify({ type, ...data })}\n\n`); };
const jobs = new Map();
function job(kind, fn) {
  const id = L.uidTmp(), ac = new AbortController();
  const j = { id, kind, progress: 0, msg: 'Empezando', state: 'run', ac };
  jobs.set(id, j);
  let last = 0;
  const push = () => emit('job', { job: { id, kind, progress: j.progress, msg: j.msg, state: j.state, result: j.result, error: j.error } });
  const step = (msg, x = 0) => { j.msg = msg; j.progress = x; const n = Date.now(); if (n - last > 150) { last = n; push(); } };
  setTimeout(() => fn(step, ac.signal).then((r) => { j.state = 'ok'; j.progress = 1; j.result = r; }, (e) => { if (!ac.signal.aborted) console.error(e); j.state = ac.signal.aborted ? 'cancel' : 'error'; j.error = e.message; }).finally(() => { push(); setTimeout(() => jobs.delete(id), 60000); }), 30);
  return { job: id };
}

const json = (res, v, code = 200) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
async function body(req) {
  const b = []; let n = 0;
  for await (const d of req) { n += d.length; if (n > 50e6) throw new L.HttpError(413, 'Demasiado grande'); b.push(d); }
  return b.length ? JSON.parse(Buffer.concat(b)) : {};
}
async function sendFile(req, res, file, cache = 'no-cache') {
  const st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) return json(res, { error: 'No encontrado' }, 404);
  const h = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': cache };
  let a = 0, b = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else a = Math.max(0, st.size - +m[2]);
    if (a > b) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    code = 206; h['content-range'] = `bytes ${a}-${b}/${st.size}`;
  }
  h['content-length'] = st.size ? b - a + 1 : 0;
  res.writeHead(code, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  await pipeline(fs.createReadStream(file, { start: a, end: b }), res).catch(() => {});
}
async function upload(req, dir, name) {
  await fsp.mkdir(dir, { recursive: true });
  const { name: n, ext } = path.parse(L.safeName(name));
  let f = `${n}${ext}`;
  for (let i = 2; fs.existsSync(path.join(dir, f)); i++) f = `${n}-${i}${ext}`;
  const full = path.join(dir, f);
  try { await pipeline(req, fs.createWriteStream(full, { flags: 'wx' })); } catch (e) { await fsp.rm(full, { force: true }); throw e; }
  return f;
}
const outDir = (p) => path.join(L.projDir(p.id), 'exportados');

const R = [];
const on = (m, re, fn) => R.push([m, new RegExp(`^${re}$`), fn]);
on('GET', '/api/projects', () => L.listProjects());
on('POST', '/api/projects', async (req) => { const b = await body(req); return L.createProject(b.name || 'Proyecto sin título', b.format || '9:16'); });
on('GET', '/api/projects/([^/]+)', (q, [id]) => L.loadProject(id));
on('PUT', '/api/projects/([^/]+)', async (req, [id]) => { const p = await body(req); if (p.id !== id) throw new L.HttpError(400, 'Proyecto equivocado'); const s = await L.saveProject(p, p.rev); return { rev: s.rev }; });
on('DELETE', '/api/projects/([^/]+)', async (q, [id]) => { // no se borra: va a la papelera
  const t = path.join(L.DATA, 'papelera'); await fsp.mkdir(t, { recursive: true });
  await fsp.rename(L.projDir(id), path.join(t, `${id}-${Date.now()}`)); return {};
});
on('POST', '/api/projects/([^/]+)/media', async (req, [id], u) => {
  await L.loadProject(id);
  const name = u.searchParams.get('name') || 'clip.mp4';
  const file = await upload(req, path.join(L.projDir(id), 'medios'), name);
  try { return await importMedia(id, file, name); } catch (e) { await removeMediaFiles(id, { file }); throw new L.HttpError(400, `${name}: ${e.message}`); }
});
on('GET', '/api/projects/([^/]+)/words', async (q, [id]) => transcripts(await L.loadProject(id)));
on('POST', '/api/projects/([^/]+)/transcribe', async (req, [id]) => {
  const { media, force } = await body(req); const p = await L.loadProject(id);
  return job('transcribe', async (step) => { for (const [i, m] of media.entries()) if (p.media[m]) await transcribe(id, p.media[m], { force, onProgress: (t, x) => step(`${t} (${i + 1} de ${media.length})`, x) }); return transcripts(p); });
});
on('POST', '/api/projects/([^/]+)/silences', async (req, [id]) => {
  const { media, min } = await body(req); const p = await L.loadProject(id); const o = {};
  for (const m of media) if (p.media[m]) o[m] = await silences(id, p.media[m], { min });
  return o;
});
on('POST', '/api/projects/([^/]+)/montar', async (req, [id]) => {
  const b = await body(req);
  return job('montar', async (step) => {
    const p = await L.loadProject(id);
    const rev = p.rev;
    await A.montar(p, await A.loadStyle(b.style), { title: b.title, title2: b.title2, cta: b.cta, only: b.only, onProgress: step });
    return L.saveProject(p, rev);
  });
});
on('POST', '/api/projects/([^/]+)/export', async (req, [id]) => {
  const b = await body(req); const p = await L.loadProject(id);
  return job('export', async (step, signal) => {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const f = `${L.slug(p.name)}-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.mp4`;
    const r = await exportVideo(p, path.join(outDir(p), f), { size: b.size, normalize: b.normalize, signal, onProgress: (x, m) => step(m, x) });
    return { file: f, path: r.out, url: `/salida/${id}/${f}` };
  });
});
on('POST', '/api/projects/([^/]+)/fotogramas', async (req, [id], u, res) => {
  const { p, times, w = 270, clean = false } = await body(req); await L.loadProject(id);
  if (p?.id !== id || !Array.isArray(times) || !times.length || times.length > 48 || !times.every(Number.isFinite)) throw new L.HttpError(400, 'Petición no válida');
  const b = await contactSheet(p, times, null, Math.min(2160, Math.max(80, Number(w) || 270)), clean);
  res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }); res.end(b);
});
on('GET', '/api/projects/([^/]+)/srt', async (q, [id], u, res) => {
  const p = await L.loadProject(id);
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${L.slug(p.name)}.srt"` }); res.end(toSrt(p));
});
on('POST', '/api/projects/([^/]+)/folder', async (q, [id]) => {
  const d = outDir(await L.loadProject(id)); await fsp.mkdir(d, { recursive: true });
  const c = { win32: 'explorer.exe', darwin: 'open' }[process.platform] || 'xdg-open';
  spawn(c, [d], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); return { path: d };
});
on('POST', '/api/jobs/([^/]+)/cancel', (q, [id]) => { jobs.get(id)?.ac.abort(); return {}; });
on('GET', '/api/styles', () => A.listStyles());
on('POST', '/api/styles', async (req) => { const b = await body(req); return A.createStyle(b.name || 'Cliente', b.base); });
on('PUT', '/api/styles/([^/]+)', async (req, [id]) => { const s = await body(req); await A.loadStyle(id); return A.saveStyle({ ...s, id }); });
on('DELETE', '/api/styles/([^/]+)', async (q, [id]) => { const t = path.join(L.DATA, 'papelera'); await fsp.mkdir(t, { recursive: true }); await fsp.rename(A.styleDir(id), path.join(t, `estilo-${id}-${Date.now()}`)); return {}; });
on('POST', '/api/styles/([^/]+)/(logo|music|font|ref)', async (req, [id, kind], u) => {
  const s = await A.loadStyle(id); const name = u.searchParams.get('name') || 'archivo';
  if (kind === 'font') { if (!/\.(ttf|otf|woff2?)$/i.test(name)) throw new L.HttpError(400, 'Sube un archivo .ttf, .otf o .woff2'); await upload(req, path.join(A.styleDir(id), 'fuentes'), name); return s; }
  if (kind === 'ref') { const f = await upload(req, path.join(A.styleDir(id), 'referencias'), name); await A.analyzeReference(s, f, name); return s; }
  s[kind].file = await upload(req, A.styleDir(id), name);
  return A.saveStyle(s);
});
on('GET', '/api/fonts', async () => {
  const o = [];
  for (const s of await fsp.readdir(L.STYLES)) for (const f of await fsp.readdir(path.join(L.STYLES, s, 'fuentes')).catch(() => [])) o.push({ name: path.parse(f).name, url: `/estilo/${s}/fuentes/${encodeURIComponent(f)}` });
  return o;
});

const hosts = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const server = http.createServer(async (req, res) => {
  try {
    // otra web abierta en el navegador no puede tocar tus proyectos
    if (!hosts.has(req.headers.host)) return json(res, { error: 'Acceso no permitido' }, 403);
    if (req.headers.origin && !hosts.has(req.headers.origin.replace(/^http:\/\//, ''))) return json(res, { error: 'Acceso no permitido' }, 403);
    const u = new URL(req.url, `http://${req.headers.host}`);
    const pn = decodeURIComponent(u.pathname);
    if (pn === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write(': hola\n\n');
      clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    for (const [m, re, fn] of R) {
      const x = req.method === m && re.exec(pn);
      if (x) { const r = await fn(req, x.slice(1), u, res); if (!res.headersSent) json(res, r); return; }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, { error: 'No encontrado' }, 404);
    let m;
    if ((m = /^\/medios\/([^/]+)\/([^/]+)$/.exec(pn))) return sendFile(req, res, L.mediaPath(m[1], m[2]), 'max-age=86400');
    if ((m = /^\/salida\/([^/]+)\/([^/]+)$/.exec(pn))) return sendFile(req, res, path.join(L.projDir(m[1]), 'exportados', L.safeName(m[2])));
    if ((m = /^\/estilo\/([^/]+)\/(?:(fuentes|referencias)\/)?([^/]+)$/.exec(pn))) return sendFile(req, res, path.join(A.styleDir(m[1]), m[2] || '', m[2] === 'fuentes' ? path.basename(m[3]) : L.safeName(m[3])));
    const sh = pn.startsWith('/shared/');
    const base = path.join(L.ROOT, sh ? 'shared' : 'web');
    const f = path.normalize(path.join(base, sh ? pn.slice(8) : pn === '/' ? 'index.html' : pn));
    if (!f.startsWith(base + path.sep)) return json(res, { error: 'No encontrado' }, 404);
    return sendFile(req, res, f);
  } catch (e) {
    if (!e.code || typeof e.code !== 'number') console.error(e);
    if (!res.headersSent) json(res, { error: e.message }, typeof e.code === 'number' ? e.code : 500); else res.end();
  }
});

// Si Claude (o la línea de comandos) cambia un proyecto, la página se entera.
const seen = new Map();
setInterval(async () => {
  if (!clients.size) return;
  for (const d of await fsp.readdir(L.PROJECTS).catch(() => [])) {
    const st = await fsp.stat(path.join(L.PROJECTS, d, 'proyecto.json')).catch(() => null);
    if (st && seen.get(d) !== st.mtimeMs) { const first = !seen.has(d); seen.set(d, st.mtimeMs); if (!first) emit('changed', { id: d }); }
  }
}, 1200).unref();

const openPage = () => { if (!process.argv.includes('--abrir')) return; const u = `http://localhost:${PORT}`; const [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', u]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [u]]; spawn(c, a, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); };
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { openPage(); setTimeout(() => process.exit(0), 1500); } console.error(e.code === 'EADDRINUSE' ? `\n  El editor ya está abierto: http://localhost:${PORT}\n` : e); if (e.code !== 'EADDRINUSE') process.exit(1); });
server.requestTimeout = 0; // los vídeos grandes tardan en copiarse
server.listen(PORT, '127.0.0.1', () => { openPage(); console.log(`\n  Editor listo en http://localhost:${PORT}\n  Deja esta ventana abierta mientras editas.\n`); });
