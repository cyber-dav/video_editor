// Hace dentro del navegador lo que en la versión instalada hace el servidor. Mismas funciones que web/motor.js.
import { newProject, toSrt, uid } from './shared/model.js';
import { autoEdit, fullStyle } from './shared/auto.js';
import { assets, desktop, downloads, estilos, getFile, getWords, hasCloud, idb, proyectos, putFile, sample, setWords } from './almacen.js';
import { inputOf, levels, light, LIGHT_MAX, MB, mono16, pictures, probe, silencesOf, wave } from './medios.js';
import { lufs } from './sonido.js';
import { contactSheet, exportVideo } from './exportar.js';
import { tidy } from './voz.js';

const err = (status, m) => Object.assign(new Error(m), { status });
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || uid();
let emit = () => {};

// ---- archivos: primero los de este navegador; si no están, la copia guardada en el artefacto ----
const urls = new Map(), nube = new Map();
const know = (o) => { for (const [f, id] of Object.entries(o || {})) nube.set(f, id); };
async function warm(names) { await Promise.all(names.filter((n) => n && !urls.has(n)).map(async (n) => { const b = await getFile(n); if (b) urls.set(n, URL.createObjectURL(b)); })); }
const urlOf = (f) => urls.get(f) || (nube.has(f) ? `/_blob/${nube.get(f)}` : '');
async function keep(name, blob) { const ok = await putFile(name, blob); URL.revokeObjectURL(urls.get(name)); urls.set(name, URL.createObjectURL(blob)); return ok; }
async function blobOf(name) { const b = await getFile(name); if (b) return b; if (!nube.has(name)) return null; const r = await fetch(`/_blob/${nube.get(name)}`); return r.ok ? r.blob() : null; }
const best = async (m) => (await getFile(m.file)) || (m.proxy && (await blobOf(m.proxy))) || blobOf(m.file);
async function put(blob, type) { const a = await assets; if (!a) return null; return (await a.upload(blob, type ? { type } : undefined)).id; }

export const mediaUrl = (pid, file) => urlOf(file) || urlOf(real.get(file)) || '';
export const styleUrl = (sid, dir, file) => urlOf(`${sid}/${file}`);
const real = new Map(); // copia ligera -> original, mientras la copia no esté lista
export async function peaks(pid, m) { return JSON.parse(await (await blobOf(m.peaks)).text()).onda; }
async function levelOf(m) { return JSON.parse(await (await blobOf(m.peaks)).text()).nivel; }

async function prepare(p) {
  const ms = Object.values(p.media); for (const m of ms) { know(m.nube); if (m.proxy) real.set(m.proxy, m.file); }
  await warm(ms.flatMap((m) => [m.file, m.proxy, m.strip, m.thumb, m.peaks]));
  missing = ms.filter((m) => !m.from && !urls.has(m.file) && !(m.type === 'image' && nube.has(m.file))).map((m) => m.name);
  for (const m of ms) if (urls.has(m.file) && !m.nube?.[m.proxy || m.file]) lighten(p.id, m);
}
let missing = [];
export function status() {
  if (missing.length) return `En este equipo no están los originales de: ${missing.join(', ')}. Puedes editar con la copia ligera; para exportar con la máxima calidad, vuelve a añadirlos.`;
  return working ? `Preparando la copia ligera de ${working}. Puedes seguir editando.` : '';
}

