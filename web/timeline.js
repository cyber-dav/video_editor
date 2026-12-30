import { S, $, h, icon, view, change, begin, finish, refresh, fmtT, api } from './core.js';
import { mediaUrl, peaks as loadPeaks } from './motor.js';
import { anchor, end, len, relayout, totalDur, trimItem, newClip, insertClip, uid } from '/shared/model.js';
import { seek, redraw, play } from './player.js';

const ROWS = { texts: ['Texto', 'text', 30], subs: ['Subtítulos', 'subs', 30], overlays: ['Encima', 'layer', 42], main: ['Vídeo', 'media', 64], audio: ['Audio', 'audio', 42] };
const strips = new Map();
const X = (t) => t * S.px;
const at = (e) => Math.max(0, (e.clientX - $('#canvasT').getBoundingClientRect().left) / S.px);

function lanes(items) { // reparte en filas lo que coincide en el tiempo
  const rows = [];
  for (const i of [...items].sort((a, b) => a.start - b.start)) { let r = rows.find((q) => end(q[q.length - 1]) <= i.start + 1e-3); if (!r) rows.push((r = [])); r.push(i); }
  return rows.length ? rows : [[]];
}
function strip(m) {
  let i = strips.get(m.id);
  if (!i) { i = new Image(); i.onload = draw; i.src = mediaUrl(S.p.id, m.strip || m.file); strips.set(m.id, i); }
  return i.complete && i.naturalWidth ? i : null;
}
function peaks(m) {
  if (!m.peaks) return null;
  if (!S.peaks[m.id]) { S.peaks[m.id] = []; loadPeaks(S.p.id, m).then((v) => { S.peaks[m.id] = v; draw(); }, () => {}); }
  return S.peaks[m.id];
}
function paint(cv, c, m, w, H, kind) {
  const x = cv.getContext('2d'), wave = m.hasAudio && kind !== 'overlays' ? (kind === 'audio' ? H - 6 : 18) : 0;
  if (m.type !== 'audio') {
    const im = strip(m), th = H - (kind === 'main' ? wave : 0);
    if (im) {
      const sw = m.strip ? im.naturalWidth / m.stripN : im.naturalWidth, tw = Math.max(8, (th * sw) / im.naturalHeight);
      for (let a = 0; a < w; a += tw) {
        const s = c.in + ((a + tw / 2) / S.px) * c.speed, n = m.strip ? Math.min(m.stripN - 1, Math.max(0, Math.floor((s / m.dur) * m.stripN))) : 0;
        x.drawImage(im, n * sw, 0, sw, im.naturalHeight, a, 0, tw, th);
      }
      x.fillStyle = '#0003'; x.fillRect(0, 0, w, 20);
    }
  }
  const pk = wave && peaks(m);
  if (pk?.length) {
    x.fillStyle = kind === 'audio' ? '#9cc2ff' : '#7fd6d2';
    for (let a = 0; a < w; a += 2) { const v = (pk[Math.floor((c.in + (a / S.px) * c.speed) * 20)] || 0) / 100 * Math.min(1.5, c.vol); const q = Math.min(wave, Math.max(1, v * wave)); x.fillRect(a, H - q, 1.4, q); }
  }
}
function item(kind, c, H) {
  const w = Math.max(3, X(len(c))), m = S.p.media[c.media];
  const sel = S.sel?.id === c.id;
  const d = h(`div.it.${kind}${sel ? '.sel' : ''}`, { style: { left: `${X(c.start)}px`, width: `${w}px` } });
  if (m) { const cw = Math.min(8000, Math.ceil(w)); const cv = h('canvas', { width: cw, height: H }); d.append(cv); paint(cv, c, m, cw, H, kind); }
  if (kind === 'main' && c.trans?.type !== 'none' && c !== S.p.main[0]) d.append(h('em', { style: { width: `${X(c.trans.dur)}px` } }));
  if (w > 26) d.append(h('span', { textContent: `${c.text ?? m?.name ?? 'Color'}${c.speed && c.speed !== 1 ? `  ${c.speed}×` : ''}${c.vol === 0 && m?.hasAudio ? '  (sin sonido)' : ''}` }));
  if (w > 14) for (const s of ['l', 'r']) d.append(h(`u.${s}`, { onpointerdown: (e) => trim(e, kind, c, s) }));
  d.addEventListener('pointerdown', (e) => move(e, kind, c, d));
  return d;
}

