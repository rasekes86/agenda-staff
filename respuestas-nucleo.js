// Agenda Staff · Respuestas sugeridas: lógica compartida (sin acceso a la página).
// La usan el lector de la página (respuestas-ia.js) y el desplegable del panel (respuestas-panel.js).
// Todo es gratis y local: respuestas tipo, frases del equipo y, si el ordenador la tiene, la IA de Chrome.
(() => {
  if (globalThis.RespuestasNucleo) return;
  const NOMBRES_CANAL = { whatsapp: 'WhatsApp Web', gmail: 'Gmail', chatwoot: 'Chatwoot' };
  const K_ESTILO = 'respuestasIA.estilo';
  const K_FICHAS = 'respuestasIA.fichas';

  // ---------- utilidades ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const limpio = s => String(s ?? '').replace(/‎|‏/g, '').replace(/[ \t]+\n/g, '\n').trim();
  // Nombre de pila. Muchos contactos se guardan como «APELLIDOS, NOMBRE»: entonces va lo de después de la coma.
  // Si está todo en mayúsculas, se escribe normal («ALBA» → «Alba»).
  // Con trabajadores guardados en MAYÚSCULAS y sin coma («FERNANDEZ AMATOS ALBA») el apellido va primero: entonces va la última palabra.
  const primero = (n, apellidoPrimero = false) => {
    let s = String(n || '').trim();
    if (/^[^,]+,\s*\S/.test(s)) s = s.split(',').slice(1).join(' ').trim();
    else if (apellidoPrimero && /\s/.test(s) && s === s.toUpperCase() && /\p{Lu}/u.test(s)) s = s.split(/\s+/).pop(); // solo si está en MAYÚSCULAS, como lo guardáis
    const p = s.split(/\s+/)[0] || '';
    if (/^[+\d(]/.test(p)) return '';
    return p.length > 1 && p === p.toUpperCase() ? p[0] + p.slice(1).toLowerCase() : p;
  };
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
  const claveFicha = c => c.telefono ? 'tel:' + c.telefono : c.correo ? 'mail:' + c.correo : c.nombre ? 'nombre:' + c.nombre.toLowerCase() : '';

  // ---------- estilo de la persona y aprendizaje ----------
  const estiloVacio = () => ({ saludo: '', despedida: '', emojis: null, breve: false, notas: '', aprendido: [], ejemplos: [] });
  function aprender(estilo, original, enviado, nombreActual = '') {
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
    autocandidatura: [/curr[ií]cul|\bc\.?v\.?\b|adjunt/, /candidatura|me gustar[ií]a (trabajar|formar parte|colaborar)|trabajar (con|en|para) vosotros|formar parte/, /bolsa de (empleo|trabajo)|busco (trabajo|empleo)|puesto/],
    baja: [/no (voy a )?(pod|ir)/, /enferm|fiebre|me encuentro mal|malo|mala\b/, /cancel|darme de baja|no podr[ée]/],
    cambio: [/al final/, /ya no puedo|me ha salido|en vez de|mejor el|cambiar/, /\bpero el\b|\bs[ií] (puedo|sin problema)/],
    interesado: [/disponib|libre|puedo (todo|toda|los|el)\b/, /algo para|ten[eé]is algo|necesit[aá]is/, /oferta|vacante|trabaj|apunt|interesad/, /evento|feria|congreso/],
    documentos: [/\bdni\b|\bnie\b/, /seguridad social|n[uú]mero de cuenta|iban/, /document|contrato|n[oó]mina|\balta\b/, /qu[ée] (m[aá]s )?falta/],
    cierre: [/^(?:(?:ok|okey|vale|perfecto|genial|gracias|muchas|mil|de acuerdo|s[ií]+|me gusta|guay|top|claro|ser[ií]a [oó]ptimo|estupendo|me parece (bien|genial))[\s!.,👍😊🙏❤️]*)+$/u]
  };
  const ORDEN = ['baja', 'cambio', 'autocandidatura', 'interesado', 'documentos', 'cierre'];
  function clasificar(t) {
    let mejor = 'general', max = 0;
    for (const [tipo, res] of ORDEN.map(k => [k, SEÑALES[k]])) {
      const n = res.filter(r => r.test(t)).length + (tipo === 'baja' && /no (voy a )?(pod|ir)/.test(t) && /\b(al final s[ií]|s[ií] puedo)\b/.test(t) ? -2 : 0);
      if (n > max) { max = n; mejor = tipo; }
    }
    return mejor;
  }

  const CUERPOS = {
    autocandidatura: ['Autocandidatura', [
      ['Portal y app', '¡Muchas gracias por escribirnos! Para ver nuestras ofertas y apuntarte a la bolsa de empleo entra en empleo.workout-group.com. Te recomiendo también descargarte nuestra app «Workout Events», que es la que usamos para trabajar con nosotros.'],
      ['Pregunta perfil', '¡Gracias por tu interés! Cuéntame un poco qué tipo de trabajo buscas y qué disponibilidad tienes, y te digo lo que encaja.'],
      ['Lo apunta', '¡Genial, gracias! Lo tenemos en cuenta. Inscríbete también en empleo.workout-group.com para que te avisemos de las ofertas que encajen contigo.']]],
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
  // Respuesta habitual a las autocandidaturas por correo (texto del equipo).
  // **negrita**, «• » viñetas y enlaces se convierten en formato al escribir en Gmail.
  const APP_ANDROID = 'https://play.google.com/store/apps/details?id=com.workoutevents.employees';
  const APP_IPHONE = 'https://apps.apple.com/es/app/workout-events/id6444646276';
  const saludoHora = (d = new Date()) => d.getHours() < 14 ? 'Buenos días' : d.getHours() < 21 ? 'Buenas tardes' : 'Buenas noches';
  function correoAutocandidatura(n) {
    const saludo = `${saludoHora()}${n ? ', ' + n : ''}.`;
    const portal = '**Consulta nuestro Portal de Empleo:**\n\n• Accede a empleo.workout-group.com para inscribirte en las ofertas que tenemos activas. Si en este momento no encuentras ninguna vacante que se ajuste a lo que buscas, desde el portal puedes inscribirte directamente en la bolsa de empleo correspondiente a tu perfil. De ese modo, podremos tenerte en cuenta en futuros procesos de selección.';
    const app = `**Descarga nuestra App Oficial:** Te recomendamos descargar nuestra aplicación, ya que será la herramienta imprescindible para trabajar con nosotros una vez seas seleccionado/a. Además, desde ella podrás completar tus datos personales, apuntarte también a ofertas relacionadas con tu perfil y mantener tu currículum actualizado.\n\n• **Android:** ${APP_ANDROID}\n• **iPhone:** ${APP_IPHONE}`;
    const inicio = `${saludo}\n\nMuchas gracias por tu interés en formar parte de Workout Events.\n\n`;
    const fin = '\n\nQuedamos a tu disposición para cualquier duda.\n\nUn saludo y gracias,';
    return [
      { etiqueta: 'Respuesta habitual', texto: inicio + 'Para que puedas ver todas nuestras oportunidades laborales y valorar tu candidatura, te ofrecemos las siguientes opciones:\n\n' + portal + '\n\n' + app + fin },
      { etiqueta: 'Solo portal', texto: inicio + 'Para que puedas ver todas nuestras oportunidades laborales y valorar tu candidatura:\n\n' + portal + fin },
      { etiqueta: 'Más corta', texto: inicio + `Puedes ver nuestras ofertas activas e inscribirte en la bolsa de empleo en empleo.workout-group.com. Te recomendamos también descargar nuestra app (Android: ${APP_ANDROID} · iPhone: ${APP_IPHONE}), que es la herramienta para trabajar con nosotros.` + fin }
    ];
  }
  // Texto con marcas → HTML para el editor de Gmail.
  function aHTML(texto) {
    const enlaces = t => t.replace(/(https?:\/\/[^\s<]+[^\s<.,)])|\b(empleo\.workout-group\.com)\b/g, (m, url, dom) => `<a href="${url || 'https://' + dom}">${m}</a>`);
    const linea = l => enlaces(esc(l)).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const out = [];
    let lista = [];
    const cerrar = () => { if (lista.length) { out.push('<ul>' + lista.map(x => `<li>${x}</li>`).join('') + '</ul>'); lista = []; } };
    const lineas = String(texto).split('\n');
    lineas.forEach((l, i) => {
      if (/^•\s+/.test(l)) { lista.push(linea(l.replace(/^•\s+/, ''))); return; }
      if (!l.trim() && lista.length && /^•\s+/.test(lineas[i + 1] || '')) return;
      cerrar();
      out.push(l.trim() ? `<div>${linea(l)}</div>` : '<div><br></div>');
    });
    cerrar();
    return out.join('');
  }
  const sinMarcas = t => String(t).replace(/\*\*(.+?)\*\*/g, '$1');

  const EMOJI = { autocandidatura: ' 😊', interesado: ' 🙌', documentos: ' 👍', cambio: ' 😊', baja: ' 💪', cierre: ' 😊', general: ' 😊' };

  // ---------- frases reales del equipo (se aprenden de lo que ya respondéis) ----------
  // Cada vez que se lee una conversación, las respuestas del equipo se guardan
  // según el tipo de mensaje del candidato al que contestaban. Así las propuestas
  // salen con vuestras palabras. Se guardan sin datos personales y con {nombre}.
  const K_FRASES = 'respuestasIA.frases.v2'; // v2: cada frase sabe de dónde sale (o) y de qué web (c)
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
  function prepararFrase(texto, nombreCompleto, conEnlaces = false) {
    let t = tapar(String(texto || '')).trim();
    if (t.length < 8 || t.length > 700) return '';
    if (/\[(dni|nie|iban|correo|tel)/i.test(t)) return '';
    if (!conEnlaces && /https?:\/\//.test(t)) return '';
    const partes = String(nombreCompleto || '').split(/[\s,]+/).filter(x => x.length > 2 && !/[\d+@]/.test(x));
    const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (partes.length) t = t.replace(new RegExp(partes.map(escRe).join('\\s+'), 'gi'), '{nombre}');
    for (const x of new Set([partes[0], primero(nombreCompleto)].filter(Boolean))) t = t.replace(new RegExp(`(^|[^\\p{L}])${escRe(x)}(?![\\p{L}])`, 'giu'), '$1{nombre}');
    return t;
  }
  function sumarFrase(frases, tipo, texto, peso = 1, meta = {}) {
    if (!texto || /@/.test(texto)) return false;
    const lista = frases[tipo] || (frases[tipo] = []);
    const k = normal(texto);
    if (!k) return false;
    const ya = lista.find(f => normal(f.t) === k);
    const q = String(meta.q || '').slice(0, 300);
    if (ya) { ya.n += peso; ya.f = Date.now(); if (q && !(ya.q || '').includes(q)) ya.q = (q + ' | ' + (ya.q || '')).slice(0, 600); return false; }
    lista.push({ t: texto, n: peso, f: Date.now(), o: meta.o || 'leida', c: meta.c || '', ...(q ? { q } : {}), ...(meta.titulo ? { titulo: meta.titulo } : {}), ...(meta.r ? { r: meta.r } : {}) });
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
  // Solo se aprende de Chatwoot, que es donde se habla con los trabajadores.
  // WhatsApp y Gmail mezclan chats personales y de compañeros.
  async function cosechar(mensajes, nombreCompleto, canal = 'chatwoot') {
    if (canal !== 'chatwoot') return 0;
    const pares = paresDeConversacion(mensajes);
    if (!pares.length) return 0;
    const frases = await leer(K_FRASES, {});
    let nuevas = 0;
    for (const { pregunta, respuesta } of pares) {
      const t = prepararFrase(respuesta, nombreCompleto);
      if (t && sumarFrase(frases, clasificar(pregunta.toLowerCase()), t, 1, { o: 'leida', c: canal, q: tapar(pregunta) })) nuevas++;
    }
    await guardar(K_FRASES, frases);
    return nuevas;
  }
  // Pegar de golpe las respuestas habituales (por ejemplo, de un documento del equipo).
  // Un bloque por respuesta, separados por una línea en blanco. Un título como «Baja:» o «# Documentos» fija el tipo.
  const TITULOS = { baja: /baja|enferm|cancel/, documentos: /document|alta|dni|papeles/, cambio: /cambio|modific/, interesado: /interes|disponib|oferta|nuevo|candidat/, cierre: /cierre|despedid|gracias/, general: /general|otras|varios/ };
  function importarTexto(texto, frases, meta = { o: 'importada' }) {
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
      const t = prepararFrase(b, '', true);
      if (t && sumarFrase(frases, tipoFijo || clasificarRespuesta(t.toLowerCase()), t, 2, meta)) n++;
    }
    return n;
  }
  // Texto pegado de un documento (por ejemplo, el de respuestas del equipo) para meterlo en una carpeta.
  // El documento se lee por secciones: un título (línea corta en MAYÚSCULAS o terminada en «:»)
  // y su texto hasta el siguiente título. Las barras «/////» separan formas distintas de empezar:
  // cada una da una respuesta completa. Se descartan trozos sin frases (listas de números, rayas…).
  function seccionesDoc(texto) {
    const lineas = String(texto || '').replace(/\r/g, '').replace(/^﻿/, '').split('\n');
    const esTitulo = l => { const x = l.trim().replace(/[*_#]/g, '').trim(); if (x.length < 3 || x.length > 70) return false;
      const letras = x.replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü]/g, ''); return (letras.length >= 3 && letras === letras.toUpperCase() && !/[.?!]$/.test(x)) || /^[^.?!]{3,60}:$/.test(x); };
    const secciones = [];
    let actual = null;
    const cerrar = () => { if (actual && actual.cuerpo.join('\n').trim()) secciones.push(actual); actual = null; };
    for (const l of lineas) {
      if (esTitulo(l)) { cerrar(); actual = { titulo: l.trim().replace(/[*_#:]/g, '').trim(), cuerpo: [] }; continue; }
      if (!actual) { if (!l.trim()) continue; actual = { titulo: '', cuerpo: [] }; }
      if (!l.trim() && !actual.titulo) { cerrar(); continue; } // sin título: cada bloque es una respuesta
      actual.cuerpo.push(l);
    }
    cerrar();
    const util = t => { const letras = (t.match(/\p{L}/gu) || []).length; return t.length >= 15 && letras / t.length > 0.55 && (t.match(/\p{L}{3,}/gu) || []).length >= 4; };
    const out = [];
    for (const { titulo, cuerpo } of secciones) {
      const texto = cuerpo.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      const partes = texto.split(/\s*\/{3,}\s*/).map(x => x.trim()).filter(Boolean);
      let variantes = [partes.join('\n')];
      if (partes.length >= 3 && partes.slice(0, -1).every(x => x.length < 120)) {
        const resto = partes[partes.length - 1];
        variantes = partes.slice(0, -1).map(inicio => `${inicio}${/[.!?]$/.test(inicio) ? '' : '.'} ${resto}`);
      }
      for (const v of variantes) if (util(v)) out.push({ titulo, t: v.slice(0, 1500) });
    }
    return out;
  }
  // Carpetas de respuestas (propias o compartidas): se convierten en frases para proponerlas por relevancia.
  function carpetasEnFrases(carpetas = []) {
    const lista = [];
    for (const c of carpetas) for (const r of c.respuestas || []) {
      if (!r?.texto) continue;
      lista.push({ t: String(r.texto).slice(0, 2000), titulo: r.titulo || '', carpeta: c.nombre || '', para: r.para || 'todos', o: 'carpeta', n: 3, f: 0, tipo: clasificarRespuesta(((r.titulo || '') + ' ' + r.texto).toLowerCase()) });
    }
    return lista;
  }

  // ---------- cómo responde cada persona a compañeros, trabajadores y candidatos ----------
  // Se aprende de los mensajes que ella misma escribe en cada conversación (sin datos personales).
  const K_PERFIL = 'respuestasIA.perfil';
  const NOMBRES_REL = { companero: 'Compañero', trabajador: 'Trabajador', candidato: 'Candidato' };
  function aprenderPerfil(perfil, relacion, textos, nombreCompleto = '') {
    if (!NOMBRES_REL[relacion]) return 0;
    const p = perfil[relacion] || (perfil[relacion] = { n: 0, largo: 0, emojis: 0, ejemplos: [], vistos: [] });
    let nuevos = 0;
    for (const texto of textos) {
      const k = normal(String(texto || '')).slice(0, 120);
      if (!k || p.vistos.includes(k)) continue;
      p.vistos = [...p.vistos, k].slice(-400);
      p.n++; p.largo += String(texto).length; if (emojiRe.test(texto)) p.emojis++;
      const e = prepararFrase(texto, nombreCompleto, true);
      if (e && e.length <= 300) p.ejemplos = [...p.ejemplos.filter(x => x !== e), e].slice(-8);
      nuevos++;
    }
    return nuevos;
  }
  const rasgosPerfil = p => !p?.n ? [] : [
    p.largo / p.n < 60 ? 'mensajes cortos' : p.largo / p.n > 200 ? 'mensajes largos y detallados' : 'mensajes de longitud media',
    p.emojis / p.n >= 0.4 ? 'con emojis' : p.emojis / p.n < 0.1 ? 'casi sin emojis' : 'algún emoji'
  ];

  // ---------- relevancia: qué frases tienen que ver con lo que ha escrito la otra persona ----------
  const VACIAS = new Set('para pero como esta este estos estas esto todo toda todos todas sobre entre desde hasta donde cuando porque mucho muchas muchos tengo tiene tienes tener puedo puede puedes poder hola buenas buenos dias tardes noches gracias favor quiero quería quisiera saber vale bien solo también tambien ahora aquí aqui eres sois somos hemos habéis estoy estás están estamos mismo misma otra otro nada algo alguna alguno ese esa eso usted ustedes vosotros nosotros nuestra nuestro vuestra vuestro mensaje'.split(' '));
  // Temas: palabras distintas que significan lo mismo cuentan como la misma.
  const TEMAS = {
    _salud: /^(enferm|fiebre|malo|mala|malit|gripe|medico|hospit|recupe|mejore|cuidat|salud|baja)/,
    _pago: /^(nomina|pago|pagar|cobra|cobro|transf|dinero|sueldo|salari|factur)/,
    _docs: /^(dni|nie|docume|seguri|social|cuenta|iban|alta|contra|papele)/,
    _app: /^(app|aplica|descar|instal|regist|movil|android|iphone|play)/,
    _evento: /^(evento|servic|turno|montaj|feria|congre|concie|partid)/,
    _horario: /^(horari|hora|horas|entrad|salida|llegar|ubicac|direcc|donde)/,
    _prl: /^(prl|formac|curso|test|riesgo|preven)/,
    _empleo: /^(empleo|trabaj|vacant|oferta|curric|candid|puesto)/
  };
  const raices = t => {
    const r = [...new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\{nombre\}/g, ' ')
      .split(/[^a-z0-9ñ]+/).filter(w => (w.length >= 4 || ['dni', 'nie', 'app', 'prl'].includes(w)) && !VACIAS.has(w) && !/^\d+$/.test(w)).map(w => w.slice(0, 6)))];
    for (const [tema, re] of Object.entries(TEMAS)) if (r.some(w => re.test(w))) r.push(tema);
    return r;
  };
  function relevantes(consulta, frases, canal, dichos = [], n = 3, relacion = '') {
    const q = raices(consulta);
    if (!q.length) return [];
    const tipoQ = clasificar(String(consulta).toLowerCase());
    const todas = Object.entries(frases || {}).flatMap(([k, l]) => (l || []).map(f => ({ ...f, tipo: f.tipo || k }))).filter(f => f && f.t && fraseUtil(f, canal, relacion));
    const dichosN = dichos.map(normal).filter(Boolean);
    const repetida = t => { const k = normal(t); return dichosN.some(d => d === k || (d.length > 15 && k.length > 15 && (d.includes(k) || k.includes(d)))); };
    const docs = todas.map(f => ({ f, r: raices(f.t), rt: raices(f.titulo), rq: raices(f.q) }));
    const df = w => docs.filter(d => d.r.includes(w) || d.rt.includes(w) || d.rq.includes(w)).length;
    const idf = Object.fromEntries(q.map(w => [w, Math.log(1 + docs.length / (1 + df(w)))]));
    const vistos = new Set();
    return docs.map(d => ({ f: d.f, p: q.reduce((s, w) => s + (d.rt.includes(w) ? 2 * idf[w] : 0) + (d.rq.includes(w) ? 1.5 * idf[w] : 0) + (d.r.includes(w) ? idf[w] : 0), 0) }))
      .map(x => ({ ...x, b: tipoQ !== 'general' && x.f.tipo === tipoQ ? 4 : 0 }))
      .filter(x => x.p > 0 && (x.p >= 1.2 || x.b) && !repetida(x.f.t))
      // Lo de vuestras carpetas y lo que tú sueles contestar a este tipo de persona, un poco por delante.
      .map(x => ({ ...x, p: Math.min(x.p, 4) + x.b + (x.f.o === 'carpeta' ? 1 : 0) + (relacion && x.f.r === relacion ? 1.5 : 0) }))
      .sort((a, b) => b.p - a.p)
      .filter(x => { const k = x.f.titulo || x.f.t; if (vistos.has(k)) return false; vistos.add(k); return true; }) // una variante por sección
      .slice(0, n).map(x => x.f);
  }

  const EMPIEZA_SALUDO = /^\s*(¡?\s*hola|buen[oa]s|hey|ey|holi)/i;
  // Pone el nombre: donde diga {nombre} y, si no lo dice, justo después del saludo
  // («¡Hola! Te cuento…» → «¡Hola, Alba! Te cuento…»; «Buenos días.» → «Buenos días, Alba.»).
  const SALUDO_CON_NOMBRE = /^(\s*¡?\s*(?:[Hh]ola+|[Hh]oli|[Bb]uen[oa]s(?:\s+(?:[Dd][ií]as|[Tt]ardes|[Nn]oches))?|[Hh]ey))(,?\s+)(\p{Lu}[\p{L}]+)(?=\s*[!.,:\n]|\s*$)/u;
  const NO_NOMBRE = /^(Buen[oa]s|Qu[eé]|C[oó]mo|Equipo|Muchas|Gracias|Todos|Chic[oa]s|Compis?|Amig[oa]s?)$/;
  function rellenarNombre(t, n) {
    if (!n && SALUDO_CON_NOMBRE.test(t) && !NO_NOMBRE.test(t.match(SALUDO_CON_NOMBRE)[3])) t = t.replace(SALUDO_CON_NOMBRE, '$1');
    if (!n) return t.replace(/,?\s*\{nombre\}/g, '').replace(/^¡\s*!/, '').trim();
    if (t.includes('{nombre}')) return t.replace(/\{nombre\}/g, n);
    // Si la plantilla ya trae un nombre tras el saludo («Buenos días, Iker.»), se cambia por el de esta persona.
    const conNombre = t.match(SALUDO_CON_NOMBRE);
    if (conNombre && !NO_NOMBRE.test(conNombre[3])) return t.replace(SALUDO_CON_NOMBRE, (m, a, b, c) => n ? a + b + n : a);
    return t.replace(/^(\s*¡?\s*(?:[Hh]ola+|[Hh]oli|[Bb]uen[oa]s(?:\s+(?:[Dd][ií]as|[Tt]ardes|[Nn]oches))?|[Hh]ey|HOLA|BUENOS D[IÍ]AS|BUENAS TARDES|BUENAS))(?=\s*[!.:\n]|\s*$)/u, `$1, ${n}`);
  }

  // Barajado estable: el mismo chat da el mismo orden, otro chat da otro.
  function barajar(lista, semilla = '') {
    let h = 2166136261;
    for (const c of String(semilla)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const a = [...lista];
    for (let i = a.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Más formas de decir lo mismo, para que no salgan siempre las mismas respuestas.
  const EXTRA = {
    interesado: [['Turnos', '¡Genial! Ahora mismo estamos cerrando turnos. ¿Qué disponibilidad tienes estas semanas?'], ['Zona', '¡Qué bien! ¿En qué zona te mueves? Así te aviso de lo que tengamos cerca.']],
    documentos: [['Paso a paso', 'Te cuento: para el alta me hace falta el DNI por las dos caras, el número de la Seguridad Social y una cuenta bancaria. Con eso ya estarías.'], ['Recordatorio', 'Cuando puedas, mándame lo que te falte por aquí y lo dejamos cerrado.']],
    cambio: [['Sin problema', 'Vale, sin problema. Lo cambio ahora mismo.'], ['Pregunta', 'Perfecto, gracias por avisar. ¿Qué otro día te vendría bien?']],
    baja: [['Ánimo', 'Vaya, lo siento mucho. Tú recupérate, que ya lo organizamos nosotros.'], ['Sin agobios', 'No te preocupes, gracias por decírnoslo. Ya te escribo para el siguiente.']],
    cierre: [['Genial', '¡Genial! Cualquier cosa me dices.'], ['Hablamos', 'Perfecto, hablamos pronto.'], ['Gracias', '¡Mil gracias!']],
    general: [['Lo miro', 'Vale, déjame que lo mire y te digo.'], ['Entendido', 'Entendido, gracias por contármelo.'], ['Confirmo', 'Perfecto, ahora lo confirmo y te escribo.']],
    autocandidatura: [['Bolsa', '¡Gracias por pensar en nosotros! Te recomiendo inscribirte en empleo.workout-group.com para que te tengamos en la bolsa.']]
  };
  // Respuestas entre compañeros: cortas y de confianza, según lo que se dice.
  function respuestasCompanero(texto, semilla = '') {
    const t = String(texto).toLowerCase().replace(/(\p{L})-(?=\p{L})/gu, '$1'); // «TRAN-QUI-LA» = tranquila
    const op = [];
    if (/ja(ja)+|ji(ji)+|😂|🤣|xd\b/.test(t)) op.push(['Risa', 'Jajajaja 😂'], ['Broma', 'Jajaja qué arte 🤣']);
    if (/gracias|graci/.test(t)) op.push(['De nada', '¡A ti! 😊'], ['Nada', '¡Nada! Para eso estamos']);
    if (/finde|fin de semana|puente|vacacion|disfrut|descans/.test(t)) op.push(['Finde', '¡Igualmente! Disfrutad mucho 🥳'], ['Descanso', '¡Gracias! A descansar, que nos lo hemos ganado']);
    if (/tranquil|relaj/.test(t)) op.push(['Tranquila', '¡Gracias! Así da gusto 😊'], ['Calma', 'Jajaja sí, ya más tranquila 😌']);
    if (/felicidad|enhorabuena|feliz/.test(t)) op.push(['Gracias', '¡Muchas gracias! 🥰'], ['Igualmente', '¡Gracias, igualmente!']);
    if (/suerte|[aá]nimo/.test(t)) op.push(['Gracias', '¡Gracias! A ver qué tal se da 💪'], ['Ánimo', 'Gracias guapa, ya os cuento']);
    if (/\?|¿/.test(t)) op.push(['Lo miro', 'Lo miro ahora y te digo'], ['Confirmo', 'Déjame que lo confirme y te digo algo'], ['Respuesta', 'Sí, en un rato te lo paso']);
    if (/pongo|puesto|subid|mandad|enviad|hecho|listo|ok\b|perfecto|vale\b/.test(t)) op.push(['Ok', '¡Perfecto, gracias!'], ['Genial', 'Genial, mil gracias 🙌']);
    if (/necesit|urgente|cubrir|falta|apunt|buscar|gente/.test(t)) op.push(['Ayuda', 'Vale, miro a quién tengo disponible y te digo'], ['Busco', 'Me pongo con ello y te aviso']);
    const generales = [['Ok', '¡Perfecto!'], ['Lo vemos', 'Vale, lo vemos'], ['Gracias', '¡Gracias!']];
    const vistas = new Set();
    const elegidas = barajar(op, semilla).concat(generales).filter(([, x]) => !vistas.has(x) && vistas.add(x)).slice(0, 3);
    return { tipo: 'Compañero', clave: 'companero', resumen: '', datos: [], respuestas: elegidas.map(([etiqueta, texto]) => ({ etiqueta, texto })) };
  }
  // Qué frases guardadas se proponen: las de las carpetas siempre (si encajan con lo que han escrito); las pegadas siempre;
  // las enviadas o leídas, solo en la misma web, y las leídas cuando se repiten o son una respuesta completa.
  // Lo que se escribió a un compañero no se propone a un candidato, ni al revés.
  const mismoLado = (a, b) => !a || !b || (a === 'companero') === (b === 'companero');
  const fraseUtil = (f, canal, relacion) => f.o === 'carpeta' ? true
    : (f.o === 'importada' || (f.c === canal && (f.o === 'enviada' || f.n >= 2 || f.t.length >= 40))) && mismoLado(f.r, relacion);
  function plantillas(texto, nombre, estilo, ficha = {}, frases = {}, yaDicho = '', CANAL = 'whatsapp', semilla = '', enCurso = false, relacion = 'candidato') {
    const dichos = (Array.isArray(yaDicho) ? yaDicho : [yaDicho]).map(normal).filter(Boolean);
    const repetida = t => { const k = normal(t); return dichos.some(d => d === k || (d.length > 15 && k.length > 15 && (d.includes(k) || k.includes(d)))); };
    const etiquetaDe = f => f.o === 'carpeta' ? `Carpeta «${f.carpeta}»${f.titulo ? ' · ' + f.titulo : ''}` : f.r ? 'Como sueles responder' : 'Como soléis responder';
    // Mensajes de ánimo, risas o despedidas («¡Disfruta!», «Tranquila», «Jajaja»): respuesta cercana y corta, sea quien sea.
    const SOCIAL = /ja(ja)+|ji(ji)+|😂|🤣|disfrut|tranquil|relaj|finde|fin de semana|vacacion|descans|suerte|[aá]nimo|felicidad|enhorabuena|feliz/i;
    const social = relacion !== 'companero' && ['general', 'cierre'].includes(clasificar(String(texto).toLowerCase())) && SOCIAL.test(String(texto).replace(/(\p{L})-(?=\p{L})/gu, '$1')) && String(texto).length < 160;
    if (relacion === 'companero' || social) {
      const c = respuestasCompanero(texto, semilla);
      const suyas = relevantes(texto, frases, CANAL, dichos, 2, relacion).map(f => ({ etiqueta: etiquetaDe(f), propia: true, texto: rellenarNombre(f.t, nombre || '') }));
      return { ...c, ...(social ? { tipo: 'Respuesta corta', clave: 'cierre', rapida: true } : {}), respuestas: [...suyas, ...c.respuestas].slice(0, 3), propias: suyas.length };
    }
    const tipo = clasificar(texto.toLowerCase());
    if (CANAL === 'gmail' && tipo === 'autocandidatura') return { tipo: 'Autocandidatura', clave: tipo, resumen: '', datos: detectarDatos(texto), respuestas: correoAutocandidatura(nombre || ''), fija: true };
    const [etiquetaTipo, base] = CUERPOS[tipo];
    const n = nombre || '';
    // En un chat que ya está en marcha no se vuelve a saludar.
    const saludo = enCurso && CANAL !== 'gmail' ? '' : estilo.saludo ? estilo.saludo.replace('{nombre}', n).replace(/,\s*([!.:])/, '$1').trim() + (CANAL === 'gmail' ? '\n\n' : ' ')
      : CANAL === 'gmail' ? `Hola${n ? ', ' + n : ''}:\n\n` : `¡Hola${n ? ', ' + n : ''}! `;
    const despedida = estilo.despedida || (CANAL === 'gmail' ? 'Un saludo,' : '');
    // Un toque personal con lo que ya sabéis: si ha trabajado antes con vosotros, se nota.
    const conocido = (ficha.notas || []).length || Object.keys(ficha.datos || {}).length;
    const toque = conocido && tipo === 'interesado' ? '¡Qué bien volver a leerte! ' : '';
    // Si no lo ha dicho en «Cómo hablo», se usa lo aprendido de cómo escribe a este tipo de persona.
    const pf = estilo.perfil?.n >= 5 ? estilo.perfil : null;
    const breve = estilo.breve || (pf && pf.largo / pf.n < 60);
    const emojis = estilo.emojis ?? (pf ? pf.emojis / pf.n >= 0.4 : null);
    const respuestas = barajar([...base, ...(EXTRA[tipo] || [])], semilla + '|tipo').slice(0, 3).map(([etiqueta, cuerpo], i) => {
      let c = (i === 0 ? toque : '') + cuerpo;
      if (breve) c = c.split(/(?<=[.!?])\s/)[0];
      if (emojis) c += EMOJI[tipo];
      return { etiqueta, texto: saludo + c + (despedida ? '\n\n' + despedida : '') };
    });
    // Primero, como lo soléis decir vosotros; las respuestas tipo solo rellenan huecos.
    // Nada que ya se haya escrito en esta conversación; y entre las frases válidas, variedad.
    // Primero las frases que tienen que ver con lo que ha escrito; si no hay, las de su mismo tipo.
    let elegidas = relevantes(texto, frases, CANAL, dichos, 3, relacion);
    if (!elegidas.length && tipo !== 'general') elegidas = barajar((frases[tipo] || []).filter(f => !repetida(f.t) && fraseUtil(f, CANAL, relacion)), semilla).slice(0, 3);
    const reales = elegidas.map(f => {
      const t = rellenarNombre(f.t, n);
      return { etiqueta: etiquetaDe(f), propia: true, texto: EMPIEZA_SALUDO.test(t) || f.t.includes('{nombre}') ? t : saludo + t };
    });
    const todas = [...reales, ...respuestas.filter(r => !repetida(r.texto))].slice(0, 3);
    return { tipo: etiquetaTipo, clave: tipo, resumen: '', datos: detectarDatos(texto), respuestas: todas, propias: reales.length };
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
- Lee el hilo entero y contesta a lo ÚLTIMO que se ha dicho, con sentido en esa conversación concreta.
- Escribe como la persona que responde: su forma de saludar, de despedirse, si usa emojis y lo largos que son sus mensajes.
- Si la conversación ya está en marcha, no vuelvas a saludar.
- No repitas frases que ya se han enviado en la conversación. Las tres respuestas deben ser distintas entre sí.
- Español de España, tuteo y tono cercano.
- No inventes horarios, sueldos, lugares ni fechas. Si hacen falta, pregunta o di que se confirmará.
- "etiqueta" son dos o tres palabras sobre el enfoque de cada respuesta.
- "datos": solo lo que la otra persona dice claramente (Disponibilidad, Ciudad, Talla, Vehículo, Documento recibido). Nunca DNI, teléfono ni cuentas.`;
  const MEDIO = {
    whatsapp: 'WhatsApp: puede ser un trabajador, un candidato o un compañero del equipo. Mensajes de chat cortos y naturales, como los que ya hay en el hilo.',
    gmail: 'Correo electrónico: breve, con saludo y despedida de correo.',
    chatwoot: 'Chatwoot (WhatsApp de empresa): hablas con trabajadores y candidatos de eventos. Usa el tono y las frases del documento del equipo.'
  };

  // Los últimos mensajes seguidos de la otra persona (lo que hay que contestar).
  function bloqueOtro(mensajes) {
    const i = mensajes.map(m => m.rol).lastIndexOf('candidato');
    if (i < 0) return [];
    let j = i;
    while (j > 0 && mensajes[j - 1].rol === 'candidato' && i - j < 5) j--;
    return mensajes.slice(j, i + 1);
  }
  // ¿Con quién se habla? Compañero del equipo, trabajador o candidato.
  // Automático por pistas (nombres con «Staff», «RRHH», «WO»…, grupos del equipo, correos de la empresa);
  // la persona lo puede cambiar con un clic y se recuerda para ese chat.
  const PISTA_EQUIPO = /\b(staff|rrhh|wo|workout|montaje|coordinador[a]?|coord|director[a]?|gestor[a]?|delegaci[oó]n|delegado|oficina|team|equipo|personal de guardia)\b/i;
  function quienEs(contacto = {}, canal = 'whatsapp', mensajes = []) {
    if (canal === 'gmail') return /@workout[-\w]*\./i.test(contacto.correo || '') ? 'companero' : 'candidato';
    if (canal === 'chatwoot') return 'trabajador';
    if (contacto.grupo && PISTA_EQUIPO.test(contacto.grupo)) return 'companero';
    if (PISTA_EQUIPO.test(contacto.nombre || '')) return 'companero';
    const autores = mensajes.filter(m => m.rol === 'candidato' && m.autor).map(m => m.autor);
    if (autores.length && autores.filter(a => PISTA_EQUIPO.test(a)).length >= autores.length / 2) return 'companero';
    return 'candidato';
  }
  const RELACION = {
    companero: 'Es un COMPAÑERO del equipo de Workout Events (no es un candidato ni un trabajador): háblale como a una compañera de trabajo, con confianza, sin explicarle procesos de selección ni ofrecerle trabajo.',
    trabajador: 'Es un TRABAJADOR o candidato de eventos que escribe a la empresa: cercano y claro, resolviendo su duda concreta.',
    candidato: 'Es un CANDIDATO o trabajador de eventos: cercano y claro, resolviendo su duda concreta.'
  };
  function peticionIA(contacto, mensajes, estilo, ficha, usuario, frasesTipo = [], canal = 'whatsapp', relacion = 'candidato') {
    const yo = usuario || 'la persona del equipo';
    const otro = primero(contacto.nombre) || 'la otra persona';
    const lineas = mensajes.slice(-15).map(m => (m.rol === 'candidato' ? (m.autor || otro) : yo) + ': ' + tapar(m.texto).slice(0, 280).replace(/\n+/g, ' / '));
    return [
      `Medio: ${MEDIO[canal] || canal}`,
      `Responde ${yo} a ${contacto.nombre || otro}${contacto.grupo ? ` en el grupo «${contacto.grupo}» (en un grupo hablan varias personas: fíjate en quién dice qué)` : ''}. ${RELACION[relacion] || ''}`,
      `Estilo de ${yo}: ${[...estilo.aprendido, estilo.saludo && `saluda con «${estilo.saludo.replace('{nombre}', otro)}»`, estilo.despedida && `se despide con «${estilo.despedida}»`, estilo.emojis === false && 'sin emojis', estilo.emojis === true && 'con algún emoji', estilo.breve && 'muy breve', estilo.notas && `instrucciones: ${estilo.notas}`].filter(Boolean).join('; ') || 'cercano y profesional'}.`,
      estilo.perfil?.ejemplos?.length ? `Así escribe ${yo} cuando habla con un ${(NOMBRES_REL[relacion] || 'contacto').toLowerCase()} (${rasgosPerfil(estilo.perfil).join(', ')}). Mensajes suyos reales, imita su tono y su longitud, no los copies:\n${estilo.perfil.ejemplos.slice(-5).map(e => '- ' + e.replace(/\{nombre\}/g, otro).slice(0, 200).replace(/\n+/g, ' / ')).join('\n')}` : '',
      frasesTipo.length ? `Respuestas del equipo que pueden servir para esto (úsalas si encajan con lo que pregunta, adaptándolas; si no encajan, ignóralas):\n${frasesTipo.slice(0, 5).map(f => '- ' + (f.o === 'carpeta' ? `(carpeta «${f.carpeta}») ` : '') + f.t.replace(/\{nombre\}/g, otro).slice(0, 300).replace(/\n+/g, ' / ')).join('\n')}` : '',
      `Lo que sabe el equipo de ${otro}: ${[...(ficha.notas || []).map(x => x.t), ...Object.entries(ficha.datos || {}).map(([k, v]) => `${k}: ${v}`)].join('; ') || 'nada todavía'}.`,
      `Conversación (de la más antigua a la más reciente), solo como contexto:\n${lineas.join('\n')}`,
      `LO QUE HAY QUE CONTESTAR. Lo último que ha escrito ${otro}:\n${bloqueOtro(mensajes).map(m => '«' + tapar(m.texto).slice(0, 500).replace(/\n+/g, ' / ') + '»').join('\n')}`,
      `Propón tres respuestas distintas de ${yo} a eso que ha escrito ${otro}. Contesta a su pregunta o comentario concreto. Los mensajes anteriores de ${yo} son solo contexto: no los repitas, no los resumas y no hables de ellos como si fueran de ${otro}.`
    ].filter(Boolean).join('\n\n');
  }
  globalThis.RespuestasNucleo = Object.freeze({
    NOMBRES_CANAL, K_ESTILO, K_FICHAS, K_FRASES,
    esc, limpio, primero, tapar, telefono, visible, leer, guardar, claveFicha,
    estiloVacio, aprender, detectarDatos, clasificar, CUERPOS, plantillas, correoAutocandidatura, aHTML, sinMarcas,
    quienEs, bloqueOtro, prepararFrase, sumarFrase, cosechar, importarTexto, seccionesDoc, carpetasEnFrases, rellenarNombre, K_PERFIL, NOMBRES_REL, aprenderPerfil, rasgosPerfil, relevantes, barajar, ESQUEMA, SISTEMA, peticionIA
  });
})();
