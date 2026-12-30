// Montaje automático según el estilo de un cliente.
import { anchor, buildSubs, FORMATS, FILTER_DEFAULT, len, mainDur, MIN, newClip, relayout, splitItem, SUB_DEFAULT, TEXT_DEFAULT, timelineWords, uid } from './model.js';

export const STYLE_DEFAULT = {
  id: '', name: '', notes: '', format: '9:16',
  cuts: { silence: true, maxPause: 0.35, pad: 0.09, fillers: true, brollMax: 3 },
  zoom: { mode: 'alternate', amount: 12, every: 3.5 }, // none | alternate | slow
  transition: { type: 'none', dur: 0.3 },
  filter: { ...FILTER_DEFAULT },
  subsOn: true,
  subs: { ...SUB_DEFAULT },
  title: { ...TEXT_DEFAULT, size: 96, weight: 900, y: 0.2, bg: '#ffffff', color: '#111111', shadow: 0, animIn: 'pop', animOut: 'fade' },
  titleDur: 3,
  cta: { text: '', dur: 2, look: { ...TEXT_DEFAULT, font: 'Inter', weight: 900, size: 76, upper: true, y: 0.6, shadow: 0.35, animIn: 'none' } },
  logo: { file: '', x: 0.36, y: -0.43, scale: 0.18 },
  music: { file: '', vol: 0.12 },
  outro: { text: '', dur: 2, bg: '#111111', color: '#ffffff' },
  refs: [],
};

