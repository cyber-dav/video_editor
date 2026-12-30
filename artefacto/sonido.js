// Mezcla de sonido para exportar: colocar trozos, cambiar velocidad sin cambiar el tono y volumen de redes (-14 LUFS).
import { len } from './shared/model.js';
import { sound } from './medios.js';

/** Cambia la duración sin cambiar el tono (WSOLA). */
export function stretch(b, speed) {
  if (Math.abs(speed - 1) < 1e-3) return b;
  const r = b.sampleRate, W = 2 * Math.round(r * 0.02), H = W / 2, S = Math.round(r * 0.008), n = Math.max(1, Math.round(b.length / speed));
  const out = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: r }), ref = b.getChannelData(0);
  const win = Float32Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W)), at = [0];
  for (let o = H, prev = 0; o < n; o += H) {
    const want = Math.round(o * speed), nat = prev + H; let best = want, bs = -Infinity;
    for (let d = -S; d <= S; d += 4) { const q = want + d; if (q < 0 || q + H >= ref.length) continue; let x = 0; for (let i = 0; i < H; i += 4) x += ref[q + i] * (ref[nat + i] || 0); if (x > bs) { bs = x; best = q; } }
    at.push(best); prev = best;
  }
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c), y = out.getChannelData(c);
    at.forEach((a, k) => { const o = k * H; for (let i = 0; i < W && o + i < n; i++) y[o + i] += (x[a + i] || 0) * (k || i >= H ? win[i] : 1); });
  }
  return out;
}

const biquad = (x, [b0, b1, b2, a1, a2]) => { const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
/** Volumen integrado según ITU-R BS.1770, a 48 kHz. */
export function lufs(chs) {
  const step = 4800, k = chs.map((x) => biquad(biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621]));
  const e = []; for (let o = 0; o + step <= chs[0].length; o += step) { let s = 0; for (const y of k) for (let i = o; i < o + step; i++) s += y[i] * y[i]; e.push(s / step); }
  const bl = []; for (let i = 0; i + 4 <= e.length; i++) bl.push((e[i] + e[i + 1] + e[i + 2] + e[i + 3]) / 4);
  const L = (z) => -0.691 + 10 * Math.log10(z), mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
  const g1 = bl.filter((z) => z > 0 && L(z) > -70); if (!g1.length) return -Infinity;
  const th = L(mean(g1)) - 10, g2 = g1.filter((z) => L(z) > th); return L(mean(g2));
}
function limit(chs, top) { // baja solo los picos, con antelación, sin chasquidos
  const B = 48, n = Math.ceil(chs[0].length / B), g = new Float32Array(n + 1).fill(1);
  for (const x of chs) for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > top) { const q = (i / B) | 0; g[q] = Math.min(g[q], top / v); } }
  const m = g.map((_, i) => Math.min(...g.subarray(Math.max(0, i - 3), i + 4))), s = new Float32Array(n + 1); let e = 1;
  for (let i = 0; i <= n; i++) { e = m[i] < e ? m[i] : Math.min(m[i], e + (1 - e) * 0.02); s[i] = e; } // recuperación suave
  for (const x of chs) for (let i = 0; i < x.length; i++) { const q = i / B, a = q | 0, f = q - a; x[i] *= Math.min(1, s[a] * (1 - f) + s[Math.min(n, a + 1)] * f); if (x[i] > top) x[i] = top; else if (x[i] < -top) x[i] = -top; }
}

export async function mix(p, dur, tracks, { normalize, onP, check }) {
  const items = [...p.main, ...p.overlays.filter((o) => !o.hidden), ...p.audio].filter((c) => p.media[c.media]?.hasAudio && c.vol > 0 && c.start < dur && tracks.get(c.media));
  const ac = new OfflineAudioContext(2, Math.ceil(dur * 48000), 48000);
  const joins = (a, b) => a && b && a.media === b.media && a.speed === b.speed && a.vol === b.vol && Math.abs(a.in + a.dur - b.in) < 1e-3;
  for (const [i, c] of items.entries()) {
    check(); onP(i / items.length);
    const buf = stretch(await sound(tracks.get(c.media), c.in, c.in + c.dur), c.speed), q = ac.createBufferSource(), g = ac.createGain(), L = Math.min(len(c), dur - c.start), k = p.main.indexOf(c);
    const fin = Math.min(L / 2, Math.max(k > 0 && joins(p.main[k - 1], c) ? 0 : 0.008, c.fadeIn || 0)), fout = Math.min(L / 2, Math.max(k >= 0 && joins(c, p.main[k + 1]) ? 0 : 0.008, c.fadeOut || 0)), a = c.start;
    g.gain.setValueAtTime(fin ? 0 : c.vol, a); if (fin) g.gain.linearRampToValueAtTime(c.vol, a + fin);
    if (fout) { g.gain.setValueAtTime(c.vol, a + L - fout); g.gain.linearRampToValueAtTime(0, a + L); }
    q.buffer = buf; q.connect(g).connect(ac.destination); q.start(a, 0, L);
  }
  const out = await ac.startRendering(), chs = [out.getChannelData(0), out.getChannelData(1)];
  if (normalize && items.length) for (let k = 0; k < 2; k++) { const l = lufs(chs); if (l > -60) { const f = 10 ** ((-14 - l) / 20); for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= f; } limit(chs, 0.84); }
  else limit(chs, 0.97);
  return out;
}
