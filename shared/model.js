// Modelo de proyecto. Lo usan el navegador, el servidor y la línea de comandos.
export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const MIN = 0.1; // duración mínima de un clip, en segundos

export const FORMATS = {
  '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080],
};

export const TEXT_DEFAULT = {
  font: 'Montserrat', weight: 800, size: 78, color: '#ffffff', stroke: '#000000', strokeW: 0,
  shadow: 0.5, bg: '', bgOpacity: 1, radius: 18, pad: 18, upper: false, align: 'center', spacing: 0, lineH: 1.15,
  x: 0.5, y: 0.5, maxW: 0.86, rot: 0, opacity: 1, animIn: 'none', animOut: 'none', italic: false,
  // segunda línea opcional (item.text2) con su propia tipografía, debajo de la primera
  second: { font: 'Instrument Serif', weight: 400, italic: true, upper: false, size: 92, spacing: -2, gap: 0, delay: 0.7, animIn: 'type' },
};
export const SUB_DEFAULT = {
  ...TEXT_DEFAULT, size: 72, y: 0.72, strokeW: 10, shadow: 0.4, maxW: 0.82, animIn: 'pop',
  highlight: '#ffe14d', highlightMode: 'color', maxWords: 4, maxChars: 24, clean: false,
};
export const FILTER_DEFAULT = { brightness: 0, contrast: 0, saturation: 0, temp: 0 };

export function newProject(name = 'Proyecto sin título', format = '9:16') {
  const [width, height] = FORMATS[format];
  return {
    id: uid(), name, client: '', format, width, height, fps: 30, rev: 0, bg: '#000000',
    media: {}, main: [], overlays: [], texts: [], subs: [], audio: [],
    subStyle: { ...SUB_DEFAULT }, subsOn: true, created: Date.now(), updated: Date.now(),
  };
}

export function newClip(media, over = {}) {
  return {
    id: uid(), media: media.id, in: 0, dur: media.type === 'image' ? 3 : media.dur, speed: 1, vol: 1,
    x: 0, y: 0, scale: 1, rot: 0, opacity: 1, fit: 'cover', zoom: 0, filter: { ...FILTER_DEFAULT },
    trans: { type: 'none', dur: 0.4 }, fadeIn: 0, fadeOut: 0, start: 0, ...over,
  };
}

export const len = (c) => (c.speed ? c.dur / c.speed : c.dur); // duración en la línea de tiempo
export const end = (c) => c.start + len(c);
export const mainDur = (p) => p.main.reduce((a, c) => a + len(c), 0);
export function totalDur(p) {
  let d = mainDur(p);
  for (const k of ['overlays', 'texts', 'audio']) for (const i of p[k]) if (!i.hidden) d = Math.max(d, end(i));
  return d;
}

// Los textos, subtítulos y superposiciones van "enganchados" al clip principal que tienen
// debajo: si cortas o mueves el vídeo, ellos se mueven con él.
const ANCHORED = ['overlays', 'texts', 'subs'];

export function clipAt(p, t) {
  return p.main.find((c) => t >= c.start - 1e-6 && t < end(c) - 1e-6) || null;
}
export function anchor(p, item) {
  const c = clipAt(p, item.start);
  item.anchor = c ? { clip: c.id, src: c.in + (item.start - c.start) * c.speed } : null;
  item.hidden = false;
  return item;
}
export function relayout(p) {
  let t = 0;
  const by = {};
  for (const c of p.main) { c.start = t; t += len(c); by[c.id] = c; }
  for (const k of ANCHORED) {
    for (const i of p[k]) {
      if (!i.anchor) continue;
      const c = by[i.anchor.clip];
      if (!c) { i.anchor = null; anchor(p, i); continue; }
      i.start = c.start + (i.anchor.src - c.in) / c.speed;
      i.hidden = i.anchor.src < c.in - 1e-3 || i.anchor.src >= c.in + c.dur - 1e-3;
    }
  }
  p.subs.sort((a, b) => a.start - b.start);
  return p;
}

export function insertClip(p, clip, index = p.main.length) {
  p.main.splice(index, 0, clip);
  return relayout(p);
}

