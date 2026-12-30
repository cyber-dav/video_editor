import { S, $, h, icon, view, refresh, change, begin, finish, undo, redo, can, setProject, selItem, flush, busy, dirty, listen, modal, closeModal, runJob, guard, toast, api, upload, fmtT } from './core.js';
import * as M from './motor.js';
import { FORMATS, anchor, buildSubs, clipAt, end, len, newClip, relayout, removeItem, setSubText, splitItem, timelineWords, totalDur, trimItem, uid, TEXT_DEFAULT } from '/shared/model.js';
import { clipRect, drawFrame, textBox } from '/shared/render.js';
import { FONTS } from '/shared/fonts.js';
import { fullStyle, removeSilence } from '/shared/auto.js';
import { fit, play, redraw, resetPool, seek } from './player.js';
import * as TL from './timeline.js';
import { abrirChat, canAsk, chatPanel, chatShown, pedir, setup } from './asistente.js';
import { coverPanel } from './portada.js';
import { comparar } from './comparar.js';
import { ANIM, LOOKS, customFonts, form, itemForm, secondControls, textControls } from './ui.js';

const FMT = { '9:16': '9:16 Reels / TikTok', '4:5': '4:5 Feed', '1:1': '1:1 Cuadrado', '16:9': '16:9 YouTube' };
const TRANS = [['none', 'Corte directo'], ['cross', 'Fundido'], ['black', 'Fundido a negro'], ['flash', 'Destello blanco'], ['slide', 'Deslizar'], ['zoom', 'Acercar']];

// ===== tipografías =====
async function fonts() {
  const all = Object.entries(FONTS).flatMap(([n, [f, ws, it = []]]) => [...ws.map((w) => new FontFace(n, `url(/fonts/${f}-${w}.woff2)`, { weight: String(w) })), ...it.map((w) => new FontFace(n, `url(/fonts/${f}-${w}i.woff2)`, { weight: String(w), style: 'italic' }))]);
  for (const f of await api('GET', '/fonts')) if (!customFonts.includes(f.name)) { customFonts.push(f.name); all.push(new FontFace(f.name, `url(${f.url})`, { weight: '100 900' })); }
  await Promise.all(all.map((f) => f.load().then((x) => document.fonts.add(x), () => {})));
  redraw(); refresh('panel');
}

// ===== inicio =====
async function home() {
  play(false); await flush().catch(() => {}); resetPool(); S.p = null; $('#editor').hidden = true; $('#home').hidden = false; location.hash = '';
  const list = await api('GET', '/projects');
  $('#home').replaceChildren(
    h('h1', { textContent: 'Editor de vídeo' }), h('p.mu', { textContent: M.T.home }),
    h('div.news', {}, Object.entries(FMT).map(([k, t]) => { const [w, hh] = FORMATS[k]; return h('button', { onclick: guard(async () => open((await api('POST', '/projects', { name: 'Vídeo nuevo', format: k })).id)) }, h('i', { style: { width: `${w / 60}px`, height: `${hh / 60}px` } }), t); })),
    list.length ? h('h2', { textContent: 'Tus proyectos' }) : '',
    h('div.projs', {}, list.map((p) => h('div.pjw', {}, h('button.pj', { onclick: guard(() => open(p.id)) }, h('div.im', { style: p.thumb ? { backgroundImage: `url("${M.mediaUrl(p.id, p.thumb)}")` } : {} }), h('b', { textContent: p.name }), h('span.mu.sm', { textContent: `${fmtT(p.dur, false)} · ${new Date(p.updated).toLocaleDateString('es')}` })),
      h('button.ico', { title: 'Enviar a la papelera', onclick: () => { modal(h('h2', { textContent: `¿Quitar "${p.name}"?` }), h('p.mu', { textContent: M.T.trash }), h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: closeModal }), h('button.pri', { textContent: 'Quitar', onclick: guard(async () => { await api('DELETE', `/projects/${p.id}`); closeModal(); home(); }) }))); } }, icon('del'))))));
  const b = await M.installButton(); if (b && !S.p) $('#home h1').after(h('button.pri', { textContent: b.text, style: { float: 'right' }, onclick: guard(b.run) }));
}
async function open(id) {
  const p = await api('GET', `/projects/${id}`);
  resetPool(); S.peaks = {}; S.tab = p.main.length ? S.tab : 'media'; $('#home').hidden = true; $('#editor').hidden = false; location.hash = id;
  setProject(p); S.styles = await api('GET', '/styles'); S.words = await api('GET', `/projects/${id}/words`); refresh(); fit(); TL.zoomFit();
}

// ===== importar =====
const importFiles = guard(async (files) => {
  if (!S.p) return;
  files = [...files].filter((f) => f.size); if (!files.length) return;
  const pid = S.p.id, bar = h('i'), msg = h('p.mu'); const added = [];
  modal(h('h2', { textContent: 'Preparando tus clips' }), h('div.bar', {}, bar), msg);
  for (const [i, f] of files.entries()) {
    const show = (x) => { bar.style.width = `${((i + x * 0.6) / files.length) * 100}%`; msg.textContent = x < 1 ? `Copiando ${f.name}` : `Procesando ${f.name}`; }; show(0);
    try { added.push(await upload(`/projects/${pid}/media`, f, show)); } catch (e) { toast(e.message, true); }
  }
  closeModal(); if (!added.length || S.p?.id !== pid) return;
  const first = !S.p.main.length;
  change((p) => { for (const m of added) { p.media[m.id] = m; if (first && m.type !== 'audio') p.main.push(newClip(m)); } });
  if (first) TL.zoomFit();
});
const pick = (accept, multiple, cb) => { const f = $('#file'); f.value = ''; f.accept = accept; f.multiple = multiple; f.onchange = () => cb(f.files); f.click(); };
const MEDIA = 'video/*,image/*,audio/*,.mov,.mkv,.m4a';
let dragN = 0;
addEventListener('dragenter', (e) => { if (S.p && e.dataTransfer.types.includes('Files')) { dragN++; $('#drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (e.dataTransfer.types.includes('Files') && --dragN <= 0) { dragN = 0; $('#drop').hidden = true; } });
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); dragN = 0; $('#drop').hidden = true; importFiles(e.dataTransfer.files); } });

