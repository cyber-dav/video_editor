// Proceso aparte para transcribir sin congelar la página.
import * as ort from './lib/ort.wasm.min.mjs';
import { recognizer } from './voz.js';
let rec;
onmessage = async ({ data: d }) => {
  try {
    if (d.model) { ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; ort.env.wasm.wasmPaths = new URL('./lib/', import.meta.url).href; rec = await recognizer(ort, new Uint8Array(d.model), d.tokens); postMessage({ ok: true }); }
    else postMessage({ words: await rec(d.pcm, d.off) });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