/** Corta un elemento en el instante t. Devuelve la segunda mitad (o null si no se puede). */
export function splitItem(p, kind, id, t) {
  const arr = p[kind];
  const i = arr.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const a = arr[i];
  const at = (t - a.start) * (a.speed || 1);
  if (at < MIN || a.dur - at < MIN) return null;
  const b = structuredClone(a);
  b.id = uid();
  b.start = t;
  b.dur = a.dur - at;
  a.dur = at;
  if ('in' in a) b.in = a.in + at;
  if ('fadeOut' in a) { a.fadeOut = 0; b.fadeIn = 0; }
  if (b.trans) b.trans = { ...b.trans, type: 'none' };
  arr.splice(i + 1, 0, b);
  if (kind === 'main') {
    for (const k of ANCHORED) for (const x of p[k]) {
      if (x.anchor?.clip === a.id && x.anchor.src >= b.in - 1e-6) x.anchor.clip = b.id;
    }
  } else if (ANCHORED.includes(kind)) {
    anchor(p, b);
    if (kind === 'subs' && a.words) {
      const w = a.words;
      a.words = w.filter((x) => x.s < at);
      b.words = w.filter((x) => x.s >= at).map((x) => ({ ...x, s: x.s - at, e: x.e - at }));
      if (!a.words.length || !b.words.length) { a.words = b.words = null; }
      else { a.text = a.words.map((x) => x.t).join(' '); b.text = b.words.map((x) => x.t).join(' '); }
    }
  }
  relayout(p);
  return b;
}

export function removeItem(p, kind, id) {
  const i = p[kind].findIndex((x) => x.id === id);
  if (i < 0) return p;
  p[kind].splice(i, 1);
  // al borrar un trozo de vídeo desaparecen también los subtítulos de lo que se decía ahí
  if (kind === 'main') p.subs = p.subs.filter((s) => s.anchor?.clip !== id);
  return relayout(p);
}

/** Recorta por un lado. d en segundos de línea de tiempo (positivo = hacia la derecha). */
export function trimItem(p, kind, id, side, d) {
  const c = p[kind].find((x) => x.id === id);
  if (!c) return p;
  const sp = c.speed || 1;
  const m = c.media && p.media[c.media];
  const bounded = m && m.type !== 'image';
  if (side === 'l') {
    let ds = Math.min(d * sp, c.dur - MIN);
    if (bounded) ds = Math.max(ds, -c.in);
    if (kind !== 'main') ds = Math.max(ds, -c.start * sp);
    if ('in' in c && bounded) c.in += ds;
    c.dur -= ds;
    if (kind !== 'main') c.start += ds / sp;
    if (kind === 'subs' && c.words) c.words = c.words.map((w) => ({ ...w, s: w.s - ds, e: w.e - ds }));
  } else {
    let nd = Math.max(MIN, c.dur + d * sp);
    if (bounded) nd = Math.min(nd, m.dur - c.in);
    c.dur = nd;
  }
  if (kind !== 'main' && kind !== 'audio') anchor(p, c);
  return relayout(p);
}

/** Clips de vídeo activos en t, del fondo hacia delante, con su papel en la transición. */
export function activeMain(p, t) {
  let i = p.main.findIndex((c) => t >= c.start - 1e-6 && t < end(c) - 1e-6);
  if (i < 0) return [];
  const c = p.main[i];
  const out = [];
  const tr = c.trans;
  const local = t - c.start;
  const d = tr && tr.type !== 'none' && i > 0 ? Math.min(tr.dur, len(c)) : 0;
  const k = d && local < d ? local / d : 1;
  if (k < 1) {
    const q = p.main[i - 1];
    out.push({ clip: q, src: q.in + (t - q.start) * q.speed, local: t - q.start, role: 'out', type: tr.type, k });
  }
  out.push({ clip: c, src: c.in + local * c.speed, local, role: 'in', type: k < 1 ? tr.type : 'none', k });
  return out;
}

