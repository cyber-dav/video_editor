// Comprueba que FFmpeg está instalado; si npm no lo descargó, lo descarga ahora.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url), bin = req('ffmpeg-static');
if (!bin) { console.error('Este ordenador no es compatible con FFmpeg'); process.exit(1); }
if (!fs.existsSync(bin)) { console.log('  Descargando FFmpeg...'); execFileSync(process.execPath, [req.resolve('ffmpeg-static/install.js')], { stdio: 'inherit' }); }