// ===== paneles =====
const chip = (st, text, w = 128, hh = 54) => { // muestra real del aspecto del texto
  const c = h('canvas', { width: w * 2, height: hh * 2, style: { width: `${w}px`, height: `${hh}px` } }), x = c.getContext('2d');
  const W = (1080 * w) / hh, big = 3.4;
  const p = { width: W, height: 1080, main: [], overlays: [], texts: [], subs: [{ start: 0, dur: 1, text, words: text.split(' ').map((t, i) => ({ t, s: i * 0.3, e: i * 0.3 + 0.3 })) }], subsOn: true, subStyle: { ...TEXT_DEFAULT, ...st, animIn: 'none', animOut: 'none', rot: 0, size: 380, x: 0.5, y: 0.5, maxW: 1, strokeW: (st.strokeW || 0) * big, pad: (st.pad || 0) * big, radius: (st.radius || 0) * big } };
  x.setTransform((w * 2) / W, 0, 0, (w * 2) / W, 0, 0); p.bg = '#3a3b42'; drawFrame(x, p, 0.5, () => null); return c;
};
const voiced = () => [...new Set(S.p.main.filter((c) => c.vol > 0 && S.p.media[c.media]?.type === 'video' && S.p.media[c.media].hasAudio).map((c) => c.media))];
async function listenVoice() {
  const ms = voiced(); if (!ms.length) throw new Error('No hay ningún clip con voz en la línea de tiempo');
  if (ms.some((m) => !S.words[m])) S.words = await runJob('Escuchando tus vídeos', 'POST', `/projects/${S.p.id}/transcribe`, { media: ms });
}
const autoSubs = guard(async () => {
  await listenVoice(); change((p) => { p.subsOn = true; buildSubs(p, timelineWords(p, S.words)); });
  toast(S.p.subs.length ? `${S.p.subs.length} subtítulos creados. Repásalos por si hay algún nombre mal escrito.` : 'No he encontrado voz en los clips');
});
async function quitarSilencios() {
  await listenVoice(); const cuts = { ...fullStyle(S.styles.find((s) => s.id === S.p.client)).cuts };
  const silences = await api('POST', `/projects/${S.p.id}/silences`, { media: voiced(), min: cuts.maxPause });
  let d; change((p) => { d = removeSilence(p, { transcripts: S.words, silences, cuts }); if (p.subs.length) buildSubs(p, timelineWords(p, S.words)); });
  return d;
}
const cutSilence = guard(async () => {
  const d = await quitarSilencios();
  toast(d > 0.05 ? `He quitado ${d.toFixed(1)} segundos de silencios y muletillas` : 'No había silencios que quitar');
});