export function fullStyle(s = {}) {
  const o = structuredClone(STYLE_DEFAULT);
  for (const [k, v] of Object.entries(s)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' ? { ...o[k], ...v } : v;
  return o;
}

const FILLER = /^(e+h*|e*m+|m+h*m*|a+h+|h+m+|uh+|um+)[,.…]*$/i;

/** Tramos hablados de un clip [[desde, hasta]…] en tiempo del archivo original. */
export function speechRanges(clip, words, cuts) {
  const a = clip.in, b = clip.in + clip.dur;
  const ws = words.filter((w) => w.e > a && w.s < b && !(cuts.fillers && FILLER.test(w.t)));
  const out = [];
  for (const w of ws) {
    const s = Math.max(a, w.s - cuts.pad), e = Math.min(b, w.e + cuts.pad + 0.05);
    const l = out[out.length - 1];
    // una muletilla quitada en medio también separa los tramos
    if (l && w.s - l[2] <= cuts.maxPause) { l[1] = e; l[2] = w.e; } else out.push([l ? Math.max(l[1], s) : s, e, w.e]);
  }
  return out.map(([s, e]) => [s, e]).filter(([s, e]) => e - s >= MIN);
}

/** Igual, a partir de los silencios medidos en el sonido (cuando no hay transcripción). */
export function soundRanges(clip, silences, cuts) {
  let cur = clip.in;
  const b = clip.in + clip.dur, out = [];
  for (const [s, e] of silences) {
    if (e <= clip.in || s >= b || e - s <= cuts.maxPause) continue;
    if (s + cuts.pad - cur >= MIN) out.push([cur, Math.min(b, s + cuts.pad)]);
    cur = Math.max(cur, e - cuts.pad);
  }
  if (b - cur >= MIN) out.push([cur, b]);
  return out;
}

export function removeSilence(p, { transcripts = {}, silences = {}, cuts }) {
  const before = mainDur(p);
  p.main = p.main.flatMap((c) => {
    const m = p.media[c.media];
    if (!m || m.type !== 'video' || !m.hasAudio || !(c.vol > 0)) return [c];
    const w = transcripts[c.media];
    const r = w?.length ? speechRanges(c, w, cuts) : soundRanges(c, silences[c.media] || [], cuts);
    if (!r.length) return [c];
    return r.map(([s, e], i) => {
      const n = structuredClone(c);
      if (i) { n.id = uid(); n.trans = { ...n.trans, type: 'none' }; }
      n.in = s; n.dur = e - s;
      return n;
    });
  });
  // vuelve a enganchar los textos al trozo que ahora contiene su instante
  for (const k of ['overlays', 'texts', 'subs']) for (const x of p[k]) {
    if (!x.anchor) continue;
    const med = x.anchor.media;
    const c = p.main.find((q) => (q.id === x.anchor.clip || q.media === med) && x.anchor.src >= q.in - 1e-3 && x.anchor.src < q.in + q.dur);
    if (c) x.anchor.clip = c.id;
  }
  relayout(p);
  return before - mainDur(p);
}

/**
 * Aplica un estilo completo. `assets` = { logo, music } como medios ya importados en el proyecto.
 * Lo que ya hubiera generado un montaje anterior (auto: true) se sustituye; lo hecho a mano se respeta.
 */
export function autoEdit(p, style, { transcripts = {}, silences = {}, title = '', title2 = '', cta, assets = {}, only = null } = {}) {
  const st = fullStyle(style);
  const does = (k) => !only || only.includes(k);
  p.client = st.id || p.client;
  if (does('format')) { p.format = st.format; [p.width, p.height] = FORMATS[st.format]; }
  for (const k of ['texts', 'overlays', 'audio', 'main']) p[k] = p[k].filter((x) => !x.auto);
  relayout(p);

  if (does('cuts')) {
    if (st.cuts.silence) removeSilence(p, { transcripts, silences, cuts: st.cuts });
    // planos de recurso (sin voz): se acortan al ritmo del cliente
    for (const c of p.main) {
      const m = p.media[c.media];
      const talks = transcripts[c.media]?.length;
      if (m?.type === 'video' && !talks && st.cuts.brollMax && len(c) > st.cuts.brollMax) {
        const d = st.cuts.brollMax * c.speed;
        c.in += (c.dur - d) / 2; c.dur = d;
      }
    }
    relayout(p);
  }
  if (does('look')) {
    if (st.zoom.mode === 'alternate') { // si se habla seguido, cambia de encuadre entre dos palabras
      const ev = Math.max(0.8, st.zoom.every);
      for (let i = 0; i < p.main.length; i++) {
        const c = p.main[i], ws = transcripts[c.media];
        if (!ws?.length || len(c) < ev * 1.8) continue;
        let best = null;
        for (let k = 1; k < ws.length; k++) {
          const t = c.start + ((ws[k - 1].e + ws[k].s) / 2 - c.in) / c.speed, l = t - c.start;
          if (l < ev || len(c) - l < ev * 0.8) continue;
          const cost = l - ev - (ws[k].s - ws[k - 1].e) * 2 - (/[.,;:!?]$/.test(ws[k - 1].t) ? 0.5 : 0);
          if (!best || cost < best[0]) best = [cost, t];
        }
        if (best) splitItem(p, 'main', c.id, best[1]);
      }
    }
    let on = false, last = -Infinity, prev = null;
    for (const c of p.main) {
      c.filter = { ...st.filter };
      c.scale = 1; c.zoom = 0;
      if (st.zoom.mode === 'slow') c.zoom = st.zoom.amount;
      if (st.zoom.mode === 'alternate') { // cambia de encuadre en los cortes, nunca antes de "every" segundos
        if (prev && (c.media !== prev.media || c.start - last >= st.zoom.every)) { on = c.media === prev.media ? !on : false; last = c.start; }
        if (!prev) last = 0;
        c.scale = on ? 1 + st.zoom.amount / 100 : 1;
      }
      const m = p.media[c.media];
      const wide = m && m.w / m.h > (p.width / p.height) * 1.5;
      if (wide && c.fit === 'cover' && !transcripts[c.media]?.length) c.fit = 'blur';
      c.trans = prev && c.media !== prev.media ? { ...st.transition } : { type: 'none', dur: st.transition.dur };
      prev = c;
    }
  }
  if (does('subs')) {
    p.subStyle = { ...st.subs };
    p.subsOn = st.subsOn;
    if (st.subsOn) buildSubs(p, timelineWords(p, transcripts));
  }
  if (does('extras')) {
    if (title) p.texts.push(anchor(p, { ...st.title, id: uid(), auto: true, start: 0, dur: Math.min(st.titleDur, mainDur(p)), text: title, text2: title2 }));
    const call = cta ?? st.cta.text;
    if (call) { // la llamada final ocupa el sitio de los subtítulos
      const e = mainDur(p), s = Math.max(0, e - st.cta.dur);
      p.subs = p.subs.filter((x) => x.start < s - 0.05);
      for (const x of p.subs) x.dur = Math.min(x.dur, s - x.start);
      p.texts.push(anchor(p, { ...TEXT_DEFAULT, ...st.cta.look, id: uid(), auto: true, start: s, dur: e - s, text: call }));
    }
    if (st.outro.text) {
      const t = mainDur(p);
      p.overlays.push({ ...newClip({ id: '' }, { dur: st.outro.dur }), id: uid(), auto: true, solid: st.outro.bg, start: t, fadeIn: 0.15 });
      p.texts.push({ ...st.title, bg: '', shadow: 0, y: 0.5, color: st.outro.color, animIn: 'pop', animOut: 'none', id: uid(), auto: true, start: t, dur: st.outro.dur, text: st.outro.text, anchor: null });
    }
    const total = mainDur(p) + (st.outro.text ? st.outro.dur : 0);
    if (assets.logo) p.overlays.push({ ...newClip(assets.logo, { dur: mainDur(p) }), auto: true, start: 0, x: st.logo.x, y: st.logo.y, scale: st.logo.scale });
    if (assets.music) {
      for (let t = 0; t < total - 0.05;) { // se repite si la canción es más corta que el vídeo
        const d = Math.min(assets.music.dur, total - t);
        p.audio.push({ id: uid(), auto: true, media: assets.music.id, start: t, in: 0, dur: d, speed: 1, vol: st.music.vol, fadeIn: t ? 0 : 0.3, fadeOut: t + d >= total - 0.05 ? Math.min(1.2, d / 2) : 0 });
        t += d;
        if (assets.music.dur < 1) break;
      }
    }
  }
  return relayout(p);
}
