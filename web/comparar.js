// Referencia y vídeo propio, uno al lado del otro: ritmo, datos y fotogramas.
import { S, h, closeModal, modal } from './core.js';
import * as M from './motor.js';
import { totalDur } from '/shared/model.js';
import { abrirChat, canAsk, momentos, pedir } from './asistente.js';

/** Cambios de plano que se notan a la vista: otro clip u otro encuadre (un salto dentro del mismo plano no cuenta, igual que en la referencia). */
export const planos = (p) => p.main.filter((c, i) => { const a = p.main[i - 1]; return a && (c.media !== a.media || Math.abs(c.scale - a.scale) > 0.03); }).map((c) => c.start);
const n1 = (x) => x.toFixed(1).replace('.', ',');

export function comparar(s, r) {
  const dur = totalDur(S.p), mios = planos(S.p), cada = dur / (mios.length + 1), max = Math.max(dur, r.dur), dif = cada / r.shot;
  const barra = (cs, d) => h('div.ritmo', { style: { width: `${(d / max) * 100}%` } }, [0, ...cs].map((t, i, a) => h('i', { style: { width: `${(((a[i + 1] ?? d) - t) / d) * 100}%` } })));
  const img = (src, alt) => h('img', { src, alt }), mia = h('div.hoja', {}, h('p.mu.sm', { textContent: 'Sacando fotogramas…' }));
  const frase = dif > 1.25 ? `Tu vídeo va más lento: cambia de plano cada ${n1(cada)} s y la referencia cada ${n1(r.shot)} s.` : dif < 0.8 ? `Tu vídeo va más rápido: cambia de plano cada ${n1(cada)} s y la referencia cada ${n1(r.shot)} s.` : `El ritmo es parecido: un cambio de plano cada ${n1(cada)} s, y en la referencia cada ${n1(r.shot)} s.`;
  const col = (t, f, d, cs, hoja) => h('section', {}, h('h3', { textContent: t }), h('p.mu.sm', { textContent: `${f} · ${n1(d)} s · ${cs.length} ${cs.length === 1 ? 'cambio' : 'cambios'} de plano` }), barra(cs, d), hoja);
  const d = modal(h('h2', { textContent: `Comparar con ${s.name}` }), h('p', { textContent: frase }), h('div.dos', {}, col(`Referencia: ${r.name}`, r.format, r.dur, r.cuts, h('div.hoja', {}, img(M.styleUrl(s.id, 'referencias', r.sheet), 'Fotogramas de la referencia'))), col('Tu vídeo', S.p.format, dur, mios, mia)),
    h('div.row2', {}, h('button', { textContent: 'Cerrar', onclick: closeModal }), canAsk() ? h('button.pri', { textContent: 'Acercarlo a la referencia', onclick: () => { closeModal(); abrirChat(); pedir(`Acerca el ritmo de este vídeo al de la referencia "${r.name}" de ${s.name}. La referencia dura ${r.dur} s, es ${r.format} y cambia de plano cada ${r.shot} s, en los segundos ${r.cuts.slice(0, 60).join(', ') || '(ninguno)'}. El mío cambia de plano cada ${cada.toFixed(1)} s. Usa cortes entre frases, cambios de encuadre y los clips que ya hay, sin quitar nada importante de lo que se dice.`); } }) : ''));
  d.classList.add('ancho');
  M.sheet(S.p, momentos(24)).then((b) => { const u = URL.createObjectURL(b), i = img(u, 'Fotogramas de tu vídeo'); i.onload = () => URL.revokeObjectURL(u); mia.replaceChildren(i); }, () => mia.replaceChildren(h('p.mu.sm', { textContent: 'No he podido sacar los fotogramas de tu vídeo.' })));
}
