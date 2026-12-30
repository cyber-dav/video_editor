// Estado, deshacer/rehacer, guardado y utilidades.
import { relayout } from '/shared/model.js';

export const S = { p: null, t: 0, playing: false, sel: null, px: 60, tab: 'media', words: {}, styles: [], snap: true, peaks: {}, clipboard: null };
export const $ = (s, r = document) => r.querySelector(s);
/** Crea elementos sin interpretar HTML (los nombres de archivo no pueden colar código). */
export function h(tag, at = {}, ...kids) {
  const [t, ...cl] = tag.split('.');
  const e = document.createElement(t || 'div');
  if (cl.length) e.className = cl.join(' ');
  for (const [k, v] of Object.entries(at || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(e.style, v);
    else if (k in e && k !== 'list') e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 010 12', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 000 12', play: '!M7 4l13 8-13 8z', pause: '!M6 4h4v16H6zM14 4h4v16h-4z',
  media: 'M3 5h18v14H3zM10 9l5 3-5 3z', text: 'M5 6V4h14v2M12 4v16M9 20h6', subs: 'M3 5h18v14H3zM7 15h4M13 15h4M7 11h2M11 11h6', audio: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z', style: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.500l-5.400 3 1.200-6L3.300 9.300l6.100-.7z',
  split: 'M12 3v18M7 7H3v10h4M17 7h4v10h-4', del: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', copy: 'M8 8h12v12H8zM4 16V4h12', left: 'M12 3v18M12 7H5v10h7M19 7v10', right: 'M12 3v18M12 7h7v10h-7M5 7v10', cutq: 'M3 12h3l2-6 3 12 3-9 2 3h5', magnet: 'M5 3v9a7 7 0 0014 0V3h-4v9a3 3 0 01-6 0V3zM5 7h4M15 7h4', img: 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14', layer: 'M3 7h11v11H3zM10 7V3h11v11h-7',
};
export function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', n === 'undo' || n === 'redo' ? '0 2 24 24' : '0 0 24 24');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); let d = P[n]; const fill = d[0] === '!'; if (fill) d = d.slice(1);
  p.setAttribute('d', d); p.setAttribute('fill', fill ? 'currentColor' : 'none'); if (!fill) { p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); }
  s.append(p); return s;
}
export const fmtT = (t, f = true) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${f ? `.${Math.floor((t % 1) * 10)}` : ''}`; };
export function toast(msg, err) { const d = h('div', { textContent: msg, className: err ? 'err' : '' }); $('#toasts').append(d); setTimeout(() => d.remove(), err ? 7000 : 3200); }
export async function api(m, u, b) {
  const r = await fetch(`/api${u}`, { method: m, ...(b ? { body: JSON.stringify(b), headers: { 'content-type': 'application/json' } } : {}) }).catch(() => { throw new Error('El editor se ha cerrado. Vuelve a abrir "Iniciar editor".'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo ha fallado'), { status: r.status });
  return j;
}
export function upload(url, file, onP) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); x.open('POST', `/api${url}?name=${encodeURIComponent(file.name)}`);
    x.upload.onprogress = (e) => onP?.(e.loaded / e.total);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* vacío */ } x.status < 300 ? ok(j) : ko(new Error(j.error || 'No se ha podido subir')); };
    x.onerror = () => ko(new Error('No se ha podido subir el archivo')); x.send(file);
  });
}

// ---- dibujar la pantalla ----
const views = [];
export const view = (fn) => views.push(fn);
export const refresh = (what = 'all') => { for (const v of views) v(what); };

// ---- historial ----
let undoS = [], redoS = [], base = null, tag = null, tagT = 0;
const snap = () => JSON.stringify(S.p);
const restore = (s) => { const rev = S.p.rev, media = S.p.media; S.p = JSON.parse(s); S.p.rev = rev; S.p.media = { ...S.p.media, ...media }; if (S.sel && !selItem()) S.sel = null; relayout(S.p); dirty(); refresh(); };
export function begin() { base = snap(); }
export function finish() { if (base && base !== snap()) { undoS.push(base); if (undoS.length > 150) undoS.shift(); redoS = []; dirty(); } base = null; tag = null; refresh(); }
/** Cambio con deshacer. `key` agrupa los cambios seguidos de un mismo control. */
export function change(fn, key) {
  const now = Date.now(), join = key && key === tag && now - tagT < 900;
  const b = join ? null : snap();
  fn(S.p); relayout(S.p);
  if (b && b !== snap()) { undoS.push(b); redoS = []; }
  tag = key || null; tagT = now; dirty(); refresh(key ? 'soft' : 'all');
}
export const undo = () => { if (undoS.length) { redoS.push(snap()); restore(undoS.pop()); } };
export const redo = () => { if (redoS.length) { undoS.push(snap()); restore(redoS.pop()); } };
export const can = () => [undoS.length > 0, redoS.length > 0];
export function setProject(p, keep) { if (keep && S.p) { undoS.push(snap()); redoS = []; } else { undoS = []; redoS = []; S.sel = null; S.t = 0; } S.p = relayout(p); if (S.sel && !selItem()) S.sel = null; refresh(); }
export const selItem = () => (S.sel ? S.p?.[S.sel.kind]?.find((x) => x.id === S.sel.id) : null);

// ---- guardado automático ----
let timer = null, saving = null, isDirty = false;
export const busy = () => isDirty || !!saving;
export function dirty() { isDirty = true; $('#saved').textContent = 'Guardando…'; clearTimeout(timer); timer = setTimeout(() => flush().catch(() => {}), 500); }
export async function flush() {
  clearTimeout(timer);
  if (saving) await saving;
  if (!isDirty || !S.p) return;
  isDirty = false;
  saving = api('PUT', `/projects/${S.p.id}`, S.p).then((r) => { S.p.rev = r.rev; $('#saved').textContent = 'Guardado'; }, async (e) => {
    if (e.status === 409) { const id = S.p.id; setProject(await api('GET', `/projects/${id}`), true); toast('El proyecto se había cambiado desde fuera. He cargado esa versión; con Deshacer vuelves a la tuya.'); return; }
    isDirty = true; $('#saved').textContent = 'Sin guardar'; toast(e.message, true); throw e;
  }).finally(() => { saving = null; });
  await saving;
}
addEventListener('beforeunload', (e) => { if (busy()) { flush().catch(() => {}); e.preventDefault(); } });

// ---- tareas largas ----
const waits = new Map();
export function listen(onChanged) {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => { const d = JSON.parse(e.data); if (d.type === 'job') waits.get(d.job.id)?.(d.job); else if (d.type === 'changed') onChanged(d.id); };
}
export function modal(...kids) { const d = h('div', {}, ...kids); $('#modal').replaceChildren(d); $('#modal').hidden = false; d.querySelector('input,button')?.focus(); return d; }
export const closeModal = () => { $('#modal').hidden = true; $('#modal').replaceChildren(); };
/** Lanza una tarea en el servidor y enseña el progreso. */
export async function runJob(title, m, u, b) {
  await flush();
  const { job } = await api(m, u, b);
  const bar = h('i'), msg = h('p.mu', { textContent: 'Empezando…' });
  modal(h('h2', { textContent: title }), h('div.bar', {}, bar), msg, h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: () => api('POST', `/jobs/${job}/cancel`, {}) })));
  return new Promise((ok, ko) => waits.set(job, (j) => {
    bar.style.width = `${Math.round(j.progress * 100)}%`; msg.textContent = `${j.msg}… ${Math.round(j.progress * 100)} %`;
    if (j.state === 'run') return;
    waits.delete(job); closeModal();
    if (j.state === 'ok') ok(j.result); else if (j.state === 'cancel') { toast('Cancelado'); ko(null); } else ko(new Error(j.error));
  }));
}
export const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e) { console.error(e); toast(e.message, true); } } };
