// Dibuja un fotograma. El MISMO código pinta la vista previa y el vídeo exportado,
// así que lo que se ve en pantalla es lo que sale en el MP4.
import { activeMain, clamp, end, len, TEXT_DEFAULT } from './model.js';

const ease = (x) => 1 - (1 - x) ** 3;
const back = (x) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

export function filterCss(f) {
  if (!f || !(f.brightness || f.contrast || f.saturation)) return 'none';
  return `brightness(${1 + f.brightness / 100}) contrast(${1 + f.contrast / 100}) saturate(${1 + f.saturation / 100})`;
}

/** Rectángulo (sin rotar) que ocupa un clip en el lienzo. */
export function clipRect(p, c, sw, sh, local = 0, main = true) {
  const { width: W, height: H } = p;
  let s = main && c.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  s *= c.scale;
  if (c.zoom) s *= 1 + (c.zoom / 100) * clamp(local / len(c), 0, 1);
  const w = sw * s, h = sh * s;
  return { cx: W / 2 + c.x * W, cy: H / 2 + c.y * H, w, h };
}

function drawClip(ctx, p, c, src, local, main, fx = {}) {
  const { width: W, height: H } = p;
  const css = filterCss(c.filter);
  if (main && c.fit === 'blur') {
    // fondo desenfocado: se dibuja reducido y se amplía (rápido y suave)
    const s = Math.max(W / src.w, H / src.h) * 1.1;
    ctx.save();
    ctx.globalAlpha = fx.alpha ?? 1;
    ctx.filter = `blur(${Math.round(W / 36)}px) brightness(0.6)`;
    ctx.drawImage(src.img, (0.5 + (fx.dx || 0)) * W - (src.w * s) / 2, H / 2 - (src.h * s) / 2, src.w * s, src.h * s);
    ctx.restore();
  }
  const r = clipRect(p, c, src.w, src.h, local, main);
  ctx.save();
  ctx.globalAlpha = (c.opacity ?? 1) * (fx.alpha ?? 1);
  if (css !== 'none') ctx.filter = css;
  ctx.translate(r.cx + (fx.dx || 0) * W, r.cy + (fx.dy || 0) * H);
  if (c.rot) ctx.rotate((c.rot * Math.PI) / 180);
  const z = fx.scale || 1;
  ctx.drawImage(src.img, (-r.w / 2) * z, (-r.h / 2) * z, r.w * z, r.h * z);
  ctx.restore();
  const temp = c.filter?.temp;
  if (temp && main) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = (Math.abs(temp) / 100) * 0.6 * (fx.alpha ?? 1);
    ctx.fillStyle = temp > 0 ? '#ff9a2e' : '#2e8bff';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

const fontStr = (s, size) => `${s.italic ? 'italic ' : ''}${s.weight} ${size}px "${s.font}", sans-serif`;

/** Coloca las palabras de un texto en líneas. Devuelve medidas en píxeles del proyecto. */
export function layoutText(ctx, p, st, text, words) {
  const u = Math.min(p.width, p.height) / 1080;
  const size = st.size * u;
  ctx.font = fontStr(st, size);
  ctx.letterSpacing = `${(st.spacing || 0) * u}px`;
  const up = (s) => (st.upper ? s.toLocaleUpperCase('es') : s);
  const space = ctx.measureText('a a').width - ctx.measureText('aa').width;
  const wrap = (maxW) => {
    const lines = [];
    let wi = 0;
    for (const para of String(text).split('\n')) {
      let line = { items: [], w: 0 };
      for (const raw of para.split(/\s+/).filter(Boolean)) {
        const t = up(raw);
        const w = ctx.measureText(t).width;
        if (line.items.length && line.w + space + w > maxW) { lines.push(line); line = { items: [], w: 0 }; }
        const x = line.items.length ? line.w + space : 0;
        line.items.push({ t, x, w, i: wi, word: words?.[wi] });
        line.w = x + w;
        wi++;
      }
      lines.push(line);
    }
    return lines;
  };
  const full = st.maxW * p.width;
  let lines = wrap(full);
  if (lines.length > 1 && lines.length < 5) { // líneas equilibradas, sin palabras sueltas abajo
    let a = full * 0.4, b = full;
    for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (wrap(m).length > lines.length) a = m; else b = m; }
    lines = wrap(b);
  }
  const lh = size * st.lineH;
  return { lines, lh, size, u, w: Math.max(1, ...lines.map((l) => l.w)), h: lh * lines.length };
}