// ---- importar ----
async function importMedia(file, id = uid()) {
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(file.name)?.[0] || '').toLowerCase(), m = { id, name: file.name, file: `${id}${ext}`, size: file.size };
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(ext)) {
    const b = await createImageBitmap(file).catch(() => { throw new Error('este navegador no puede abrir esta imagen. Prueba con JPG o PNG'); });
    Object.assign(m, { type: 'image', w: b.width, h: b.height, dur: 0, hasAudio: false, thumb: m.file }); b.close();
    await stored(await keep(m.file, file)); return m;
  }
  const i = await probe(file);
  try {
    Object.assign(m, { type: i.v ? 'video' : 'audio', dur: i.dur, w: i.w, h: i.h, fps: i.fps, hasAudio: !!i.a, hdr: i.hdr });
    if (i.mute) emit({ type: 'aviso', text: `Este navegador no entiende el sonido de ${file.name}: entrará sin sonido.` });
    if (i.v) {
      m.stripN = Math.min(60, Math.max(1, Math.ceil(i.dur))); m.strip = `${id}.tira.jpg`; m.thumb = `${id}.mini.jpg`;
      const r = await pictures(i.v, i.dur, i.w, i.h, m.stripN); m.stripW = Math.round((48 * i.w) / i.h); await keep(m.strip, r.strip); await keep(m.thumb, r.thumb);
    }
    if (i.a) { const nivel = await levels(i.a, i.dur); m.peaks = `${id}.onda.json`; await keep(m.peaks, new Blob([JSON.stringify({ onda: wave(nivel), nivel })], { type: 'application/json' })); }
  } finally { i.input.dispose(); }
  m.proxy = `${id}.previa.mp4`; real.set(m.proxy, m.file);
  await stored(await keep(m.file, file)); return m;
}
let warned = false;
async function stored(ok) { if (!ok && !warned) { warned = true; emit({ type: 'aviso', text: 'No queda espacio en este navegador: los clips originales solo durarán hasta que cierres la página.' }); } navigator.storage?.persist?.().catch(() => {}); }

// ---- copias ligeras, de una en una y sin estorbar a la exportación ----
let queue = Promise.resolve(), working = '', busy = null; const asked = new Set();
function lighten(pid, m) {
  if (asked.has(m.id)) return; asked.add(m.id);
  queue = queue.then(async () => {
    const add = {}, src = await getFile(m.file); if (!src) return;
    working = m.name; emit({ type: 'changed', id: 'medios' });
    try {
      while (busy) await busy;
      const save = async (f, type) => { const b = f && (await getFile(f)); if (b && !nube.has(f)) { const id = await put(b, type).catch(() => null); if (id) add[f] = id; } };
      if (m.type === 'image') await save(m.file, src.type);
      else {
        await save(m.strip); await save(m.thumb); await save(m.peaks);
        let b = await getFile(m.proxy); if (!b) { b = await light(src, m); await keep(m.proxy, b); }
        if (b.size <= LIGHT_MAX) await save(m.proxy, 'video/mp4');
      }
      know(add); m.nube = { ...m.nube, ...add }; if (Object.keys(add).length) emit({ type: 'nube', pid, mid: m.id, add });
    } catch (e) { console.warn('copia ligera', m.name, e); } finally { working = ''; emit({ type: 'changed', id: 'medios' }); }
  });
}
/** Guarda en un proyecto que ya no está abierto las copias que han terminado después. */
export async function noteCloud(pid, mid, add) { const p = await proyectos.get(pid); if (!p?.media[mid]) return; p.media[mid].nube = { ...p.media[mid].nube, ...add }; p.rev++; await proyectos.set(pid, p); }

// ---- voz a texto ----
let ear = null;
const ask = (w, msg, tr) => new Promise((ok, ko) => { w.onmessage = ({ data: d }) => (d.error ? ko(new Error(d.error)) : ok(d)); w.onerror = (e) => ko(new Error(e.message || 'No se ha podido abrir el modelo de voz')); w.postMessage(msg, tr || []); });
function listener(step, signal) {
  ear ??= (async () => {
    const info = await (await fetch('./voz/modelo.json')).json(); let got = 0; const buf = new Uint8Array(info.bytes);
    const had = await idb.get('modelo', info.id).catch(() => null);
    if (had) buf.set(new Uint8Array(had));
    else {
      for (const [f, off] of info.partes) {
        const r = await fetch(`./voz/${f}`, { signal }); if (!r.ok) throw new Error('No se ha podido descargar el modelo de voz'); let o = off; const rd = r.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; buf.set(value, o); o += value.length; got += value.length; step('Preparando el modelo de voz (solo la primera vez)', got / info.bytes); }
      }
      await idb.put('modelo', info.id, buf.buffer.slice(0)).catch(() => {});
    }
    step('Abriendo el modelo de voz', 1);
    const w = new Worker(new URL('./voz-worker.js', import.meta.url), { type: 'module' }); await ask(w, { model: buf.buffer, tokens: await (await fetch('./voz/palabras.txt')).text() }, [buf.buffer]); return w;
  })();
  ear.catch(() => { ear = null; }); return ear;
}
async function transcribe(m, step, signal, force) {
  if (!force) { const w = await getWords(m.id); if (w) return w; } if (!m.hasAudio) return [];
  const w = await listener(step, signal), lv = await levelOf(m), b = await best(m); if (!b) throw new Error(`Falta el archivo "${m.name}"`);
  const sil = silencesOf(lv, m.dur, { min: 0.25 }), cuts = [0]; // trozos de menos de 25 s, cortando en silencios
  while (m.dur - cuts.at(-1) > 25) { const a = cuts.at(-1); cuts.push(sil.map(([x, y]) => (x + y) / 2).filter((x) => x > a + 8 && x < a + 25).at(-1) ?? a + 25); } cuts.push(m.dur);
  const inp = inputOf(b), out = [];
  try { const a = await inp.getPrimaryAudioTrack(); for (let i = 0; i + 1 < cuts.length; i++) { if (signal.aborted) throw new Error('Cancelado'); step('Transcribiendo', i / (cuts.length - 1)); if (cuts[i + 1] - cuts[i] < 0.1) continue; const pcm = await mono16(a, cuts[i], cuts[i + 1]); out.push(...(await ask(w, { pcm, off: cuts[i] }, [pcm.buffer])).words); } } finally { inp.dispose(); }
  tidy(out, (t) => -(lv[Math.round(t * 100)] ?? 96), m.dur); await setWords(m.id, out); return out;
}
async function words(p) { const o = {}; await Promise.all(Object.values(p.media).filter((m) => m.hasAudio).map(async (m) => { const w = await getWords(m.id); if (w) o[m.id] = w; })); return o; }