const PANELS = {
  chat: ['Chat', chatPanel],
  media: ['Medios', () => {
    const used = new Set(['main', 'overlays', 'audio'].flatMap((k) => S.p[k].map((c) => c.media)));
    const ms = Object.values(S.p.media).filter((m) => !m.from);
    return [h('button.empty', { onclick: () => pick(MEDIA, true, importFiles) }, h('b', { textContent: 'Añadir clips' }), 'Vídeos, fotos o música. También puedes arrastrarlos aquí.'), M.status(S.p) ? h('p.mu.sm', { textContent: M.status(S.p) }) : '',
      h('div.grid', {}, ms.map((m) => h(`div.md${used.has(m.id) ? '.used' : ''}`, { draggable: true, title: m.name, ondragstart: (e) => e.dataTransfer.setData('text/medio', m.id), ondblclick: () => TL.addMedia(m) },
        h('div.im', { style: m.thumb ? { backgroundImage: `url("${M.mediaUrl(S.p.id, m.thumb)}")` } : {} }, m.thumb ? '' : icon('audio')),
        m.dur ? h('small', { textContent: fmtT(m.dur, false) }) : '', h('button', { textContent: '+', title: 'Añadir a la línea de tiempo', onclick: () => TL.addMedia(m) }), h('p', { textContent: m.name }))))];
  }],
  text: ['Texto', () => [
    h('button.pri.wide', { textContent: 'Añadir título', onclick: () => addText({ size: 110, weight: 900, y: 0.3 }) }), h('h3', { textContent: 'Con estilo' }),
    h('div.pres', {}, LOOKS.map((l) => h('button', { ariaLabel: `Texto en ${l.font}`, onclick: () => addText({ ...l, size: 100, y: 0.3 }) }, chip({ ...l, highlightMode: 'none' }, 'Texto'))))]],
  subs: ['Subtítulos', () => {
    const list = S.p.subs.filter((s) => !s.hidden);
    return [h('div.stack', {}, h('button.pri.wide', { textContent: S.p.subs.length ? 'Volver a generar subtítulos' : 'Generar subtítulos automáticos', onclick: autoSubs }),
      S.p.subs.length ? h('div.row2', {}, h('button', { textContent: 'Diseño', onclick: () => TL.select('subs', (list.find((s) => S.t >= s.start && S.t < end(s)) || list[0])?.id) }), h('button', { textContent: M.T.srt, onclick: guard(async () => { await flush(); await M.srt(S.p); }) })) : h('p.mu.sm', { textContent: M.T.asr })),
      S.p.subs.length ? h('label.chk', {}, h('input', { type: 'checkbox', checked: S.p.subsOn, onchange: (e) => change((p) => { p.subsOn = e.target.checked; }) }), 'Mostrar en el vídeo') : '',
      h('h3', { textContent: 'Diseños' }), h('div.pres', {}, LOOKS.map((l) => h('button', { ariaLabel: `Diseño ${l.font}`, onclick: () => change((p) => Object.assign(p.subStyle, l)) }, chip(l, 'Así queda')))),
      list.length ? h('h3', { textContent: 'Texto' }) : '',
      ...list.map((s) => h('div.sb', { 'data-s': s.start, 'data-e': end(s) }, h('time', { textContent: fmtT(s.start), onclick: () => seek(s.start + 0.01) }), h('textarea', { value: s.text, rows: 1, ariaLabel: 'Subtítulo', onfocus: () => { play(false); seek(s.start + 0.15); }, oninput: (e) => change((p) => { const q = p.subs.find((x) => x.id === s.id); if (q) setSubText(q, e.target.value.replace(/\n/g, ' ')); }, `sub${s.id}`) }), h('button', { title: 'Borrar', onclick: () => change((p) => removeItem(p, 'subs', s.id)) }, icon('del'))))];
  }],
  audio: ['Audio', () => [h('button.empty', { onclick: () => pick('audio/*,.m4a', true, async (f) => { const b = new Set(Object.keys(S.p.media)); await importFiles(f); for (const m of Object.values(S.p.media)) if (!b.has(m.id) && m.type === 'audio') TL.addMedia(m, 'audio', 0); }) }, h('b', { textContent: 'Añadir música o voz' }), 'MP3, WAV o M4A'),
    h('div.stack', { style: { marginTop: '12px' } }, Object.values(S.p.media).filter((m) => m.type === 'audio' && !m.from).map((m) => h('button.wide', { textContent: `+  ${m.name}`, style: { textAlign: 'left' }, onclick: () => TL.addMedia(m, 'audio') }))),
    h('p.mu.sm', { textContent: 'Usa solo música con permiso: Instagram y TikTok pueden silenciar canciones comerciales en cuentas de empresa.' })]],
  style: ['Clientes', () => S.edit ? styleEditor() : [
    h('p.mu', { textContent: 'Cada cliente guarda su forma de editar: ritmo de cortes, subtítulos, títulos, color, logo y música.' }),
    ...S.styles.map((s) => h('div.card', {}, h('div.tt', {}, h('b', { textContent: s.name }), h('button', { textContent: 'Editar', onclick: () => { S.edit = structuredClone(s); refresh('panel'); } })),
      h('div', { style: { marginBottom: '10px' } }, chip(s.subs, 'Así queda', 240, 60)), h('button.pri.wide', { textContent: 'Montar con este estilo', onclick: () => askMontar(s) }), s.refs.length && S.p.main.length ? h('button.wide.cmp', { textContent: 'Comparar con su referencia', onclick: () => comparar(s, s.refs.at(-1)) }) : '')),
    h('button.wide', { textContent: '+  Nuevo cliente', onclick: () => { const i = h('input.wide', { placeholder: 'Nombre del cliente', ariaLabel: 'Nombre del cliente' }); const go = guard(async () => { if (!i.value.trim()) return i.focus(); const s = await api('POST', '/styles', { name: i.value.trim(), base: { subs: S.p.subStyle, format: S.p.format } }); S.styles.push(s); S.edit = structuredClone(s); closeModal(); refresh('panel'); }); i.addEventListener('keydown', (e) => e.key === 'Enter' && go()); modal(h('h2', { textContent: 'Nuevo cliente' }), i, h('p.mu.sm', { textContent: 'Empieza con el diseño de subtítulos que tienes ahora en pantalla.' }), h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: closeModal }), h('button.pri', { textContent: 'Crear', onclick: go }))); } })]],
};
PANELS.cover = ['Portada', coverPanel];
const TABI = { chat: 'chat', cover: 'cover', media: 'media', text: 'text', subs: 'subs', audio: 'audio', style: 'style' };

