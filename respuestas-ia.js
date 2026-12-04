// Agenda Staff · Respuestas sugeridas (rama de prueba) · lector de la página
// Se carga en WhatsApp Web, Gmail y Chatwoot. Lee SOLO la conversación abierta cuando el desplegable
// «Respuestas» del panel de Agenda Staff lo pide, y deja el texto elegido en el cuadro de respuesta.
// Nunca envía mensajes: el envío siempre lo hace la persona.
(() => {
  if (window.__agendaRespuestasIA) return;
  window.__agendaRespuestasIA = true;
  const N = globalThis.RespuestasNucleo;
  if (!N) return;

  const CANAL = /(^|\.)web\.whatsapp\.com$/.test(location.hostname) ? 'whatsapp'
    : location.hostname === 'mail.google.com' ? 'gmail'
    : /chatwoot/i.test(location.hostname) ? 'chatwoot' : null;
  if (!CANAL) return;
  const { limpio, telefono, visible, leer, guardar, claveFicha, estiloVacio, aprender, prepararFrase, sumarFrase, aHTML, sinMarcas, K_ESTILO, K_FRASES } = N;
  const extensionViva = () => !!chrome?.runtime?.id;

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
          // Nombres de los adjuntos (p. ej. «CV Iker.pdf»): ayudan a reconocer una autocandidatura.
          const adjuntos = [...new Set([...m.querySelectorAll('.aV3, .aQA span[title], [download_url]')].map(a => limpio(a.getAttribute('title') || a.textContent || (a.getAttribute('download_url') || '').split(':')[1] || '')).filter(x => x && x.length < 120))];
          const texto = (limpio(cuerpo?.innerText || '').slice(0, 3000) + (adjuntos.length ? '\n[Adjunto: ' + adjuntos.join(', ') + ']' : '')).trim();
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
    if (sel) {
      msgs = [{ rol: 'candidato', autor: '', texto: sel.slice(0, 3000) }];
    }
    return { contacto: c, mensajes: msgs.slice(-14), deSeleccion: !!sel };
  }

  // ---------- escribir en el cuadro (sin enviar) ----------
  function textoDe(el) { return el ? limpio(el.value ?? el.innerText ?? '') : ''; }
  function escribir(el, texto) {
    if (CANAL !== 'gmail') texto = sinMarcas(texto);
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
      document.execCommand('insertHTML', false, aHTML(texto));
    } else {
      document.execCommand('delete', false);
      texto.split('\n').forEach((linea, i, todas) => {
        if (linea) document.execCommand('insertText', false, linea);
        if (i < todas.length - 1) document.execCommand('insertLineBreak', false) || document.execCommand('insertParagraph', false);
      });
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const primeraLinea = sinMarcas(texto).split('\n').find(Boolean) || '';
    return textoDe(el).includes(primeraLinea.slice(0, 20));
  }

  // ---------- aprender al enviar ----------
  let nombreActual = '', tipoActual = '', nombreCompletoActual = '';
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
        const nuevos = ultimo.trim() !== original.trim() ? aprender(estilo, original, ultimo, nombreActual) : (estilo.ejemplos = [...estilo.ejemplos, ultimo].slice(-8), []);
        await guardar(K_ESTILO, estilo);
        // Lo que envías también queda como frase del equipo para este tipo de mensaje.
        if (tipoActual) { const fr = await leer(K_FRASES, {}); if (sumarFrase(fr, tipoActual, prepararFrase(ultimo, nombreCompletoActual), 2)) await guardar(K_FRASES, fr); }
        chrome.runtime.sendMessage({ ria: 'aprendido', nuevos }).catch(() => {});
      }, 500)
    };
  }

  // ---------- conversación con el panel de Agenda Staff ----------
  const firmaActual = () => location.href + '|' + claveFicha(web.contacto());
  chrome.runtime.onMessage.addListener((m, _sender, responder) => {
    if (!m || typeof m.ria !== 'string') return;
    if (m.ria === 'leer') {
      const { contacto, mensajes, deSeleccion } = leerConversacion();
      responder({ canal: CANAL, contacto, mensajes, deSeleccion, hay: hayConversacion(), firma: firmaActual() });
    } else if (m.ria === 'escribir') {
      const texto = String(m.texto || '');
      nombreActual = String(m.nombre || ''); nombreCompletoActual = String(m.nombreCompleto || ''); tipoActual = String(m.tipo || '');
      const el = web.cuadro();
      if (!el) return responder({ ok: false, motivo: 'sin-cuadro' });
      const ok = escribir(el, texto);
      if (ok) vigilarEnvio(sinMarcas(texto));
      responder({ ok, motivo: ok ? '' : 'no-escribe' });
    } else if (m.ria === 'vigilar') {
      nombreActual = String(m.nombre || ''); nombreCompletoActual = String(m.nombreCompleto || ''); tipoActual = String(m.tipo || '');
      vigilarEnvio(sinMarcas(String(m.texto || '')));
      responder({ ok: true });
    } else if (m.ria === 'diagnostico') {
      responder({ texto: diagnostico() });
    }
  });

  // Avisar al panel cuando cambia la conversación, para que se actualice solo.
  let firma = '';
  setInterval(() => {
    if (!extensionViva()) return;
    let f = '';
    try { f = hayConversacion() ? firmaActual() : ''; } catch (_) {}
    if (f !== firma) { firma = f; chrome.runtime.sendMessage({ ria: 'cambio', canal: CANAL }).catch(() => {}); }
  }, 1000);

  // Avisar al panel al cargar y al volver a esta pestaña.
  const hola = () => { if (extensionViva()) chrome.runtime.sendMessage({ ria: 'hola', canal: CANAL }).catch(() => {}); };
  hola();
  window.addEventListener('focus', hola);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) hola(); });

  // Atajo: Alt+R abre el panel de Agenda Staff con el desplegable de respuestas.
  document.addEventListener('keydown', ev => {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.code === 'KeyR' && extensionViva()) { ev.preventDefault(); chrome.runtime.sendMessage({ type: 'RIA_ABRIR_PANEL' }).catch(() => {}); }
  }, true);
  window.__agendaRespuestasIATest = { leerConversacion, diagnostico };
})();