export function gainAt(c, t) {
  const l = t - c.start, L = len(c);
  let g = c.vol ?? 1;
  if (c.fadeIn > 0) g *= clamp(l / c.fadeIn, 0, 1);
  if (c.fadeOut > 0) g *= clamp((L - l) / c.fadeOut, 0, 1);
  return g;
}

/** Palabras transcritas de los clips principales, en tiempos de la línea de tiempo. */
export function timelineWords(p, transcripts) {
  const out = [];
  for (const c of p.main) {
    if (!(c.vol > 0)) continue;
    for (const w of transcripts[c.media] || []) {
      const mid = (w.s + w.e) / 2;
      if (mid < c.in || mid >= c.in + c.dur) continue;
      out.push({
        t: w.t, clip: c.id,
        s: c.start + (Math.max(w.s, c.in) - c.in) / c.speed,
        e: c.start + (Math.min(w.e, c.in + c.dur) - c.in) / c.speed,
      });
    }
  }
  return out;
}

const SENT = /[.!?…]["»”)]*$/;
/** Agrupa las palabras en subtítulos cortos y legibles. */
export function buildSubs(p, words) {
  const st = p.subStyle;
  const groups = [];
  let g = [];
  const flush = () => { if (g.length) groups.push(g); g = []; };
  for (const w of words) {
    const prev = g[g.length - 1];
    if (prev) {
      const chars = g.reduce((a, x) => a + x.t.length + 1, 0) + w.t.length;
      if (g.length >= st.maxWords || chars > st.maxChars || w.s - prev.e > 0.6 || SENT.test(prev.t)
        || (/[,;:]$/.test(prev.t) && g.length >= 2)
        || (w.clip !== prev.clip && /^[¿¡"«]*\p{Lu}/u.test(w.t))) flush();
    }
    g.push(w);
  }
  flush();
  if (st.clean) { // estilo limpio: sin puntuación ni mayúscula de inicio de frase
    groups.forEach((gr, gi) => {
      groups[gi] = gr.map((w, i) => {
        const before = i ? gr[i - 1] : groups[gi - 1]?.at(-1);
        let t = w.t.replace(/[.,;:…]+(?=["»)]*$)/, '');
        if (!before || SENT.test(before.raw ?? before.t)) t = t.replace(/^([¿¡"«]*)(\p{Lu})(?=\p{Ll}|$)/u, (_, a, b) => a + b.toLowerCase());
        return { ...w, t: t || w.t, raw: w.t };
      });
    });
  }
  p.subs = groups.map((gr, i) => {
    const s = gr[0].s;
    const next = groups[i + 1]?.[0].s ?? Infinity;
    let e = gr[gr.length - 1].e;
    e = next - e < 0.35 ? next : e + 0.15; // evita parpadeos entre subtítulos seguidos
    return anchor(p, {
      id: uid(), start: s, dur: Math.max(0.2, e - s), text: gr.map((w) => w.t).join(' '),
      words: gr.map((w) => ({ t: w.t, s: w.s - s, e: w.e - s })),
    });
  });
  return relayout(p);
}

export function setSubText(sub, text) {
  const ws = text.trim().split(/\s+/).filter(Boolean);
  sub.text = text;
  if (!sub.words) return;
  if (ws.length === sub.words.length) sub.words = sub.words.map((w, i) => ({ ...w, t: ws[i] }));
  else { // reparte el tiempo según la longitud de cada palabra
    const tot = ws.reduce((a, w) => a + w.length + 1, 0) || 1;
    let t = 0;
    sub.words = ws.map((w) => { const d = (sub.dur * (w.length + 1)) / tot; const r = { t: w, s: t, e: t + d }; t += d; return r; });
  }
}

export function toSrt(p) {
  const f = (t) => {
    const ms = Math.round(Math.max(0, t) * 1000);
    const z = (n, l = 2) => String(n).padStart(l, '0');
    return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}`;
  };
  const subs = p.subs.filter((s) => !s.hidden);
  return subs.map((s, i) => {
    const e = Math.min(s.start + s.dur, subs[i + 1]?.start ?? Infinity);
    return `${i + 1}\n${f(s.start)} --> ${f(e)}\n${s.text}\n`;
  }).join('\n');
}