async function montar(s, o) {
  const id = S.p.id, p = await runJob(`Montando al estilo de ${s.name}`, 'POST', `/projects/${id}/montar`, { style: s.id, ...o });
  S.words = await api('GET', `/projects/${id}/words`); setProject(p, true); fit(); seek(0); TL.zoomFit(); toast(`Montado: ${p.main.length} cortes y ${p.subs.length} subtítulos`);
}
function askMontar(s) {
  if (!S.p.main.length) return toast('Añade primero los clips en Medios', true);
  const t = h('input.wide', { placeholder: 'Ejemplo: 3 errores que te hacen perder ventas', ariaLabel: 'Título' });
  const t2 = h('input.wide', { placeholder: 'Segunda línea (opcional)', ariaLabel: 'Segunda línea del título', style: { marginTop: '8px' } }), ct = h('input.wide', { value: s.cta.text, placeholder: 'Ejemplo: Comenta INFO y te ayudo', ariaLabel: 'Llamada final' });
  const nota = h('textarea', { rows: 3, placeholder: 'Ejemplo: que dure 30 segundos y los subtítulos más grandes', ariaLabel: 'Instrucciones para este vídeo' });
  const parts = [['cuts', 'Quitar silencios y ajustar el ritmo'], ['look', 'Encuadres, color y transiciones'], ['subs', 'Subtítulos'], ['extras', 'Título, logo, música y cierre'], ['format', `Formato ${s.format}`]].map(([k, l]) => { const c = h('input', { type: 'checkbox', checked: true, value: k }); return [c, h('label.chk', {}, c, l)]; });
  modal(h('h2', { textContent: `Montar al estilo de ${s.name}` }), h('h3', { textContent: 'Título de los primeros segundos (opcional)' }), t, t2, h('h3', { textContent: 'Llamada final (opcional)' }), ct, ...(canAsk() ? [h('h3', { textContent: '¿Algo distinto en este vídeo? (opcional)' }), nota] : []), h('h3', { textContent: 'Qué aplico' }), parts.map((x) => x[1]), h('p.mu.sm', { textContent: 'Si no te convence, Deshacer lo deja como estaba.' }),
    h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: closeModal }), h('button.pri', { textContent: 'Montar', onclick: guard(async () => {
      const only = parts.filter(([c]) => c.checked).map(([c]) => c.value), extra = nota.value.trim();
      await montar(s, { title: t.value.trim(), title2: t2.value.trim(), cta: ct.value.trim(), only });
      if (extra) { abrirChat(); pedir(`El vídeo se acaba de montar con el estilo de ${s.name}. Para este vídeo quiero además: ${extra}`); }
    }) })));
}
let stT = null;
function saveStyle(now) { clearTimeout(stT); const s = S.edit; const go = guard(async () => { await api('PUT', `/styles/${s.id}`, s); S.styles = S.styles.map((x) => (x.id === s.id ? structuredClone(s) : x)); }); if (now) return go(); stT = setTimeout(go, 400); }
function styleEditor() {
  const s = S.edit, F = form(() => S.edit, (fn) => { fn(S.edit); saveStyle(); });
  const up = (kind, accept, label) => h('button', { textContent: label, onclick: () => pick(accept, kind === 'ref', guard(async (fs) => {
    await saveStyle(true);
    for (const f of fs) { modal(h('h2', { textContent: kind === 'ref' ? 'Analizando el vídeo' : 'Subiendo' }), h('p.mu', { textContent: f.name })); try { S.edit = await upload(`/styles/${s.id}/${kind}`, f); } finally { closeModal(); } }
    S.styles = S.styles.map((x) => (x.id === s.id ? structuredClone(S.edit) : x)); if (kind === 'font') await fonts(); refresh('panel'); toast(kind === 'ref' ? 'Referencia guardada. He ajustado el ritmo y el formato.' : 'Guardado');
  })) });
  const cur = selItem();
  return [h('button', { textContent: '‹  Clientes', onclick: guard(async () => { await saveStyle(true); S.edit = null; refresh('panel'); }) }), h('h3', { textContent: 'Cliente' }), F.text('Nombre', 'name'),
    h('textarea', { rows: 3, value: s.notes, placeholder: 'Notas: tono, qué le gusta, qué evitar…', ariaLabel: 'Notas', oninput: (e) => { S.edit.notes = e.target.value; saveStyle(); } }),
    h('h3', { textContent: 'Vídeos de referencia' }), ...s.refs.map((r) => h('div.card', {}, h('b', { textContent: r.name }), h('p.mu.sm', { textContent: `${r.format} · ${r.dur} s · un corte cada ${r.shot} s aprox.` }), h('div', {}, r.colors.map((c) => h('i.sw', { style: { background: c }, title: c }))), S.p.main.length ? h('button.sm', { textContent: 'Comparar', style: { marginRight: '6px' }, onclick: () => comparar(s, r) }) : '', h('button.sm', { textContent: 'Ver fotogramas', onclick: () => modal(h('h2', { textContent: r.name }), h('img', { src: M.styleUrl(s.id, 'referencias', r.sheet), alt: 'Fotogramas del vídeo', style: { maxWidth: '100%', maxHeight: '65vh' } }), h('div.row2', {}, h('button', { textContent: 'Cerrar', onclick: closeModal }))) }))), h('div.row2', {}, up('ref', 'video/*,.mov', 'Añadir vídeos terminados')),
    h('h3', { textContent: 'Copiar del proyecto abierto' }), h('div.stack', {}, h('button.wide', { textContent: 'Usar estos subtítulos', onclick: () => { S.edit.subs = { ...S.p.subStyle }; saveStyle(); refresh('panel'); toast('Subtítulos guardados en el estilo'); } }),
      h('button.wide', { textContent: 'Usar el texto seleccionado como título', disabled: S.sel?.kind !== 'texts' || !cur, onclick: () => { const { id, start, dur, text, text2, anchor: a, hidden, auto, ...st } = selItem(); S.edit.title = st; S.edit.titleDur = +dur.toFixed(1); saveStyle(); toast('Título guardado en el estilo'); } }),
      h('button.wide', { textContent: 'Usar el color del clip seleccionado', disabled: S.sel?.kind !== 'main' || !cur, onclick: () => { S.edit.filter = { ...selItem().filter }; saveStyle(); refresh('panel'); toast('Color guardado en el estilo'); } })),
    h('h3', { textContent: 'Ritmo' }), F.select('Formato', 'format', Object.entries(FMT)), F.check('Quitar silencios', 'cuts.silence'), F.check('Quitar muletillas (eh, mmm)', 'cuts.fillers'), F.range('Pausa máx. (s)', 'cuts.maxPause', 0.1, 1.5, 0.05), F.range('Planos sin voz (s)', 'cuts.brollMax', 0, 10, 0.1),
    F.select('Encuadre', 'zoom.mode', [['none', 'Fijo'], ['alternate', 'Alternar en los cortes'], ['slow', 'Acercar despacio']]), F.range('Acercar %', 'zoom.amount', 0, 40), F.range('Cada (s)', 'zoom.every', 1, 10, 0.1), F.select('Transición', 'transition.type', TRANS),
    h('h3', { textContent: 'Color' }), F.range('Brillo', 'filter.brightness', -50, 50), F.range('Contraste', 'filter.contrast', -50, 50), F.range('Saturación', 'filter.saturation', -100, 100), F.range('Temperatura', 'filter.temp', -100, 100),
    h('h3', { textContent: 'Subtítulos y título' }), F.check('Poner subtítulos', 'subsOn'), F.range('Palabras máx.', 'subs.maxWords', 1, 10), F.range('Título (s)', 'titleDur', 1, 10, 0.5),
    F.check('Subtítulos sin puntos ni comas', 'subs.clean'), F.check('Título en cursiva en la segunda línea', 'title.second.italic'), h('h3', { textContent: 'Llamada final sobre el vídeo' }), F.text('Texto', 'cta.text'), F.range('Duración (s)', 'cta.dur', 0.5, 6, 0.5),
    h('h3', { textContent: 'Logo' }), s.logo.file ? h('p.sm', { textContent: s.logo.file }) : '', h('div.row2', {}, up('logo', 'image/*', s.logo.file ? 'Cambiar logo' : 'Subir logo'), s.logo.file ? h('button', { textContent: 'Quitar', onclick: () => { S.edit.logo.file = ''; saveStyle(); refresh('panel'); } }) : ''), h('div', { style: { height: '8px' } }), F.range('Tamaño %', 'logo.scale', 5, 100, 1, 100), F.range('Horizontal', 'logo.x', -50, 50, 1, 100), F.range('Vertical', 'logo.y', -50, 50, 1, 100),
    h('h3', { textContent: 'Música y tipografía' }), s.music.file ? h('p.sm', { textContent: s.music.file }) : '', h('div.row2', {}, up('music', 'audio/*,.m4a', s.music.file ? 'Cambiar música' : 'Subir música'), up('font', '.ttf,.otf,.woff,.woff2', 'Subir tipografía')), h('div', { style: { height: '8px' } }), F.range('Volumen %', 'music.vol', 0, 100, 1, 100),
    h('h3', { textContent: 'Cierre' }), F.text('Texto final', 'outro.text'), F.range('Duración (s)', 'outro.dur', 1, 6, 0.5), F.color('Fondo', 'outro.bg'), F.color('Texto', 'outro.color'),
    h('h3', {}), h('button.wide.danger', { textContent: 'Quitar este cliente', onclick: () => modal(h('h2', { textContent: `¿Quitar a ${s.name}?` }), h('p.mu', { textContent: M.T.trashStyle }), h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: closeModal }), h('button.pri', { textContent: 'Quitar', onclick: guard(async () => { clearTimeout(stT); await api('DELETE', `/styles/${s.id}`); S.styles = S.styles.filter((x) => x.id !== s.id); S.edit = null; closeModal(); refresh('panel'); }) }))) })];
}
function addText(over = {}) {
  change((p) => { const t = anchor(p, { ...TEXT_DEFAULT, id: uid(), text: 'Escribe aquí', start: S.t, dur: 3, animIn: 'pop', ...over }); delete t.highlight; delete t.highlightMode; p.texts.push(t); S.sel = { kind: 'texts', id: t.id }; });
  setTimeout(() => { const a = $('#insp textarea'); a?.focus(); a?.select(); }, 60);
}

