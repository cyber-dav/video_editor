// Convierte un proyecto del artefacto en uno local para poder verlo con `node server/cli.js ver`.
// Uso: node artefacto/traer.js proyecto.json carpeta   (en la carpeta, las copias ligeras "<id>.previa.mp4" y las imágenes)
import fs from 'node:fs/promises';
import path from 'node:path';
import { createProject, loadProject, mediaPath, projDir, saveProject } from '../server/lib.js';

const [json, dir] = process.argv.slice(2);
let p = JSON.parse(await fs.readFile(json, 'utf8')); p = p.data || p;
const base = await loadProject(p.id).catch(() => createProject(p.name, p.format)); p.id = base.id;
await fs.mkdir(path.join(projDir(p.id), 'medios'), { recursive: true });
for (const m of Object.values(p.media)) { const f = m.type === 'image' ? m.file : m.proxy; try { await fs.copyFile(path.join(dir, f), mediaPath(p.id, f)); m.file = f; } catch { console.log(`Falta ${f} (${m.name})`); } }
await saveProject(p); console.log(p.id);
