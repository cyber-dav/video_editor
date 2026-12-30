// Prepara la carpeta del artefacto: `npm run artefacto` y se publica lo que queda en artefacto/salida.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const A = path.dirname(fileURLToPath(import.meta.url)), R = path.dirname(A), O = path.join(A, 'salida'), NM = path.join(R, 'node_modules');
const [modelo] = process.argv.slice(2); // carpeta con model.int8.onnx y tokens.txt
fs.rmSync(O, { recursive: true, force: true }); for (const d of ['lib', 'shared', 'fonts', 'voz']) fs.mkdirSync(path.join(O, d), { recursive: true });
const cp = (from, to, fix = (s) => s) => fs.writeFileSync(path.join(O, to), fix(fs.readFileSync(from, 'utf8')));
const rel = (s) => s.replaceAll("'/shared/", "'./shared/").replaceAll('url(/fonts/', 'url(fonts/');
for (const f of fs.readdirSync(path.join(R, 'web'))) if (/\.(js|css)$/.test(f) && f !== 'motor.js') cp(path.join(R, 'web', f), f, rel);
for (const f of fs.readdirSync(path.join(R, 'shared'))) cp(path.join(R, 'shared', f), `shared/${f}`);
for (const f of fs.readdirSync(A)) if (f.endsWith('.js') && !['construir.js', 'traer.js'].includes(f)) cp(path.join(A, f), f);
for (const f of fs.readdirSync(path.join(R, 'web/fonts'))) fs.copyFileSync(path.join(R, 'web/fonts', f), path.join(O, 'fonts', f));
for (const [f, t] of [['mediabunny/dist/bundles/mediabunny.min.mjs'], ['@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.mjs'], ['onnxruntime-web/dist/ort.wasm.min.mjs'], ['onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'], ['onnxruntime-web/dist/ort-wasm-simd-threaded.wasm']]) fs.copyFileSync(path.join(NM, f), path.join(O, 'lib', t || path.basename(f)));
cp(path.join(R, 'web/index.html'), 'index.html', (s) => s.replace('</title>', '</title>\n<meta name="claude:search" content="Editor de vídeo que funciona en la página, parecido a CapCut: línea de tiempo con cortes, textos, subtítulos automáticos en español, música, color y transiciones, y estilos de edición guardados por cliente. Se añaden clips del ordenador, se montan solos con el estilo elegido y se exportan en MP4. Interfaz oscura con acento naranja.">\n<script type="importmap">{"imports":{"mediabunny":"./lib/mediabunny.min.mjs"}}</script>')
  .replace('href="/style.css"', 'href="style.css"').replace('src="/app.js"', 'src="app.js"').replace('<button class="pri" id="bExport">', '<claude-comment></claude-comment><claude-share></claude-share>\n    <button class="pri" id="bExport">'));
if (modelo) { // el modelo de voz va en trozos: cada archivo del artefacto admite 32 MB
  const b = fs.readFileSync(path.join(modelo, 'model.int8.onnx')), P = 24 * 2 ** 20, partes = [];
  for (let o = 0, i = 0; o < b.length; o += P, i++) { const f = `modelo-${i}.bin`; fs.writeFileSync(path.join(O, 'voz', f), b.subarray(o, o + P)); partes.push([f, o]); }
  fs.copyFileSync(path.join(modelo, 'tokens.txt'), path.join(O, 'voz/palabras.txt')); fs.writeFileSync(path.join(O, 'voz/modelo.json'), JSON.stringify({ id: 'fastconformer-es-1424', bytes: b.length, partes }));
}
const all = fs.readdirSync(O, { recursive: true }).filter((f) => fs.statSync(path.join(O, f)).isFile());
console.log(`${all.length} archivos, ${(all.reduce((a, f) => a + fs.statSync(path.join(O, f)).size, 0) / 1e6).toFixed(0)} MB en ${O}`);