function points(skip) { // instantes a los que se pega el ratón
  const o = [0, S.t];
  for (const k of ['main', 'overlays', 'texts', 'audio']) for (const c of S.p[k]) if (c.id !== skip && !c.hidden) o.push(c.start, end(c));
  return o;
}
function snapTo(t, skip) {
  let b = null;
  if (S.snap) for (const p of points(skip)) if (Math.abs(p - t) * S.px < 8 && (b === null || Math.abs(p - t) < Math.abs(b - t))) b = p;
  $('#snap').hidden = b === null; if (b !== null) $('#snap').style.left = `${X(b)}px`;
  return b;
}
function track(e, onMove, onEnd) {
  const mv = (x) => onMove(x), up = (x) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); $('#snap').hidden = true; onEnd(x); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
export function select(kind, id) { S.sel = id ? { kind, id } : null; refresh('sel'); }

function trim(e, kind, c, side) {
  if (e.button) return;
  e.stopPropagation(); e.preventDefault(); play(false); S.sel = { kind, id: c.id }; begin();
  const x0 = e.clientX, src = JSON.stringify(S.p), edge = side === 'l' ? c.start : end(c);
  track(e, (ev) => {
    let d = (ev.clientX - x0) / S.px; const s = kind === 'main' && side === 'l' ? null : snapTo(edge + d, c.id); if (s !== null) d = s - edge;
    const { rev } = S.p; S.p = JSON.parse(src); S.p.rev = rev; trimItem(S.p, kind, c.id, side, d);
    const n = S.p[kind].find((q) => q.id === c.id); draw(); redraw();
    if (kind === 'main') S.t = side === 'l' ? n.start : Math.max(n.start, end(n) - 0.02), S.onTime();
  }, () => finish());
}
function move(e, kind, c, d) {
  if (e.button) return;
  const x0 = e.clientX, t0 = c.start; let on = false, idx = null, mark = null;
  begin();
  track(e, (ev) => {
    const dx = ev.clientX - x0; if (!on && Math.abs(dx) < 4) return;
    if (!on) { on = true; d.classList.add('drag'); play(false); }
    if (kind === 'main') { // el vídeo principal va siempre seguido: arrastrar = cambiar el orden
      d.style.transform = `translateX(${dx}px)`;
      const t = at(ev); idx = S.p.main.filter((q) => q.id !== c.id && q.start + len(q) / 2 < t).length;
      const rest = S.p.main.filter((q) => q.id !== c.id); mark ??= h('div.ins'); d.parentNode.append(mark);
      mark.style.left = `${X(idx < rest.length ? rest[idx].start : end(rest[rest.length - 1] || c)) - 1}px`;
    } else {
      let t = Math.max(0, t0 + dx / S.px); const a = snapTo(t, c.id), b = a === null ? snapTo(t + len(c), c.id) : null;
      if (a !== null) t = a; else if (b !== null) t = Math.max(0, b - len(c));
      c.start = t; d.style.left = `${X(t)}px`; redraw();
    }
  }, (ev) => {
    if (!on) { finish(); S.sel = { kind, id: c.id }; const t = at(ev); if (t >= c.start && t < end(c)) seek(t); return refresh('sel'); }
    if (kind === 'main') { const a = S.p.main; a.splice(a.indexOf(c), 1); a.splice(idx ?? a.length, 0, c); } else if (kind !== 'audio') anchor(S.p, c);
    relayout(S.p); S.sel = { kind, id: c.id }; finish();
  });
}

