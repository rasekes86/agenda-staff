// Agenda Staff · Respuestas sugeridas · carpetas de respuestas.
// Cada persona crea carpetas con sus respuestas base (sin límite) y puede compartirlas con compañeros
// concretos (por su correo) o con todo el equipo. Se guardan primero en este navegador y, si la tabla
// respuestas_carpetas existe en Supabase (supabase/respuestas_carpetas.sql), se sincronizan con el equipo.
(() => {
  if (globalThis.RespuestasCarpetas) return;
  const K = 'respuestasIA.carpetas';
  const TABLA = 'respuestas_carpetas';
  const PARA = { todos: 'Todos', companero: 'Compañeros', trabajador: 'Trabajadores', candidato: 'Candidatos' };
  const vacio = () => ({ mias: [], deOtros: [], borradas: [], estado: 'local' });
  const id = () => globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const correos = t => [...new Set(String(t || '').toLowerCase().split(/[\s,;]+/).map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))].slice(0, 100);

  async function leer() { try { return { ...vacio(), ...((await chrome.storage.local.get(K))[K] || {}) }; } catch (_) { return vacio(); } }
  async function escribir(d) { try { await chrome.storage.local.set({ [K]: d }); } catch (_) {} }

  // ---------- servidor del equipo (Supabase), si hay sesión y tabla ----------
  async function sesion() {
    if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return null;
    try { const { session, user } = await chrome.storage.local.get(['session', 'user']); return session?.access_token && user?.id ? { token: session.access_token, user } : null; } catch (_) { return null; }
  }
  async function api(s, ruta, opciones = {}) {
    const r = await fetch(SUPABASE_URL + '/rest/v1/' + ruta, { ...opciones, signal: AbortSignal.timeout(10000), headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.token, 'Content-Type': 'application/json', ...(opciones.headers || {}) } });
    if (!r.ok) { const e = new Error('supabase ' + r.status); e.status = r.status; e.cuerpo = await r.text().catch(() => ''); throw e; }
    return r.status === 204 ? null : r.json().catch(() => null);
  }
  const fila = c => ({ nombre: c.nombre, respuestas: c.respuestas, compartida_con: c.compartida_con || [], todo_equipo: !!c.todo_equipo, updated_at: c.updated_at });

  // Sube lo pendiente y baja lo del equipo. Lo cambiado aquí y aún sin subir manda sobre lo del servidor.
  // Todo pasa por una cola, para que un cambio hecho mientras se sincroniza no se pierda.
  let cola = Promise.resolve();
  const enCola = fn => { const p = cola.then(fn, fn); cola = p.catch(() => {}); return p; };
  const sincronizar = () => enCola(sincronizarYa);
  async function sincronizarYa() {
    const d = await leer();
    const s = await sesion();
    if (!s) { d.estado = 'sin-sesion'; await escribir(d); return d; }
    try {
      for (const bid of d.borradas) await api(s, `${TABLA}?id=eq.${encodeURIComponent(bid)}`, { method: 'DELETE' });
      d.borradas = [];
      for (const c of d.mias.filter(c => c.pendiente)) {
        let hecho = c.remota ? await api(s, `${TABLA}?id=eq.${encodeURIComponent(c.id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(fila(c)) }) : null;
        if (!hecho?.length) await api(s, TABLA, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id: c.id, ...fila(c) }) });
        c.remota = true; c.pendiente = false;
      }
      const filas = await api(s, `${TABLA}?select=id,user_id,autor,nombre,respuestas,compartida_con,todo_equipo,updated_at&order=nombre.asc`) || [];
      const pendientes = d.mias.filter(c => c.pendiente);
      d.mias = [...filas.filter(f => f.user_id === s.user.id && !pendientes.some(p => p.id === f.id)).map(f => ({ ...f, remota: true, pendiente: false })), ...pendientes]
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      d.deOtros = filas.filter(f => f.user_id !== s.user.id).map(f => ({ id: f.id, nombre: f.nombre, autor: f.autor, respuestas: f.respuestas || [], todo_equipo: f.todo_equipo }));
      d.estado = 'ok';
    } catch (e) {
      // Tabla sin crear todavía: todo sigue funcionando en este navegador.
      d.estado = e.status === 404 || /PGRST205|does not exist|relation/i.test(e.cuerpo || '') ? 'sin-tabla' : e.status === 401 ? 'sin-sesion' : 'error';
    }
    await escribir(d);
    return d;
  }

  async function cambiar(fn) {
    const r = await enCola(async () => { const d = await leer(); const x = fn(d); await escribir(d); return x; });
    sincronizar().catch(() => {});
    return r;
  }
  const tocar = c => { c.updated_at = new Date().toISOString(); c.pendiente = true; return c; };
  const mia = (d, cid) => d.mias.find(c => c.id === cid);

  globalThis.RespuestasCarpetas = Object.freeze({
    PARA, correos, leer, sincronizar,
    // Todas las carpetas que puedo usar: las mías y las que me han compartido.
    async todas() { const d = await leer(); return [...d.mias.map(c => ({ ...c, mia: true })), ...d.deOtros.map(c => ({ ...c, mia: false }))]; },
    crear: nombre => cambiar(d => { const c = tocar({ id: id(), nombre: String(nombre).trim().slice(0, 80), respuestas: [], compartida_con: [], todo_equipo: false }); d.mias.push(c); return c; }),
    renombrar: (cid, nombre) => cambiar(d => { const c = mia(d, cid); if (c && nombre.trim()) { c.nombre = nombre.trim().slice(0, 80); tocar(c); } }),
    borrar: cid => cambiar(d => { const c = mia(d, cid); d.mias = d.mias.filter(x => x.id !== cid); if (c?.remota) d.borradas.push(cid); }),
    compartir: (cid, lista, todoEquipo) => cambiar(d => { const c = mia(d, cid); if (c) { c.compartida_con = correos(lista); c.todo_equipo = !!todoEquipo; tocar(c); } }),
    guardarRespuesta: (cid, r) => cambiar(d => {
      const c = mia(d, cid); if (!c) return null;
      const x = { id: r.id || id(), titulo: String(r.titulo || '').trim().slice(0, 80), texto: String(r.texto || '').trim().slice(0, 2000), para: PARA[r.para] ? r.para : 'todos' };
      if (!x.texto) return null;
      const i = c.respuestas.findIndex(y => y.id === x.id);
      if (i >= 0) c.respuestas[i] = x; else c.respuestas.push(x);
      c.respuestas = c.respuestas.slice(0, 300);
      tocar(c); return x;
    }),
    borrarRespuesta: (cid, rid) => cambiar(d => { const c = mia(d, cid); if (c) { c.respuestas = c.respuestas.filter(y => y.id !== rid); tocar(c); } })
  });
})();