let panelKey = '';
view((w) => {
  if (!S.p) return;
  $('#tabs').replaceChildren(...Object.entries(PANELS).filter(([k]) => k !== 'chat' || canAsk()).map(([k, [n]]) => h(`button${S.tab === k ? '.on' : ''}`, { onclick: () => { S.tab = k; if (k === 'cover' && S.p.cover) { play(false); seek(S.p.cover.t); } redraw(); if (innerWidth <= 980) S.sel = null; refresh(); } }, icon(TABI[k]), n)));
  const el = $('#panel');
  if (w === 'soft' || (w === 'sel' && S.tab !== 'style')) return; // no se pierde el foco al escribir
  if (S.tab === 'chat' && (!canAsk() || chatShown())) { if (!canAsk()) { S.tab = 'media'; refresh('panel'); } return; }
  const key = `${S.tab}${S.edit?.id || ''}`, y = key === panelKey ? el.scrollTop : 0; panelKey = key;
  el.replaceChildren(h('h2', { textContent: PANELS[S.tab][0] }), ...PANELS[S.tab][1]().filter(Boolean)); el.scrollTop = y; marks();
});
function marks() { if (S.tab === 'subs') for (const d of document.querySelectorAll('.sb')) d.classList.toggle('on', S.t >= +d.dataset.s && S.t < +d.dataset.e); }