let raf = 0;
export function draw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawNow); }
function drawNow() {
  if (!S.p) return;
  const w = Math.max($('#scroll').clientWidth - 92, X(totalDur(S.p) + 4));
  $('#canvasT').style.width = `${w}px`;
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * S.px > 64) || 300;
  const ru = []; for (let t = 0; X(t) < w; t += step) ru.push(h('span', { textContent: step < 1 ? `${t.toFixed(1)} s` : fmtT(t, false), style: { left: `${X(t)}px` } }));
  $('#ruler').replaceChildren(...ru);
  const rows = [], heads = [];
  for (const [k, [name, ic, H]] of Object.entries(ROWS)) {
    if (k === 'subs' && !S.p.subs.length) continue; if (k === 'overlays' && !S.p.overlays.length) continue;
    const ls = k === 'main' || k === 'subs' ? [S.p[k].filter((i) => !i.hidden)] : lanes(S.p[k].filter((i) => !i.hidden));
    ls.forEach((l, n) => { const r = h('div.row', { style: { height: `${H}px` } }, l.map((c) => item(k, c, H - 3))); r.dataset.k = k; rows.push(r); heads.push(h('div', { style: { height: `${H}px` } }, n ? '' : name)); });
  }
  $('#rows').replaceChildren(...rows); $('#heads').replaceChildren(...heads); time();
}
export function time() { $('#play').style.left = `${X(S.t)}px`; if (S.playing) { const s = $('#scroll'), x = X(S.t) + 92; if (x > s.scrollLeft + s.clientWidth - 60 || x < s.scrollLeft + 92) s.scrollLeft = x - 160; } }
export function zoom(px, cx) {
  const s = $('#scroll'), x = cx ?? X(S.t) - s.scrollLeft, t = (s.scrollLeft + x) / S.px;
  S.px = Math.min(400, Math.max(4, px)); drawNow(); s.scrollLeft = X(t) - x; $('#zoom') && ($('#zoom').value = Math.log(S.px));
}
export function zoomFit() { const d = totalDur(S.p); if (d) zoom(($('#scroll').clientWidth - 140) / d); $('#scroll').scrollLeft = 0; }

// regla y fondo: mover el cabezal
for (const el of ['#ruler', '#rows']) $(el).addEventListener('pointerdown', (e) => {
  if (e.button || e.target.closest('.it')) return;
  play(false); if (el === '#rows') select(null); seek(at(e)); track(e, (x) => seek(at(x)), () => {});
});
$('#scroll').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); zoom(S.px * Math.exp(-e.deltaY * 0.002), e.clientX - $('#scroll').getBoundingClientRect().left - 92); } else if (e.shiftKey) return; }, { passive: false });
// soltar un clip desde el panel de medios
$('#scroll').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/medio')) e.preventDefault(); });
$('#scroll').addEventListener('drop', (e) => {
  const m = S.p.media[e.dataTransfer.getData('text/medio')]; if (!m) return; e.preventDefault();
  addMedia(m, e.target.closest('.row')?.dataset.k === 'main' || !S.p.main.length ? 'main' : m.type === 'audio' ? 'audio' : e.target.closest('.row') ? 'overlays' : 'main', at(e));
});
export function addMedia(m, kind = m.type === 'audio' ? 'audio' : 'main', t = null) {
  change((p) => {
    let c;
    if (m.type === 'audio') { c = { id: uid(), media: m.id, start: t ?? S.t, in: 0, dur: m.dur, speed: 1, vol: 0.5, fadeIn: 0, fadeOut: 0 }; p.audio.push(c); S.sel = { kind: 'audio', id: c.id }; return; }
    c = newClip(m);
    if (kind === 'main') { const i = t === null ? p.main.length : p.main.filter((q) => q.start + len(q) / 2 < t).length; insertClip(p, c, i); } else { c.start = t ?? S.t; c.scale = 0.5; c.vol = 0; p.overlays.push(anchor(p, c)); }
    S.sel = { kind, id: c.id };
  });
}
view((w) => { if (w !== 'panel') draw(); });
addEventListener('resize', draw);
export { icon, api };
