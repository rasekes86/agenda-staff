const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.version, '5.16.30');
assert.ok(fs.existsSync('RELEASE_NOTES_5.16.30.md'));

global.window = {};
require('../worki-core.js');
const W = window.Worki;
const all = [...W.LESSONS, ...W.SUBLESSONS];
const byId = id => all.find(l => l.id === id);

// Todos los tutoriales locales existen y están en la extensión.
const local = all.flatMap(l => l.videos || []).filter(v => !/^https:/.test(v.src));
assert.ok(local.length >= 10);
for (const v of local) {
  assert.ok(fs.existsSync(v.src), 'Falta ' + v.src);
  assert.ok(v.src.startsWith('tutoriales/'));
  assert.equal(v.kind, v.src.endsWith('.pdf') ? 'doc' : 'video', v.src);
}
const srcs = id => (byId(id).videos || []).map(v => v.src);
for (const n of ['1-documento-a-mano', '2-crear-plantilla', '3-plantilla-individual', '4-plantilla-colectiva']) {
  assert.ok(srcs('crear-plantilla').includes('tutoriales/videos/' + n + '.mp4'), n);
}
assert.ok(srcs('editar').includes('tutoriales/videos/1-documento-a-mano.mp4'));
for (const id of ['fondo', 'fondo-blanco', 'fondo-ia']) assert.ok(srcs(id).includes('tutoriales/videos/5-fondo-blanco-ia.mp4'), id);
for (const id of ['crear-plantilla', 'editar', 'fondo']) assert.ok(srcs(id).includes('tutoriales/pdf/tutorial-completo-editor-pdf.pdf'), id);
// Los vídeos de Drive se sustituyen por los de la extensión.
assert.ok(!all.some(l => (l.videos || []).some(v => v.kind === 'video' && /drive\.google/.test(v.src))));

const prof = read('worki-profesor.js');
assert.ok(prof.includes('chrome.runtime.getURL(src)'));
assert.ok(read('.github/workflows/release-v5.16.9.yml').includes('worki-dudas.js tutoriales'));
console.log('Release 5.16.30: tutoriales integrados en la extensión');