/** Estilo ya colocado de la segunda línea: justo debajo de la primera. */
function secondStyle(p, st, L) {
  const s2 = { ...TEXT_DEFAULT.second, ...st.second }, u = L.u;
  const y = st.y * p.height + L.h / 2 + (s2.gap + (s2.size * st.lineH) / 2) * u;
  return { ...st, ...s2, strokeW: 0, bg: '', y: y / p.height };
}

export function textBox(ctx, p, st, text, text2) {
  ctx.save();
  const L = layoutText(ctx, p, st, text);
  const pad = (st.pad || 0) * L.u;
  let w = L.w, h = L.h, cy = st.y * p.height;
  if (text2) { const L2 = layoutText(ctx, p, secondStyle(p, st, L), text2); w = Math.max(w, L2.w); const e = L2.h + (st.second?.gap || 0) * L.u; h += e; cy += e / 2; }
  ctx.restore();
  return { cx: st.x * p.width, cy, w: w + pad * 2, h: h + pad * 2 };
}

function drawText(ctx, p, style, item, t, isSub, still) {
  const st = { ...TEXT_DEFAULT, ...style, ...(still ? { animIn: 'none', animOut: 'none' } : {}) };
  if (item.start < 0.05) st.animIn = 'none'; // el primer fotograma suele ser la portada: que ya se lea
  const local = t - item.start;
  const L0 = item.dur;
  let alpha = st.opacity, dy = 0, dx = 0, sc = 1, chars = Infinity;
  const anim = (type, x, out) => { // x: 0 → 1
    if (type === 'fade') alpha *= x;
    else if (type === 'pop') { sc *= out ? x : 0.6 + 0.4 * back(x); alpha *= Math.min(1, x * 3); }
    else if (type === 'up') { dy += (1 - ease(x)) * 90; alpha *= x; }
    else if (type === 'left') { dx -= (1 - ease(x)) * 220; alpha *= x; }
    else if (type === 'zoom') { sc *= 1 + (1 - ease(x)) * 0.8; alpha *= x; }
    else if (type === 'type' && !out) chars = Math.floor(x * item.text.length + 0.001);
  };
  const dIn = st.animIn === 'type' ? Math.min(L0 * 0.6, item.text.length * 0.045) : isSub ? 0.14 : 0.35;
  if (st.animIn !== 'none' && local < dIn) anim(st.animIn, clamp(local / dIn, 0, 1), false);
  if (st.animOut !== 'none' && L0 - local < 0.25) anim(st.animOut, clamp((L0 - local) / 0.25, 0, 1), true);
  if (alpha <= 0) return;

  ctx.save();
  const L = layoutText(ctx, p, st, item.text, isSub ? item.words : null);
  const { u, size, lh } = L;
  const st2 = item.text2 ? secondStyle(p, st, L) : null;
  ctx.globalAlpha = alpha;
  ctx.translate(st.x * p.width + dx * u, st.y * p.height + dy * u);
  if (st.rot) ctx.rotate((st.rot * Math.PI) / 180);
  ctx.scale(sc, sc);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const pad = (st.pad || 0) * u;
  const lineX = (l) => (st.align === 'left' ? -L.w / 2 : st.align === 'right' ? L.w / 2 - l.w : -l.w / 2);
  if (st.bg) {
    ctx.save();
    ctx.globalAlpha = alpha * (st.bgOpacity ?? 1);
    ctx.fillStyle = st.bg;
    ctx.beginPath();
    ctx.roundRect(-L.w / 2 - pad, -L.h / 2 - pad * 0.7, L.w + pad * 2, L.h + pad * 1.4, st.radius * u);
    ctx.fill();
    ctx.restore();
  }
  const hl = isSub && item.words && st.highlightMode && st.highlightMode !== 'none';
  let active = -1;
  if (hl) for (const [i, w] of item.words.entries()) if (local >= w.s - 0.02) active = i;
  const each = (fn) => {
    let count = 0;
    L.lines.forEach((l, li) => {
      // la línea base centra ópticamente mayúsculas y minúsculas
      const y = -L.h / 2 + li * lh + lh / 2 + size * 0.35;
      for (const it of l.items) {
        let s = it.t;
        if (count + s.length > chars) s = s.slice(0, Math.max(0, chars - count));
        count += it.t.length + 1;
        if (s) fn(it, s, lineX(l) + it.x, y);
      }
    });
  };
  if (hl && st.highlightMode === 'box') {
    each((it, s, x, y) => {
      if (it.i !== active) return;
      ctx.fillStyle = st.highlight;
      ctx.beginPath();
      ctx.roundRect(x - size * 0.16, y - size * 0.88, it.w + size * 0.32, size * 1.16, size * 0.2);
      ctx.fill();
    });
  }
  if (st.shadow > 0) {
    ctx.shadowColor = `rgba(0,0,0,${st.shadow})`;
    ctx.shadowBlur = 14 * u;
    ctx.shadowOffsetY = 5 * u;
  }
  if (st.strokeW > 0) {
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = st.strokeW * u;
    each((it, s, x, y) => ctx.strokeText(s, x, y));
    ctx.shadowColor = 'transparent';
  }
  let tip = null;
  each((it, s, x, y) => {
    ctx.fillStyle = hl && st.highlightMode === 'color' && it.i === active ? st.highlight : st.color;
    ctx.fillText(s, x, y);
    if (chars < item.text.length) { tip = [x + ctx.measureText(s).width + size * 0.06, y]; }
  });
  if (tip) { ctx.fillStyle = st.color; ctx.fillRect(tip[0], tip[1] - size * 0.72, Math.max(2, size * 0.035), size * 0.9); } // cursor de escritura
  ctx.restore();
  const wait = still ? 0 : st2?.delay || 0;
  if (st2 && local >= wait) drawText(ctx, p, st2, { start: item.start + wait, dur: L0 - wait, text: item.text2 }, t, false, still);
}