// ---- estilos ----
async function styleAsset(p, s, kind) {
  const f = s[kind]?.file; if (!f) return null; const from = `estilo:${s.id}:${f}`, have = Object.values(p.media).find((m) => m.from === from); if (have) return have;
  know(s.nube); const b = await blobOf(`${s.id}/${f}`); if (!b) return null; const m = { ...(await importMedia(new File([b], f, { type: b.type }))), from }; p.media[m.id] = m; lighten(p.id, m); return m;
}
async function reference(s, file) {
  const i = await probe(file); if (!i.v) throw new Error('La referencia tiene que ser un vídeo');
  const cv = new OffscreenCanvas(64, 64), cx = cv.getContext('2d', { willReadFrequently: true }), cuts = []; let prev = null, pd = 0;
  for await (const f of new MB.CanvasSink(i.v, { width: 64, height: 64, fit: 'fill', poolSize: 2 }).canvases()) { // un cambio brusco de imagen es un corte
    cx.drawImage(f.canvas, 0, 0); const d = cx.getImageData(0, 0, 64, 64).data; let x = 0; if (prev) for (let k = 0; k < d.length; k += 4) x += Math.abs(d[k] - prev[k]) + Math.abs(d[k + 1] - prev[k + 1]) + Math.abs(d[k + 2] - prev[k + 2]); x /= 4096 * 3 * 100;
    if (prev && Math.min(x, Math.abs(x - pd)) > 0.2 && (!cuts.length || f.timestamp - cuts.at(-1) > 0.2)) cuts.push(+f.timestamp.toFixed(2)); prev = d; pd = x;
  }
  let vol = null; if (i.a) { const L = [], R = []; for await (const { buffer: b } of new MB.AudioBufferSink(i.a).buffers()) { L.push(b.getChannelData(0).slice()); R.push(b.getChannelData(b.numberOfChannels > 1 ? 1 : 0).slice()); } const cat = (a) => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let q = 0; for (const x of a) { o.set(x, q); q += x.length; } return o; }; const v = lufs([cat(L), cat(R)]); vol = Number.isFinite(v) ? +v.toFixed(1) : null; }
  const h = Math.round((270 * i.h) / i.w), sh = new OffscreenCanvas(6 * 276, 4 * (h + 6)), sx = sh.getContext('2d'); let k = 0;
  for await (const f of new MB.CanvasSink(i.v, { width: 270, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(Array.from({ length: 24 }, (_, n) => ((n + 0.5) * i.dur) / 24))) { if (f) sx.drawImage(f.canvas, (k % 6) * 276, Math.floor(k / 6) * (h + 6)); k++; }
  cx.drawImage(sh, 0, 0, 64, 64); const px = cx.getImageData(0, 0, 64, 64).data, box = new Map(); for (let q = 0; q < px.length; q += 4) { const key = ((px[q] >> 5) << 6) | ((px[q + 1] >> 5) << 3) | (px[q + 2] >> 5), e = box.get(key) || [0, 0, 0, 0]; e[0]++; e[1] += px[q]; e[2] += px[q + 1]; e[3] += px[q + 2]; box.set(key, e); }
  const colors = [...box.values()].sort((a, b) => b[0] - a[0]).slice(0, 6).map(([n, r, g, b]) => `#${[r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`), sheet = `${slug(file.name)}.hoja.jpg`, r = i.w / i.h; i.input.dispose();
  await styleFile(s, sheet, await sh.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
  const ref = { file: file.name, name: file.name, dur: +i.dur.toFixed(1), format: r > 1.3 ? '16:9' : r > 0.92 ? '1:1' : r > 0.68 ? '4:5' : '9:16', cuts, shot: +(i.dur / (cuts.length + 1)).toFixed(2), lufs: vol, colors, sheet };
  s.refs = [...s.refs.filter((x) => x.file !== ref.file), ref]; const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)], shot = med(s.refs.map((x) => x.shot));
  s.format = med(s.refs.map((x) => x.format)); s.cuts.brollMax = +Math.min(6, Math.max(0.6, shot)).toFixed(1); s.zoom.every = +Math.min(8, Math.max(1.2, shot)).toFixed(1);
}
async function styleFile(s, name, blob, type) { const f = `${s.id}/${name}`; await keep(f, blob); const id = await put(blob, type).catch(() => null); if (id) { s.nube = { ...s.nube, [f]: id }; know({ [f]: id }); } }
const loadStyle = async (id) => { const s = await estilos.get(id); if (!s || s.borrado) throw err(404, 'Ese estilo no existe'); know(s.nube); return fullStyle(s); };

