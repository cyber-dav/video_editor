// Transcripción dentro del navegador: NVIDIA FastConformer (CTC) con onnxruntime-web.
export const SR = 16000;
const N = 512, WIN = 400, HOP = 160, MELS = 80, PAD = 8000;

const hz2mel = (f) => (f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
const mel2hz = (m) => (m < 15 ? m * (200 / 3) : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)));
const BANK = (() => {
  const top = hz2mel(SR / 2), pts = Array.from({ length: MELS + 2 }, (_, i) => mel2hz((top * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) => {
    const [a, b, c] = [pts[m], pts[m + 1], pts[m + 2]], out = [];
    for (let k = 0; k <= N / 2; k++) { const f = (k * SR) / N, v = Math.min((f - a) / (b - a), (c - f) / (c - b)); if (v > 0) out.push([k, (v * 2) / (c - a)]); }
    return out;
  });
})();
const HANN = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)), SIN = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N));
const REV = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); return r; });
function fft(re, im) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let s = 2; s <= N; s *= 2) {
    const h = s / 2, st = N / s;
    for (let i = 0; i < N; i += s) for (let k = 0; k < h; k++) {
      const c = COS[k * st], d = SIN[k * st], a = i + k, b = a + h, x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
/** Espectrograma mel tal y como lo calcula NeMo. Devuelve [datos (80 x T), T]. */
export function features(pcm) {
  const T = Math.floor(pcm.length / HOP) + 1, out = new Float32Array(MELS * T), re = new Float64Array(N), im = new Float64Array(N);
  const at = (i) => (i < 0 || i >= pcm.length ? 0 : pcm[i] - (i ? 0.97 * pcm[i - 1] : 0));
  for (let t = 0; t < T; t++) {
    re.fill(0); im.fill(0);
    const o = t * HOP - WIN / 2;
    for (let i = 0; i < WIN; i++) re[i] = at(o + i) * HANN[i];
    fft(re, im);
    for (let m = 0; m < MELS; m++) { let e = 0; for (const [k, w] of BANK[m]) e += w * (re[k] * re[k] + im[k] * im[k]); out[m * T + t] = Math.log(e + 2 ** -24); }
  }
  for (let m = 0; m < MELS; m++) {
    let s = 0, q = 0; const o = m * T;
    for (let t = 0; t < T; t++) s += out[o + t];
    s /= T; for (let t = 0; t < T; t++) q += (out[o + t] - s) ** 2;
    q = Math.sqrt(q / Math.max(1, T - 1)) + 1e-5; for (let t = 0; t < T; t++) out[o + t] = (out[o + t] - s) / q;
  }
  return [out, T];
}

/** Palabras con su tiempo a partir de la salida del modelo (la última clase es "nada"). */
export function decode(lp, frames, classes, tokens, off, dur) {
  const step = dur / frames, ws = []; let prev = classes - 1;
  for (let f = 0; f < frames; f++) {
    let b = 0; for (let k = 1, o = f * classes; k < classes; k++) if (lp[o + k] > lp[o + b]) b = k;
    if (b !== classes - 1 && b !== prev) {
      const tk = tokens[b], s = off + f * step, w = ws.at(-1), pun = /^[.,;:!?…]+$/.test(tk);
      if ((tk[0] === '▁' || !w) && !pun) ws.push({ t: tk.replace(/▁/g, ''), s, e: s + step });
      else if (w) { w.t += tk; if (!pun) w.e = s + step; }
    }
    prev = b;
  }
  return ws.filter((w) => /[\p{L}\p{N}]/u.test(w.t));
}

/** CTC marca el instante de cada palabra pero no su final: se alarga hasta la siguiente o hasta que baja la voz. */
export function tidy(ws, level, dur) { // level(t) -> decibelios
  ws.forEach((w, i) => {
    const max = Math.min(ws[i + 1]?.s ?? dur, w.e + 0.4); let e = w.e;
    while (e < max && level(e) > -38) e += 0.02;
    w.e = +Math.min(max, Math.max(e, w.s + 0.08)).toFixed(3); w.s = +w.s.toFixed(3);
  });
  return ws;
}

export async function recognizer(ort, model, tokensTxt, opts = {}) {
  const tokens = tokensTxt.trim().split('\n').map((l) => l.slice(0, l.lastIndexOf(' ')));
  const ses = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', ...opts });
  return async (voz, off) => {
    const pcm = new Float32Array(voz.length + 2 * PAD); pcm.set(voz, PAD); // sin este margen se pierde la primera palabra
    const [x, T] = features(pcm), [a, b] = ses.inputNames;
    const r = await ses.run({ [a]: new ort.Tensor('float32', x, [1, MELS, T]), [b]: new ort.Tensor('int64', BigInt64Array.of(BigInt(T)), [1]) });
    const o = r[ses.outputNames[0]];
    return decode(o.data, o.dims[1], o.dims[2], tokens, off - PAD / SR - 0.06, pcm.length / SR).map((w) => ({ ...w, s: Math.max(off, w.s), e: Math.max(off + 0.05, w.e) }));
  };
}
