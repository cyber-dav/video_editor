// Chat con Claude dentro del editor: lee el proyecto, mira los fotogramas y hace los cambios que se le piden.
import { S, $, h, backTo, change, closeModal, mark, modal, refresh, selItem, toast } from './core.js';
import * as M from './motor.js';
import { FONTS } from '/shared/fonts.js';
import { aplicar, MANUAL, resumen } from '/shared/asistente.js';
import { totalDur } from '/shared/model.js';
import { customFonts } from './ui.js';

let cl = null, acts = {}, ctl = null; // cl: acceso a Claude (null si aquí no se puede)
const charlas = new Map(); // proyecto -> mensajes de esta sesión
export const canAsk = () => !!cl?.tools;
export const ai = () => cl;
export async function setup(a) { acts = a; cl = await M.claude(); if (cl) refresh('panel'); }

export const fallo = (e) => ({
  not_granted: 'No has dado permiso para usar Claude aquí. Vuelve a abrir la página y acepta cuando lo pregunte.', sampling_disabled: 'Claude no está disponible en tu cuenta para esta página.',
  rate_limited: e.reason === 'usage_limit' ? 'Has llegado al límite de uso de tu cuenta de Claude. Espera a que se renueve.' : 'Demasiadas peticiones seguidas. Espera un minuto y vuelve a probar.', session_expired: 'Tu sesión de Claude ha caducado. Vuelve a entrar en claude.ai.',
  refused: 'Claude no puede hacer esa petición. Prueba a pedirlo de otra forma.', prompt_too_large: 'El proyecto es demasiado largo para leerlo de una vez. Divídelo en dos.',
}[e?.code] || (e?.code ? 'Se ha cortado la conexión con Claude. Vuelve a intentarlo.' : e?.message || 'Se ha cancelado'));
export const momentos = (n) => { const d = totalDur(S.p); return Array.from({ length: n }, (_, i) => +(((i + 0.5) * d) / n).toFixed(2)); };

const confirmar = (titulo, detalle) => new Promise((ok) => { const r = (v) => { closeModal(); ok(v); }; modal(h('h2', { textContent: titulo }), h('p.mu', { textContent: detalle }), h('div.row2', {}, h('button', { textContent: 'No', onclick: () => r(false) }), h('button.pri', { textContent: 'Sí, guardar', onclick: () => r(true) }))); });