// ---- tareas largas y rutas ----
const jobs = new Map();
function job(fn) {
  const id = uid(), ac = new AbortController(); jobs.set(id, ac); let last = 0;
  const say = (state, o) => emit({ type: 'job', job: { id, state, progress: 0, msg: 'Empezando', ...o } }), step = (msg, progress = 0) => { const n = Date.now(); if (n - last > 120) { last = n; say('run', { msg, progress }); } };
  setTimeout(() => fn(step, ac.signal).then((result) => say('ok', { progress: 1, result }), (e) => { if (!ac.signal.aborted) console.error(e); say(ac.signal.aborted ? 'cancel' : 'error', { error: e.message }); }).finally(() => jobs.delete(id)), 30); return { job: id };
}
const load = async (id) => { const p = await proyectos.get(id); if (!p || p.borrado) throw err(404, 'Ese proyecto no existe'); return p; };
const mine = new Map(); // última revisión que ha guardado esta página
async function save(p, base) { const cur = await proyectos.get(p.id); if (cur && base !== undefined && cur.rev !== base) throw err(409, 'El proyecto ha cambiado en otro sitio'); p.rev = (cur?.rev || 0) + 1; p.updated = Date.now(); mine.set(p.id, p.rev); await proyectos.set(p.id, p); return p; }

