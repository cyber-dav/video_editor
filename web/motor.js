// Conexión con el servidor local. En la versión artefacto este archivo se sustituye por artefacto/motor.js.
export async function api(m, u, b) {
  const r = await fetch(`/api${u}`, { method: m, ...(b ? { body: JSON.stringify(b), headers: { 'content-type': 'application/json' } } : {}) }).catch(() => { throw new Error('El editor se ha cerrado. Vuelve a abrir "Iniciar editor".'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo ha fallado'), { status: r.status });
  return j;
}
export function upload(url, file, onP) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); x.open('POST', `/api${url}?name=${encodeURIComponent(file.name)}`);
    x.upload.onprogress = (e) => onP?.(e.loaded / e.total);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* vacío */ } x.status < 300 ? ok(j) : ko(new Error(j.error || 'No se ha podido subir')); };
    x.onerror = () => ko(new Error('No se ha podido subir el archivo')); x.send(file);
  });
}
export function events(cb) { new EventSource('/api/events').onmessage = (e) => cb(JSON.parse(e.data)); }
export const mediaUrl = (pid, file) => `/medios/${pid}/${encodeURIComponent(file)}`;
export const styleUrl = (sid, dir, file) => `/estilo/${sid}/${dir}/${encodeURIComponent(file)}`;
export const peaks = (pid, m) => fetch(mediaUrl(pid, m.peaks)).then((r) => r.json());
export const srt = (p) => { location.href = `/api/projects/${p.id}/srt`; };
export const saveExport = (r, pid) => api('POST', `/projects/${pid}/folder`, {});
/** Hoja de fotogramas del montaje; con `clean` y un solo instante, la imagen sola a tamaño real. */
export async function sheet(p, times, o = {}) { const r = await fetch(`/api/projects/${p.id}/fotogramas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p, times, ...o }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se han podido sacar los fotogramas'); return r.blob(); }
export async function saveImage(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true; }
export const claude = async () => null; // pedir cambios por chat solo funciona dentro de Claude
export const status = () => '';
export const installButton = async () => null;
export const noteCloud = () => {};
export const T = {
  home: 'Elige un formato para empezar un vídeo nuevo.',
  trash: 'Se mueve a la carpeta datos/papelera, por si lo necesitas otra vez.', trashStyle: 'Su estilo se mueve a datos/papelera. Los vídeos ya montados no cambian.',
  asr: 'Escucho la voz en tu propio ordenador y escribo cada frase en su momento. La primera vez descarga el modelo de voz (unos 490 MB).', srt: 'Descargar .srt', save: 'Abrir carpeta',
};