function herramientas(pid, paso, señal) {
  const mio = () => { if (señal.aborted) throw new Error('La persona ha parado la petición'); if (S.p?.id !== pid) throw new Error('La persona ha cerrado este proyecto. No sigas.'); };
  const cliente = (x) => { const s = S.styles.find((q) => q.id === x || q.name.toLowerCase() === String(x).toLowerCase()); if (!s) throw new Error(`No existe ese cliente. Hay: ${S.styles.map((q) => q.name).join(', ') || 'ninguno'}`); return s; };
  const T = (name, description, properties, required, texto, fn) => ({ name, description, inputSchema: { type: 'object', properties, required }, execute: async (i) => { mio(); paso(texto); const r = await fn(i || {}); return r; } });
  const str = { type: 'string' };
  return [
    T('editar', 'Aplica una lista de cambios al proyecto. Devuelve lo hecho, los errores y el proyecto actualizado.', { cambios: { type: 'array', items: { type: 'object', properties: { op: str }, required: ['op'] } } }, ['cambios'], 'Haciendo los cambios', ({ cambios }) => {
      let r; const q = structuredClone(S.p); r = aplicar(q, cambios, { words: S.words, fonts: [...Object.keys(FONTS), ...customFonts] }); if (r.hecho.length) change((p) => Object.assign(p, q)); return { ...r, proyecto: resumen(S.p, S.words).slice(0, 24000) };
    }),
    T('escuchar', 'Transcribe la voz de los clips. Hace falta antes de leer lo que se dice, crear subtítulos o quitar frases. Devuelve el proyecto con el guion.', {}, [], 'Escuchando los clips', async () => { await acts.listenVoice(); mio(); return resumen(S.p, S.words).slice(0, 24000); }),
    T('quitar_silencios', 'Quita pausas y muletillas de todo el vídeo y pone al día los subtítulos si los hay. Devuelve los segundos quitados.', {}, [], 'Quitando silencios', async () => { const d = await acts.cutSilence(); return { quitados: +d.toFixed(2), proyecto: resumen(S.p, S.words).slice(0, 24000) }; }),
    T('montar', 'Monta el vídeo entero con el estilo guardado de un cliente: ritmo, encuadres, color, subtítulos, título, logo, música y llamada final. Úsala cuando pidan montar o aplicar el estilo de un cliente, no para cambios sueltos.', { cliente: str, titulo: str, titulo2: str, llamada: str, partes: { type: 'array', items: { enum: ['cuts', 'look', 'subs', 'extras', 'format'] }, description: 'Si se omite, todas' } }, ['cliente'], 'Montando el vídeo', async (i) => {
      const s = cliente(i.cliente); await acts.montar(s, { title: String(i.titulo || ''), title2: String(i.titulo2 || ''), cta: i.llamada === undefined ? s.cta.text : String(i.llamada), only: i.partes?.length ? i.partes : ['cuts', 'look', 'subs', 'extras', 'format'] }); return resumen(S.p, S.words).slice(0, 24000);
    }),
    T('guardar_en_cliente', 'Guarda en el estilo de un cliente el diseño actual de los subtítulos, un texto como título o una nota sobre sus gustos. Solo si la persona pide que se recuerde para otros vídeos.', { cliente: str, subtitulos: { type: 'boolean' }, id_titulo: str, nota: str }, ['cliente'], 'Guardando en el cliente', async (i) => {
      const s = structuredClone(cliente(i.cliente)), que = [], t = i.id_titulo && S.p.texts.find((x) => x.id === i.id_titulo); if (i.subtitulos) { s.subs = { ...S.p.subStyle }; que.push('el diseño de los subtítulos'); }
      if (t) { const { id, start, dur, text, text2, anchor, hidden, auto, ...st } = t; s.title = st; que.push('el diseño del título'); } if (i.nota) { s.notes = `${s.notes ? `${s.notes}\n` : ''}${String(i.nota).slice(0, 500)}`; que.push(`la nota "${String(i.nota).slice(0, 500)}"`); }
      if (!que.length) throw new Error('No hay nada que guardar'); if (!(await confirmar(`¿Guardar en el estilo de ${s.name}?`, `Guardaré ${que.join(', ')}. Se usará en sus próximos vídeos.`))) return 'La persona ha dicho que no'; await acts.saveStyle(s); return 'Guardado';
    }),
  ];
}

const limpio = (s) => { const { rev, updated, media, ...q } = JSON.parse(s); return JSON.stringify(q); }; // el guardado y las copias ligeras no son cambios

