// Guardado: los vídeos originales en este navegador (IndexedDB) y los proyectos en la base de datos del artefacto.
const open = new Promise((ok, ko) => {
  const r = indexedDB.open('editor-video', 1);
  r.onupgradeneeded = () => { for (const s of ['archivos', 'fichas', 'modelo']) r.result.createObjectStore(s); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
open.catch(() => {});
const tx = async (store, mode, fn) => { const db = await open; return new Promise((ok, ko) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => ko(t.error || new Error('No hay espacio para guardar')); }); };
export const idb = {
  get: (s, k) => tx(s, 'readonly', (o) => o.get(k)), put: (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)), keys: (s) => tx(s, 'readonly', (o) => o.getAllKeys()), all: (s) => tx(s, 'readonly', (o) => o.getAll()),
};
const memory = new Map(); // si el navegador no deja guardar, los archivos duran hasta cerrar la página
export async function putFile(name, blob) { try { await idb.put('archivos', name, blob); return true; } catch { memory.set(name, blob); return false; } }
export const getFile = async (name) => memory.get(name) || (await idb.get('archivos', name).catch(() => null)) || null;

const use = async (n) => { try { return (await self.claude?.use(n)) ?? null; } catch { return null; } };
export const assets = use('assets'), downloads = use('downloads'), desktop = use('desktop'), sample = use('sample');
const cloud = use('db');
export const hasCloud = async () => !!(await cloud);

/** Colecciones pequeñas que se tienen enteras en memoria y avisan cuando otra persona (o Claude) las cambia. */
class Coll {
  constructor(name) { this.name = name; this.docs = new Map(); this.subs = []; this.ready = this.start(); this.ready.catch(() => {}); }
  async start() {
    const db = await cloud; this.db = db;
    if (!db) { for (const k of await idb.keys('fichas')) if (k.startsWith(`${this.name}/`)) this.docs.set(k.slice(this.name.length + 1), await idb.get('fichas', k)); return; }
    await new Promise((ok, ko) => {
      const t = setTimeout(() => ko(new Error('No puedo leer tus proyectos ahora mismo. Comprueba la conexión y vuelve a abrir la página.')), 20000);
      db.collection(this.name).onSnapshot((s) => {
        for (const c of s.docChanges()) {
          if (c.type === 'removed') this.docs.delete(c.doc.id); else this.docs.set(c.doc.id, c.doc.data());
          if (!c.doc.metadata.hasPendingWrites) for (const f of this.subs) f(c.doc.id, c.type === 'removed' ? null : c.doc.data());
        }
        if (!s.metadata.fromCache) { clearTimeout(t); ok(); }
      }, (e) => { clearTimeout(t); ko(new Error(`Se ha perdido la conexión con tus proyectos (${e.code}). Vuelve a abrir la página.`)); });
    });
  }
  async all() { await this.ready; return [...this.docs.values()].map((d) => structuredClone(d)); }
  async get(id) { await this.ready; const d = this.docs.get(id); return d ? structuredClone(d) : null; }
  async set(id, data) {
    await this.ready; const plain = JSON.parse(JSON.stringify(data));
    if (this.db) {
      if (new Blob([JSON.stringify(plain)]).size > 250e3) throw new Error('Este proyecto es demasiado grande para guardarlo aquí. Divide el vídeo en dos proyectos.');
      try { await this.db.doc(`${this.name}/${id}`).set(plain); } catch (e) { throw new Error(e.code === 'quota_exceeded' ? 'No queda espacio para guardar más proyectos.' : `No se ha podido guardar (${e.code || e.message})`); }
    } else await idb.put('fichas', `${this.name}/${id}`, plain);
    this.docs.set(id, plain);
  }
  onChange(f) { this.subs.push(f); }
}
export const proyectos = new Coll('proyectos'), estilos = new Coll('estilos');

export async function getWords(mid) {
  const db = await cloud; let d;
  if (db) d = (await db.doc(`guiones/${mid}`).get()).data(); else d = await idb.get('fichas', `guiones/${mid}`).catch(() => null);
  return d ? d.palabras.map(([t, s, e]) => ({ t, s, e })) : null;
}
export async function setWords(mid, ws) {
  const db = await cloud, d = { palabras: ws.map((w) => [w.t, w.s, w.e]) };
  if (db) await db.doc(`guiones/${mid}`).set(d); else await idb.put('fichas', `guiones/${mid}`, d);
}