// ===== inspector =====
let inspKey = '', inspF = null;
view((w) => {
  $('#editor').classList.toggle('sel', !!(S.p && selItem()));
  if (!S.p || w === 'panel') return;
  const el = $('#insp'), i = selItem(), key = i ? S.sel.kind + i.id : `p${S.p.id}`;
  if (w === 'soft' && key === inspKey) { inspF?.sync(); return; }
  if (key === inspKey && el.contains(document.activeElement) && w === 'all') { inspF?.sync(); return; }
  inspKey = key; el.scrollTop = 0;
  if (!i) { inspF = form(() => S.p, (fn, k) => change(fn, k)); el.replaceChildren(h('h2', { textContent: 'Proyecto' }), inspF.color('Color fondo', 'bg'), inspF.select('Fotogramas/s', 'fps', [[24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']], true), h('p.mu', { textContent: 'Selecciona un clip o un texto para ver sus ajustes.' }), h('h3', { textContent: 'Atajos' }), h('p.mu.sm', { style: { whiteSpace: 'pre-line' }, textContent: 'Espacio: reproducir\nS: cortar\nQ / W: recortar hasta el cabezal\nSupr: borrar\nCtrl+C / Ctrl+V: copiar y pegar\nCtrl+D: duplicar\nCtrl+Z: deshacer\nFlechas: fotograma a fotograma\nCtrl + rueda: acercar la línea de tiempo' })); return; }
  const F = (inspF = S.sel.kind === 'subs' ? form(() => S.p.subStyle, (fn, k) => change((p) => fn(p.subStyle), `ss:${k}`)) : itemForm());
  const kind = S.sel.kind, m = S.p.media[i.media];
  if (kind === 'texts' || kind === 'subs') {
    const ta = h('textarea', { rows: 3, value: i.text, ariaLabel: 'Texto', oninput: () => change(() => { const q = selItem(); if (!q) return; kind === 'subs' ? setSubText(q, ta.value.replace(/\n/g, ' ')) : (q.text = ta.value); }, `tx${i.id}`) });
    el.replaceChildren(h('h2', { textContent: kind === 'subs' ? 'Subtítulo' : 'Texto' }), ta, kind === 'subs' ? h('p.mu.sm', { textContent: 'El diseño se aplica a todos los subtítulos.' }) : h('div', { style: { margin: '8px 0 12px' } }, h('input.wide', { value: i.text2 || '', placeholder: 'Segunda línea, con otra tipografía (opcional)', ariaLabel: 'Segunda línea', oninput: (e) => change(() => { const q = selItem(); if (q) q.text2 = e.target.value; }, `t2${i.id}`) })), ...textControls(F, kind === 'subs'), ...(kind === 'texts' ? secondControls(F) : [])); return;
  }
  const out = [h('h2', { textContent: m?.name || 'Fondo de color' })];
  if (kind !== 'audio' && m) out.push(h('h3', { textContent: 'Imagen' }), kind === 'main' ? F.select('Encaje', 'fit', [['cover', 'Llenar'], ['contain', 'Completo'], ['blur', 'Completo con fondo borroso']]) : '', F.range('Tamaño %', 'scale', 5, 400, 1, 100), F.range('Horizontal', 'x', -100, 100, 0.5, 100), F.range('Vertical', 'y', -100, 100, 0.5, 100), F.range('Giro', 'rot', -180, 180), F.range('Opacidad %', 'opacity', 0, 100, 1, 100), F.range('Zoom lento %', 'zoom', -30, 60));
  if (m && m.type !== 'image') out.push(h('h3', { textContent: 'Velocidad y sonido' }), F.select('Velocidad', 'speed', [0.25, 0.5, 0.75, 1, 1.1, 1.25, 1.5, 2, 3, 4].map((v) => [v, `${v}×`]), true), ...(m.hasAudio ? [F.range('Volumen %', 'vol', 0, 200, 1, 100)] : []));
  if (m) out.push(F.range('Entrada (s)', 'fadeIn', 0, 5, 0.1), F.range('Salida (s)', 'fadeOut', 0, 5, 0.1));
  if (kind === 'main') out.push(h('h3', { textContent: 'Transición al empezar' }), F.select('Tipo', 'trans.type', TRANS), F.range('Duración (s)', 'trans.dur', 0.1, 2, 0.1));
  if (kind !== 'audio' && m) out.push(h('h3', { textContent: 'Color' }), F.range('Brillo', 'filter.brightness', -50, 50), F.range('Contraste', 'filter.contrast', -50, 50), F.range('Saturación', 'filter.saturation', -100, 100), kind === 'main' ? F.range('Temperatura', 'filter.temp', -100, 100) : '', kind === 'main' ? h('button.wide', { textContent: 'Aplicar el color a todos los clips', onclick: () => { change((p) => { for (const c of p.main) c.filter = { ...selItem().filter }; }); toast('Color aplicado a todos'); } }) : '');
  el.replaceChildren(...out.filter(Boolean));
});

// ===== herramientas =====
const need = () => { const i = selItem(); if (i) return [S.sel.kind, i]; const c = clipAt(S.p, S.t); return c ? ['main', c] : null; };
const split = () => { let k = need(); if (k && !(S.t > k[1].start && S.t < end(k[1]))) { const c = clipAt(S.p, S.t); k = c && ['main', c]; } if (k) change((p) => { const b = splitItem(p, k[0], k[1].id, S.t); if (b) S.sel = { kind: k[0], id: b.id }; }); };
const del = () => { if (!selItem()) return; const { kind, id } = S.sel; S.sel = null; change((p) => removeItem(p, kind, id)); seek(S.t); };
const cutTo = (side) => { const k = need(); if (!k || !(S.t > k[1].start && S.t < end(k[1]))) return; const st = k[1].start; change((p) => trimItem(p, k[0], k[1].id, side, side === 'l' ? S.t - st : S.t - end(k[1]))); if (side === 'l' && k[0] === 'main') seek(st); };
const copy = () => { const i = selItem(); if (i) S.clipboard = { kind: S.sel.kind, item: structuredClone(i) }; };
const paste = (at = S.t) => { const c = S.clipboard; if (!c || (c.item.media && !S.p.media[c.item.media])) return; change((p) => { const n = structuredClone(c.item); n.id = uid(); delete n.auto; if (c.kind === 'main') { const i = p.main.findIndex((x) => at < x.start + len(x) / 2); p.main.splice(i < 0 ? p.main.length : i, 0, n); } else { n.start = at; if (c.kind !== 'audio') anchor(p, n); p[c.kind].push(n); } S.sel = { kind: c.kind, id: n.id }; }); };
const dup = () => { const i = selItem(); if (!i) return; const k = S.clipboard; copy(); paste(S.sel.kind === 'main' ? end(i) - 0.001 + 0.002 : end(i)); S.clipboard = k; };
view((w) => {
  $('#editor').classList.toggle('sel', !!(S.p && selItem()));
  if (!S.p || w === 'panel') return;
  const b = (ic, t, tip, fn, dis) => h('button', { title: tip, onclick: fn, disabled: !!dis }, icon(ic), t), i = !!selItem(), any = !!S.p.main.length || i;
  $('#tools').replaceChildren(b('split', 'Cortar', 'Cortar por el cabezal (S)', split, !any), b('left', 'Quitar antes', 'Recortar lo de antes del cabezal (Q)', () => cutTo('l'), !any), b('right', 'Quitar después', 'Recortar lo de después del cabezal (W)', () => cutTo('r'), !any), b('copy', 'Duplicar', 'Ctrl+D', dup, !i), b('del', 'Borrar', 'Supr', del, !i), h('hr'),
    b('cutq', 'Quitar silencios', 'Elimina pausas y muletillas de todo el vídeo', cutSilence, !S.p.main.length), b('subs', 'Subtítulos', 'Generar subtítulos automáticos', autoSubs, !S.p.main.length), h('span.grow'),
    h(`button${S.snap ? '.on' : ''}`, { title: 'Imán: pega los clips entre sí', ariaPressed: String(S.snap), onclick: () => { S.snap = !S.snap; refresh('sel'); } }, icon('magnet')), h('button', { title: 'Alejar', onclick: () => TL.zoom(S.px / 1.4) }, icon('minus')), h('input', { id: 'zoom', type: 'range', min: Math.log(4), max: Math.log(400), step: 0.01, value: Math.log(S.px), ariaLabel: 'Ampliar línea de tiempo', oninput: (e) => TL.zoom(Math.exp(e.target.value)) }), h('button', { title: 'Acercar', onclick: () => TL.zoom(S.px * 1.4) }, icon('plus')), h('button', { textContent: 'Ver todo', onclick: TL.zoomFit }));
  const [u, r] = can(); $('#bUndo').disabled = !u; $('#bRedo').disabled = !r;
  if (document.activeElement !== $('#pName')) $('#pName').value = S.p.name; $('#fmt').value = S.p.format; S.onTime();
});
S.onTime = () => { if (!S.p) return; $('#time').textContent = fmtT(S.t); $('#tEnd').textContent = fmtT(totalDur(S.p)); const st = S.playing ? 'pause' : 'play'; if ($('#bPlay').dataset.s !== st) { $('#bPlay').dataset.s = st; $('#bPlay').replaceChildren(icon(st)); } TL.time(); marks(); box(); };

// ===== tocar y mover cosas sobre el vídeo =====
const on = (i) => !i.hidden && S.t >= i.start - 1e-6 && S.t < end(i);
const mctx = document.createElement('canvas').getContext('2d');
function rect(kind, i) {
  if (kind === 'texts') return textBox(mctx, S.p, i, i.text, i.text2); if (kind === 'subs') return textBox(mctx, S.p, S.p.subStyle, i.text);
  const m = S.p.media[i.media]; return m?.w ? clipRect(S.p, i, m.w, m.h, 0, kind === 'main') : null;
}
function box() {
  const i = S.p && selItem(), b = $('#box'); const r = i && !S.playing && S.sel.kind !== 'audio' && on(i) && rect(S.sel.kind, i); b.hidden = !r; if (!r) return;
  const k = S.vk, o = S.sel.kind === 'texts' || S.sel.kind === 'subs' ? (S.sel.kind === 'subs' ? S.p.subStyle.rot : i.rot) : i.rot;
  Object.assign(b.style, { left: `${S.vx + (r.cx - r.w / 2) * k}px`, top: `${S.vy + (r.cy - r.h / 2) * k}px`, width: `${r.w * k}px`, height: `${r.h * k}px`, transform: `rotate(${o || 0}deg)` });
}
function hit(x, y) {
  if (S.tab === 'cover') return null;
  const ins = (r) => r && Math.abs(x - r.cx) < r.w / 2 && Math.abs(y - r.cy) < r.h / 2;
  for (const k of ['texts', 'subs', 'overlays']) { if (k === 'subs' && !S.p.subsOn) continue; for (const i of [...S.p[k]].reverse()) if (on(i) && ins(rect(k, i))) return [k, i]; }
  const c = clipAt(S.p, S.t); return c ? ['main', c] : null;
}
function dragOn(e, mv) { e.preventDefault(); begin(); const m = (x) => { mv(x); redraw(); box(); inspF?.sync(); }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); $('#gx').hidden = $('#gy').hidden = true; finish(); }; addEventListener('pointermove', m); addEventListener('pointerup', u); }
$('#cv').addEventListener('pointerdown', (e) => {
  if (e.button || !S.p) return; const was = S.playing; play(false); if (document.activeElement?.blur) document.activeElement.blur();
  const r = $('#cv').getBoundingClientRect(), t = hit((e.clientX - r.left) / S.vk, (e.clientY - r.top) / S.vk);
  if (!t) return TL.select(null); if (was && t[0] === 'main') return;
  const same = S.sel?.id === t[1].id; if (!same) TL.select(t[0], t[1].id);
  const o = t[0] === 'subs' ? S.p.subStyle : t[1], x0 = o.x, y0 = o.y, c = t[0] === 'texts' || t[0] === 'subs' ? 0.5 : 0; let mvd = false;
  if (t[0] === 'main' && !same) return; // el primer toque solo selecciona el vídeo de fondo
  dragOn(e, (ev) => {
    const dx = (ev.clientX - e.clientX) / S.vk / S.p.width, dy = (ev.clientY - e.clientY) / S.vk / S.p.height; if (!mvd && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; mvd = true;
    let nx = x0 + dx, ny = y0 + dy; const sx = Math.abs(nx - c) < 0.012, sy = Math.abs(ny - c) < 0.008; if (sx) nx = c; if (sy) ny = c; o.x = nx; o.y = ny;
    Object.assign($('#gx').style, { left: `${S.vx + (S.p.width * S.vk) / 2}px`, top: `${S.vy}px`, height: `${S.p.height * S.vk}px` }); Object.assign($('#gy').style, { top: `${S.vy + (S.p.height * S.vk) / 2}px`, left: `${S.vx}px`, width: `${S.p.width * S.vk}px` }); $('#gx').hidden = !sx; $('#gy').hidden = !sy;
  });
});
$('#cv').addEventListener('dblclick', () => { if (['texts', 'subs'].includes(S.sel?.kind)) { const a = $('#insp textarea'); a?.focus(); a?.select(); } });
$('#box i').addEventListener('pointerdown', (e) => {
  const i = selItem(); if (!i) return; e.stopPropagation(); const r = rect(S.sel.kind, i), v = $('#view').getBoundingClientRect(), cx = v.left + S.vx + r.cx * S.vk, cy = v.top + S.vy + r.cy * S.vk;
  const d0 = Math.hypot(e.clientX - cx, e.clientY - cy), tx = ['texts', 'subs'].includes(S.sel.kind), o = S.sel.kind === 'subs' ? S.p.subStyle : i, k = tx ? 'size' : 'scale', v0 = o[k];
  dragOn(e, (ev) => { const q = Math.max(0.05, Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0); o[k] = tx ? Math.round(Math.max(12, Math.min(400, v0 * q))) : +Math.max(0.03, Math.min(6, v0 * q)).toFixed(3); });
});

// ===== exportar =====
function exportar() {
  if (!totalDur(S.p)) return toast('Añade algún clip antes de exportar', true); play(false);
  const q = h('select', {}, [[1080, 'Alta (1080p), para publicar'], [720, 'Media (720p), más ligera'], [1440, 'Muy alta (1440p)']].map(([v, t]) => h('option', { value: v, textContent: t }))), n = h('input', { type: 'checkbox', checked: true });
  modal(h('h2', { textContent: 'Exportar vídeo' }), h('p.mu', { textContent: `${fmtT(totalDur(S.p))} · ${FMT[S.p.format]} · MP4` }), h('div.f', {}, h('label', { textContent: 'Calidad' }), q), h('label.chk', {}, n, 'Igualar el volumen al de redes sociales'), h('div.row2', {}, h('button', { textContent: 'Cancelar', onclick: closeModal }), h('button.pri', { textContent: 'Exportar', onclick: guard(async () => {
    const r = await runJob('Exportando', 'POST', `/projects/${S.p.id}/export`, { size: +q.value, normalize: n.checked });
    modal(h('h2', { textContent: 'Tu vídeo está listo' }), h('video', { src: r.url, controls: true }), h('p.mu.sm', { textContent: r.path, style: { wordBreak: 'break-all' } }), h('div.row2', {}, h('button', { textContent: 'Cerrar', onclick: closeModal }), h('button.pri', { textContent: M.T.save, onclick: guard(() => M.saveExport(r, S.p.id)) })));
  }) })));
}

// ===== barra superior y teclado =====
for (const [id, ic, fn] of [['bHome', 'home', guard(home)], ['bUndo', 'undo', undo], ['bRedo', 'redo', redo]]) { $(`#${id}`).append(icon(ic)); $(`#${id}`).onclick = fn; }
$('#bPlay').onclick = () => play(); $('#bExport').onclick = exportar;
$('#pName').oninput = (e) => change((p) => { p.name = e.target.value || 'Sin título'; }, 'name');
$('#fmt').append(...Object.entries(FMT).map(([v, t]) => h('option', { value: v, textContent: t })));
$('#fmt').onchange = (e) => { change((p) => { p.format = e.target.value; [p.width, p.height] = FORMATS[p.format]; }); e.target.blur(); };
addEventListener('keydown', (e) => {
  if (!S.p) return;
  if (!$('#modal').hidden) return;
  const el = e.target, typing = el.matches('textarea,input:not([type=range]):not([type=checkbox]),select'), c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (typing) { if (e.key === 'Escape') el.blur(); return; }
  const go = (fn) => { e.preventDefault(); fn(); };
  if (c && k === 'z') return go(e.shiftKey ? redo : undo); if (c && k === 'y') return go(redo); if (c && k === 'b') return go(split); if (c && k === 'c') return go(copy); if (c && k === 'v') return go(() => paste()); if (c && k === 'd') return go(dup); if (c && k === 's') return go(() => flush()); if (c && k === 'x') return go(() => { copy(); del(); }); if (c) return;
  if (k === ' ') return go(() => { if (el.blur) el.blur(); play(); }); if (k === 's') return go(split); if (k === 'q') return go(() => cutTo('l')); if (k === 'w') return go(() => cutTo('r')); if (k === 'delete' || k === 'backspace') return go(del);
  const f = (e.shiftKey ? 1 : 1 / S.p.fps); if (k === 'arrowleft' && el.type !== 'range') return go(() => { play(false); seek(S.t - f); }); if (k === 'arrowright' && el.type !== 'range') return go(() => { play(false); seek(S.t + f); });
  if (k === 'home') return go(() => seek(0)); if (k === 'end') return go(() => seek(totalDur(S.p))); if (k === '+') return go(() => TL.zoom(S.px * 1.4)); if (k === '-') return go(() => TL.zoom(S.px / 1.4)); if (k === 'escape') TL.select(null);
});

// Claude ha cambiado el proyecto desde fuera: se recarga solo.
const reload = async (id) => {
  if (S.p?.id !== id) return;
  if (busy() || !$('#modal').hidden) return void setTimeout(() => reload(id), 1000); // en mitad de algo: se espera
  const p = await api('GET', `/projects/${id}`).catch(() => null); if (!p || S.p?.id !== id || p.rev <= S.p.rev || busy()) return;
  S.words = await api('GET', `/projects/${id}/words`); setProject(p, true); toast('Proyecto actualizado con cambios nuevos');
};
listen((id) => (id === 'medios' ? refresh('panel') : reload(id)), (d) => {
  if (d.type === 'aviso') toast(d.text, true);
  if (d.type === 'estilos' && S.p && !S.edit) api('GET', '/styles').then((l) => { S.styles = l; refresh('panel'); });
  if (d.type === 'nube') { const m = S.p?.id === d.pid && S.p.media[d.mid]; if (m) { m.nube = { ...m.nube, ...d.add }; dirty(); } else M.noteCloud(d.pid, d.mid, d.add); } // copia ligera guardada
});

fonts();
setup({ listenVoice, cutSilence: quitarSilencios, montar, saveStyle: async (s) => { await api('PUT', `/styles/${s.id}`, s); S.styles = S.styles.map((x) => (x.id === s.id ? s : x)); if (S.edit?.id === s.id) S.edit = structuredClone(s); refresh('panel'); } });
const first = decodeURIComponent(location.hash.slice(1));
guard(async () => { if (first) { try { return await open(first); } catch { /* ya no existe */ } } await home(); })();
window.__S = S;
