// Vista previa: mantiene los vídeos sincronizados con el reloj y pinta con el mismo código que la exportación.
import { S, $, view } from './core.js';
import { mediaUrl } from './motor.js';
import { activeMain, gainAt, len, totalDur } from '/shared/model.js';
import { drawFrame } from '/shared/render.js';
import { vistaPortada } from '/shared/asistente.js';

const pool = new Map(), imgs = new Map();
let ac = null, last = 0, waitFrom = 0;
const cv = $('#cv'), ctx = cv.getContext('2d');
let need = true;
export const redraw = () => { need = true; };
const url = (m) => mediaUrl(S.p.id, m.proxy || m.file);

function el(c, m) {
  let e = pool.get(c.id);
  if (e && e.media === m.id) return e;
  if (e) drop(c.id);
  const v = document.createElement(m.type === 'audio' ? 'audio' : 'video');
  v.preload = 'auto'; v.playsInline = true; v.src = url(m);
  v.addEventListener('seeked', redraw); v.addEventListener('loadeddata', redraw);
  e = { v, media: m.id, gain: null }; pool.set(c.id, e);
  return e;
}
function drop(id) { const e = pool.get(id); if (!e) return; e.v.pause(); e.v.removeAttribute('src'); e.v.load(); e.gain?.disconnect(); pool.delete(id); }
export function resetPool() { for (const id of [...pool.keys()]) drop(id); imgs.clear(); }

function image(m) {
  let i = imgs.get(m.id);
  if (!i) { i = new Image(); i.onload = redraw; i.src = url(m); imgs.set(m.id, i); }
  return i.complete && i.naturalWidth ? { img: i, w: i.naturalWidth, h: i.naturalHeight } : null;
}

function active(t) {
  const out = new Map();
  for (const a of activeMain(S.p, t)) out.set(a.clip.id, { c: a.clip, src: a.src, g: a.role === 'in' ? gainAt(a.clip, t) : 0 });
  for (const k of ['overlays', 'audio']) for (const c of S.p[k]) if (!c.hidden && c.media && t >= c.start && t < c.start + len(c)) out.set(c.id, { c, src: c.in + (t - c.start) * c.speed, g: gainAt(c, t) });
  return out;
}

function sync(t) {
  const act = active(t);
  let ready = true;
  for (const { c, src, g } of act.values()) {
    const m = S.p.media[c.media];
    if (!m || m.type === 'image') continue;
    const e = el(c, m), v = e.v, at = Math.min(src, Math.max(0, m.dur - 0.04));
    v.playbackRate !== c.speed && (v.playbackRate = c.speed);
    if (S.playing) {
      if (ac && !e.gain) { e.gain = ac.createGain(); ac.createMediaElementSource(v).connect(e.gain).connect(ac.destination); }
      if (e.gain) e.gain.gain.value = g; else v.volume = Math.min(1, g);
      if (Math.abs(v.currentTime - at) > (v.paused ? 0.05 : 0.22) && !v.seeking) v.currentTime = at;
      if (v.paused && src < m.dur - 0.05) v.play().catch(() => {});
      if (m.type === 'video' && (v.readyState < 2 || v.seeking)) ready = false;
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - at) > 0.02 && !v.seeking) v.currentTime = at;
    }
  }
  // prepara los siguientes cortes para que no haya tirones
  const near = [...S.p.main, ...S.p.overlays, ...S.p.audio].filter((c) => c.media && !act.has(c.id) && c.start > t && c.start - t < 4).slice(0, 4);
  for (const c of near) {
    const m = S.p.media[c.media]; if (!m || m.type === 'image') continue;
    const v = el(c, m).v; if (!v.paused) v.pause();
    if (Math.abs(v.currentTime - c.in) > 0.03 && !v.seeking) v.currentTime = c.in;
  }
  const keep = new Set([...act.keys(), ...near.map((c) => c.id)]);
  for (const [id, e] of pool) if (!keep.has(id)) { if (!e.v.paused) e.v.pause(); if (pool.size > 10) drop(id); }
  return ready;
}

const source = (c) => {
  const m = S.p.media[c.media]; if (!m) return null;
  if (m.type === 'image') return image(m);
  const v = pool.get(c.id)?.v;
  return v && v.readyState >= 2 ? { img: v, w: m.w, h: m.h } : null;
};

export function fit() {
  if (!S.p) return;
  const r = $('#view').getBoundingClientRect(); if (!r.width) return;
  const k = Math.min(r.width / S.p.width, r.height / S.p.height), w = S.p.width * k, hh = S.p.height * k;
  const d = Math.min(devicePixelRatio || 1, S.p.width / w);
  cv.width = Math.round(w * d); cv.height = Math.round(hh * d);
  Object.assign(cv.style, { width: `${w}px`, height: `${hh}px`, left: `${(r.width - w) / 2}px`, top: `${(r.height - hh) / 2}px` });
  S.vk = k; S.vx = (r.width - w) / 2; S.vy = (r.height - hh) / 2; need = true;
}
export function play(on = !S.playing) {
  if (on && !S.p.main.length && !totalDur(S.p)) return;
  if (on) { ac ??= new AudioContext(); ac.resume(); if (S.t >= totalDur(S.p) - 0.05) S.t = 0; }
  S.playing = on; last = performance.now(); need = true;
  if (!on) for (const e of pool.values()) e.v.pause();
  S.onTime?.();
}
export function seek(t) { S.t = Math.min(Math.max(0, t), Math.max(0, totalDur(S.p) - 0.001)); need = true; S.onTime?.(); }

function loop(now) {
  requestAnimationFrame(loop);
  if (!S.p) return;
  if (S.playing) {
    const ready = sync(S.t);
    const dt = Math.min(0.1, (now - last) / 1000);
    if (ready || now - waitFrom > 3000) { S.t += dt; waitFrom = now; } // si un vídeo aún carga, el reloj le espera
    if (S.t >= totalDur(S.p)) { S.t = Math.max(0, totalDur(S.p) - 0.001); play(false); }
    S.onTime?.(); need = true;
  } else if (need) sync(S.t);
  last = now;
  if (!need) return;
  need = false;
  ctx.setTransform(cv.width / S.p.width, 0, 0, cv.height / S.p.height, 0, 0);
  drawFrame(ctx, S.tab === 'cover' && !S.playing ? vistaPortada(S.p) : S.p, S.t, source, S.playing ? null : S.sel?.id);
}
requestAnimationFrame(loop);
new ResizeObserver(fit).observe($('#view'));
view(fit);