const R = [
  ['GET', '/projects', async () => { const l = (await proyectos.all()).filter((p) => !p.borrado); for (const p of l) for (const m of Object.values(p.media)) know(m.nube); const th = (p) => Object.values(p.media).find((m) => m.thumb)?.thumb; await warm(l.map(th)); return l.map((p) => ({ id: p.id, name: p.name, client: p.client, format: p.format, updated: p.updated, dur: p.main.reduce((a, c) => a + c.dur / c.speed, 0), thumb: th(p) })).sort((a, b) => b.updated - a.updated); }],
  ['POST', '/projects', (b) => { const p = newProject(b.name, b.format); p.id = `${slug(b.name).slice(0, 30)}-${p.id.slice(0, 5)}`; return save(p); }],
  ['GET', '/projects/:', async (b, id) => { const p = await load(id); await prepare(p); return p; }],
  ['PUT', '/projects/:', async (p, id) => { if (p.id !== id) throw err(400, 'Proyecto equivocado'); return { rev: (await save(structuredClone(p), p.rev)).rev }; }],
  ['DELETE', '/projects/:', async (b, id) => { await save({ ...(await load(id)), borrado: true }); return {}; }],
  ['GET', '/projects/:/words', async (b, id) => words(await load(id))],
  ['POST', '/projects/:/transcribe', async ({ media, force }, id) => { const p = await load(id); return job(async (step, sig) => { const o = await words(p); for (const [i, k] of media.entries()) if (p.media[k]) o[k] = await transcribe(p.media[k], (t, x) => step(media.length > 1 ? `${t} (${i + 1} de ${media.length})` : t, x), sig, force); return o; }); }],
  ['POST', '/projects/:/silences', async ({ media, min }, id) => { const p = await load(id), o = {}; for (const k of media) if (p.media[k]?.hasAudio) o[k] = silencesOf(await levelOf(p.media[k]), p.media[k].dur, { min }); return o; }],
  ['POST', '/projects/:/montar', (b, id) => job(async (step, sig) => {
    const p = await load(id), rev = p.rev, s = await loadStyle(b.style); if (!p.main.length) throw err(400, 'Añade primero algún clip a la línea de tiempo');
    const used = [...new Set(p.main.map((c) => c.media))].map((k) => p.media[k]).filter((m) => m?.type === 'video' && m.hasAudio), sil = {};
    for (const m of used) { await transcribe(m, step, sig); sil[m.id] = silencesOf(await levelOf(m), m.dur, { min: s.cuts.maxPause }); }
    const as = { logo: await styleAsset(p, s, 'logo'), music: await styleAsset(p, s, 'music') };
    autoEdit(p, s, { transcripts: await words(p), silences: sil, title: b.title, title2: b.title2, cta: b.cta, only: b.only, assets: as }); return save(p, rev);
  })],
  ['POST', '/projects/:/export', async (b, id) => { const p = await load(id); return job(async (step, signal) => {
    let free; busy = new Promise((r) => { free = r; });
    try { const low = []; const r = await exportVideo(p, { ...b, signal, onProgress: (x, m) => step(m, x), blobOf: async (m) => { if (m.type !== 'image' && !(await getFile(m.file))) low.push(m.name); return best(m); } }); const d = new Date(), z = (n) => String(n).padStart(2, '0');
      return { file: `${slug(p.name)}-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.mp4`, blob: r.blob, url: URL.createObjectURL(r.blob), path: `${r.W}×${r.H} · ${(r.blob.size / 1e6).toFixed(0)} MB. No se guarda aquí: descárgalo antes de cerrar.${low.length ? ` Ojo: ${low.join(', ')} va en calidad de previsualización porque el original no está en este equipo.` : ''}${r.codec === 'avc' ? '' : ' Este navegador no puede crear H.264, así que quizá Instagram no lo acepte: exporta desde Chrome.'}` };
    } finally { busy = null; free(); } }); }],
  ['POST', '/jobs/:/cancel', (b, id) => { jobs.get(id)?.abort(); return {}; }],
  ['GET', '/styles', async () => (await estilos.all()).filter((s) => !s.borrado).map((s) => { know(s.nube); return fullStyle(s); }).sort((a, b) => a.name.localeCompare(b.name))],
  ['POST', '/styles', async (b) => { let id = slug(b.name); if (await estilos.get(id)) id += `-${uid().slice(0, 4)}`; const s = fullStyle({ ...b.base, id, name: b.name, refs: [] }); await estilos.set(id, s); return s; }],
  ['PUT', '/styles/:', async (s, id) => { await loadStyle(id); await estilos.set(id, { ...s, id }); return s; }],
  ['DELETE', '/styles/:', async (b, id) => { await estilos.set(id, { ...(await loadStyle(id)), borrado: true }); return {}; }],
  ['GET', '/fonts', async () => { const o = []; for (const s of await estilos.all()) { know(s.nube); for (const f of s.fuentes || []) { const k = `${s.id}/${f}`; await warm([k]); if (urlOf(k)) o.push({ name: f.replace(/\.\w+$/, ''), url: urlOf(k) }); } } return o; }],
];
export async function api(m, u, b) {
  for (const [mm, path, fn] of R) { const x = m === mm && new RegExp(`^${path.replace(/:/g, '([^/]+)')}$`).exec(u); if (x) return fn(b, ...x.slice(1)); }
  throw err(404, 'No encontrado');
}
export async function upload(u, file, onP) {
  onP?.(1); let x;
  if ((x = /^\/projects\/([^/]+)\/media$/.exec(u))) {
    try {
      const p = await load(x[1]), gone = Object.values(p.media).find((m) => m.name === file.name && m.size === file.size && !urls.has(m.file)); // original que faltaba en este equipo
      if (gone) { await stored(await keep(gone.file, file)); missing = missing.filter((n) => n !== gone.name); return gone; }
      const m = await importMedia(file); lighten(x[1], m); return m;
    } catch (e) { throw new Error(`${file.name}: ${e.message}`); }
  }
  if ((x = /^\/styles\/([^/]+)\/(logo|music|font|ref)$/.exec(u))) {
    const s = await loadStyle(x[1]), name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, '_'), ext = /\.(\w+)$/.exec(name)?.[1].toLowerCase();
    if (x[2] === 'ref') await reference(s, file);
    else if (x[2] === 'font') { if (!/^(ttf|otf|woff2?)$/.test(ext)) throw new Error('Sube un archivo .ttf, .otf o .woff2'); await styleFile(s, name, file, `font/${ext}`); s.fuentes = [...new Set([...(s.fuentes || []), name])]; }
    else if (x[2] === 'logo') { await styleFile(s, name, file, file.type || 'image/png'); s.logo.file = name; }
    else { const i = await probe(file); i.input.dispose(); const b = await light(file, { ...i, w: 0, h: 0 }), n = name.replace(/\.\w+$/, '.mp4'); await styleFile(s, n, b, 'video/mp4'); s.music.file = n; }
    await estilos.set(s.id, s); return s;
  }
  throw err(404, 'No encontrado');
}
export function events(cb) { emit = cb; hasCloud().then((y) => { if (!y) cb({ type: 'aviso', text: 'Ahora mismo no llego a tu cuenta de Claude: lo que hagas se guardará solo en este navegador.' }); }); proyectos.onChange((id, d) => { if (d && d.rev > (mine.get(id) || 0)) { prepare(structuredClone(d)).then(() => cb({ type: 'changed', id })); } }); estilos.onChange((id, d) => d && cb({ type: 'estilos' })); }

