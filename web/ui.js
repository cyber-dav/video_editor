// Controles reutilizables.
import { h, S, change, selItem } from './core.js';
import { FONTS } from '/shared/fonts.js';
export const customFonts = [];

const path = (o, k) => k.split('.').reduce((a, x) => a?.[x], o);
const put = (o, k, v) => { const ks = k.split('.'), l = ks.pop(); ks.reduce((a, x) => (a[x] ??= {}), o)[l] = v; };
/** Editor de un objeto: get() lo devuelve siempre actualizado; set() guarda el cambio. */
export function form(get, set) {
  const live = [];
  const f = (label, ...kids) => h('div.f', {}, h('label', { textContent: label }), kids.length > 1 ? h('div.r', {}, ...kids) : kids[0]);
  const api = {
    sync() { for (const x of live) x(); },
    range(label, k, min, max, step = 1, mul = 1) {
      const r = h('input', { type: 'range', min, max, step, ariaLabel: label }), n = h('input', { type: 'number', min, max, step, ariaLabel: label });
      const up = (v) => { v = Number(v); if (Number.isFinite(v)) set((o) => put(o, k, v / mul), k); };
      r.addEventListener('input', () => { n.value = r.value; up(r.value); }); n.addEventListener('change', () => up(Math.min(max, Math.max(min, n.value))));
      live.push(() => { const v = +((path(get(), k) ?? 0) * mul).toFixed(2); if (document.activeElement !== n) n.value = v; r.value = v; }); live.at(-1)();
      return f(label, r, n);
    },
    color(label, k, optional) {
      const c = h('input', { type: 'color', ariaLabel: label, oninput: () => set((o) => put(o, k, c.value), k) });
      const on = optional && h('input', { type: 'checkbox', ariaLabel: `Activar ${label}`, onchange: () => set((o) => put(o, k, on.checked ? c.value : ''), k) });
      live.push(() => { const v = path(get(), k); if (v) c.value = v; if (on) on.checked = !!v; }); live.at(-1)();
      return f(label, ...(on ? [on, c] : [c]));
    },
    select(label, k, opts, num) {
      const s = h('select', { ariaLabel: label, onchange: () => set((o) => put(o, k, num ? +s.value : s.value), k) }, opts.map(([v, t]) => h('option', { value: v, textContent: t })));
      live.push(() => { s.value = path(get(), k); }); live.at(-1)();
      return f(label, s);
    },
    check(label, k, on = true, off = false) {
      const c = h('input', { type: 'checkbox', onchange: () => set((o) => put(o, k, c.checked ? on : off), k) });
      live.push(() => { c.checked = path(get(), k) === on; }); live.at(-1)();
      return h('label.chk', {}, c, label);
    },
    seg(label, k, opts) {
      const b = opts.map(([v, t]) => h('button', { textContent: t, onclick: () => { set((o) => put(o, k, v), k); api.sync(); } }));
      live.push(() => b.forEach((x, i) => x.classList.toggle('on', path(get(), k) === opts[i][0]))); live.at(-1)();
      return f(label, h('div.seg', {}, b));
    },
    text(label, k) {
      const i = h('input', { type: 'text', ariaLabel: label, oninput: () => set((o) => put(o, k, i.value), k) });
      live.push(() => { if (document.activeElement !== i) i.value = path(get(), k) ?? ''; }); live.at(-1)();
      return f(label, i);
    },
  };
  return api;
}
export const itemForm = () => form(selItem, (fn, k) => change(() => { const i = selItem(); if (i) fn(i); }, `${S.sel.id}:${k}`));

