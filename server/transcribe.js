// Transcripción en este ordenador (nada sale a internet) con NVIDIA Parakeet v3: 25 idiomas europeos.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ff, MODELS, mediaPath, writeJson, readJson, uidTmp } from './lib.js';
import { silences, wordsFile } from './media.js';

const NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const URL_ = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${NAME}.tar.bz2`;
const DIR = path.join(MODELS, NAME);
export const modelReady = () => fs.existsSync(path.join(DIR, '.listo'));

let downloading = null;
export function ensureModel(onProgress = () => {}) {
  if (modelReady()) return Promise.resolve();
  downloading ??= (async () => {
    await fsp.mkdir(MODELS, { recursive: true });
    const tar = path.join(MODELS, 'modelo.tar.bz2');
    const r = await fetch(URL_);
    if (!r.ok) throw new Error(`No se ha podido descargar el modelo de voz (${r.status})`);
    const total = Number(r.headers.get('content-length')) || 488e6;
    let got = 0;
    const src = Readable.fromWeb(r.body);
    src.on('data', (d) => { got += d.length; onProgress(got / total); });
    await pipeline(src, fs.createWriteStream(tar));
    // tar viene incluido en Windows 10 y posteriores, macOS y Linux
    const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await new Promise((ok, ko) => spawn(tarBin, ['-xf', 'modelo.tar.bz2'], { cwd: MODELS, windowsHide: true, stdio: 'ignore' })
      .on('error', ko).on('close', (c) => (c ? ko(new Error('No se ha podido descomprimir el modelo de voz')) : ok())));
    await fsp.rm(tar, { force: true });
    await fsp.writeFile(path.join(DIR, '.listo'), '');
  })().finally(() => { downloading = null; });
  return downloading;
}

/** Une los fragmentos del modelo en palabras con su tiempo exacto. */
export function tokensToWords({ tokens, timestamps, durations }, off = 0) {
  const ws = [];
  tokens.forEach((tk, i) => {
    const s = off + timestamps[i], e = s + (durations?.[i] ?? 0.1);
    const punct = /^[\s.,;:!?…"»)\]]+$/.test(tk);
    if (/^\s/.test(tk) || !ws.length) ws.push({ t: tk.trim(), s, e });
    else { const w = ws[ws.length - 1]; w.t += tk; if (!punct) w.e = e; }
  });
  return ws.filter((w) => w.t).map((w) => ({ t: w.t, s: +w.s.toFixed(3), e: +w.e.toFixed(3) }));
}

export async function transcribe(pid, m, { onProgress = () => {}, force = false } = {}) {
  const f = wordsFile(pid, m.id);
  if (!force) { const c = await readJson(f, null); if (c) return c; }
  if (!m.hasAudio) return [];
  await ensureModel((x) => onProgress('Descargando el modelo de voz (solo la primera vez)', x));
  onProgress('Escuchando el audio', 0);
  // trozos de menos de 40 s, cortando siempre en un silencio
  const sil = await silences(pid, m, { db: -35, min: 0.25 });
  const cuts = [0];
  while (m.dur - cuts.at(-1) > 40) {
    const a = cuts.at(-1);
    const s = sil.map(([x, y]) => (x + y) / 2).filter((x) => x > a + 12 && x < a + 40).at(-1);
    cuts.push(s ?? a + 40);
  }
  cuts.push(m.dur);
  const raw = path.join(os.tmpdir(), `voz-${uidTmp()}.f32`);
  try {
    await ff(['-v', 'error', '-i', mediaPath(pid, m.file), '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-f', 'f32le', raw]);
    const words = await new Promise((ok, ko) => { // proceso aparte: no congela el editor
      const p = spawn(process.execPath, [fileURLToPath(new URL('./asr-worker.js', import.meta.url)), DIR, raw, JSON.stringify(cuts)], { windowsHide: true });
      let out = '', err = '';
      p.stdout.on('data', (d) => {
        out += d;
        const n = [...out.matchAll(/^P (\d+)$/gm)].at(-1);
        if (n) onProgress('Transcribiendo', +n[1] / (cuts.length - 1));
      });
      p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      p.on('error', ko);
      p.on('close', (c) => {
        const l = out.split('\n').find((x) => x.startsWith('R '));
        c === 0 && l ? ok(JSON.parse(l.slice(2))) : ko(new Error(`Ha fallado la transcripción. ${err.slice(-300)}`));
      });
    });
    await writeJson(f, words);
    return words;
  } finally { await fsp.rm(raw, { force: true }); }
}