export async function pedir(texto) {
  texto = texto.trim(); if (!texto || ctl || !S.p) return; if (!canAsk()) return toast('Aquí no puedo hablar con Claude. Abre el editor desde claude.ai.', true);
  const pid = S.p.id, log = charlas.get(pid) || []; charlas.set(pid, log); const antes = mark(), r = { role: 'assistant', content: '', pasos: [], vivo: true }; log.push({ role: 'user', content: texto }, r);
  const mia = (ctl = new AbortController()), paso = (t) => { if (r.pasos.at(-1) !== t) r.pasos.push(t); pinta(); }; pinta();
  try {
    let images; if (cl.images && S.p.main.length) { paso('Mirando el vídeo'); images = await M.sheet(S.p, momentos(12)).then((b) => [b], () => undefined); }
    const estilos = S.styles.map((s) => `- ${s.name}: formato ${s.format}, llamada final "${s.cta.text}"${s.notes ? `, notas: ${s.notes.slice(0, 1500)}` : ''}`).join('\n'), i = selItem();
    const viejos = log.slice(0, -2).filter((m) => m.content).slice(-12).map(({ role, content }) => ({ role, content }));
    const ahora = `${resumen(S.p, S.words)}\n\nClientes con estilo guardado:\n${estilos || '(ninguno)'}\n\nTipografías: ${[...Object.keys(FONTS), ...customFonts].join(', ')}\nEl cabezal está en ${S.t.toFixed(2)} s${i ? ` y está seleccionado el elemento ${i.id}` : ''}.${images ? '\nLa imagen adjunta son 12 fotogramas del vídeo tal como está ahora, con su segundo debajo.' : ''}\n\nPETICIÓN: ${texto}`;
    paso('Pensando'); if (mia.signal.aborted) throw { code: 'cancelled' };
    const x = await cl.ask([{ role: 'user', content: MANUAL }, ...viejos, { role: 'user', content: ahora }], { signal: mia.signal, tools: herramientas(pid, paso, mia.signal), ...(images ? { images } : {}), onText: ({ text }) => { r.content = text; pinta(); } });
    r.content = x.text.split(/\n\n+/).slice(-3).join('\n\n');
  } catch (e) { if (e?.code === 'cancelled') r.content = `${e.text ? `${e.text}\n\n` : ''}Parado.`; else { console.warn('chat', e?.code || e); r.content = e?.text || ''; r.error = fallo(e); } }
  r.vivo = false; ctl = null; if (S.p?.id === pid && limpio(mark()) !== limpio(antes)) r.antes = antes; pinta();
}

// ---- panel ----
const lista = h('div.log', { role: 'log' }), caja = h('textarea', { rows: 2, placeholder: 'Pide un cambio…', ariaLabel: 'Pide un cambio a Claude' }), boton = h('button.pri', {}), raiz = h('div.chat', {}, lista, h('div.pide', {}, caja, boton));
const enviar = () => { if (ctl) return ctl.abort(); const t = caja.value; if (!t.trim()) return caja.focus(); caja.value = ''; pedir(t); };
boton.onclick = enviar; caja.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!ctl) enviar(); } });
function pinta() {
  const log = charlas.get(S.p?.id) || [], abajo = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 60; boton.textContent = ctl ? 'Parar' : 'Enviar';
  const ideas = [S.styles[0] && `Monta el vídeo al estilo de ${S.styles[0].name}`, 'Quita los silencios y pon subtítulos', 'Propón un título que enganche para los primeros segundos', 'Hazlo más dinámico'].filter(Boolean);
  lista.replaceChildren(...(log.length ? log.map((m) => h(`div.msg.${m.role === 'user' ? 'yo' : 'cl'}`, {}, m.vivo || m.error ? h('ul', {}, (m.pasos || []).map((t, i, a) => h(`li${m.vivo && i === a.length - 1 ? '.ya' : ''}`, { textContent: t }))) : '', m.content ? h('p', { textContent: m.content }) : '', m.error ? h('p.er', { textContent: m.error }) : '',
    m.antes ? h('button.sm', { textContent: 'Volver a como estaba antes', onclick: () => { backTo(m.antes); delete m.antes; pinta(); toast('He dejado el vídeo como estaba. Con Deshacer recuperas los cambios.'); } }) : '')) : [h('p.mu', { textContent: 'Escribe qué quieres cambiar y Claude lo hace sobre la línea de tiempo.' }), ...ideas.map((t) => h('button.wide', { textContent: t, onclick: () => pedir(t) })), h('p.mu.sm', { textContent: 'Claude lee lo que se dice en el vídeo y ve unos fotogramas. Gasta del uso de tu cuenta de Claude.' })]));
  if (log.length && abajo) lista.scrollTop = lista.scrollHeight;
}
export const chatShown = () => raiz.isConnected && $('#panel').contains(raiz) && raiz.dataset.p === S.p.id;
export function chatPanel() { raiz.dataset.p = S.p.id; pinta(); requestAnimationFrame(() => { if (charlas.get(S.p?.id)?.length) lista.scrollTop = lista.scrollHeight; else lista.scrollTop = 0; }); return [raiz]; }
export function abrirChat() { S.tab = 'chat'; if (innerWidth <= 980) S.sel = null; refresh(); }