const fontOpts = () => [...Object.keys(FONTS), ...customFonts].map((x) => [x, x]);
export const ANIM = [['none', 'Ninguna'], ['pop', 'Rebote'], ['fade', 'Aparecer'], ['up', 'Desde abajo'], ['left', 'Desde la izquierda'], ['zoom', 'Acercar'], ['type', 'Máquina de escribir']];
export function textControls(F, sub) {
  return [
    F.select('Tipografía', 'font', fontOpts()), F.select('Grosor', 'weight', [[400, 'Normal'], [700, 'Negrita'], [800, 'Extra'], [900, 'Máxima']], true),
    F.range('Tamaño', 'size', 20, 260), F.color('Color', 'color'), F.check('Todo en mayúsculas', 'upper'), F.check('Cursiva (si la tipografía la tiene)', 'italic'), ...(sub ? [F.check('Sin puntos ni comas', 'clean')] : []),
    F.seg('Alinear', 'align', [['left', 'Izq.'], ['center', 'Centro'], ['right', 'Der.']]),
    h('h3', { textContent: 'Borde, sombra y fondo' }),
    F.range('Borde', 'strokeW', 0, 40), F.color('Color borde', 'stroke'), F.range('Sombra', 'shadow', 0, 100, 1, 100), F.color('Fondo', 'bg', true), F.range('Esquinas', 'radius', 0, 80), F.range('Margen', 'pad', 0, 80),
    ...(sub ? [h('h3', { textContent: 'Palabra que se está diciendo' }), F.select('Resaltar', 'highlightMode', [['none', 'No'], ['color', 'Cambiar color'], ['box', 'Caja detrás']]), F.color('Color', 'highlight')] : []),
    h('h3', { textContent: 'Posición y animación' }),
    F.range('Horizontal', 'x', 0, 100, 0.5, 100), F.range('Vertical', 'y', 0, 100, 0.5, 100), F.range('Ancho máx.', 'maxW', 20, 100, 1, 100), F.range('Interlineado', 'lineH', 80, 180, 1, 100), F.range('Espaciado', 'spacing', -5, 30), F.range('Giro', 'rot', -180, 180),
    F.select('Entrada', 'animIn', ANIM), F.select('Salida', 'animOut', ANIM.slice(0, -1)),
  ];
}
export const secondControls = (F) => [h('h3', { textContent: 'Segunda línea' }), F.select('Tipografía', 'second.font', fontOpts()), F.range('Tamaño', 'second.size', 20, 260), F.check('Cursiva', 'second.italic'), F.check('Mayúsculas', 'second.upper'), F.range('Separación', 'second.gap', -40, 80), F.range('Aparece a los (s)', 'second.delay', 0, 3, 0.1)];
const base = { italic: false, strokeW: 0, bg: '', shadow: 0, upper: false, spacing: 0, radius: 18, pad: 18, stroke: '#000000' };
export const LOOKS = [
  { ...base, font: 'Montserrat', weight: 800, color: '#ffffff', strokeW: 10, shadow: 0.4, highlight: '#ffe14d', highlightMode: 'color' },
  { ...base, font: 'Anton', weight: 400, color: '#ffffff', upper: true, shadow: 0.6, highlight: '#ff6a3d', highlightMode: 'color' },
  { ...base, font: 'Poppins', weight: 700, color: '#ffffff', shadow: 0.3, highlight: '#6c4cff', highlightMode: 'box' },
  { ...base, font: 'Inter', weight: 700, color: '#111111', bg: '#ffffff', highlight: '#e0431b', highlightMode: 'color' },
  { ...base, font: 'Inter', weight: 700, color: '#ffffff', bg: '#111111', highlight: '#ffffff', highlightMode: 'none' },
  { ...base, font: 'Archivo Black', weight: 400, color: '#ffe14d', upper: true, strokeW: 16, highlight: '#ffffff', highlightMode: 'color' },
  { ...base, font: 'Playfair Display', weight: 700, color: '#ffffff', shadow: 0.5, highlight: '#f3cfa2', highlightMode: 'color' },
  { ...base, font: 'Bangers', weight: 400, color: '#ffffff', strokeW: 14, spacing: 2, highlight: '#49e07a', highlightMode: 'color' },
  { ...base, font: 'DM Serif Display', weight: 400, color: '#ffffff', shadow: 0.4, highlight: '#ffd9c9', highlightMode: 'none' },
  { ...base, font: 'Caveat', weight: 700, color: '#ffffff', shadow: 0.5, highlight: '#ffe14d', highlightMode: 'color' },
];
