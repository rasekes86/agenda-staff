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
    let filas = [...zona.querySelectorAll('[role="row"]')].filter(el => !el.closest('header, footer')).slice(-40);
    if (!filas.length) filas = [...zona.querySelectorAll('[data-pre-plain-text]')].filter(el => !el.closest('header, footer')).slice(-40);
    const vistos = new Set(), out = [];
    for (const fila of filas) {
      const nodo = fila.matches('[data-pre-plain-text]') ? fila : fila.querySelector('[data-pre-plain-text]');
      const pre = nodo?.getAttribute('data-pre-plain-text') || '';
      const autor = limpio((pre.match(/\]\s*([^:]+):\s*$/) || [])[1] || '');
      const texto = textoBurbuja(fila, nodo, autor);
      if (!texto || texto.length < 2 || vistos.has(texto)) continue;
      // La burbuja: el elemento con texto más estrecho que la fila (las fechas y avisos ocupan todo el ancho).
      const burbuja = nodo || fila.querySelector('span.selectable-text, span[dir]') || fila;
      const r = burbuja.getBoundingClientRect();
      if (!r.width || r.width > caja.width * 0.9) continue;
      vistos.add(texto);
      let rol = (r.left + r.right) / 2 > centro ? 'equipo' : 'candidato';
      if (autor && nombreContacto && autor === nombreContacto) rol = 'candidato';
      out.push({ rol, autor, texto });
    }
    return out.slice(-40);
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

  const ESTADO_WA = /^(últ\.? vez|ult\.? vez|en línea|escribiendo|grabando|online|last seen|typing|recording|haz clic|click here|toca (aquí|para)|info\. del|contact info|group info)/i;
  // El texto propio de un mensaje: sin la cita a la que responde, sin el nombre de quien escribe y sin la hora.
  const CITA = '[aria-label*="itado" i], [aria-label*="uoted" i], .quoted-mention, [data-testid*="quoted"], [role="button"]';
  function textoBurbuja(b, nodo, autor) {
    const zona = nodo || b;
    const partes = [...zona.querySelectorAll('span.selectable-text, span[dir="ltr"], span[dir="auto"]')]
      .filter(e => !e.closest(CITA) && !e.parentElement?.closest('span.selectable-text'));
    let texto = limpio(partes.map(e => e.innerText).filter(Boolean).join('\n'));
    if (!texto) {
      const copia = zona.cloneNode(true);
      copia.querySelectorAll(CITA).forEach(e => e.remove());
      texto = limpio(copia.innerText || '');
    }
    texto = texto.split('\n').filter(l => { const x = l.trim(); return x && x !== autor && !/^\d{1,2}:\d{2}(\s*[ap]\.?\s*m\.?)?$/i.test(x); }).join('\n');
    return texto.slice(0, 3000);
  }

  // Quita las líneas de fecha y hora que Chatwoot pone dentro de la burbuja («Dec 4, 1:12 PM»).
  const sinHora = t => limpio(t || '').split('\n').filter(l => !/^\s*((\d{1,2}\s+\w{3,5}\.?|\w{3,5}\.?\s+\d{1,2}),?\s+)?\d{1,2}:\d{2}(\s*[AaPp]\.?\s*[Mm]\.?)?\s*$/.test(l)).join('\n').trim();
  // Correo: solo lo que escribe la persona. Fuera firmas, logos, avisos legales y el correo anterior citado.
  const AVISO_LEGAL = /(responsabilidad del cliente|no se har[aá] responsable|aviso legal|confidencial|protecci[oó]n de datos|\bLOPD\b|\bRGPD\b|reglamento general|destinatario|privileged|disclaimer|imprim(ir|a) este (correo|mensaje)|medio ambiente)/i;
  function textoCorreo(cuerpo) {
    if (!cuerpo) return '';
    const copia = cuerpo.cloneNode(true);
    copia.querySelectorAll('.gmail_signature, [data-smartmail="gmail_signature"], .gmail_quote, blockquote, img, table, .yj6qo, .adL').forEach(e => e.remove());
    // Párrafos de aviso legal (suelen ir en cursiva o letra pequeña)
    // Se quita el elemento más pequeño que contiene el aviso (no el bloque que también lleva el mensaje).
    [...copia.querySelectorAll('p, div, span, i, em, font, b, strong')].reverse().forEach(e => {
      if (!e.isConnected || !AVISO_LEGAL.test(e.textContent || '')) return;
      if ([...e.children].some(h => AVISO_LEGAL.test(h.textContent || ''))) return;
      e.remove();
    });
    return copia.innerText || copia.textContent || '';
  }
  function sinFirma(t) {
    const lineas = limpio(t || '').split('\n').filter(l => !AVISO_LEGAL.test(l));
    const out = [];
    for (const l of lineas) {
      const x = l.trim();
      if (/^(--\s*|_{5,}|-{5,}.*|El .{3,80} escribió:|On .{3,80} wrote:|De: .+|From: .+|Enviado desde mi .+)$/i.test(x)) break;
      // Datos de contacto de la firma: correo, «M. 600…», «T. 913…»
      if (/[\w.+-]+@[\w-]+\.\w+/.test(x) || /^(M|T|Tel|Tlf|Telf|Móvil|Movil|Fijo)\.?\s*:?\s*\+?\d/i.test(x)) {
        // Quita también el nombre y el cargo que van justo encima.
        while (out.length && out[out.length - 1].trim() && out[out.length - 1].trim().length < 60) out.pop();
        break;
      }
      out.push(l);
      if (out.some(o => o.trim()) && /^(gracias[.,!]?\s*)?(saludos|un saludo|un abrazo|atentamente|besos|cordialmente)\b.{0,25}$/i.test(x)) break;
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const adaptadores = {
    whatsapp: {
      // Cabecera del chat: nombre del contacto o del grupo. Se saltan el estado («últ. vez…», «en línea»)
      // y la lista de participantes de los grupos.
      cabecera() {
        const h = document.querySelector('#main header');
        if (!h) return { nombre: '', grupo: false };
        const lineas = [...new Set([...h.querySelectorAll('span[title], [dir="auto"], span')].map(e => limpio(e.getAttribute('title') || e.textContent)).filter(Boolean))];
        const esEstado = l => ESTADO_WA.test(l);
        const esLista = l => (l.match(/,/g) || []).length >= 2 || /,\s*(Tú|You)$/.test(l);
        const grupo = lineas.some(esLista);
        const nombre = lineas.find(l => !esEstado(l) && !esLista(l) && l.length > 1 && l.length < 80) || '';
        return { nombre, grupo };
      },
      contacto() {
        const { nombre, grupo } = this.cabecera();
        if (grupo) {
          // En un grupo, el «candidato» es quien escribió el último mensaje que no es tuyo.
          const ult = [...this.mensajes()].reverse().find(m => m.rol === 'candidato' && m.autor);
          return { nombre: ult?.autor && !telefono(ult.autor) ? ult.autor : '', telefono: telefono(ult?.autor || ''), grupo: nombre };
        }
        return { nombre: telefono(nombre) && nombre.replace(/[\d\s+()-]/g, '').length < 2 ? '' : nombre, telefono: telefono(nombre) };
      },
      mensajes() {
        const main = document.querySelector('#main');
        if (!main) return [];
        const out = [];
        let burbujas = [...main.querySelectorAll('.message-in, .message-out')].map(b => [b, b.classList.contains('message-out')]);
        if (!burbujas.length) burbujas = [...main.querySelectorAll('[data-id^="true_"], [data-id^="false_"]')]
          .filter(b => !b.parentElement?.closest('[data-id^="true_"], [data-id^="false_"]')).map(b => [b, b.getAttribute('data-id').startsWith('true_')]);
        for (const [b, mio] of burbujas.slice(-40)) {
          const nodo = b.querySelector('[data-pre-plain-text]');
          const pre = nodo?.getAttribute('data-pre-plain-text') || '';
          const autor = limpio((pre.match(/\]\s*([^:]+):\s*$/) || [])[1] || '');
          const texto = textoBurbuja(b, nodo, autor);
          if (texto) out.push({ rol: mio ? 'equipo' : 'candidato', autor, texto });
        }
        if (out.length) return out;
        return mensajesPorPosicion(main, this.cabecera().nombre);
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
          const texto = (sinFirma(textoCorreo(cuerpo)).slice(0, 3000) + (adjuntos.length ? '\n[Adjunto: ' + adjuntos.join(', ') + ']' : '')).trim();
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
      // Nombre de la cabecera de la conversación: la zona donde está el botón «Resolver».
      nombreCabecera() {
        const btn = [...document.querySelectorAll('button')].find(b => /^\s*(Resolver|Resolve|Reabrir|Reopen)\b/i.test(b.textContent || ''));
        let zona = btn?.parentElement;
        for (let i = 0; zona && i < 6; i++, zona = zona.parentElement) {
          const lineas = limpio(zona.innerText || '').split('\n').map(l => l.trim())
            .filter(l => l.length > 2 && !/^(Resolver|Resolve|Reabrir|Reopen|Pospone?r?|Snooze|Asignar|Assign)\b/i.test(l) && !/^#\d+/.test(l) && !/^[•·]/.test(l));
          if (lineas.length) return lineas[0].slice(0, 80);
        }
        return '';
      },
      contacto() {
        let nombre = this.nombreCabecera() || limpio(document.querySelector('.conversation-header .user--name, .conversation--header .user--name, [data-test-id="conversation-header"] h3, .conversation-header h3, .conversation-header [class*="name"], .contact--name, .contact-info .name')?.textContent || '');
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
          const texto = sinHora(li.querySelector('.message-text__wrap, .text-content, .bubble')?.innerText);
          if (AVISO_SISTEMA.test(texto)) return;
          const autor = limpio(li.querySelector('.sender--name, .message__sender')?.textContent || '');
          if (texto) out.push({ rol: li.classList.contains('right') ? 'equipo' : 'candidato', autor, texto });
        });
        if (out.length) return out;
        // Versión nueva: burbujas con data-bubble-name y alineación por clase
        document.querySelectorAll('[data-bubble-name]').forEach(b => {
          const fila = b.closest('li, [class*="justify-"]');
          if (/private|nota|note|activity|actividad/i.test(b.getAttribute('data-bubble-name') || '')) return;
          const texto = sinHora(b.innerText);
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
    return { contacto: c, mensajes: msgs.slice(-40), deSeleccion: !!sel };
  }

  // ---------- escribir en el cuadro (sin enviar) ----------
  // Negritas: en Gmail van como negrita de verdad; en WhatsApp y Chatwoot, con *asteriscos*, que WhatsApp muestra en negrita.
  const paraChat = t => String(t).replace(/\*\*(.+?)\*\*/g, '*$1*');
  function textoDe(el) { return el ? limpio(el.value ?? el.innerText ?? '') : ''; }
  async function escribir(el, texto) {
    if (CANAL !== 'gmail') texto = paraChat(texto);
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
      // Como si se pegara: WhatsApp y Chatwoot respetan así los saltos de línea y los párrafos.
      let pegado = false;
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', texto);
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        pegado = ev.defaultPrevented;
      } catch (_) {}
      if (!pegado) texto.split('\n').forEach((linea, i, todas) => {
        if (linea) document.execCommand('insertText', false, linea);
        if (i < todas.length - 1) document.execCommand('insertLineBreak', false) || document.execCommand('insertParagraph', false);
      });
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120)); // la web pinta lo pegado un momento después
    const plano = x => x.replace(/\s+/g, ' ').trim();
    const primeraLinea = plano(sinMarcas(texto).split('\n').find(Boolean) || '');
    return plano(textoDe(el)).includes(primeraLinea.slice(0, 20));
  }

  // ---------- aprender al enviar ----------
  let nombreActual = '', tipoActual = '', nombreCompletoActual = '', relacionActual = '';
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
        if (tipoActual) { const fr = await leer(K_FRASES, {}); if (sumarFrase(fr, tipoActual, prepararFrase(ultimo, nombreCompletoActual), 2, { o: 'enviada', c: CANAL, r: relacionActual })) await guardar(K_FRASES, fr); }
        chrome.runtime.sendMessage({ ria: 'aprendido', nuevos }).catch(() => {});
      }, 500)
    };
  }

  // ---------- conversación con el panel de Agenda Staff ----------
  // Firma rápida de la conversación (sin medir la página): cambia al cambiar de chat o al llegar un mensaje.
  // Se mira solo el nombre del chat y el texto de los mensajes (no la hora, ni «escribiendo…», ni los botones
  // que aparecen al pasar el ratón), para no recalcular sin motivo.
  const ultimoDe = (sel, texto) => { const l = document.querySelectorAll(sel); const u = l[l.length - 1]; return l.length + ':' + ((texto ? u?.querySelector(texto) : u)?.textContent || '').slice(-80); };
  const firmaActual = () => CANAL === 'whatsapp' ? (document.querySelector('#main header span[title]')?.getAttribute('title') || '') + '|' + ultimoDe('#main [data-pre-plain-text], #main [role="row"]', 'span.selectable-text')
    : CANAL === 'gmail' ? location.hash + '|' + ultimoDe('div[role="main"] [data-message-id], div[role="main"] div.adn')
    : location.pathname + '|' + ultimoDe('.conversation-panel > li, [data-bubble-name]', '.message-text__wrap, .text-content');
  chrome.runtime.onMessage.addListener((m, _sender, responder) => {
    if (!m || typeof m.ria !== 'string') return;
    if (m.ria === 'leer') {
      const { contacto, mensajes, deSeleccion } = leerConversacion();
      responder({ canal: CANAL, contacto, mensajes, deSeleccion, hay: hayConversacion(), firma: firmaActual() });
    } else if (m.ria === 'escribir') {
      const texto = String(m.texto || '');
      nombreActual = String(m.nombre || ''); nombreCompletoActual = String(m.nombreCompleto || ''); tipoActual = String(m.tipo || ''); relacionActual = String(m.relacion || '');
      const el = web.cuadro();
      if (!el) return responder({ ok: false, motivo: 'sin-cuadro' });
      escribir(el, texto).then(ok => {
        if (ok) vigilarEnvio(CANAL === 'gmail' ? sinMarcas(texto) : paraChat(texto));
        responder({ ok, motivo: ok ? '' : 'no-escribe' });
      });
      return true;
    } else if (m.ria === 'vigilar') {
      nombreActual = String(m.nombre || ''); nombreCompletoActual = String(m.nombreCompleto || ''); tipoActual = String(m.tipo || ''); relacionActual = String(m.relacion || '');
      vigilarEnvio(sinMarcas(String(m.texto || '')));
      responder({ ok: true });
    } else if (m.ria === 'diagnostico') {
      responder({ texto: diagnostico() });
    }
  });

  // Avisar al panel cuando cambia la conversación, para que se actualice solo (comprobación ligera, 2 veces por segundo).
  let firma = '';
  const vigia = setInterval(() => {
    if (!extensionViva()) return clearInterval(vigia);
    if (document.hidden) return;
    let f = '';
    try { f = firmaActual(); } catch (_) {}
    if (f !== firma) { firma = f; chrome.runtime.sendMessage({ ria: 'cambio', canal: CANAL }).catch(() => {}); }
  }, 500);
  // Quitar el panel flotante de la versión anterior si sigue en la página.
  document.getElementById('agenda-respuestas-ia')?.remove();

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
