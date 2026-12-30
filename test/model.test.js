import test from 'node:test';
import assert from 'node:assert/strict';
import { anchor, buildSubs, end, insertClip, mainDur, newClip, newProject, removeItem, setSubText, splitItem, timelineWords, toSrt, totalDur, trimItem, activeMain } from '../shared/model.js';
import { aplicar, resumen, vistaPortada } from '../shared/asistente.js';
import { autoEdit, removeSilence, speechRanges, STYLE_DEFAULT } from '../shared/auto.js';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, m || `${a} ≠ ${b}`);
function proj() {
  const p = newProject('t');
  p.media.a = { id: 'a', type: 'video', dur: 10, w: 1080, h: 1920, hasAudio: true };
  p.media.b = { id: 'b', type: 'video', dur: 8, w: 1920, h: 1080, hasAudio: false };
  insertClip(p, newClip(p.media.a)); insertClip(p, newClip(p.media.b));
  return p;
}
const words = [['Hola,', 1, 1.4], ['eh', 1.5, 1.8], ['esto', 2, 2.3], ['funciona.', 2.35, 3], ['Muy', 6, 6.3], ['bien.', 6.35, 6.8]].map(([t, s, e]) => ({ t, s, e }));

test('cortar conserva la duración y la continuidad del original', () => {
  const p = proj(); p.main[0].speed = 2; splitItem(p, 'main', p.main[0].id, 2);
  near(mainDur(p), 5 + 8 - 0); near(p.main[1].in, 4); near(p.main[1].start, 2);
});
test('no se corta pegado al borde', () => { const p = proj(); assert.equal(splitItem(p, 'main', p.main[0].id, 0.02), null); });
test('los textos siguen a su clip al recortar, mover y cortar', () => {
  const p = proj(); const t = anchor(p, { id: 'x', start: 6, dur: 1, text: 'x' }); p.texts.push(t);
  trimItem(p, 'main', p.main[0].id, 'l', 2); near(t.start, 4);
  const b = splitItem(p, 'main', p.main[0].id, 3); assert.equal(t.anchor.clip, b.id);
  removeItem(p, 'main', p.main[0].id); near(t.start, 1);
});
test('recortar no pasa de los límites del archivo', () => {
  const p = proj(); const c = p.main[0]; trimItem(p, 'main', c.id, 'r', 50); near(c.dur, 10); trimItem(p, 'main', c.id, 'l', -5); near(c.in, 0); trimItem(p, 'main', c.id, 'l', 99); near(c.dur, 0.1);
});
test('quitar silencios elimina pausas y muletillas sin comerse palabras', () => {
  const p = proj(); const c = { ...STYLE_DEFAULT.cuts, maxPause: 0.35 };
  const r = speechRanges(p.main[0], words, c);
  for (const w of words.filter((x) => x.t !== 'eh')) assert.ok(r.some(([a, b]) => a <= w.s && b >= w.e), w.t);
  assert.ok(!r.some(([a, b]) => a < 1.6 && b > 1.7), 'la muletilla sigue'); 
  const d = removeSilence(p, { transcripts: { a: words }, cuts: c }); assert.ok(d > 6); near(p.main.at(-1).dur, 8);
});
test('un clip sin voz detectada no desaparece', () => { const p = proj(); removeSilence(p, { transcripts: { a: [] }, silences: { a: [[0, 10]] }, cuts: STYLE_DEFAULT.cuts }); assert.equal(p.main.length, 2); });
test('subtítulos: tiempos dentro del vídeo, sin solaparse y exportables', () => {
  const p = proj(); removeSilence(p, { transcripts: { a: words }, cuts: STYLE_DEFAULT.cuts }); buildSubs(p, timelineWords(p, { a: words }));
  assert.ok(p.subs.length >= 2); p.subs.forEach((s, i) => { if (i) assert.ok(p.subs[i - 1].start + p.subs[i - 1].dur <= s.start + 1e-6); });
  setSubText(p.subs[0], 'una frase bastante distinta'); assert.equal(p.subs[0].words.length, 4); assert.match(toSrt(p), /^1\n00:00:00,\d{3} --> /);
});
test('montar dos veces no duplica nada y respeta lo hecho a mano', () => {
  const p = proj(); p.texts.push(anchor(p, { id: 'mio', start: 1.2, dur: 1, text: 'mío' }));
  const st = { ...STYLE_DEFAULT, id: 'z', outro: { text: 'Síguenos', dur: 2, bg: '#000', color: '#fff' }, transition: { type: 'cross', dur: 0.3 } };
  const music = { id: 'm', type: 'audio', dur: 4, hasAudio: true }; p.media.m = music; const o = { transcripts: { a: words }, title: 'Hola', assets: { music } };
  autoEdit(p, st, o); const a = [p.main.length, p.texts.length, p.overlays.length, p.audio.length, totalDur(p)]; autoEdit(p, st, o);
  assert.deepEqual([p.main.length, p.texts.length, p.overlays.length, p.audio.length], a.slice(0, 4)); near(totalDur(p), a[4]);
  assert.ok(p.texts.some((x) => x.id === 'mio')); near(Math.max(...p.audio.map(end)), totalDur(p));
});
test('la transición mezcla el clip anterior y el nuevo', () => { const p = proj(); p.main[1].trans = { type: 'cross', dur: 1 }; const a = activeMain(p, 10.5); assert.equal(a.length, 2); near(a[1].k, 0.5); assert.equal(activeMain(p, 11.2).length, 1); });
test('subtítulos limpios y llamada final', () => {
  const p = proj(); const st = { ...STYLE_DEFAULT, id: 'z', subs: { ...STYLE_DEFAULT.subs, clean: true } };
  autoEdit(p, st, { transcripts: { a: words }, title: 'Uno', title2: 'dos', cta: 'Comenta' });
  assert.equal(p.subs[0].text, 'hola esto funciona'); assert.ok(p.subs.every((x) => !/[.,]/.test(x.text)));
  const c = p.texts.find((x) => x.text === 'Comenta'); near(end(c), mainDur(p)); assert.ok(p.subs.every((x) => x.start + x.dur <= c.start + 1e-6));
  assert.equal(p.texts.find((x) => x.text === 'Uno').text2, 'dos');
});
test('hablando seguido también cambia de encuadre, sin partir palabras ni perder vídeo', () => {
  const p = proj(); const w = Array.from({ length: 24 }, (_, i) => ({ t: `p${i}`, s: i * 0.4, e: i * 0.4 + 0.35 }));
  const st = { ...STYLE_DEFAULT, id: 'z', zoom: { mode: 'alternate', amount: 8, every: 1.6 } };
  autoEdit(p, st, { transcripts: { a: w } }); const a = p.main.filter((c) => c.media === 'a');
  assert.ok(a.length >= 5); a.forEach((c, i) => { if (i) { near(a[i - 1].in + a[i - 1].dur, c.in); assert.notEqual(c.scale, a[i - 1].scale); assert.ok(!w.some((x) => x.s < c.in - 1e-6 && x.e > c.in + 1e-6)); } });
  const n = p.main.length; autoEdit(p, st, { transcripts: { a: w } }); assert.equal(p.main.length, n);
});
test('chat: quitar un tramo se lleva su voz y sus subtítulos, y lo demás se junta', () => {
  const p = proj(), w = { a: words }; buildSubs(p, timelineWords(p, w)); const t = anchor(p, { id: 'x', start: 6.1, dur: 1, text: 'x' }); p.texts.push(t);
  const r = aplicar(p, [{ op: 'quitar_tramos', tramos: [[0, 0.9], [1.95, 3.1]] }], { words: w });
  assert.deepEqual(r.errores, []); near(mainDur(p), 18 - 0.9 - 1.15); near(t.start, 6.1 - 2.05); assert.ok(!p.subs.some((s) => /funciona/.test(s.text))); assert.ok(p.subs.some((s) => /Hola/.test(s.text)));
  const q = proj(); buildSubs(q, timelineWords(q, w)); aplicar(q, [{ op: 'quitar_tramos', tramos: [[1.95, 3.02]] }], { words: w }); // el subtítulo dura algo más que su última palabra
  assert.equal(q.subs.map((s) => s.text).join(' '), 'Hola, eh Muy bien.');
});
test('chat: los tiempos son los de antes de la llamada, en cualquier orden', () => {
  const p = proj(), r = aplicar(p, [{ op: 'cambiar', id: 'todos', valores: { speed: 2 } }, { op: 'quitar_tramos', tramos: [[0, 2]] }, { op: 'texto', texto: 'Hola', inicio: 4, duracion: 2 }]);
  assert.deepEqual(r.errores, []); near(mainDur(p), 8); near(p.texts[0].start, 1);
});
test('chat: valores raros se ajustan o se rechazan sin romper el proyecto', () => {
  const p = proj(), id = p.main[0].id, antes = p.main.length;
  const r = aplicar(p, [{ op: 'cambiar', id, valores: { vol: 99, start: 5, id: 'z', filter: { saturation: 500, x: 1 }, fit: 'nada', duracion: 999 } }, { op: 'borrar', id: 'no' }, { op: 'constructor' }, null, { op: 'texto', texto: 'a', inicio: 1, estilo: { color: 'url(x)', font: 'Nada', size: 9999 } }], { fonts: ['Inter'] });
  const c = p.main[0]; assert.equal(c.id, id); assert.equal(c.vol, 2); assert.equal(c.filter.saturation, 100); assert.ok(!('x' in c.filter)); near(c.dur, 10); assert.equal(c.fit, 'cover'); assert.equal(p.main.length, antes);
  assert.equal(p.texts[0].size, 260); assert.equal(p.texts[0].font, 'Montserrat'); assert.equal(r.errores.length, 6); assert.match(resumen(p, { a: words }), /Hola,@1/);
});
test('portada: solo cambia la portada', () => {
  const p = proj(); aplicar(p, [{ op: 'portada', segundo: 3, texto: 'Mira' }]); const v = vistaPortada(p); assert.equal(v.texts.length, 1); assert.equal(v.subsOn, false); assert.equal(p.texts.length, 0); assert.equal(p.subsOn, true);
});