/**
 * getSource(clip, srcTime, tipo) → { img, w, h } o null si aún no está cargado.
 */
export function drawFrame(ctx, p, t, getSource, still = null) { // still: id que se está editando, se pinta sin animar
  const { width: W, height: H } = p;
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = p.bg || '#000';
  ctx.fillRect(0, 0, W, H);
  for (const a of activeMain(p, t)) {
    const fx = {};
    let veil = null;
    if (a.k < 1) {
      const k = a.k, e = ease(k);
      if (a.type === 'cross' && a.role === 'in') fx.alpha = k;
      if (a.type === 'slide') fx.dx = a.role === 'in' ? 1 - e : -e;
      if (a.type === 'zoom') { if (a.role === 'in') { fx.alpha = Math.min(1, k * 2.5); fx.scale = 1.35 - 0.35 * e; } else fx.scale = 1 + 0.3 * k; }
      if (a.type === 'black' || a.type === 'flash') {
        if ((a.role === 'out') !== (k < 0.5)) continue;
        veil = [a.type === 'black' ? '#000' : '#fff', a.role === 'out' ? k * 2 : 2 - k * 2];
      }
    }
    const src = getSource(a.clip, a.src, 'main');
    if (src) drawClip(ctx, p, a.clip, src, a.local, true, fx);
    if (veil) { ctx.save(); ctx.globalAlpha = clamp(veil[1], 0, 1); ctx.fillStyle = veil[0]; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  }
  const on = (i) => !i.hidden && t >= i.start - 1e-6 && t < end(i) - 1e-6;
  for (const c of p.overlays) {
    if (!on(c)) continue;
    const local = t - c.start;
    if (c.solid) { ctx.save(); ctx.globalAlpha = c.fadeIn ? clamp(local / c.fadeIn, 0, 1) : 1; ctx.fillStyle = c.solid; ctx.fillRect(0, 0, W, H); ctx.restore(); continue; }
    const src = getSource(c, c.in + local * c.speed, 'overlay');
    let alpha = 1;
    if (c.fadeIn) alpha *= clamp(local / c.fadeIn, 0, 1);
    if (c.fadeOut) alpha *= clamp((len(c) - local) / c.fadeOut, 0, 1);
    if (src) drawClip(ctx, p, c, src, local, false, { alpha });
  }
  if (p.subsOn) {
    let cur = null;
    for (const s of p.subs) if (on(s)) cur = s; // si dos se pisan, manda el más reciente
    if (cur) drawText(ctx, p, p.subStyle, cur, t, true, still === cur.id);
  }
  for (const x of p.texts) if (on(x)) drawText(ctx, p, x, x, t, false, still === x.id);
}
