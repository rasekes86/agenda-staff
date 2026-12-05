// Carpetas de respuestas: sincronización con un Supabase simulado (sin red).
const assert = require('node:assert/strict');
const store = {};
globalThis.chrome = { storage: { local: { get: async k => Array.isArray(k) ? Object.fromEntries(k.map(x => [x, store[x]])) : { [k]: store[k] }, set: async o => Object.assign(store, o) } } };
globalThis.SUPABASE_URL = 'https://x.supabase.co'; globalThis.SUPABASE_KEY = 'k';
let filas = [{ id: 'otra', user_id: 'u2', autor: 'lucia@workout-events.com', nombre: 'De Lucía', respuestas: [{ id: 'a', texto: 'Hola' }], compartida_con: ['yo@w.com'], todo_equipo: false }];
const log = [];
let tabla = false;
globalThis.fetch = async (url, o = {}) => {
  const m = o.method || 'GET'; log.push(m + ' ' + url.split('/rest/v1/')[1].split('?')[0]);
  const res = (st, b) => ({ ok: st < 300, status: st, json: async () => b, text: async () => JSON.stringify(b) });
  if (!tabla) return res(404, { code: 'PGRST205' });
  const idq = (url.match(/id=eq\.([^&]+)/) || [])[1];
  if (m === 'GET') return res(200, filas);
  if (m === 'POST') { const b = JSON.parse(o.body); filas.push({ ...b, user_id: 'u1', autor: 'yo@w.com' }); return res(201, null); }
  if (m === 'PATCH') { const f = filas.find(x => x.id === idq); if (f) Object.assign(f, JSON.parse(o.body)); return res(200, f ? [f] : []); }
  if (m === 'DELETE') { filas = filas.filter(x => x.id !== idq); return res(204, null); }
};
require(require('node:path').join(__dirname, '..', 'respuestas-carpetas.js'));
const C = globalThis.RespuestasCarpetas;
(async () => {
  assert.equal((await C.sincronizar()).estado, 'sin-sesion');
  store.session = { access_token: 't' }; store.user = { id: 'u1' };
  const c = await C.crear('Nóminas'); await C.sincronizar();
  assert.equal((await C.leer()).estado, 'sin-tabla');
  assert.equal((await C.leer()).mias.length, 1, 'sin tabla sigue funcionando en local');
  tabla = true;
  await C.guardarRespuesta(c.id, { titulo: 'App', texto: 'Desde la app', para: 'trabajador' });
  await C.sincronizar();
  let d = await C.leer();
  assert.equal(d.estado, 'ok'); assert.ok(filas.some(f => f.id === c.id && f.respuestas.length === 1), 'sube la carpeta');
  assert.equal(d.deOtros[0].nombre, 'De Lucía'); assert.ok(d.mias[0].remota && !d.mias[0].pendiente);
  await C.compartir(c.id, 'A@B.com', true); await C.sincronizar();
  assert.ok(log.includes('PATCH respuestas_carpetas'), 'actualiza con PATCH');
  assert.deepEqual(filas.find(f => f.id === c.id).compartida_con, ['a@b.com']);
  await C.borrar(c.id); await C.sincronizar();
  assert.ok(!filas.some(f => f.id === c.id) && !(await C.leer()).mias.length, 'borra en el servidor');
  console.log('sincronización OK', log.join(', '));
})().catch(e => { console.error(e); process.exit(1); });
