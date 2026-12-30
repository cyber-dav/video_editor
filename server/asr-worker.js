import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tokensToWords } from './transcribe.js';

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
const [dir, raw, cutsJson] = process.argv.slice(2);
const f = (n) => path.join(dir, n);
const rec = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: f('encoder.int8.onnx'), decoder: f('decoder.int8.onnx'), joiner: f('joiner.int8.onnx') },
    tokens: f('tokens.txt'), modelType: 'nemo_transducer', numThreads: Math.max(1, Math.min(6, os.cpus().length - 1)), debug: 0,
  },
});
const b = fs.readFileSync(raw);
const all = new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
const cuts = JSON.parse(cutsJson);
const words = [];
for (let i = 0; i + 1 < cuts.length; i++) {
  const samples = all.slice(Math.round(cuts[i] * 16000), Math.round(cuts[i + 1] * 16000));
  if (samples.length > 1600) {
    const st = rec.createStream();
    st.acceptWaveform({ samples, sampleRate: 16000 });
    rec.decode(st);
    words.push(...tokensToWords(rec.getResult(st), cuts[i]));
  }
  console.log(`P ${i + 1}`);
}
console.log(`R ${JSON.stringify(words)}`);
