// Agenda Staff · Respuestas sugeridas (rama de prueba) · desplegable del panel lateral
// Muestra las propuestas de respuesta para la pestaña abierta (WhatsApp Web, Gmail o Chatwoot)
// dentro del panel de Agenda Staff, así no tapa la página ni el cuadro de escritura.
// La página la lee respuestas-ia.js; aquí solo se proponen textos. Nada se envía solo.
(() => {
  const N = globalThis.RespuestasNucleo;
  const raiz = document.getElementById('respuestasIA');
  if (!N || !raiz || !globalThis.chrome?.tabs) return;
  const C = globalThis.RespuestasCarpetas;
  const { quienEs, bloqueOtro, relevantes, seccionesDoc, carpetasEnFrases, K_PERFIL, NOMBRES_REL, aprenderPerfil, rasgosPerfil, esc, limpio, primero, leer, guardar, claveFicha, estiloVacio, plantillas, prepararFrase, sumarFrase, cosechar, importarTexto, peticionIA, sinMarcas, CUERPOS, ESQUEMA, SISTEMA, NOMBRES_CANAL, K_ESTILO, K_FICHAS, K_FRASES } = N;
  const SITIOS = [['whatsapp', /^https:\/\/web\.whatsapp\.com\//], ['gmail', /^https:\/\/mail\.google\.com\//], ['chatwoot', /^https:\/\/chatwoot\.workout-events\.net\//]];
  const canalDe = url => (SITIOS.find(([, re]) => re.test(url || '')) || [])[0] || null;

  const caja = raiz.querySelector('.ria-cuerpo');
  const root = caja.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
  :host{display:block;color:var(--txt,#1e293b);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  *{box-sizing:border-box}[hidden]{display:none!important}
  .b{display:flex;flex-direction:column;gap:10px;padding:10px;border-top:1px solid var(--bor,#e2e8f0)}
  h3{font-size:11px;margin:0 0 5px;color:var(--txt2,#64748b);font-weight:700;text-transform:uppercase;letter-spacing:.03em}
  .box{background:var(--bg2,#f8fafc);border:1px solid var(--bor,#e2e8f0);border-radius:8px;padding:9px}
  .chips{display:flex;flex-wrap:wrap;gap:5px;align-items:center}.chip{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:rgba(59,130,246,.15);color:#3b82f6}.chip.off{background:transparent;color:var(--txt2,#64748b);border:1px solid var(--bor,#e2e8f0)}button.chip{cursor:pointer;border:1px solid transparent;font:inherit;font-size:11px;font-weight:700}.chip.v{background:rgba(16,185,129,.15);color:#10b981}
  button,input,select,textarea{font:inherit;color:inherit}
  .btn{border:1px solid var(--bor,#e2e8f0);background:var(--bg,#fff);border-radius:7px;padding:6px 10px;min-height:32px;font-size:12px;font-weight:600;cursor:pointer}
  .btn:hover{border-color:#3b82f6}.btn.pr{background:#3b82f6;border-color:#3b82f6;color:#fff}.btn.pr:hover{background:#2563eb}.btn:disabled{opacity:.5;cursor:default}
  .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .sg{margin-bottom:8px}.sg p{margin:0 0 8px;white-space:pre-wrap;word-break:break-word}.lab{font-size:11px;font-weight:700;color:var(--txt2,#64748b);margin-bottom:3px}
  .n{font-size:11px;color:var(--txt2,#64748b);margin:0}
  p{margin:0}ul{margin:0;padding-left:18px}li{margin:2px 0}
  .dat{list-style:none;padding:0}.dat li{display:flex;gap:8px;align-items:center}.dat span{color:var(--txt2,#64748b);min-width:7em}
  input[type=text],textarea,select{width:100%;font-size:13px;border:1px solid var(--bor,#e2e8f0);border-radius:7px;padding:6px 8px;background:var(--bg,#fff)}
  textarea{resize:vertical;min-height:54px}
  details summary{cursor:pointer;font-size:12px;color:var(--txt2,#64748b)}
  .err{background:rgba(245,158,11,.15);color:#b45309;border-radius:7px;padding:7px 9px;font-size:12px}
  @media (prefers-color-scheme: dark){.err{color:#fcd34d}}
  .ia{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--txt2,#64748b)}.ia .dot{width:7px;height:7px;border-radius:50%;background:#94a3b8;flex:none}.ia.on .dot{background:#10b981}.ia span{flex:1}
  .sk{height:52px;border-radius:8px;margin-bottom:8px;background:linear-gradient(90deg,var(--bg2,#e2e8f0),var(--bor,#fff),var(--bg2,#e2e8f0));background-size:200% 100%;animation:sk 1.2s linear infinite}@keyframes sk{to{background-position:-200% 0}}
  .t{position:sticky;bottom:6px;margin:0 10px 8px;background:#0f172a;color:#fff;padding:8px 12px;border-radius:8px;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.3)}
  button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #93c5fd;outline-offset:1px}
  @media(prefers-reduced-motion:reduce){.sk{animation:none}}
  .cf{border:1px solid var(--bor,#e2e8f0);border-radius:8px;padding:6px 8px;margin-top:6px;background:var(--bg,#fff)}.cf>summary{font-size:13px;color:inherit}.cr{border-top:1px dashed var(--bor,#e2e8f0);padding:6px 0}.cr:first-child{border-top:0}.cr p{white-space:pre-wrap;word-break:break-word;margin:2px 0 6px}.mini{min-height:26px;padding:2px 8px;font-size:11px}
  </style>
  <div class="b" id="fuera" hidden><p class="n">Cuando tengas delante una conversación de WhatsApp Web, un correo de Gmail o una conversación de Chatwoot, aquí salen las respuestas propuestas.</p><p class="n" id="version"></p></div>
  <div class="b" id="dentro" hidden>
   <div id="conv"></div>
   <div id="ficha"></div>
   <div class="row"><button class="btn pr" id="proponer">Proponer otra vez</button><span class="ia" id="ia" style="flex:1"><i class="dot"></i><span id="iaTxt">Comprobando la IA de Chrome…</span><button class="btn" id="iaActivar" hidden>Activar</button></span></div>
   <div id="res"></div>
   <details id="ajustes"><summary><b>Ajustes</b> · cómo hablas y frases aprendidas</summary><div style="margin-top:8px">
    <div id="estilo"></div>
    <p class="n" style="margin-top:8px"><button class="btn" id="diag" style="min-height:26px;padding:2px 8px;font-size:11px">Copiar diagnóstico</button> si algo no se lee bien (sin mensajes ni nombres).</p>
    <p class="n" style="margin-top:6px">Prueba gratuita. La ficha, tu estilo y las frases se guardan solo en este navegador. Nada se envía sin que tú lo pulses.</p>
   </div></details>
  </div>
  <div class="b" id="carpetas" style="padding-top:0;border-top:0"></div>
  <div class="t" id="toast" hidden></div>`;
  const $ = id => root.getElementById(id);
  const detalles = raiz.querySelector('details');
  const etiquetaCanal = raiz.querySelector('.ria-canal');

  let pestana = null, fija = null, canal = null, lectura = null, ultimo = null, firma = '';
  function aviso(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(aviso.h); aviso.h = setTimeout(() => e.hidden = true, 3500); }

  // ---------- IA gratuita de Chrome (Gemini Nano), si el ordenador la tiene ----------
  const IDIOMA = { expectedInputs: [{ type: 'text', languages: ['es'] }], expectedOutputs: [{ type: 'text', languages: ['es'] }] };
  const TEXTOS_IA = {
    no: 'Sin IA de Chrome en este ordenador.',
    unavailable: 'Este ordenador no puede usar la IA de Chrome.',
    downloadable: 'IA gratuita de Chrome disponible: se descarga una vez (unos 2 GB).',
    downloading: 'Descargando la IA de Chrome…',
    available: 'IA de Chrome activa (gratis, en tu ordenador).'
  };
  let estadoIA = 'comprobando';
  function pintarIA(e, extra) {
    estadoIA = e;
    $('iaTxt').textContent = extra || TEXTOS_IA[e] || e;
    $('iaActivar').hidden = e !== 'downloadable';
    $('ia').classList.toggle('on', e === 'available');
  }
  async function comprobarIA() {
    if (!('LanguageModel' in self)) return pintarIA('no');
    try { pintarIA(await LanguageModel.availability(IDIOMA)); } catch (_) { pintarIA('no'); }
    // Se prepara la IA nada más abrir el panel, así la primera propuesta no espera a cargarla.
    if (estadoIA === 'available' && !baseIA) crearIA({ initialPrompts: [{ role: 'system', content: SISTEMA }] }).then(b => { baseIA = baseIA || b; }).catch(() => {});
  }
  const crearIA = (opciones = {}) => LanguageModel.create({ ...IDIOMA, ...opciones, monitor(m) { m.addEventListener('downloadprogress', e => { if (estadoIA !== 'available' && e.loaded < 1) pintarIA('downloading', `Descargando la IA de Chrome… ${Math.round(e.loaded * 100)}%`); }); } });
  // Una sesión base con las reglas, que se copia para cada propuesta (más rápido que crearla cada vez).
  let baseIA = null;
  const conTiempo = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), ms))]);
  async function pedirIA(peticion, signal) {
    let sesion;
    try {
      if (!baseIA) baseIA = await crearIA({ initialPrompts: [{ role: 'system', content: SISTEMA }] });
      sesion = baseIA.clone ? await baseIA.clone({ signal }) : await crearIA({ initialPrompts: [{ role: 'system', content: SISTEMA }] });
      try {
        return JSON.parse(await conTiempo(sesion.prompt(peticion, { responseConstraint: ESQUEMA, signal }), 45000));
      } catch (e) {
        if (e?.message === 'tiempo' || signal?.aborted) throw e;
        // Si el formato falla, se piden en texto plano.
        const texto = await conTiempo(sesion.prompt('Escribe solo las tres respuestas, separadas por una línea con ###, sin explicaciones.', { signal }), 30000);
        const respuestas = String(texto).split(/\n?\s*###\s*\n?/).map(t => t.replace(/^\s*(\d[.)]|[-*])\s*/, '').trim()).filter(t => t.length > 3).slice(0, 3).map((t, i) => ({ etiqueta: 'Propuesta ' + (i + 1), texto: t }));
        return respuestas.length ? { respuestas, datos: [] } : null;
      }
    } catch (e) { if (signal?.aborted) return null; console.warn('IA de Chrome:', e?.message || e); if (/destroy|session/i.test(e?.message || '')) baseIA = null; return null; } finally { sesion?.destroy?.(); }
  }

  // ---------- pestaña abierta ----------
  async function hablar(msg) {
    if (pestana == null) return null;
    try { return await chrome.tabs.sendMessage(pestana, msg); } catch (_) {}
    // Pestañas abiertas antes de instalar o actualizar la extensión: se prepara el lector y se reintenta.
    try {
      await chrome.scripting.executeScript({ target: { tabId: pestana }, files: ['respuestas-nucleo.js', 'respuestas-ia.js'] });
      return await chrome.tabs.sendMessage(pestana, msg);
    } catch (_) { return null; }
  }
  async function buscarPestana() {
    let tab = null;
    try { tab = fija != null ? await chrome.tabs.get(fija) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0]; } catch (_) {}
    if (!tab && fija == null) try { tab = (await chrome.tabs.query({ active: true, lastFocusedWindow: true })).find(t => !String(t.url || '').startsWith('chrome-extension://')); } catch (_) {}
    pestana = tab?.id ?? null;
    canal = canalDe(tab?.url);
    // Si Chrome no deja ver la dirección de la pestaña, se le pregunta al lector de la página.
    if (!canal && pestana != null && !tab?.url) { try { canal = (await chrome.tabs.sendMessage(pestana, { ria: 'leer' }))?.canal || null; } catch (_) {} }
    raiz.hidden = false;
    raiz.classList.toggle('ria-fuera', !canal);
    etiquetaCanal.textContent = canal ? NOMBRES_CANAL[canal] : 'Abre WhatsApp, Gmail o Chatwoot';
    $('fuera').hidden = !!canal; $('dentro').hidden = !canal;
    if (!canal) { lectura = null; firma = ''; return; }
    if (detalles.open) await refrescar();
  }
  async function refrescar(forzar) {
    if (pestana == null || !canal) return;
    const l = await hablar({ ria: 'leer' });
    lectura = l;
    if (!l) { $('conv').innerHTML = `<div class="err">No puedo leer esta pestaña. Recárgala (F5) y vuelve a abrir este desplegable.</div>`; $('res').innerHTML = ''; return; }
    if (!forzar && l.firma === firma && ultimo) return;
    // Misma conversación y mismo último mensaje: no se vuelve a proponer (y no se corta a la IA).
    if (!forzar && ultimo && claveConversacion(l) === ultimo.conv) { firma = l.firma; return; }
    firma = l.firma; ultimo = null; $('res').innerHTML = '';
    pintarConversacion(); pintarFicha(); pintarEstilo();
    if (l.mensajes.some(m => m.rol === 'candidato')) proponer(true);
  }

  const claveConversacion = l => { const u = [...(l?.mensajes || [])].reverse().find(m => m.rol === 'candidato'); return [l?.contacto?.nombre, l?.contacto?.grupo, u?.texto].join('|'); };

  // ---------- pintar ----------
  // Una línea con lo que dice el candidato: sin saludo inicial y recortada si es larga.
  function resumir(texto, max = 120) {
    let lineas = String(texto || '').split('\n').map(l => l.trim()).filter(Boolean);
    if (lineas.length > 1 && /^(hola|buen[oa]s|hey|ey)\b[^.!?]{0,30}[,:!.]?$/i.test(lineas[0])) lineas = lineas.slice(1);
    const t = lineas.join(' ').replace(/\s+/g, ' ');
    return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
  }
  function pintarConversacion(resumenIA) {
    const { contacto, mensajes, deSeleccion } = lectura;
    const ult = [...mensajes].reverse().find(m => m.rol === 'candidato');
    const quien = contacto.nombre || 'este contacto';
    $('conv').innerHTML = ult
      ? `<div class="box" style="padding:7px 9px"><p class="n"><b>${esc(quien)}</b>${contacto.grupo ? ` · en ${esc(contacto.grupo)}` : ''}${deSeleccion ? ' · texto seleccionado' : ''}</p><p style="margin-top:2px">${esc(resumenIA || resumir(ult.texto))}</p><p class="n" id="rel" style="margin-top:6px"></p></div>`
      : `<div class="box"><p class="n">No encuentro mensajes en pantalla. Abre una conversación${canal === 'gmail' ? ' (un correo)' : ''} o selecciona el texto del candidato.</p><p class="n" style="margin-top:4px">Si la conversación está abierta, pulsa «Copiar diagnóstico» y pégaselo a Claude.</p></div>`;
  }

  async function pintarFicha() {
    const c = lectura?.contacto || {}, k = claveFicha(c);
    if (!k) { $('ficha').innerHTML = ''; return; }
    const f = (await leer(K_FICHAS, {}))[k] || { notas: [], datos: {} };
    const datos = Object.entries(f.datos || {});
    const abierta = $('ficha').querySelector('details')?.open ? 'open' : '';
    const resumenFicha = [...datos.map(([a, b]) => `${a}: ${b}`), ...(f.notas || []).map(n => n.t)].join(' · ');
    $('ficha').innerHTML = `<details ${abierta}><summary><b>Ficha de ${esc(primero(c.nombre) || 'este contacto')}</b> · ${resumenFicha ? esc(resumenFicha.slice(0, 90)) + (resumenFicha.length > 90 ? '…' : '') : 'vacía, pulsa para apuntar algo'}</summary><div class="box" style="margin-top:6px">
     ${f.notas?.length || datos.length ? `<ul>${datos.map(([a, b]) => `<li><b>${esc(a)}:</b> ${esc(b)}</li>`).join('')}${(f.notas || []).map((n, i) => `<li>${esc(n.t)} <button class="btn" style="min-height:22px;padding:0 6px" data-borrar="${i}" aria-label="Borrar nota">×</button></li>`).join('')}</ul>` : '<p class="n">Sin ficha todavía. Apunta lo que sepáis (eventos, avisos, preferencias).</p>'}
     <div class="row" style="margin-top:8px;flex-wrap:nowrap"><input type="text" id="nota" placeholder="Ej.: Prefiere que la llamen por la tarde" maxlength="200"><button class="btn" id="addNota">Añadir</button></div>
     <p class="n" style="margin-top:6px">De momento se guarda solo en este navegador. No guardes DNI, cuentas ni datos de salud.</p></div></details>`;
  }

  async function pintarEstilo() {
    const e = { ...estiloVacio(), ...(await leer(K_ESTILO, {})) };
    const { user } = await chrome.storage.local.get('user').catch(() => ({}));
    const abierto = $('estilo').querySelector('#estiloDet')?.open ? 'open' : '';
    const frasesAbierto = $('estilo').querySelector('#frasesDet')?.open ? 'open' : '';
    const frases = await leer(K_FRASES, {});
    const nFrases = Object.values(frases).reduce((a, l) => a + l.length, 0);
    const perfil = await leer(K_PERFIL, {});
    const aprendidoRel = Object.entries(NOMBRES_REL).filter(([k]) => perfil[k]?.n).map(([k, v]) => `<span class="chip v">Con ${v.toLowerCase()}s: ${perfil[k].n} mensajes · ${rasgosPerfil(perfil[k]).join(' · ')}</span>`).join('');
    const resumenFrases = Object.entries(frases).filter(([, l]) => l.length).map(([k, l]) => `<span class="chip v">${esc((CUERPOS[k] || ['General'])[0])}: ${l.length}</span>`).join('');
    $('estilo').innerHTML = `<details id="estiloDet" ${abierto}><summary><b>Cómo hablo</b> · ${esc(user?.name || 'tu estilo')}${e.aprendido.length ? ` · ${e.aprendido.length} cosas aprendidas` : ''}</summary><div class="box" style="margin-top:6px">
     <p class="n" style="margin-bottom:6px">El saludo, la despedida y los emojis se aplican a las respuestas tipo; las instrucciones las usa la IA de Chrome.</p>
     <label class="n" style="display:block">Saludo<input type="text" id="eSal" value="${esc(e.saludo)}" placeholder="Ej.: ¡Hola, {nombre}! o Buenos días, {nombre}." maxlength="60"></label>
     <label class="n" style="display:block;margin-top:6px">Despedida<input type="text" id="eDesp" value="${esc(e.despedida)}" placeholder="Ej.: Un abrazo 😊" maxlength="80"></label>
     <div class="row" style="margin-top:6px"><label class="n" style="flex:1">Emojis<select id="eEmo"><option value="">Como en mis mensajes</option><option value="si" ${e.emojis === true ? 'selected' : ''}>Sí</option><option value="no" ${e.emojis === false ? 'selected' : ''}>No</option></select></label>
     <label class="n" style="display:flex;gap:6px;align-items:center;margin-top:14px"><input type="checkbox" id="eBreve" ${e.breve ? 'checked' : ''}> Muy breve</label></div>
     <label class="n" style="display:block;margin-top:6px">Instrucciones de cómo hablo<textarea id="eNotas" maxlength="400" placeholder="Ej.: Tuteo siempre, cercana, frases cortas. Nunca digo «estimado».">${esc(e.notas)}</textarea></label>
     ${e.aprendido.length ? `<p class="n" style="margin-top:6px">Aprendido de tus retoques:</p><div class="chips">${e.aprendido.map(a => `<span class="chip v">${esc(a)}</span>`).join('')}</div>` : ''}
     ${aprendidoRel ? `<p class="n" style="margin-top:6px">Cómo escribes a cada uno (se aprende de tus mensajes y ajusta las propuestas):</p><div class="chips">${aprendidoRel}</div>` : ''}
     <div class="row" style="margin-top:8px"><button class="btn pr" id="eGuardar">Guardar</button><button class="btn" id="eOlvidar">Olvidar lo aprendido</button></div></div></details>
     <details id="frasesDet" ${frasesAbierto} style="margin-top:8px"><summary><b>Frases aprendidas</b> · ${nFrases} guardadas</summary><div class="box" style="margin-top:6px">
     <p class="n" style="margin-bottom:6px">Respuestas que el equipo ya ha enviado en Chatwoot, guardadas junto a la pregunta a la que contestaban. Cuando alguien pregunta algo parecido, salen como propuesta. Se aprenden solas; aquí puedes añadir más a mano (una por bloque, separadas por una línea en blanco) o borrarlas.</p>
     <textarea id="fPegar" maxlength="20000" placeholder="Documentos:&#10;&#10;Hola {nombre}! Para darte de alta necesito foto del DNI por las dos caras...&#10;&#10;Baja:&#10;&#10;No te preocupes, cuídate mucho 💪"></textarea>
     ${resumenFrases ? `<div class="chips" style="margin-top:6px">${resumenFrases}</div>` : ''}
     <div class="row" style="margin-top:8px"><button class="btn pr" id="fImportar">Añadir frases</button><button class="btn" id="fOlvidar">Borrar frases</button></div></div></details>`;
  }

  function pintarPropuestas(r, error) {
    $('res').innerHTML = (error ? `<div class="err">${esc(error)}</div>` : '') + (r ? `
     <div><div class="chips" style="margin-bottom:6px"><span class="chip">${esc(r.tipo || 'Propuestas')}</span><span class="n">${r.ia ? 'Propuesto por la IA de Chrome' : r.fija ? 'Respuesta habitual del equipo' : r.propias ? 'Con vuestras frases' : 'Respuestas tipo'}</span></div>${r.resumen ? `<p style="margin:0 0 8px">${esc(r.resumen)}</p>` : ''}
     ${(r.respuestas || []).map((x, i) => `<div class="box sg"><div class="lab">${esc(x.etiqueta)}</div><p>${conNegritas(x.texto)}</p><div class="row"><button class="btn pr" data-usar="${i}">Usar esta</button></div></div>`).join('')}
     ${r.datos?.length ? `<h3 style="margin-top:4px">Datos detectados</h3><div class="box"><ul class="dat">${r.datos.map((d, i) => `<li><input type="checkbox" id="d${i}" checked><label for="d${i}" style="display:flex;gap:8px"><span>${esc(d.campo)}</span><b>${esc(d.valor)}</b></label></li>`).join('')}</ul><button class="btn" id="guardarDatos" style="margin-top:6px">Guardar en la ficha</button></div>` : ''}
     </div>` : '');
  }

  const rellenar = t => N.rellenarNombre(t, ultimo?.nombre || primero(lectura?.contacto?.nombre) || '');

  // Con quién se habla: lo deduce solo y se puede cambiar con un clic (se recuerda para ese chat).
  const K_REL = 'respuestasIA.relaciones';
  const claveRel = c => c.grupo ? 'grupo:' + c.grupo + '|' + (c.nombre || '') : claveFicha(c);
  async function relacionDe(contacto, mensajes) {
    const fijada = (await leer(K_REL, {}))[claveRel(contacto)];
    return fijada || quienEs(contacto, canal, mensajes);
  }
  function pintarRelacion(rel) {
    const caja = $('rel');
    if (!caja) return;
    caja.innerHTML = 'Hablas con: ' + Object.entries(NOMBRES_REL).map(([k, v]) => `<button class="chip${k === rel ? '' : ' off'}" data-rel="${k}" aria-pressed="${k === rel}">${v}</button>`).join(' ');
  }

  // ---------- proponer ----------
  async function proponer(automatico) {
    if (!automatico || !lectura) { const l = await hablar({ ria: 'leer' }); if (l) { lectura = l; firma = l.firma; } }
    if (!lectura) return pintarPropuestas(null, 'No puedo leer esta pestaña. Recárgala (F5).');
    pintarConversacion();
    const { contacto, mensajes } = lectura;
    const ult = [...mensajes].reverse().find(m => m.rol === 'candidato');
    if (!ult) return pintarPropuestas(null, 'No encuentro ningún mensaje del candidato. Abre la conversación o selecciona su texto y vuelve a pulsar.');
    const k = claveFicha(contacto);
    // Todo lo guardado se lee a la vez (más rápido que uno detrás de otro).
    await cosechar(mensajes, contacto.nombre, canal);
    const [fichas, estiloG, { user } = {}, frasesG, carpetas, perfil, relacion] = await Promise.all([
      leer(K_FICHAS, {}), leer(K_ESTILO, {}), chrome.storage.local.get('user').catch(() => ({})), leer(K_FRASES, {}), C.todas(), leer(K_PERFIL, {}), relacionDe(contacto, mensajes)]);
    const nombre = primero(contacto.nombre, relacion === 'trabajador');
    const ficha = fichas[k] || {};
    const estilo = { ...estiloVacio(), ...estiloG };
    const frases = { ...frasesG, _carpetas: carpetasEnFrases(carpetas) };
    const dichos = mensajes.filter(m => m.rol === 'equipo').map(m => prepararFrase(m.texto, contacto.nombre, true)).filter(Boolean);
    const enCurso = mensajes.slice(-6).some(m => m.rol === 'equipo');
    const conv = claveConversacion(lectura);
    // Se contesta a lo último que ha escrito la otra persona (todos sus mensajes seguidos).
    const bloque = bloqueOtro(mensajes).map(m => m.texto).join('\n');
    pintarRelacion(relacion);
    // Poco a poco: cómo escribes tú a compañeros, trabajadores y candidatos (de tus propios mensajes).
    // En Chatwoot los mensajes del equipo pueden ser de otras personas, así que ahí no se cuenta.
    if (canal !== 'chatwoot' && aprenderPerfil(perfil, relacion, mensajes.filter(m => m.rol === 'equipo').map(m => m.texto), contacto.nombre)) await guardar(K_PERFIL, perfil);
    estilo.perfil = perfil[relacion];
    const base = plantillas(bloque || ult.texto, nombre, estilo, ficha, frases, dichos, canal, conv, enCurso, relacion);
    const utiles = relevantes(bloque, frases, canal, dichos, 5, relacion);
    // Primero, al instante, vuestras frases y las respuestas tipo.
    ultimo = { clave: k, contacto, propuestas: base, nombre, conv, relacion };
    pintarPropuestas(base);
    // Después, si el ordenador tiene la IA de Chrome, la mejora (la autocandidatura por correo va tal cual).
    abortIA?.abort();
    // Las respuestas cortas («¡Disfruta!», «Jajaja», «Gracias») salen al momento, sin esperar a la IA.
    if (estadoIA !== 'available' || base.fija || base.rapida) return;
    const turno = ++turnoIA;
    // Si ya se pidió a la IA para esta conversación y este tipo de persona, se reutiliza.
    const kIA = conv + '|' + relacion;
    if (cacheIA.has(kIA)) { ultimo = { ...cacheIA.get(kIA) }; pintarPropuestas(ultimo.propuestas); return; }
    const control = abortIA = new AbortController();
    $('iaTxt').textContent = 'La IA de Chrome está redactando otras propuestas…';
    const v = await pedirIA(peticionIA(contacto, mensajes, estilo, ficha, user?.name, relacion === 'companero' ? utiles.filter(f => f.o === 'carpeta') : utiles, canal, relacion), control.signal);
    if (control.signal.aborted) return;
    pintarIA(estadoIA);
    if (turno !== turnoIA || ultimo?.conv !== conv) return; // ya se cambió de conversación
    const lista = (Array.isArray(v?.respuestas) ? v.respuestas : []).filter(x => x?.texto).slice(0, 3)
      .map(x => ({ etiqueta: String(x.etiqueta || 'Propuesta').slice(0, 40), texto: String(x.texto).slice(0, 1200) }));
    if (!lista.length) { $('iaTxt').textContent = 'La IA de Chrome no ha respondido esta vez: tienes las respuestas tipo.'; return; }
    // Si hay una respuesta de vuestras carpetas o del equipo que encaja, se queda junto a las de la IA.
    const propia = base.respuestas.find(r => r.propia);
    const respuestas = propia ? [...lista.slice(0, 2), propia] : [...lista, ...base.respuestas].slice(0, 3);
    const datos = relacion === 'companero' ? [] : (Array.isArray(v.datos) ? v.datos : []).filter(d => d?.campo && d?.valor && /^(disponib|ciudad|talla|veh[ií]culo|documento)/i.test(d.campo)).slice(0, 6).map(d => ({ campo: String(d.campo).slice(0, 30), valor: String(d.valor).slice(0, 60) }));
    ultimo = { clave: k, contacto, nombre, conv, relacion, propuestas: { tipo: base.tipo, clave: base.clave, resumen: '', respuestas, ia: true, datos: datos.length ? datos : base.datos } };
    cacheIA.set(kIA, ultimo);
    if (cacheIA.size > 40) cacheIA.delete(cacheIA.keys().next().value);
    pintarPropuestas(ultimo.propuestas);
  }
  let turnoIA = 0, abortIA = null;
  const cacheIA = new Map();

  // ---------- carpetas de respuestas (propias y compartidas) ----------
  const cEstado = { abiertas: new Set(), editando: null, compartiendo: null, pegando: null, borrando: null, items: [] };
  const TEXTOS_SYNC = {
    ok: 'Guardadas en tu cuenta de Agenda Staff: las que compartas les salen a esos compañeros.',
    'sin-tabla': 'De momento se guardan solo en este navegador: falta activar las carpetas compartidas en el servidor del equipo.',
    'sin-sesion': 'Inicia sesión en Agenda Staff para compartirlas. Mientras, se guardan en este navegador.',
    error: 'No he podido conectar con el servidor del equipo: se guardan aquí y se suben después.',
    local: ''
  };
  const conNegritas = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  function formRespuesta(cid, r = {}) {
    return `<div class="box" style="margin-top:6px"><input type="text" id="crTitulo" maxlength="80" placeholder="Título (ej.: Cómo descargar la nómina)" value="${esc(r.titulo || '')}">
     <textarea id="crTexto" maxlength="2000" style="margin-top:6px;min-height:90px" placeholder="¡Hola, {nombre}! …">${esc(r.texto || '')}</textarea>
     <div class="row" style="margin-top:6px"><button class="btn pr" data-c-guardar-r="${cid}" data-rid="${esc(r.id || '')}">Guardar</button><button class="btn" data-c-cancelar="1">Cancelar</button><button class="btn mini" data-c-negrita="1" title="Selecciona un trozo del texto y pulsa"><b>Negrita</b></button></div>
     <p class="n" style="margin-top:4px">Los saltos de línea se respetan. Para negrita, selecciona el texto y pulsa «Negrita». El nombre se pone solo después de «Hola» o «Buenos días» (o donde escribas {nombre}).</p></div>`;
  }
  function fichaRespuesta(r, c, idx) {
    return `<div class="cr"><div class="lab">${esc(r.titulo || 'Sin título')}</div><p>${conNegritas(rellenar(r.texto).slice(0, 500))}${r.texto.length > 500 ? '…' : ''}</p>
     <div class="row"><button class="btn pr mini" data-c-usar="${idx}">Usar esta</button>${c.mia ? `<button class="btn mini" data-c-editar="${c.id}" data-rid="${esc(r.id)}">Editar</button><button class="btn mini" data-c-borrar-r="${c.id}" data-rid="${esc(r.id)}" aria-label="Borrar respuesta">Borrar</button>` : ''}</div>
     ${cEstado.editando?.cid === c.id && cEstado.editando.rid === r.id ? formRespuesta(c.id, r) : ''}</div>`;
  }
  async function pintarCarpetas() {
    const d = await C.leer();
    const todas = await C.todas();
    const caja = $('carpetas');
    const abierto = caja.querySelector('#carpDet')?.open ?? false;
    const q = caja.querySelector('#cQ')?.value || '';
    const enfocado = root.activeElement?.id;
    const total = todas.reduce((a, c) => a + (c.respuestas || []).length, 0);
    cEstado.items = [];
    const lista = [];
    // El buscador busca carpetas por su nombre (sin importar tildes ni mayúsculas).
    const sinTildes = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const visibles = q.trim() ? todas.filter(c => sinTildes(c.nombre).includes(sinTildes(q.trim()))) : todas;
    if (q.trim() && !visibles.length) lista.push('<p class="n">No hay ninguna carpeta con ese nombre.</p>');
    {
      for (const c of visibles) {
        const resps = c.respuestas || [];
        const compartida = c.mia ? (c.todo_equipo ? 'Todo el equipo' : c.compartida_con?.length ? `Compartida con ${c.compartida_con.length}` : '') : `De ${esc(String(c.autor || 'un compañero').split('@')[0])}`;
        lista.push(`<details class="cf" data-cid="${c.id}" ${cEstado.abiertas.has(c.id) || (q.trim() && visibles.length === 1) ? 'open' : ''}><summary><b>${esc(c.nombre)}</b> · ${resps.length} ${resps.length === 1 ? 'respuesta' : 'respuestas'}${compartida ? ` <span class="chip${c.mia ? ' v' : ''}">${compartida}</span>` : ''}</summary><div style="margin-top:4px">
         ${resps.map(r => { cEstado.items.push(r.texto); return fichaRespuesta(r, c, cEstado.items.length - 1); }).join('') || '<p class="n">Carpeta vacía.</p>'}
         ${c.mia ? `${cEstado.editando?.cid === c.id && !cEstado.editando.rid ? formRespuesta(c.id) : ''}
         ${cEstado.pegando === c.id ? `<div class="box" style="margin-top:6px"><p class="n" style="margin-bottom:4px">Pega varias respuestas de golpe (por ejemplo, del documento del equipo). Un título en MAYÚSCULAS o terminado en «:» y su texto debajo; o un bloque por respuesta separado por una línea en blanco.</p><textarea id="cPegarTxt" maxlength="40000" style="min-height:110px"></textarea><div class="row" style="margin-top:6px"><button class="btn pr" data-c-pegar-ok="${c.id}">Añadir</button><button class="btn" data-c-cancelar="1">Cancelar</button></div></div>` : ''}
         ${cEstado.compartiendo === c.id ? `<div class="box" style="margin-top:6px"><label class="n" style="display:block">Correos de los compañeros (separados por comas)<textarea id="cCorreos" maxlength="4000" placeholder="nombre@workout-events.com, otra@workout-events.com">${esc((c.compartida_con || []).join(', '))}</textarea></label>
           <label class="n" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="cTodos" ${c.todo_equipo ? 'checked' : ''}> Compartir con todo el equipo</label>
           <p class="n" style="margin-top:4px">Ellos la ven y usan sus respuestas; cambiarla solo puedes tú.</p>
           <div class="row" style="margin-top:6px"><button class="btn pr" data-c-compartir-ok="${c.id}">Guardar</button><button class="btn" data-c-cancelar="1">Cancelar</button></div></div>` : ''}
         <div class="row" style="margin-top:6px"><button class="btn mini" data-c-nueva-r="${c.id}">+ Respuesta</button></div>
         <details class="mas" style="margin-top:6px" ${[cEstado.pegando, cEstado.compartiendo, cEstado.borrando].includes(c.id) ? 'open' : ''}><summary>Más opciones de la carpeta</summary><div class="row" style="margin-top:6px"><button class="btn mini" data-c-compartir="${c.id}">Compartir</button><button class="btn mini" data-c-pegar="${c.id}">Pegar varias</button><button class="btn mini" data-c-renombrar="${c.id}">Renombrar</button><button class="btn mini" data-c-borrar="${c.id}">${cEstado.borrando === c.id ? '¿Seguro? Pulsa otra vez' : 'Borrar carpeta'}</button></div></details>` : ''}
        </div></details>`);
      }
      if (!todas.length && !q.trim()) lista.push('<p class="n">Aún no tienes carpetas. Crea una (por ejemplo «Nóminas» o «Bienvenida») y guarda ahí tus respuestas base, todas las que quieras. </p>');
    }
    caja.innerHTML = `<details id="carpDet" ${abierto ? 'open' : ''}><summary><b>Carpetas de respuestas</b> · ${todas.length} ${todas.length === 1 ? 'carpeta' : 'carpetas'}, ${total} respuestas</summary><div class="box" style="margin-top:6px">
      <input type="text" id="cQ" value="${esc(q)}" placeholder="Buscar carpeta por nombre…">
      <div style="margin-top:4px">${lista.join('')}</div>
      <div class="row" style="margin-top:8px;flex-wrap:nowrap"><input type="text" id="cNueva" maxlength="80" placeholder="Nombre de una carpeta nueva"><button class="btn" id="cCrear">Crear</button></div>
      ${TEXTOS_SYNC[d.estado] ? `<p class="n" style="margin-top:6px">${TEXTOS_SYNC[d.estado]}</p>` : ''}</div></details>`;
    if (enfocado === 'cQ') { const i = $('cQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  // Escribe o copia un texto de una carpeta en la conversación abierta.
  async function entregar(texto, escribir) {
    texto = rellenar(texto);
    const quien = ultimo ? { nombre: ultimo.nombre, nombreCompleto: ultimo.contacto.nombre || '', tipo: ultimo.propuestas?.clave || '', relacion: ultimo.relacion || '' } : {};
    if (escribir && canal && pestana != null) {
      const r = await hablar({ ria: 'escribir', texto, ...quien });
      if (r?.ok) return aviso('Escrito en el cuadro. Revísalo y envíalo tú.');
    }
    if (await copiarConFormato(texto)) { aviso(escribir && canal ? 'No he podido escribir en el cuadro: lo he copiado, pégalo con Ctrl+V.' : 'Copiado'); if (canal) hablar({ ria: 'vigilar', texto, ...quien }); } else aviso('No se pudo copiar');
  }
  async function clicCarpetas(t) {
    const ds = t.dataset;
    if (t.id === 'cCrear') {
      const n = limpio($('cNueva').value);
      if (!n) return aviso('Ponle un nombre a la carpeta'), true;
      const c = await C.crear(n); cEstado.abiertas.add(c.id); cEstado.editando = { cid: c.id, rid: '' };
      aviso('Carpeta creada: añade tus respuestas'); pintarCarpetas(); return true;
    }
    if (ds.cUsar != null) { const x = cEstado.items[+ds.cUsar]; if (x) await entregar(x, true); return true; }
    if (ds.cNegrita) {
      const a = $('crTexto'), i = a.selectionStart, f = a.selectionEnd;
      if (i === f) return aviso('Selecciona primero el trozo que quieras en negrita'), true;
      a.value = a.value.slice(0, i) + '**' + a.value.slice(i, f) + '**' + a.value.slice(f);
      a.focus(); a.setSelectionRange(i, f + 4); return true;
    }
    if (ds.cCancelar) { cEstado.editando = cEstado.compartiendo = cEstado.pegando = null; pintarCarpetas(); return true; }
    if (ds.cNuevaR) { cEstado.editando = { cid: ds.cNuevaR, rid: '' }; cEstado.pegando = cEstado.compartiendo = null; pintarCarpetas(); return true; }
    if (ds.cEditar) { cEstado.editando = { cid: ds.cEditar, rid: ds.rid }; pintarCarpetas(); return true; }
    if (ds.cGuardarR) {
      const r = await C.guardarRespuesta(ds.cGuardarR, { id: ds.rid || undefined, titulo: $('crTitulo').value, texto: $('crTexto').value, para: 'todos' });
      if (!r) return aviso('Escribe el texto de la respuesta'), true;
      cEstado.editando = null; aviso('Guardada en la carpeta'); pintarCarpetas(); return true;
    }
    if (ds.cBorrarR) { await C.borrarRespuesta(ds.cBorrarR, ds.rid); aviso('Respuesta borrada'); pintarCarpetas(); return true; }
    if (ds.cPegar) { cEstado.pegando = ds.cPegar; cEstado.editando = cEstado.compartiendo = null; pintarCarpetas(); return true; }
    if (ds.cPegarOk) {
      const secciones = seccionesDoc($('cPegarTxt').value);
      const para = 'todos';
      for (const x of secciones) await C.guardarRespuesta(ds.cPegarOk, { titulo: x.titulo ? x.titulo.toLowerCase().replace(/^./, l => l.toUpperCase()) : '', texto: x.t, para });
      cEstado.pegando = null; aviso(secciones.length ? `Añadidas ${secciones.length} respuestas` : 'No he encontrado respuestas en ese texto'); pintarCarpetas(); return true;
    }
    if (ds.cCompartir) { cEstado.compartiendo = ds.cCompartir; cEstado.editando = cEstado.pegando = null; pintarCarpetas(); return true; }
    if (ds.cCompartirOk) {
      const lista = C.correos($('cCorreos').value), todos = $('cTodos').checked;
      await C.compartir(ds.cCompartirOk, lista, todos);
      cEstado.compartiendo = null;
      const st = (await C.leer()).estado;
      aviso(todos ? 'Compartida con todo el equipo' : lista.length ? `Compartida con ${lista.length} ${lista.length === 1 ? 'compañero' : 'compañeros'}` : 'Ya no se comparte con nadie');
      if (st !== 'ok' && (todos || lista.length)) setTimeout(() => aviso(TEXTOS_SYNC[st] || ''), 1800);
      pintarCarpetas(); return true;
    }
    if (ds.cRenombrar) {
      const fila = t.closest('details');
      if (!fila.querySelector('#cNombre')) { t.insertAdjacentHTML('afterend', `<span class="row" style="flex-wrap:nowrap;width:100%"><input type="text" id="cNombre" maxlength="80" value="${esc(fila.querySelector('summary b').textContent)}"><button class="btn pr mini" data-c-renombrar-ok="${ds.cRenombrar}">Guardar</button></span>`); $('cNombre').focus(); }
      return true;
    }
    if (ds.cRenombrarOk) { await C.renombrar(ds.cRenombrarOk, $('cNombre').value); pintarCarpetas(); return true; }
    if (ds.cBorrar) {
      if (cEstado.borrando !== ds.cBorrar) { cEstado.borrando = ds.cBorrar; pintarCarpetas(); return true; }
      cEstado.borrando = null; await C.borrar(ds.cBorrar); aviso('Carpeta borrada'); pintarCarpetas(); return true;
    }
    return false;
  }

  // Copia con formato: las negritas se pegan en negrita en Gmail y en cualquier editor que acepte formato;
  // donde solo entra texto (WhatsApp, Chatwoot) van con *asteriscos*, que WhatsApp muestra en negrita.
  async function copiarConFormato(texto) {
    const conNegrita = /\*\*(.+?)\*\*/.test(texto);
    if (!conNegrita) return copiar(texto);
    const plano = canal === 'gmail' ? sinMarcas(texto) : String(texto).replace(/\*\*(.+?)\*\*/g, '*$1*');
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([N.aHTML(texto)], { type: 'text/html' }), 'text/plain': new Blob([plano], { type: 'text/plain' }) })]);
      return true;
    } catch (_) {}
    // Si el navegador no deja copiar con formato, se copia el HTML a mano.
    const d = document.createElement('div'); d.contentEditable = 'true'; d.innerHTML = N.aHTML(texto); document.body.appendChild(d);
    const r = document.createRange(); r.selectNodeContents(d); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    const ok = document.execCommand('copy'); d.remove(); return ok || copiar(plano);
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch (_) {}
    const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }

  root.addEventListener('click', async ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.id === 'proponer') return proponer(false);
    if (await clicCarpetas(t)) return;
    if (t.dataset.rel && lectura) {
      const rels = await leer(K_REL, {});
      rels[claveRel(lectura.contacto)] = t.dataset.rel;
      pintarRelacion(t.dataset.rel);
      guardar(K_REL, rels);
      // Al instante: se usa la conversación ya leída y se corta la IA que estuviera redactando para la otra opción.
      return proponer(true);
    }
    if (t.id === 'iaActivar') { try { pintarIA('downloading'); const s = await crearIA(); s.destroy(); pintarIA('available'); } catch (_) { await comprobarIA(); } return; }
    if (t.id === 'diag') { const d = await hablar({ ria: 'diagnostico' }); aviso(d?.texto && await copiar(d.texto) ? 'Diagnóstico copiado: pégalo en el chat con Claude' : 'No se pudo copiar'); return; }
    if (t.dataset.usar != null || t.dataset.copiar != null) {
      const texto = ultimo?.propuestas?.respuestas?.[+(t.dataset.usar ?? t.dataset.copiar)]?.texto;
      if (!texto) return;
      const quien = { nombre: ultimo.nombre, nombreCompleto: ultimo.contacto.nombre || '', tipo: ultimo.propuestas.clave || '', relacion: ultimo.relacion || '' };
      if (t.dataset.usar != null) {
        const r = await hablar({ ria: 'escribir', texto, ...quien });
        if (r?.ok) return aviso('Escrito en el cuadro. Revísalo y envíalo tú.');
        await copiarConFormato(texto);
        hablar({ ria: 'vigilar', texto, ...quien });
        return aviso(r?.motivo === 'sin-cuadro' ? `Abre el cuadro de respuesta${canal === 'gmail' ? ' (pulsa Responder)' : ''}. Mientras, lo he copiado.` : 'No he podido escribir en el cuadro: lo he copiado, pégalo con Ctrl+V.');
      }
      if (await copiarConFormato(texto)) { aviso('Copiado'); hablar({ ria: 'vigilar', texto, ...quien }); } else aviso('No se pudo copiar');
      return;
    }
    if (t.id === 'guardarDatos' && ultimo?.clave) {
      const fichas = await leer(K_FICHAS, {});
      const f = fichas[ultimo.clave] || { nombre: ultimo.contacto.nombre, canal, notas: [], datos: {} };
      root.querySelectorAll('.dat input:checked').forEach(i => { const d = ultimo.propuestas.datos[+i.id.slice(1)]; if (d) f.datos[d.campo] = d.valor; });
      f.actualizado = new Date().toISOString();
      fichas[ultimo.clave] = f;
      await guardar(K_FICHAS, fichas);
      aviso('Guardado en la ficha'); pintarFicha();
      return;
    }
    if (t.id === 'addNota' || t.dataset.borrar != null) {
      const c = lectura?.contacto || {}, k = claveFicha(c);
      if (!k) return;
      const fichas = await leer(K_FICHAS, {});
      const f = fichas[k] || { nombre: c.nombre, canal, notas: [], datos: {} };
      if (t.id === 'addNota') { const v = limpio($('nota').value); if (!v) return; f.notas.push({ t: v.slice(0, 200), fecha: new Date().toISOString() }); }
      else f.notas.splice(+t.dataset.borrar, 1);
      f.actualizado = new Date().toISOString();
      fichas[k] = f;
      await guardar(K_FICHAS, fichas);
      pintarFicha();
      return;
    }
    if (t.id === 'fImportar') {
      const fr = await leer(K_FRASES, {});
      const n = importarTexto($('fPegar').value, fr);
      await guardar(K_FRASES, fr);
      aviso(n ? `Añadidas ${n} frases. Ya salen en las propuestas.` : 'No he encontrado frases nuevas');
      return pintarEstilo();
    }
    if (t.id === 'fOlvidar') { await guardar(K_FRASES, {}); aviso('Frases borradas'); return pintarEstilo(); }
    if (t.id === 'eGuardar' || t.id === 'eOlvidar') {
      const e = { ...estiloVacio(), ...(await leer(K_ESTILO, {})) };
      if (t.id === 'eOlvidar') { e.aprendido = []; e.ejemplos = []; e.saludo = ''; }
      else { e.saludo = limpio($('eSal').value); e.despedida = limpio($('eDesp').value); e.emojis = { si: true, no: false }[$('eEmo').value] ?? null; e.breve = $('eBreve').checked; e.notas = limpio($('eNotas').value); }
      await guardar(K_ESTILO, e);
      aviso(t.id === 'eOlvidar' ? 'Olvidado' : 'Guardado: las propuestas ya usan tu estilo');
      pintarEstilo();
      if (ultimo) proponer(false);
    }
  });
  let cBusca = 0;
  root.addEventListener('input', ev => { if (ev.target.id === 'cQ') { clearTimeout(cBusca); cBusca = setTimeout(pintarCarpetas, 200); } });
  // Recordar qué carpetas están abiertas al volver a pintar.
  root.addEventListener('toggle', ev => { const id = ev.target.dataset?.cid; if (id) ev.target.open ? cEstado.abiertas.add(id) : cEstado.abiertas.delete(id); }, true);
  root.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'nota') { ev.preventDefault(); $('addNota').click(); } if (ev.key === 'Enter' && ev.target.id === 'cNueva') { ev.preventDefault(); $('cCrear').click(); } if (ev.key === 'Enter' && ev.target.id === 'cNombre') { ev.preventDefault(); root.querySelector('[data-c-renombrar-ok]')?.click(); } });

  // Al abrir el desplegable, leer la conversación y proponer (es gratis e instantáneo).
  detalles.addEventListener('toggle', () => { guardar('respuestasIA.desplegado', detalles.open); if (detalles.open) refrescar(true); });
  chrome.tabs.onActivated.addListener(() => { if (fija == null) buscarPestana(); });
  chrome.tabs.onUpdated.addListener((id, cambio) => { if (id === pestana || (fija == null && cambio.url)) buscarPestana(); });
  chrome.windows?.onFocusChanged?.addListener(() => { if (fija == null) buscarPestana(); });
  chrome.runtime.onMessage.addListener((m, sender) => {
    if (!m || typeof m.ria !== 'string') return;
    if (m.ria === 'cambio' && fija == null && sender.tab?.active && sender.tab.id !== pestana) buscarPestana();
    else if (m.ria === 'cambio' && sender.tab?.id === pestana && detalles.open) refrescar();
    if (m.ria === 'aprendido' && sender.tab?.id === pestana) { if (m.nuevos?.length) aviso('Aprendido de tu retoque: ' + m.nuevos.join(' · ')); pintarEstilo(); }
    if (m.ria === 'abrir') { detalles.open = true; raiz.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  });

  $('version').textContent = 'Versión ' + (chrome.runtime.getManifest?.().version_name || '');
  // El lector de cada página avisa al cargar y al volver a ella: si es la pestaña de delante, se actualiza.
  chrome.runtime.onMessage.addListener((m, sender) => { if (m?.ria === 'hola' && fija == null && sender.tab?.active) buscarPestana(); });
  comprobarIA();
  pintarCarpetas();
  C.sincronizar().then(pintarCarpetas).catch(() => {});
  // Las carpetas compartidas por otros compañeros llegan solas (cada 5 minutos con el panel abierto).
  setInterval(() => { if (!document.hidden) C.sincronizar().then(pintarCarpetas).catch(() => {}); }, 5 * 60 * 1000);
  chrome.storage.onChanged?.addListener((c, area) => { if (area === 'local' && c['respuestasIA.carpetas'] && !root.activeElement?.closest?.('#carpetas')) pintarCarpetas(); });
  // El documento de Chatwoot ya no se usa: se borra lo que quedara guardado de él.
  leer(K_FRASES, {}).then(fr => { if (fr._doc) { delete fr._doc; guardar(K_FRASES, fr); } });
  chrome.storage.local.remove('respuestasIA.docChatwoot').catch?.(() => {});
  leer('respuestasIA.desplegado', true).then(si => { detalles.open = !!si; buscarPestana(); });
  // Para pruebas: fijar la pestaña que se lee.
  globalThis.RespuestasPanel = { fijarPestana(id) { fija = id; return buscarPestana(); } };
})();