const offer = async (filename, data) => {
  const d = await downloads; if (!d) throw new Error('Aquí no se pueden guardar archivos. Abre el editor desde claude.ai en el ordenador.');
  try { await d.save({ filename, data }); return true; } catch (e) { if (e.code === 'declined') return false; throw new Error(`No se ha podido guardar el archivo (${e.code || e.message}). Vuelve a intentarlo.`); }
};
export const saveExport = (r) => offer(r.file, r.blob);
export const sheet = (p, times, { w, clean } = {}) => contactSheet(p, times, best, w, clean);
export const saveImage = (blob, name) => offer(name, blob);
/** Claude desde la propia página, con el consumo de la cuenta de quien la usa. */
export async function claude() {
  const s = await sample; if (!s) return null; const l = await s.limits().catch(() => null); if (!l) return null;
  return { ask: s, json: s.json, images: !!l.images, tools: !!l.tools };
}
export const srt = (p) => offer(`${slug(p.name)}-subtitulos.txt`, toSrt(p));
export const T = {
  trash: 'Deja de aparecer en la lista. Si lo necesitas otra vez, pídeselo a Claude.', trashStyle: 'Deja de aparecer en la lista. Los vídeos ya montados no cambian.',
  home: 'Elige un formato para empezar un vídeo nuevo. Los proyectos se guardan solos en tu cuenta de Claude; los clips originales se quedan en este ordenador y se sube una copia ligera, para que Claude también pueda verlos y editar.',
  asr: 'Escucho la voz dentro de esta página (en español) y escribo cada frase en su momento. La primera vez prepara el modelo de voz (unos 130 MB).', srt: 'Descargar textos', save: 'Descargar vídeo',
};

/** Icono de la aplicación y botón para instalarla desde la aplicación de escritorio de Claude. */
export async function installButton() {
  const d = await desktop; if (!d) return null;
  if (d.app?.dock) { const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), x = c.getContext('2d'); x.fillStyle = '#ff6a3d'; x.beginPath(); x.roundRect(8, 8, 240, 240, 56); x.fill(); x.fillStyle = '#141416'; x.beginPath(); x.moveTo(98, 72); x.lineTo(186, 128); x.lineTo(98, 184); x.fill(); d.app.dock.setIcon(c.toDataURL('image/png')).catch(() => {}); return null; }
  const s = await d.install?.state().catch(() => ''); if (s !== 'available' && !(s === 'installed' && d.install.open)) return null;
  return { text: s === 'available' ? 'Instalar como aplicación' : 'Abrir la aplicación', run: () => (s === 'available' ? d.install.request() : d.install.open()) };
}
