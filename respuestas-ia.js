// Agenda Staff · Respuestas sugeridas con IA (rama de prueba)
// Se carga en WhatsApp Web, Gmail y Chatwoot. Lee SOLO la conversación que la persona tiene abierta
// cuando pulsa «Proponer respuestas», y deja el texto elegido en el cuadro de respuesta.
// Nunca envía mensajes: el envío siempre lo hace la persona.
(() => {
  if (window.__agendaRespuestasIA) return;
  window.__agendaRespuestasIA = true;

  const CANAL = /(^|\.)web\.whatsapp\.com$/.test(location.hostname) ? 'whatsapp'
    : location.hostname === 'mail.google.com' ? 'gmail'
    : /chatwoot/i.test(location.hostname) ? 'chatwoot' : null;
  if (!CANAL) return;
  const NOMBRE_CANAL = { whatsapp: 'WhatsApp Web', gmail: 'Gmail', chatwoot: 'Chatwoot' }[CANAL];
  const K_ESTILO = 'respuestasIA.estilo';
  const K_FICHAS = 'respuestasIA.fichas';
  const K_ABIERTO = 'respuestasIA.panelAbierto';

  // ---------- utilidades ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const limpio = s => String(s ?? '').replace(/‎|‏/g, '').replace(/[ \t]+\n/g, '\n').trim();
  const primero = n => { const p = String(n || '').trim().split(/\s+/)[0] || ''; return /^[+\d(]/.test(p) ? '' : p; };
  const emojiRe = /\p{Extended_Pictographic}/u;
  const tapar = s => String(s)
    .replace(/\b[XYZ]\d{7}[A-Z]\b/gi, '[NIE]').replace(/\b\d{8}[A-Z]\b/gi, '[DNI]')
    .replace(/\bES\d{2}(?:[\s-]?\d{4}){5}\b/gi, '[IBAN]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[CORREO]')
    .replace(/(?:\+34[\s-]?)?\b[6789]\d{2}[\s-]?\d{2,3}[\s-]?\d{2,3}[\s-]?\d{0,2}\b/g, '[TELÉFONO]');
  const telefono = s => { const m = String(s || '').match(/\+?\d[\d\s().-]{7,}\d/); if (!m) return ''; let d = m[0].replace(/\D/g, ''); if (d.length === 9) d = '34' + d; return d.length >= 9 ? '+' + d : ''; };
  const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const extensionViva = () => !!chrome?.runtime?.id;
  async function leer(k, def) { try { const r = await chrome.storage.local.get(k); return r[k] ?? def; } catch (_) { return def; } }
  async function guardar(k, v) { try { await chrome.storage.local.set({ [k]: v }); } catch (_) {} }

  // ---------- lectura de cada web ----------
  // Último recurso, para cuando la web cambia sus clases: busca los textos de los mensajes en la zona
  // de conversación y decide quién habla por su posición (a la derecha, lo que envía el equipo).
  function mensajesPorPosicion(zona, nombreContacto) {
    const caja = zona.getBoundingClientRect();
    const centro = caja.left + caja.width / 2;
    const excluir = zona.querySelector('header, footer');
    const candidatos = [...zona.querySelectorAll('[data-pre-plain-text], [role="row"], .copyable-text, span.selectable-text, span[dir="ltr"], span[dir="auto"]')]
      .filter(el => !el.closest('header, footer') && visible(el)).slice(-300);
    const vistos = new Set(), out = [];
    for (const el of candidatos) {
      // Nos quedamos con el elemento más externo de cada mensaje
      if (candidatos.some(o => o !== el && o.contains(el))) continue;
      let texto = limpio(el.innerText || '').replace(/\n?\s*\d{1,2}:\d{2}(\s*[ap]\.?\s*m\.?)?\s*$/i, '').trim();
      if (!texto || texto.length < 2 || vistos.has(texto) || /^\d{1,2}:\d{2}$/.test(texto)) continue;
      const r = (el.querySelector('span.selectable-text, span[dir]') || el).getBoundingClientRect();
      if (r.width > caja.width * 0.9) continue; // separadores de fecha, avisos del sistema a todo lo ancho
      vistos.add(texto);
      const pre = el.getAttribute?.('data-pre-plain-text') || el.querySelector?.('[data-pre-plain-text]')?.getAttribute('data-pre-plain-text') || '';
      const autor = limpio((pre.match(/\]\s*([^:]+):\s*$/) || [])[1] || '');
      let rol = (r.left + r.right) / 2 > centro ? 'equipo' : 'candidato';
      if (autor && nombreContacto) rol = autor === nombreContacto ? 'candidato' : rol;
      out.push({ rol, autor, texto: texto.slice(0, 3000) });
    }
    void excluir;
    return out.slice(-20);
  }

  // Resumen de la estructura de la página (sin textos ni datos) para ajustar la lectura si falla.
  function diagnostico() {
    const zona = CANAL === 'whatsapp' ? document.querySelector('#main') : CANAL === 'gmail' ? document.querySelector('div[role="main"]') : (document.querySelector('#app') || document.body);
    const cuenta = sel => { try { return zona ? zona.querySelectorAll(sel).length : 0; } catch (_) { return 'x'; } };
    const clases = {};
    zona?.querySelectorAll('*').forEach(el => [...el.classList].forEach(c => { if (!/^[a-z0-9]{6,9}$/i.test(c) || c.includes('-')) clases[c] = (clases[c] || 0) + 1; }));
    const atributos = {};
    zona?.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => { if (/^(data-|role|aria-label$)/.test(a.name)) atributos[a.name + (a.name === 'role' ? '=' + a.value : '')] = (atributos[a.name + (a.name === 'role' ? '=' + a.value : '')] || 0) + 1; }));
    const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => k + ':' + v).join(' ');
    return [`Agenda Staff diagnóstico · ${CANAL} · ${chrome.runtime.getManifest().version_name}`, `zona:${!!zona}`,
      ['.message-in', '.message-out', '[data-id^="true_"]', '[data-id^="false_"]', '[data-pre-plain-text]', '[role="row"]', '.selectable-text', '.copyable-text', '[data-bubble-name]', '.ProseMirror', 'li.left', 'li.right', 'div.adn', '.a3s', '[data-message-id]', '.ii.gt', '.gD[email]', '[email]', 'a[href^="tel:"]', '.conversation-header', '.user--name', 'li.center'].map(x => x + '=' + cuenta(x)).join(' '),
      'leídos: ' + (() => { try { const m = web.mensajes(); return m.length + ' (' + m.map(x => x.rol[0]).join('') + ')'; } catch (e) { return 'error ' + e.message; } })(),
      'contacto: ' + (() => { const c = web.contacto(); return [c.nombre ? 'nombre' : '-', c.telefono ? 'tel' : '-', c.correo ? 'correo' : '-'].join(','); })(),
      'atributos: ' + top(atributos), 'clases: ' + top(clases)].join('\n');
  }

  const adaptadores = {
    whatsapp: {
      contacto() {
        const h = document.querySelector('#main header');
        const t = h?.querySelector('span[title]')?.getAttribute('title') || h?.querySelector('[dir="auto"]')?.textContent || '';
        const nombre = limpio(t);
        return { nombre, telefono: telefono(nombre) };
      },
      mensajes() {
        const main = document.querySelector('#main');
        if (!main) return [];
        const out = [];
        main.querySelectorAll('.message-in, .message-out').forEach(b => {
          const nodo = b.querySelector('[data-pre-plain-text]');
          const texto = limpio(b.querySelector('.selectable-text')?.innerText || nodo?.innerText || '');
          if (!texto) return;
          const pre = nodo?.getAttribute('data-pre-plain-text') || '';
          const autor = limpio((pre.match(/\]\s*([^:]+):\s*$/) || [])[1] || '');
          out.push({ rol: b.classList.contains('message-out') ? 'equipo' : 'candidato', autor, texto });
        });
        if (out.length) return out;
        // Alternativa: cada mensaje lleva data-id que empieza por true_ (enviado) o false_ (recibido).
        main.querySelectorAll('[data-id^="true_"], [data-id^="false_"]').forEach(b => {
          if (b.parentElement?.closest('[data-id^="true_"], [data-id^="false_"]')) return;
          const nodo = b.querySelector('[data-pre-plain-text]');
          const texto = limpio(b.querySelector('.selectable-text, .copyable-text')?.innerText || '');
          if (!texto) return;
          const autor = limpio(((nodo?.getAttribute('data-pre-plain-text') || '').match(/\]\s*([^:]+):\s*$/) || [])[1] || '');
          out.push({ rol: b.getAttribute('data-id').startsWith('true_') ? 'equipo' : 'candidato', autor, texto });
        });
        if (out.length) return out;
        return mensajesPorPosicion(main, this.contacto().nombre);
      },
      cuadro() {
        const c = [...document.querySelectorAll('#main footer [contenteditable="true"], #main [contenteditable="true"][role="textbox"], #main [contenteditable="true"][data-tab]')].filter(visible);
        return c[c.length - 1] || null;
      }
    },
    gmail: {
      miCorreo() { return (document.title.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [])[0]?.toLowerCase() || ''; },
      contacto() {
        const yo = this.miCorreo();
        const remit = [...document.querySelectorAll('.gD[email]')].concat(document.querySelector('.gD[email]') ? [] : [...document.querySelectorAll('div[role="main"] [data-message-id] [email]')]).map(e => ({ correo: e.getAttribute('email').toLowerCase(), nombre: e.getAttribute('name') || e.textContent }));
        const otro = remit.reverse().find(r => r.correo !== yo) || remit[0];
        return otro ? { nombre: limpio(otro.nombre), correo: otro.correo } : { nombre: '' };
      },
      mensajes() {
        const yo = this.miCorreo();
        const zona = document.querySelector('div[role="main"]') || document;
        let bloques = [...zona.querySelectorAll('div.adn')];
        if (!bloques.length) bloques = [...zona.querySelectorAll('[data-message-id]')].filter(b => !b.parentElement?.closest('[data-message-id]'));
        const out = bloques.map(m => {
          const r = m.querySelector('.gD[email], [email]');
          const correo = r?.getAttribute('email')?.toLowerCase() || '';
          const cuerpo = m.querySelector('.a3s, .ii.gt, div[dir="ltr"], div[dir="auto"]');
          const texto = limpio(cuerpo?.innerText || '').slice(0, 3000);
          return texto ? { rol: yo && correo === yo ? 'equipo' : 'candidato', autor: limpio(r?.getAttribute('name') || ''), texto } : null;
        }).filter(Boolean);
        if (out.length || zona === document) return out;
        // Último recurso: el bloque de texto más largo del correo abierto.
        const bloque = [...zona.querySelectorAll('div[dir="ltr"], div[dir="auto"], .a3s, .ii')].filter(visible).sort((a, b) => b.innerText.length - a.innerText.length)[0];
        const texto = limpio(bloque?.innerText || '').slice(0, 3000);
        return texto.length > 10 ? [{ rol: 'candidato', autor: '', texto }] : [];
      },
      cuadro() {
        const c = [...document.querySelectorAll('div[contenteditable="true"][role="textbox"], div[contenteditable="true"][g_editable="true"]')].filter(visible);
        return c[c.length - 1] || null;
      }
    },
    chatwoot: {
      contacto() {
        let nombre = limpio(document.querySelector('.conversation-header .user--name, .conversation--header .user--name, [data-test-id="conversation-header"] h3, .conversation-header h3, .conversation-header [class*="name"], .contact--name, .contact-info .name')?.textContent || '');
        if (!nombre) {
          // Junto al teléfono del panel de contacto suele estar el nombre.
          const sec = document.querySelector('a[href^="tel:"]')?.closest('section, aside, [class*="contact"]');
          nombre = limpio(sec?.querySelector('h1, h2, h3, h4, [class*="name"]')?.textContent || '');
        }
        if (telefono(nombre) && nombre.replace(/[\d\s+()-]/g, '').length < 2) nombre = '';
        const tel = document.querySelector('a[href^="tel:"]')?.getAttribute('href')?.slice(4) || document.querySelector('.contact--details, .contact-info')?.innerText || '';
        const correo = (document.querySelector('a[href^="mailto:"]')?.getAttribute('href') || '').slice(7).toLowerCase();
        return { nombre, telefono: telefono(tel) || telefono(nombre), correo };
      },
      mensajes() {
        const out = [];
        // Versión clásica: <li class="left|right"> dentro de .conversation-panel
        document.querySelectorAll('.conversation-panel > li.left, .conversation-panel > li.right').forEach(li => {
          if (li.querySelector('.is-private, .bubble.is-private')) return;
          const texto = limpio(li.querySelector('.message-text__wrap, .text-content, .bubble')?.innerText || '');
          if (AVISO_SISTEMA.test(texto)) return;
          const autor = limpio(li.querySelector('.sender--name, .message__sender')?.textContent || '');
          if (texto) out.push({ rol: li.classList.contains('right') ? 'equipo' : 'candidato', autor, texto });
        });
        if (out.length) return out;
        // Versión nueva: burbujas con data-bubble-name y alineación por clase
        document.querySelectorAll('[data-bubble-name]').forEach(b => {
          const fila = b.closest('li, [class*="justify-"]');
          if (/private|nota|note|activity|actividad/i.test(b.getAttribute('data-bubble-name') || '')) return;
          const texto = limpio(b.innerText || '');
          if (AVISO_SISTEMA.test(texto)) return;
          const derecha = /justify-end|right/.test(fila?.className || '');
          if (texto) out.push({ rol: derecha ? 'equipo' : 'candidato', autor: '', texto });
        });
        return out;
      },
      cuadro() {
        return document.querySelector('.reply-box .ProseMirror[contenteditable="true"]') || document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector('.reply-box textarea, textarea.input');
      }
    }
  };
  const web = adaptadores[CANAL];
  // Avisos del sistema de Chatwoot que no son mensajes del candidato.
  const AVISO_SISTEMA = /^(la conversaci[oó]n|conversation|se ha |has been |.{0,40}\b(asign[oóa]|assigned|marcad[ao]|marked|resuelt[ao]|resolved|reabiert[ao]|reopened|etiqueta|label|prioridad|priority|silenci|muted|snoozed|pospuest)\b)/i;
  // Solo se muestra el botón cuando hay una conversación abierta.
  const hayConversacion = () => CANAL === 'whatsapp' ? !!document.querySelector('#main')
    : CANAL === 'gmail' ? !!document.querySelector('div.adn, .gD[email], div[role="main"] [data-message-id], div[role="main"] .a3s')
    : !!(web.cuadro() || document.querySelector('.conversation-panel, [data-bubble-name]'));

  function leerConversacion() {
    const sel = limpio(window.getSelection?.().toString() || '');
    const c = web.contacto();
    let msgs = [];
    try { msgs = web.mensajes(); } catch (_) {}
    if (sel && !panel.contains(window.getSelection().anchorNode)) {
      msgs = [{ rol: 'candidato', autor: '', texto: sel.slice(0, 3000) }];
    }
    return { contacto: c, mensajes: msgs.slice(-14), deSeleccion: !!sel };
  }
  const claveFicha = c => c.telefono ? 'tel:' + c.telefono : c.correo ? 'mail:' + c.correo : c.nombre ? 'nombre:' + c.nombre.toLowerCase() : '';

  // ---------- escribir en el cuadro (sin enviar) ----------
  function textoDe(el) { return el ? limpio(el.value ?? el.innerText ?? '') : ''; }
  function escribir(el, texto) {
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      set.call(el, texto);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(r);
    if (CANAL === 'gmail') {
      document.execCommand('insertHTML', false, esc(texto).replace(/\n/g, '<br>'));
    } else {
      document.execCommand('delete', false);
      texto.split('\n').forEach((linea, i, todas) => {
        if (linea) document.execCommand('insertText', false, linea);
        if (i < todas.length - 1) document.execCommand('insertLineBreak', false) || document.execCommand('insertParagraph', false);
      });
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const primeraLinea = texto.split('\n').find(Boolean) || '';
    return textoDe(el).includes(primeraLinea.slice(0, 20));
  }

  // ---------- estilo de la persona y aprendizaje ----------
  let nombreActual = '', tipoActual = '', nombreCompletoActual = '';
  const estiloVacio = () => ({ saludo: '', despedida: '', emojis: null, breve: false, notas: '', aprendido: [], ejemplos: [] });
  function aprender(estilo, original, enviado) {
    const nuevos = [];
    const lineas = s => s.split('\n').map(x => x.trim()).filter(Boolean);
    const oe = emojiRe.test(original), se = emojiRe.test(enviado);
    if (oe && !se && estilo.emojis !== false) { estilo.emojis = false; nuevos.push('Sin emojis'); }
    if (!oe && se && estilo.emojis !== true) { estilo.emojis = true; nuevos.push('Con emojis'); }
    const ol = lineas(original), sl = lineas(enviado), ultima = sl[sl.length - 1] || '';
    if (sl.length > 1 && !ol.includes(ultima) && ultima.length <= 60) { estilo.despedida = ultima; nuevos.push(`Se despide con «${ultima}»`); }
    const s0 = (sl[0] || '').match(/^[^,.!?]{1,30}[,.!?]/)?.[0], o0 = (ol[0] || '').match(/^[^,.!?]{1,30}[,.!?]/)?.[0];
    if (s0 && o0 && s0 !== o0) { estilo.saludo = nombreActual && s0.includes(nombreActual) ? s0.replace(nombreActual, '{nombre}') : s0; nuevos.push(`Saluda con «${s0}»`); }
    if (enviado.length < original.length * 0.6 && !estilo.breve) { estilo.breve = true; nuevos.push('Prefiere mensajes cortos'); }
    for (const n of nuevos) {
      const raiz = n.split('«')[0];
      estilo.aprendido = estilo.aprendido.filter(x => x.split('«')[0] !== raiz);
      estilo.aprendido.push(n);
    }
    estilo.aprendido = estilo.aprendido.slice(-12);
    estilo.ejemplos = [...estilo.ejemplos.filter(e => e !== enviado), enviado].slice(-8);
    return nuevos;
  }

  let vigilancia = null;
  function vigilarEnvio(original) {
    vigilancia?.parar();
    let ultimo = original, inicio = Date.now(), el = web.cuadro();
    // Se toma el texto justo antes de que la web lo envíe (al pulsar Intro o el botón de enviar).
    const tomar = () => { const a = el && el.isConnected ? textoDe(el) : ''; if (a) ultimo = a; };
    el?.addEventListener('input', tomar);
    document.addEventListener('keydown', tomar, true);
    document.addEventListener('pointerdown', tomar, true);
    vigilancia = {
      parar() { clearInterval(this.id); el?.removeEventListener('input', tomar); document.removeEventListener('keydown', tomar, true); document.removeEventListener('pointerdown', tomar, true); },
      id: setInterval(async () => {
        if (!extensionViva() || Date.now() - inicio > 15 * 60 * 1000) return vigilancia.parar();
        const actual = el && el.isConnected ? textoDe(el) : '';
        if (actual) { ultimo = actual; return; }
        vigilancia.parar();
        const estilo = { ...estiloVacio(), ...(await leer(K_ESTILO, {})) };
        const nuevos = ultimo.trim() !== original.trim() ? aprender(estilo, original, ultimo) : (estilo.ejemplos = [...estilo.ejemplos, ultimo].slice(-8), []);
        await guardar(K_ESTILO, estilo);
        // Lo que envías también queda como frase del equipo para este tipo de mensaje.
        if (tipoActual) { const fr = await leer(K_FRASES, {}); if (sumarFrase(fr, tipoActual, prepararFrase(ultimo, nombreCompletoActual), 2)) await guardar(K_FRASES, fr); }
        if (nuevos.length) aviso('Aprendido de tu retoque: ' + nuevos.join(' · '));
        pintarEstilo();
      }, 500)
    };
  }

  // ---------- respuestas tipo sin IA (gratis, en cualquier ordenador) ----------
  const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  function detectarDatos(texto) {
    const t = texto.toLowerCase(), datos = [];
    const talla = texto.match(/\btalla\s+(XXL|XL|XS|S|M|L|\d{2})\b/i);
    if (talla) datos.push({ campo: 'Talla', valor: talla[1].toUpperCase() });
    const ciudad = texto.match(/\b(?:[Ss]oy de|[Vv]ivo en|[Ee]stoy en)\s+([A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?)/);
    if (ciudad) datos.push({ campo: 'Ciudad', valor: ciudad[1] });
    const no = DIAS.filter(d => new RegExp(`no (puedo|podré|voy)[^.!?]*\\b${d}\\b|\\b${d}\\b[^.!?]*no (puedo|podré|voy)`).test(t));
    const si = DIAS.filter(d => new RegExp(`\\b${d}\\b`).test(t) && !no.includes(d));
    if (no.length) datos.push({ campo: 'No disponible', valor: no.join(', ') });
    if (/fin de semana/.test(t) && !no.length) datos.push({ campo: 'Disponibilidad', valor: 'Fin de semana' });
    else if (si.length) datos.push({ campo: 'Disponibilidad', valor: si.join(', ') });
    const mes = t.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/);
    if (mes && !si.length && /disponib|algo para|libre|puedo/.test(t)) datos.push({ campo: 'Disponibilidad', valor: mes[1][0].toUpperCase() + mes[1].slice(1) });
    if (/\bcoche\b|carn[eé]t? de conducir|\bcarn[eé]\b/.test(t)) datos.push({ campo: 'Vehículo', valor: 'Coche o carné' });
    if (/(os|te) (he )?(mand|envi)[ée]?[^.]*\bdni\b|\bdni\b[^.]*(mandado|enviado)/.test(t)) datos.push({ campo: 'DNI', valor: 'Dice que lo ha enviado' });
    return datos;
  }

  // Cada tipo suma puntos por las expresiones que aparecen; gana el que más tenga.
  const SEÑALES = {
    baja: [/no (voy a )?(pod|ir)/, /enferm|fiebre|me encuentro mal|malo|mala\b/, /cancel|darme de baja|no podr[ée]/],
    cambio: [/al final/, /ya no puedo|me ha salido|en vez de|mejor el|cambiar/, /\bpero el\b|\bs[ií] (puedo|sin problema)/],
    interesado: [/disponib|libre|puedo (todo|toda|los|el)\b/, /algo para|ten[eé]is algo|necesit[aá]is/, /oferta|vacante|trabaj|apunt|interesad/, /evento|feria|congreso/],
    documentos: [/\bdni\b|\bnie\b/, /seguridad social|n[uú]mero de cuenta|iban/, /document|contrato|n[oó]mina|\balta\b/, /qu[ée] (m[aá]s )?falta/],
    cierre: [/^(?:(?:ok|vale|perfecto|genial|gracias|muchas|mil|de acuerdo)[\s!.,👍😊🙏]*)+$/u]
  };
  function clasificar(t) {
    let mejor = 'general', max = 0;
    for (const [tipo, res] of Object.entries(SEÑALES)) {
      const n = res.filter(r => r.test(t)).length + (tipo === 'baja' && /no (voy a )?(pod|ir)/.test(t) && /\b(al final s[ií]|s[ií] puedo)\b/.test(t) ? -2 : 0);
      if (n > max) { max = n; mejor = tipo; }
    }
    return mejor;
  }

  const CUERPOS = {
    interesado: ['Candidato interesado', [
      ['Pregunta días', '¡Qué bien que te animes! Cuéntame qué días tienes libres y te digo lo que tenemos que te pueda encajar.'],
      ['Llamada', '¡Genial! ¿Te va bien que te llame un momento y te cuento los eventos que tenemos ahora?'],
      ['Lo apunta', '¡Perfecto! Te apunto como disponible y en cuanto cerremos turnos te escribo con todos los detalles.']]],
    documentos: ['Duda sobre documentos', [
      ['Explica', 'Para darte de alta necesito: foto del DNI por las dos caras, tu número de la Seguridad Social y el número de cuenta. Me lo puedes mandar por aquí mismo. Si no tienes el número de la Seguridad Social, se pide online en Importass en un momento.'],
      ['Revisa', 'Dame un segundo que lo reviso y te digo exactamente qué falta.'],
      ['Confirma', '¡Recibido, mil gracias! Si falta algo te aviso, pero en principio ya lo tienes todo.']]],
    cambio: ['Cambio de disponibilidad', [
      ['Lo arregla', 'Mil gracias por avisar con tiempo, de verdad que se agradece. Lo cambio sin problema.'],
      ['Confirma', '¡Hecho! Ya lo tienes actualizado. ¿El resto de turnos los mantenemos igual?'],
      ['Sustituto', 'Gracias por avisar. Por cierto, ¿conoces a alguien que pudiera cubrir ese día? Nos harías un favor enorme.']]],
    baja: ['Baja para un evento', [
      ['Cuida', 'Gracias por avisar. No te preocupes, te quito de ese turno. Lo primero es que te recuperes, cuídate mucho.'],
      ['Sustituto', 'Sin problema, ya buscamos a alguien que te cubra. ¡Que te mejores pronto!'],
      ['Próximos', 'Vale, lo dejo anotado. Cuando vuelvas a estar disponible me escribes y te tenemos en cuenta para lo próximo.']]],
    cierre: ['Cierre', [
      ['Cierra', '¡Gracias a ti!'],
      ['Recuerda', 'Cualquier cosa que necesites, me escribes por aquí.'],
      ['Próximos', '¡Genial! Te tenemos en cuenta para los próximos eventos.']]],
    general: ['Consulta general', [
      ['Cercana', '¡Gracias por escribir! Lo miro y en un ratito te digo algo.'],
      ['Pide detalle', '¿Me cuentas un poco más para poder ayudarte mejor?'],
      ['Llamada', '¿Te va bien que te llame un momento y lo vemos?']]]
  };
  const EMOJI = { interesado: ' 🙌', documentos: ' 👍', cambio: ' 😊', baja: ' 💪', cierre: ' 😊', general: ' 😊' };

  // ---------- frases reales del equipo (se aprenden de lo que ya respondéis) ----------
  // Cada vez que se lee una conversación, las respuestas del equipo se guardan
  // según el tipo de mensaje del candidato al que contestaban. Así las propuestas
  // salen con vuestras palabras. Se guardan sin datos personales y con {nombre}.
  const K_FRASES = 'respuestasIA.frases';
  const MAX_FRASES = 20;
  const SEÑALES_RESPUESTA = {
    baja: [/mejor[eé]s|recup[eé]r|cu[ií]date|te quit/, /cubr/, /baja\b|no te preocupes/],
    documentos: [/\bdni\b|\bnie\b/, /seguridad social|n[uú]mero de cuenta|iban|importass/, /document|contrato|n[oó]mina|\balta\b|recibid/],
    cambio: [/cambi|actualiz|modific/, /gracias por avisar/, /resto de turnos/],
    interesado: [/disponib|qu[eé] d[ií]as|libres?\b/, /evento|turno|apunt|feria|congreso/, /te (llamo|llamamos)|te cuento/],
    cierre: [/^(?:¡?(?:a ti|gracias a ti|de nada|nada|perfecto|genial|vale|ok)[\s!.,👍😊🙏]*)+$/iu, /cualquier cosa/]
  };
  function clasificarRespuesta(t) {
    let mejor = 'general', max = 0;
    for (const [tipo, res] of Object.entries(SEÑALES_RESPUESTA)) {
      const n = res.filter(r => r.test(t)).length;
      if (n > max) { max = n; mejor = tipo; }
    }
    return mejor;
  }
  const normal = t => t.toLowerCase().replace(/\{nombre\}/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function prepararFrase(texto, nombreCompleto) {
    let t = tapar(String(texto || '')).trim();
    if (t.length < 8 || t.length > 700) return '';
    if (/\[(dni|nie|iban|correo|tel)/i.test(t)) return '';
    if (/https?:\/\//.test(t)) return '';
    const partes = String(nombreCompleto || '').split(/\s+/).filter(x => x.length > 2 && !/[\d+@]/.test(x));
    const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (partes.length) t = t.replace(new RegExp(partes.map(escRe).join('\\s+'), 'gi'), '{nombre}');
    if (partes[0]) t = t.replace(new RegExp(`(^|[^\\p{L}])${escRe(partes[0])}(?![\\p{L}])`, 'giu'), '$1{nombre}');
    return t;
  }
  function sumarFrase(frases, tipo, texto, peso = 1) {
    if (!texto) return false;
    const lista = frases[tipo] || (frases[tipo] = []);
    const k = normal(texto);
    if (!k) return false;
    const ya = lista.find(f => normal(f.t) === k);
    if (ya) { ya.n += peso; ya.f = Date.now(); return false; }
    lista.push({ t: texto, n: peso, f: Date.now() });
    lista.sort((x, y) => y.n - x.n || y.f - x.f);
    frases[tipo] = lista.slice(0, MAX_FRASES);
    return true;
  }
  // De una conversación leída: cada respuesta del equipo, con el mensaje del candidato al que contesta.
  function paresDeConversacion(mensajes) {
    const pares = [];
    let previo = '';
    for (const m of mensajes) {
      if (m.rol === 'candidato') previo = previo ? previo + ' ' + m.texto : m.texto;
      else if (previo) { pares.push({ pregunta: previo, respuesta: m.texto }); previo = ''; }
    }
    return pares;
  }
  async function cosechar(mensajes, nombreCompleto) {
    const pares = paresDeConversacion(mensajes);
    if (!pares.length) return 0;
    const frases = await leer(K_FRASES, {});
    let nuevas = 0;
    for (const { pregunta, respuesta } of pares) {
      const t = prepararFrase(respuesta, nombreCompleto);
      if (t && sumarFrase(frases, clasificar(pregunta.toLowerCase()), t)) nuevas++;
    }
    await guardar(K_FRASES, frases);
    return nuevas;
  }
  // Pegar de golpe las respuestas habituales (por ejemplo, de un documento del equipo).
  // Un bloque por respuesta, separados por una línea en blanco. Un título como «Baja:» o «# Documentos» fija el tipo.
  const TITULOS = { baja: /baja|enferm|cancel/, documentos: /document|alta|dni|papeles/, cambio: /cambio|modific/, interesado: /interes|disponib|oferta|nuevo|candidat/, cierre: /cierre|despedid|gracias/, general: /general|otras|varios/ };
  function importarTexto(texto, frases) {
    let tipoFijo = '', n = 0;
    for (const bloque of String(texto).replace(/\r/g, '').split(/\n\s*\n/)) {
      let b = bloque.trim();
      if (!b) continue;
      const titulo = b.match(/^(?:#+\s*|[-*•]\s*)?([^\n:]{2,40}):?\s*(?:\n|$)/);
      if (titulo && (b.startsWith('#') || /:\s*(\n|$)/.test(b.split('\n')[0]) || !b.includes('\n') && b.length < 30)) {
        const tt = titulo[1].toLowerCase();
        const tipo = Object.keys(TITULOS).find(k => TITULOS[k].test(tt));
        if (tipo) { tipoFijo = tipo; b = b.slice(titulo[0].length).trim(); if (!b) continue; }
      }
      b = b.replace(/^[-*•]\s+/, '').replace(/^["“«](.*)["”»]$/s, '$1');
      const t = prepararFrase(b, '');
      if (t && sumarFrase(frases, tipoFijo || clasificarRespuesta(t.toLowerCase()), t, 2)) n++;
    }
    return n;
  }
  const EMPIEZA_SALUDO = /^\s*(¡?\s*hola|buen[oa]s|hey|ey|holi)/i;
  function rellenarNombre(t, n) {
    return n ? t.replace(/\{nombre\}/g, n) : t.replace(/,?\s*\{nombre\}/g, '').replace(/^¡\s*!/, '').trim();
  }

  function plantillas(texto, nombre, estilo, ficha = {}, frases = {}, yaDicho = '') {
    const tipo = clasificar(texto.toLowerCase());
    const [etiquetaTipo, base] = CUERPOS[tipo];
    const n = nombre || '';
    const saludo = estilo.saludo ? estilo.saludo.replace('{nombre}', n).replace(/,\s*([!.:])/, '$1').trim() + (CANAL === 'gmail' ? '\n\n' : ' ')
      : CANAL === 'gmail' ? `Hola${n ? ', ' + n : ''}:\n\n` : `¡Hola${n ? ', ' + n : ''}! `;
    const despedida = estilo.despedida || (CANAL === 'gmail' ? 'Un saludo,' : '');
    // Un toque personal con lo que ya sabéis: si ha trabajado antes con vosotros, se nota.
    const conocido = (ficha.notas || []).length || Object.keys(ficha.datos || {}).length;
    const toque = conocido && tipo === 'interesado' ? '¡Qué bien volver a leerte! ' : '';
    const respuestas = base.map(([etiqueta, cuerpo], i) => {
      let c = (i === 0 ? toque : '') + cuerpo;
      if (estilo.breve) c = c.split(/(?<=[.!?])\s/)[0];
      if (estilo.emojis) c += EMOJI[tipo];
      return { etiqueta, texto: saludo + c + (despedida ? '\n\n' + despedida : '') };
    });
    // Primero, como lo soléis decir vosotros; las respuestas tipo solo rellenan huecos.
    const dicho = normal(yaDicho);
    const reales = (frases[tipo] || []).filter(f => normal(f.t) !== dicho).slice(0, 3).map(f => {
      const t = rellenarNombre(f.t, n);
      return { etiqueta: 'Como soléis responder', propia: true, texto: EMPIEZA_SALUDO.test(t) ? t : saludo + t };
    });
    const todas = [...reales, ...respuestas].slice(0, 3);
    return { tipo: etiquetaTipo, resumen: '', datos: detectarDatos(texto), respuestas: todas, propias: reales.length };
  }

  // ---------- IA gratuita de Chrome (si el ordenador la tiene) ----------
  const ESQUEMA = {
    type: 'object',
    properties: {
      tipo: { type: 'string' }, resumen: { type: 'string' },
      respuestas: { type: 'array', items: { type: 'object', properties: { etiqueta: { type: 'string' }, texto: { type: 'string' } }, required: ['etiqueta', 'texto'] } },
      datos: { type: 'array', items: { type: 'object', properties: { campo: { type: 'string' }, valor: { type: 'string' } }, required: ['campo', 'valor'] } }
    },
    required: ['tipo', 'resumen', 'respuestas', 'datos']
  };
  const SISTEMA = `Eres el asistente de respuestas del equipo de RRHH de Workout Events, una empresa de personal para eventos en España. Propones respuestas que una persona del equipo revisará y enviará a mano.
Reglas:
- Escribe como la persona que responde: su saludo, su despedida, si usa emojis y la longitud de sus mensajes.
- Trata al candidato como a una persona: usa con naturalidad lo que el equipo sabe de él.
- Español de España, tuteo, frases cortas de chat (en correo, un correo breve).
- No inventes horarios, sueldos, lugares ni fechas. Si hacen falta, pregunta o di que se confirmará.
- Da exactamente tres respuestas con enfoques distintos. "etiqueta" son dos o tres palabras sobre el enfoque.
- "datos": solo lo que el candidato dice claramente (Disponibilidad, Ciudad, Talla, Vehículo, Documento recibido). Nunca DNI, teléfono ni cuentas.`;

  function peticionIA(contacto, mensajes, estilo, ficha, usuario, frasesTipo = []) {
    const lineas = mensajes.slice(-8).map(m => (m.rol === 'candidato' ? 'Candidato' : 'Equipo') + ': ' + tapar(m.texto).slice(0, 600));
    const yo = usuario || 'la persona del equipo';
    return [
      `Canal: ${NOMBRE_CANAL}. Responde: ${yo}.`,
      `Estilo de ${yo}: ${[...estilo.aprendido, estilo.saludo && `saluda con «${estilo.saludo.replace('{nombre}', primero(contacto.nombre))}»`, estilo.despedida && `se despide con «${estilo.despedida}»`, estilo.emojis === false && 'sin emojis', estilo.emojis === true && 'con algún emoji', estilo.breve && 'muy breve', estilo.notas && `instrucciones: ${estilo.notas}`].filter(Boolean).join('; ') || 'cercano y profesional'}.`,
      estilo.ejemplos.length ? `Ejemplos de mensajes de ${yo}:\n${estilo.ejemplos.slice(-3).map(e => '- ' + tapar(e).slice(0, 300).replace(/\n+/g, ' / ')).join('\n')}` : '',
      frasesTipo.length ? `Así suele responder el equipo a mensajes parecidos (imita el tono, no copies datos):\n${frasesTipo.slice(0, 4).map(f => '- ' + f.t.slice(0, 300).replace(/\n+/g, ' / ')).join('\n')}` : '',
      `Candidato: ${primero(contacto.nombre) || 'sin nombre'}.`,
      `Lo que sabe el equipo: ${[...(ficha.notas || []).map(x => x.t), ...Object.entries(ficha.datos || {}).map(([k, v]) => `${k}: ${v}`)].join('; ') || 'nada todavía'}.`,
      `Conversación:\n${lineas.join('\n')}`
    ].filter(Boolean).join('\n\n');
  }

  let marcoIA = null, estadoIA = 'comprobando', pedidosIA = new Map();
  window.addEventListener('message', ev => {
    if (!marcoIA || ev.source !== marcoIA.contentWindow) return;
    const m = ev.data || {};
    if (m.agendaIA === 'estado') estadoIA = m.estado;
    if (m.agendaIA === 'respuesta' && pedidosIA.has(m.id)) { pedidosIA.get(m.id)(m); pedidosIA.delete(m.id); }
  });
  function pedirIA(sistema, peticion) {
    return new Promise(resolve => {
      if (!marcoIA || estadoIA !== 'available') return resolve({ ok: false, error: estadoIA });
      const id = Math.random().toString(36).slice(2);
      const t = setTimeout(() => { pedidosIA.delete(id); resolve({ ok: false, error: 'tiempo' }); }, 60000);
      pedidosIA.set(id, r => { clearTimeout(t); resolve(r); });
      marcoIA.contentWindow.postMessage({ agendaIA: 'proponer', id, sistema, peticion, esquema: ESQUEMA }, '*');
    });
  }

  // ---------- panel ----------
  const host = document.createElement('div');
  host.id = 'agenda-respuestas-ia';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483000;right:0;top:0;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
  :host{color-scheme:light}
  .fab,.p,.t{font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;text-align:left;letter-spacing:normal}
  button,input,select,textarea,pre{font-family:inherit}
  *{box-sizing:border-box}[hidden]{display:none!important}
  .fab{position:fixed;right:18px;bottom:${CANAL === 'whatsapp' ? 84 : 24}px;display:flex;align-items:center;gap:8px;border:0;border-radius:99px;background:#3b82f6;color:#fff;font-weight:600;line-height:1;padding:10px 16px 10px 10px;box-shadow:0 8px 24px rgba(15,23,42,.3);cursor:pointer;min-height:44px}
  .fab b{width:26px;height:26px;border-radius:7px;background:#fff;color:#3b82f6;display:grid;place-items:center;font-size:11px}
  .fab:hover{background:#2563eb}
  .p{position:fixed;right:12px;top:12px;bottom:12px;width:min(380px,calc(100vw - 24px));display:flex;flex-direction:column;background:light-dark(#f8fafc,#0f172a);color:light-dark(#1e293b,#e2e8f0);border:1px solid light-dark(#e2e8f0,#334155);border-radius:14px;box-shadow:0 20px 50px rgba(15,23,42,.35);overflow:hidden}
  .h{display:flex;align-items:center;gap:8px;padding:10px 12px;background:light-dark(#fff,#111a2e);border-bottom:1px solid light-dark(#e2e8f0,#334155)}
  .h .as{width:26px;height:26px;border-radius:7px;background:#3b82f6;color:#fff;display:grid;place-items:center;font-weight:700;font-size:11px}
  .h strong{flex:1;font-size:14px}.x{border:0;background:none;color:inherit;font-size:20px;cursor:pointer;width:36px;height:36px;border-radius:8px}.x:hover{background:light-dark(#f1f5f9,#1e293b)}
  .b{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:12px}
  h3{font-size:12px;margin:0 0 6px;color:light-dark(#64748b,#94a3b8);font-weight:600}
  .box{background:light-dark(#fff,#111a2e);border:1px solid light-dark(#e2e8f0,#334155);border-radius:10px;padding:10px}
  .chips{display:flex;flex-wrap:wrap;gap:5px}.chip{font-size:12px;font-weight:600;padding:2px 9px;border-radius:99px;background:light-dark(#eff6ff,#172554);color:#3b82f6}.chip.v{background:light-dark(#dcfce7,#14532d);color:light-dark(#166534,#bbf7d0)}
  .btn{border:1px solid light-dark(#e2e8f0,#334155);background:light-dark(#fff,#111a2e);color:inherit;border-radius:8px;padding:7px 11px;min-height:36px;font-size:13px;font-weight:500;cursor:pointer}
  .btn.pr{background:#3b82f6;border-color:#3b82f6;color:#fff}.btn.pr:hover{background:#2563eb}.btn:disabled{opacity:.5;cursor:default}
  .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .sg{margin-bottom:8px}.sg p{margin:0 0 8px;white-space:pre-wrap}.lab{font-size:12px;font-weight:600;color:light-dark(#64748b,#94a3b8);margin-bottom:3px}
  .n{font-size:12px;color:light-dark(#64748b,#94a3b8);margin:0}
  ul{margin:0;padding-left:18px}li{margin:2px 0}
  .dat{list-style:none;padding:0}.dat li{display:flex;gap:8px;align-items:center}.dat span{color:light-dark(#64748b,#94a3b8);min-width:7em}
  input[type=text],textarea,select{width:100%;font:inherit;font-size:14px;border:1px solid light-dark(#e2e8f0,#334155);border-radius:8px;padding:7px 9px;background:light-dark(#fff,#0b1120);color:inherit}
  textarea{resize:vertical;min-height:54px}
  details summary{cursor:pointer;font-size:12px;color:light-dark(#64748b,#94a3b8)}pre{white-space:pre-wrap;font-size:12px;line-height:1.4;background:light-dark(#fff,#0b1120);border:1px solid light-dark(#e2e8f0,#334155);border-radius:8px;padding:8px;max-height:220px;overflow:auto}
  .err{background:light-dark(#fef3c7,#422006);color:light-dark(#92400e,#fde68a);border-radius:8px;padding:8px 10px;font-size:13px}
  .sk{height:58px;border-radius:10px;margin-bottom:8px;background:linear-gradient(90deg,light-dark(#e2e8f0,#1e293b),light-dark(#fff,#334155),light-dark(#e2e8f0,#1e293b));background-size:200% 100%;animation:sk 1.2s linear infinite}@keyframes sk{to{background-position:-200% 0}}
  .t{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0f172a;color:#fff;padding:9px 14px;border-radius:10px;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,.3);max-width:90vw}
  button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #93c5fd;outline-offset:1px}
  @media(prefers-reduced-motion:reduce){.sk{animation:none}}
  </style>
  <button class="fab" id="fab" title="Agenda Staff: proponer respuestas (Alt+R)"><b>AS</b>Proponer respuesta</button>
  <div class="p" id="p" hidden>
   <div class="h"><span class="as">AS</span><strong>Respuestas · ${NOMBRE_CANAL}</strong><button class="x" id="cerrar" aria-label="Cerrar">×</button></div>
   <div class="b">
    <div id="conv"></div>
    <div class="row"><button class="btn pr" id="proponer">Proponer respuestas</button><span class="n">Lee solo esta conversación. Si seleccionas un texto, usa ese.</span></div>
    <iframe id="ia" title="IA de Chrome" style="color-scheme:light;border:0;width:100%;height:36px;display:block;background:transparent"></iframe>
    <div id="res"></div>
    <div id="ficha"></div>
    <div id="estilo"></div>
    <p class="n"><button class="btn" id="diag" style="min-height:28px;padding:3px 8px;font-size:12px">Copiar diagnóstico</button> si algo no se lee bien (sin mensajes ni nombres).</p>
    <p class="n">Prueba gratuita de Agenda Staff. La ficha y tu estilo se guardan solo en este navegador. Nada sale del ordenador y nada se envía sin que tú lo pulses.</p>
   </div>
  </div>
  <div class="t" id="toast" hidden></div>`;
  const $ = id => root.getElementById(id);
  const panel = host;
  (document.body || document.documentElement).appendChild(host);

  let ultimo = null; // { conversacion, clave, propuestas }
  function aviso(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(aviso.h); aviso.h = setTimeout(() => e.hidden = true, 3500); }

  async function abrir(si) {
    $('p').hidden = !si; $('fab').hidden = si;
    await guardar(K_ABIERTO, si);
    if (si && !marcoIA) { marcoIA = $('ia'); marcoIA.addEventListener('load', () => marcoIA.contentWindow.postMessage({ agendaIA: 'estado' }, '*')); marcoIA.src = chrome.runtime.getURL('ia-local.html'); }
    if (si) { firma = firmaActual(); pintarConversacion(); pintarFicha(); pintarEstilo(); proponerSiHay(); }
  }

  function pintarConversacion() {
    const { contacto, mensajes, deSeleccion } = leerConversacion();
    const ult = [...mensajes].reverse().find(m => m.rol === 'candidato');
    $('conv').innerHTML = `<h3>Conversación con ${esc(contacto.nombre || 'este contacto')}</h3><div class="box">${ult
      ? `<p class="n">${deSeleccion ? 'Texto seleccionado' : 'Último mensaje del candidato'}:</p><p style="margin:4px 0 0;white-space:pre-wrap">${esc(ult.texto.slice(0, 240))}${ult.texto.length > 240 ? '…' : ''}</p>`
      : `<p class="n">No encuentro mensajes en pantalla. Abre una conversación${CANAL === 'gmail' ? ' (un correo)' : ''} o selecciona el texto del candidato.</p><p class="n" style="margin-top:4px">Si es una conversación abierta, pulsa «Copiar diagnóstico» (abajo del panel) y pégaselo a Claude.</p>`}</div>`;
  }

  async function pintarFicha() {
    const c = web.contacto(), k = claveFicha(c);
    if (!k) { $('ficha').innerHTML = ''; return; }
    const fichas = await leer(K_FICHAS, {});
    const f = fichas[k] || { notas: [], datos: {} };
    const datos = Object.entries(f.datos || {});
    $('ficha').innerHTML = `<h3>Lo que sabéis de ${esc(primero(c.nombre) || 'este contacto')}</h3><div class="box">
     ${f.notas?.length || datos.length ? `<ul>${datos.map(([a, b]) => `<li><b>${esc(a)}:</b> ${esc(b)}</li>`).join('')}${(f.notas || []).map((n, i) => `<li>${esc(n.t)} <button class="x" style="width:24px;height:24px;font-size:14px" data-borrar="${i}" aria-label="Borrar nota">×</button></li>`).join('')}</ul>` : '<p class="n">Sin ficha todavía. Apunta lo que sepáis (eventos, avisos, preferencias) y la IA lo tendrá en cuenta.</p>'}
     <div class="row" style="margin-top:8px"><input type="text" id="nota" placeholder="Ej.: Prefiere que la llamen por la tarde" maxlength="200"><button class="btn" id="addNota">Añadir</button></div>
     <p class="n" style="margin-top:6px">Clave: ${esc(k)}. No guardes DNI, cuentas ni datos de salud.</p></div>`;
  }

  async function pintarEstilo() {
    const e = { ...estiloVacio(), ...(await leer(K_ESTILO, {})) };
    const { user } = await chrome.storage.local.get('user').catch(() => ({}));
    const abierto = $('estilo').querySelector('details')?.open ? 'open' : '';
    const frases = await leer(K_FRASES, {});
    const nFrases = Object.values(frases).reduce((a, l) => a + l.length, 0);
    const resumenFrases = Object.entries(frases).filter(([, l]) => l.length).map(([k, l]) => `<span class="chip v">${esc((CUERPOS[k] || ['General'])[0])}: ${l.length}</span>`).join('');
    $('estilo').innerHTML = `<details ${abierto}><summary><b>Cómo hablo</b> · ${esc(user?.name || 'tu estilo')}${e.aprendido.length ? ` · ${e.aprendido.length} cosas aprendidas` : ''}</summary><div class="box" style="margin-top:6px">
     <p class="n" style="margin-bottom:6px">Cada persona tiene su estilo en su Chrome. El saludo, la despedida y los emojis se aplican a todas las propuestas; las instrucciones las usa la IA de Chrome.</p>
     <label class="n" style="display:block">Saludo<input type="text" id="eSal" value="${esc(e.saludo)}" placeholder="Ej.: ¡Hola, {nombre}! o Buenos días, {nombre}." maxlength="60"></label>
     <label class="n" style="display:block;margin-top:6px">Despedida<input type="text" id="eDesp" value="${esc(e.despedida)}" placeholder="Ej.: Un abrazo 😊" maxlength="80"></label>
     <div class="row" style="margin-top:6px"><label class="n" style="flex:1">Emojis<select id="eEmo"><option value="">Como en mis mensajes</option><option value="si" ${e.emojis === true ? 'selected' : ''}>Sí</option><option value="no" ${e.emojis === false ? 'selected' : ''}>No</option></select></label>
     <label class="n" style="display:flex;gap:6px;align-items:center;margin-top:14px"><input type="checkbox" id="eBreve" ${e.breve ? 'checked' : ''}> Muy breve</label></div>
     <label class="n" style="display:block;margin-top:6px">Instrucciones de cómo hablo<textarea id="eNotas" maxlength="400" placeholder="Ej.: Tuteo siempre, cercana, frases cortas. Nunca digo «estimado». Si es su primer evento, le doy la bienvenida.">${esc(e.notas)}</textarea></label>
     ${e.aprendido.length ? `<p class="n" style="margin-top:6px">Aprendido de tus retoques:</p><div class="chips">${e.aprendido.map(a => `<span class="chip v">${esc(a)}</span>`).join('')}</div>` : ''}
     <div class="row" style="margin-top:8px"><button class="btn pr" id="eGuardar">Guardar</button><button class="btn" id="eOlvidar">Olvidar lo aprendido</button></div></div></details>
     <details id="frasesDet" ${$('estilo').querySelector('#frasesDet')?.open ? 'open' : ''} style="margin-top:8px"><summary><b>Frases del equipo</b> · ${nFrases} guardadas</summary><div class="box" style="margin-top:6px">
     <p class="n" style="margin-bottom:6px">Las propuestas usan primero lo que el equipo ya responde. Se aprenden solas al abrir conversaciones y al enviar. También puedes pegar vuestras respuestas habituales: una por bloque, separadas por una línea en blanco. Un título como «Baja:» o «Documentos:» indica para qué son.</p>
     <textarea id="fPegar" maxlength="20000" placeholder="Documentos:&#10;&#10;Hola {nombre}! Para darte de alta necesito foto del DNI por las dos caras...&#10;&#10;Baja:&#10;&#10;No te preocupes, cuídate mucho y nos vemos en el próximo 💪"></textarea>
     ${resumenFrases ? `<div class="chips" style="margin-top:6px">${resumenFrases}</div>` : ''}
     <div class="row" style="margin-top:8px"><button class="btn pr" id="fImportar">Añadir frases</button><button class="btn" id="fOlvidar">Borrar frases</button></div></div></details>`;
  }

  function pintarPropuestas(r, error) {
    $('res').innerHTML = (error ? `<div class="err">${esc(error)}</div>` : '') + (r ? `
     <div><div class="chips" style="margin-bottom:6px"><span class="chip">${esc(r.tipo || 'Propuestas')}</span><span class="n">${r.ia ? 'Propuesto por la IA de Chrome' : r.propias ? 'Con vuestras frases' : 'Respuestas tipo'}</span></div>${r.resumen ? `<p style="margin:0 0 8px">${esc(r.resumen)}</p>` : ''}
     ${(r.respuestas || []).map((x, i) => `<div class="box sg"><div class="lab">${esc(x.etiqueta)}</div><p>${esc(x.texto)}</p><div class="row"><button class="btn pr" data-usar="${i}">Usar esta</button><button class="btn" data-copiar="${i}">Copiar</button></div></div>`).join('')}
     ${r.datos?.length ? `<h3 style="margin-top:4px">Datos detectados</h3><div class="box"><ul class="dat">${r.datos.map((d, i) => `<li><input type="checkbox" id="d${i}" checked><label for="d${i}" style="display:flex;gap:8px"><span>${esc(d.campo)}</span><b>${esc(d.valor)}</b></label></li>`).join('')}</ul><button class="btn" id="guardarDatos" style="margin-top:6px">Guardar en la ficha</button></div>` : ''}
     </div>` : '');
  }

  async function proponer() {
    if (!extensionViva()) return pintarPropuestas(null, 'La extensión se ha actualizado. Recarga esta pestaña.');
    pintarConversacion();
    const { contacto, mensajes } = leerConversacion();
    const ult = [...mensajes].reverse().find(m => m.rol === 'candidato');
    if (!ult) return pintarPropuestas(null, 'No encuentro ningún mensaje del candidato. Abre la conversación o selecciona su texto y vuelve a pulsar.');
    nombreActual = primero(contacto.nombre);
    nombreCompletoActual = contacto.nombre || '';
    tipoActual = clasificar(ult.texto.toLowerCase());
    const k = claveFicha(contacto);
    const ficha = (await leer(K_FICHAS, {}))[k] || {};
    const estilo = { ...estiloVacio(), ...(await leer(K_ESTILO, {})) };
    const { user } = await chrome.storage.local.get('user').catch(() => ({}));
    let r = null, nota = '';
    await cosechar(mensajes, contacto.nombre);
    const frases = await leer(K_FRASES, {});
    if (estadoIA === 'available') {
      $('proponer').disabled = true;
      $('res').innerHTML = '<div class="sk"></div><div class="sk"></div><div class="sk"></div>';
      const resp = await pedirIA(SISTEMA, peticionIA(contacto, mensajes, estilo, ficha, user?.name, frases[tipoActual] || []));
      const v = resp.ok ? resp.resultado : null;
      const lista = (Array.isArray(v?.respuestas) ? v.respuestas : []).filter(x => x?.texto).slice(0, 3)
        .map(x => ({ etiqueta: String(x.etiqueta || 'Propuesta').slice(0, 40), texto: String(x.texto).slice(0, 1200) }));
      if (lista.length) r = { tipo: String(v.tipo || 'Propuestas').slice(0, 40), resumen: String(v.resumen || '').slice(0, 240), respuestas: lista, ia: true,
        datos: (Array.isArray(v.datos) ? v.datos : []).filter(d => d?.campo && d?.valor && !/dni|tel|iban|cuenta/i.test(d.campo)).slice(0, 6).map(d => ({ campo: String(d.campo).slice(0, 30), valor: String(d.valor).slice(0, 60) })) };
      else nota = 'La IA de Chrome no respondió esta vez; te dejo respuestas tipo.';
      $('proponer').disabled = false;
    }
    if (!r) {
      const yaDicho = [...mensajes].reverse().find(m => m.rol === 'equipo')?.texto || '';
      r = plantillas(ult.texto, nombreActual, estilo, ficha, frases, prepararFrase(yaDicho, contacto.nombre));
    }
    ultimo = { clave: k, contacto, propuestas: r };
    pintarPropuestas(r, nota);
  }

  root.addEventListener('click', async ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.id === 'fab') return abrir(true);
    if (t.id === 'cerrar') return abrir(false);
    if (t.id === 'proponer') return proponer();
    if (t.id === 'diag') { try { await navigator.clipboard.writeText(diagnostico()); aviso('Diagnóstico copiado: pégalo en el chat con Claude'); } catch (_) { aviso('No se pudo copiar'); } return; }
    if (t.dataset.usar != null || t.dataset.copiar != null) {
      const texto = ultimo?.propuestas?.respuestas?.[+(t.dataset.usar ?? t.dataset.copiar)]?.texto;
      if (!texto) return;
      if (t.dataset.usar != null) {
        const el = web.cuadro();
        if (el && escribir(el, texto)) { aviso('Revísalo y envíalo tú cuando quieras.'); vigilarEnvio(texto); return; }
        aviso(el ? 'No he podido escribir en el cuadro: lo he copiado, pégalo con Ctrl+V.' : `Abre el cuadro de respuesta${CANAL === 'gmail' ? ' (pulsa Responder)' : ''}. Mientras, lo he copiado.`);
      }
      try { await navigator.clipboard.writeText(texto); if (t.dataset.copiar != null) aviso('Copiado'); vigilarEnvio(texto); } catch (_) { aviso('No se pudo copiar'); }
      return;
    }
    if (t.id === 'guardarDatos' && ultimo?.clave) {
      const fichas = await leer(K_FICHAS, {});
      const f = fichas[ultimo.clave] || { nombre: ultimo.contacto.nombre, canal: CANAL, notas: [], datos: {} };
      root.querySelectorAll('.dat input:checked').forEach(i => { const d = ultimo.propuestas.datos[+i.id.slice(1)]; if (d) f.datos[d.campo] = d.valor; });
      f.actualizado = new Date().toISOString();
      fichas[ultimo.clave] = f;
      await guardar(K_FICHAS, fichas);
      aviso('Guardado en la ficha'); pintarFicha();
      return;
    }
    if (t.id === 'addNota' || t.dataset.borrar != null) {
      const c = web.contacto(), k = claveFicha(c);
      if (!k) return;
      const fichas = await leer(K_FICHAS, {});
      const f = fichas[k] || { nombre: c.nombre, canal: CANAL, notas: [], datos: {} };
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
      if (ultimo) proponer();
    }
  });
  root.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'nota') { ev.preventDefault(); $('addNota').click(); } ev.stopPropagation(); });

  // Al cambiar de conversación, refrescar el panel abierto.
  let firma = '';
  const firmaActual = () => location.href + '|' + claveFicha(web.contacto());
  setInterval(() => {
    if (!extensionViva()) return;
    if ($('p').hidden) { $('fab').hidden = !hayConversacion(); return; }
    const f = firmaActual();
    if (f !== firma) { firma = f; ultimo = null; $('res').innerHTML = ''; pintarConversacion(); pintarFicha(); proponerSiHay(); }
  }, 1000);
  // Al abrir el panel o cambiar de conversación, propone solo (es gratis e instantáneo).
  function proponerSiHay() {
    try { if (leerConversacion().mensajes.some(m => m.rol === 'candidato') && !window.getSelection()?.toString()) proponer(); } catch (_) {}
  }

  // Atajo: Alt+R abre o cierra el panel.
  document.addEventListener('keydown', ev => { if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.code === 'KeyR') { ev.preventDefault(); abrir($('p').hidden); } }, true);
  leer(K_ABIERTO, false).then(si => si && abrir(true));
  window.__agendaRespuestasIATest = { tapar, aprender, plantillas, detectarDatos, clasificar, leerConversacion, claveFicha, telefono };
})();
