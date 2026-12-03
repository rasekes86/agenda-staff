/* Workí — monedas W y campeonato.
 * Cada PDF bien generado con una plantilla suma 1 moneda (un documento colectivo rellenado suma 1).
 * Se guarda en Supabase (tabla worki_monedas, ver supabase/worki_monedas.sql) a nombre de quien
 * tiene la sesión abierta. Si no hay conexión o la tabla aún no existe, se guarda en este navegador
 * y se envía más tarde. Sin dependencias ni código en línea (válido para Manifest V3).
 */
(function () {
  'use strict';
  if (window.WorkiMonedas) return;

  const PENDING_KEY = 'workiMonedasPendientes';
  const LOCAL_KEY = 'workiMonedasLocal';
  const COIN_SRC = 'worki-moneda.png';
  const CHAMPIONSHIP_ENABLED = false; // Activar solo tras validar el sistema de recompensas en servidor.
  const TROPHY_EVERY = 50; // cada 50 monedas (PDF bien generados) = 1 trofeo

  const supaUrl = () => (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : 'https://iugutcsukxkxlgpkmzxt.supabase.co');
  const supaKey = () => (typeof SUPABASE_KEY !== 'undefined' ? SUPABASE_KEY : (typeof SUPABASE_ANON_KEY !== 'undefined' ? SUPABASE_ANON_KEY : ''));

  const hasChromeStorage = () => { try { return !!window.chrome?.storage?.local; } catch (e) { return false; } };
  function get(keys) {
    return new Promise(resolve => {
      if (hasChromeStorage()) { chrome.storage.local.get(keys, r => resolve(r || {})); return; }
      const out = {};
      (Array.isArray(keys) ? keys : [keys]).forEach(k => { try { out[k] = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { out[k] = null; } });
      resolve(out);
    });
  }
  function set(obj) {
    return new Promise(resolve => {
      if (hasChromeStorage()) { chrome.storage.local.set(obj, () => resolve()); return; }
      Object.entries(obj).forEach(([k, v]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } });
      resolve();
    });
  }

  async function auth() {
    const { session, user } = await get(['session', 'user']);
    return { token: session?.access_token || null, user: user || null };
  }
  function headers(token, write) {
    const h = { apikey: supaKey() };
    if (token) h.Authorization = `Bearer ${token}`;
    if (write) { h['Content-Type'] = 'application/json'; h.Prefer = 'return=minimal'; }
    return h;
  }

  async function post(row, token) {
    if (!CHAMPIONSHIP_ENABLED) return false;
    const res = await fetch(`${supaUrl()}/rest/v1/worki_monedas`, { method: 'POST', headers: headers(token, true), body: JSON.stringify(row) });
    return res.ok;
  }

  /* Envía lo que quedó pendiente (sin conexión, sesión caducada o tabla sin crear). */
  async function flush() {
    if (!CHAMPIONSHIP_ENABLED) return;
    const { [PENDING_KEY]: pending } = await get(PENDING_KEY);
    if (!Array.isArray(pending) || !pending.length) return;
    const { token, user } = await auth();
    if (!token || !user?.id) return;
    const left = [];
    for (const row of pending) {
      if (row.user_id && row.user_id !== user.id) { left.push(row); continue; }
      try { if (!(await post({ ...row, user_id: user.id }, token))) left.push(row); } catch (e) { left.push(row); }
    }
    await set({ [PENDING_KEY]: left });
  }

  /* Suma monedas. rec: { coins, mode: 'individual'|'colectivo', template, people, missing, failed } */
  async function add(rec) {
    const coins = Math.max(0, Math.min(5000, Math.round(Number(rec?.coins) || 0)));
    if (!coins) return 0;
    const { token, user } = await auth();
    const row = {
      user_id: user?.id || null,
      user_name: String(user?.name || user?.email?.split('@')[0] || 'Usuario').slice(0, 80),
      coins,
      mode: rec.mode === 'colectivo' ? 'colectivo' : 'individual',
      template_name: rec.template ? String(rec.template).slice(0, 120) : null,
      people: Math.max(0, Number(rec.people) || 0),
      missing: Math.max(0, Number(rec.missing) || 0),
      failed: Math.max(0, Number(rec.failed) || 0)
    };
    // Copia local para ver las propias estadísticas aunque no haya conexión.
    const { [LOCAL_KEY]: local } = await get(LOCAL_KEY);
    const log = Array.isArray(local) ? local : [];
    log.push({ ...row, created_at: new Date().toISOString() });
    await set({ [LOCAL_KEY]: log.slice(-1000) });
    // Logros de Workí ligados a las monedas y trofeo cada 50.
    let after = log.reduce((a, r) => a + (Number(r.coins) || 0), 0);
    try {
      const res = await window.Worki?.store.update(p => { p.coins = (p.coins || 0) + coins; });
      if (res?.progress) after = res.progress.coins;
    } catch (e) { /* sin Workí */ }
    const newTrophies = Math.floor(after / TROPHY_EVERY) - Math.floor((after - coins) / TROPHY_EVERY);
    if (newTrophies > 0) setTimeout(() => celebrateTrophy(Math.floor(after / TROPHY_EVERY)), 2300);

    // Durante la pausa solo se registran estadísticas locales, no nuevas recompensas competitivas.
    if (!CHAMPIONSHIP_ENABLED) return coins;
    let sent = false;
    if (token && row.user_id) { try { sent = await post(row, token); } catch (e) { sent = false; } }
    if (!sent) {
      const { [PENDING_KEY]: pending } = await get(PENDING_KEY);
      await set({ [PENDING_KEY]: [...(Array.isArray(pending) ? pending : []), row].slice(-500) });
    } else {
      void flush();
    }
    return coins;
  }

  /* Ranking del equipo. Devuelve { rows, me } o lanza { reason: 'login'|'setup'|'offline' }. */
  async function ranking() {
    if (!CHAMPIONSHIP_ENABLED) throw { reason: 'disabled' };
    const { token, user } = await auth();
    if (!token) throw { reason: 'login' };
    let res;
    try {
      res = await fetch(`${supaUrl()}/rest/v1/worki_ranking?select=*&order=total.desc&limit=200`, { headers: headers(token) });
    } catch (e) { throw { reason: 'offline' }; }
    if (res.status === 404 || res.status === 400) throw { reason: 'setup' };
    if (res.status === 401 || res.status === 403) throw { reason: 'login' };
    if (!res.ok) throw { reason: 'offline' };
    const rows = await res.json();
    return { rows: Array.isArray(rows) ? rows : [], me: user?.id || null };
  }

  /* Estadísticas propias calculadas con la copia local. */
  async function localStats() {
    const { [LOCAL_KEY]: local } = await get(LOCAL_KEY);
    const log = Array.isArray(local) ? local : [];
    const now = new Date();
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const day = (now.getDay() + 6) % 7;
    const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day).getTime();
    const sum = (list, k) => list.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    return {
      total: sum(log, 'coins'),
      mes: sum(log.filter(r => Date.parse(r.created_at) >= month), 'coins'),
      semana: sum(log.filter(r => Date.parse(r.created_at) >= week), 'coins'),
      generaciones: log.length,
      personas: sum(log, 'people'),
      sin_firma: sum(log, 'missing'),
      errores: sum(log, 'failed')
    };
  }

  /* Lluvia de monedas al ganar. */
  function celebrate(n) {
    if (!n || !document.body) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const layer = document.createElement('div');
    layer.className = 'wkm-celebrate';
    layer.setAttribute('role', 'status');
    layer.setAttribute('aria-live', 'polite');
    const count = reduce ? 0 : Math.min(14, 4 + n);
    layer.innerHTML = `<div class="wkm-gain"><img src="${COIN_SRC}" alt="" width="44" height="44"><span>+${n} ${n === 1 ? 'moneda W' : 'monedas W'}</span></div>` +
      Array.from({ length: count }, (_, i) => `<img class="wkm-fly" src="${COIN_SRC}" alt="" style="left:${10 + Math.random() * 80}%;animation-delay:${(i * 0.07).toFixed(2)}s;width:${22 + Math.round(Math.random() * 18)}px">`).join('');
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 2600);
  }

  /* Trofeo al llegar a cada 50 PDF bien generados. */
  function celebrateTrophy(total) {
    if (!document.body) return;
    const layer = document.createElement('div');
    layer.className = 'wkm-celebrate';
    layer.setAttribute('role', 'status');
    layer.setAttribute('aria-live', 'polite');
    layer.innerHTML = `<div class="wkm-trophy"><span class="wkm-trophy-icon" aria-hidden="true">🏆</span>
      <strong>¡Nuevo trofeo!</strong><span>${total * TROPHY_EVERY} PDF bien generados · ${total} ${total === 1 ? 'trofeo' : 'trofeos'}</span></div>`;
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3600);
  }

  window.WorkiMonedas = { add, flush, ranking, localStats, celebrate, celebrateTrophy, COIN_SRC, TROPHY_EVERY, CHAMPIONSHIP_ENABLED };
  setTimeout(() => { void flush(); }, 1500);
})();
