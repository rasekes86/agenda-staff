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
    const partes = String(nombreCompleto || '').split(/\s+/).filter(x => x.length > 2 && !/[\d+@]/.test(x));
    const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (partes.length) t = t.replace(new RegExp(partes.map(escRe).join('\\s+'), 'gi'), '{nombre}');
    if (partes[0]) t = t.replace(new RegExp(`(^|[^\\p{L}])${escRe(partes[0])}(?![\\p{L}])`, 'giu'), '$1{nombre}');
    return t;
  }
  function sumarFrase(frases, tipo, texto, peso = 1, meta = {}) {
    if (!texto || /@/.test(texto)) return false;
    const lista = frases[tipo] || (frases[tipo] = []);
    const k = normal(texto);
    if (!k) return false;
    const ya = lista.find(f => normal(f.t) === k);
    if (ya) { ya.n += peso; ya.f = Date.now(); return false; }
    lista.push({ t: texto, n: peso, f: Date.now(), o: meta.o || 'leida', c: meta.c || '' });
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
      if (t && sumarFrase(frases, clasificar(pregunta.toLowerCase()), t, 1, { o: 'leida', c: canal })) nuevas++;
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
  // Documento de respuestas del equipo (Google Docs), solo para Chatwoot. Se vuelve a leer al abrir el panel,
  // así que lo que cambiéis en el documento llega solo. Lo lee el Chrome de cada persona con su sesión de Google.
  const K_DOC = 'respuestasIA.docChatwoot';
  const idDoc = url => (String(url || '').match(/docs\.google\.com\/document\/d\/([\w-]{20,})/) || [])[1] || '';
  function cargarDocEnFrases(texto, frases) {
    for (const k of Object.keys(frases)) frases[k] = (frases[k] || []).filter(f => f.o !== 'doc');
    return importarTexto(texto, frases, { o: 'doc', c: 'chatwoot' });
  }
  const EMPIEZA_SALUDO = /^\s*(¡?\s*hola|buen[oa]s|hey|ey|holi)/i;
  function rellenarNombre(t, n) {
    return n ? t.replace(/\{nombre\}/g, n) : t.replace(/,?\s*\{nombre\}/g, '').replace(/^¡\s*!/, '').trim();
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
  // Qué frases guardadas se proponen: las pegadas siempre; las enviadas o leídas, solo en la misma web,
  // y las leídas cuando se repiten o son una respuesta completa.
  const fraseUtil = (f, canal) => f.o === 'importada' || (f.o === 'doc' && canal === 'chatwoot') || (f.c === canal && (f.o === 'enviada' || f.n >= 2 || f.t.length >= 40));
  function plantillas(texto, nombre, estilo, ficha = {}, frases = {}, yaDicho = '', CANAL = 'whatsapp', semilla = '', enCurso = false) {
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
    const respuestas = barajar([...base, ...(EXTRA[tipo] || [])], semilla + '|tipo').slice(0, 3).map(([etiqueta, cuerpo], i) => {
      let c = (i === 0 ? toque : '') + cuerpo;
      if (estilo.breve) c = c.split(/(?<=[.!?])\s/)[0];
      if (estilo.emojis) c += EMOJI[tipo];
      return { etiqueta, texto: saludo + c + (despedida ? '\n\n' + despedida : '') };
    });
    // Primero, como lo soléis decir vosotros; las respuestas tipo solo rellenan huecos.
    // Nada que ya se haya escrito en esta conversación; y entre las frases válidas, variedad.
    const dichos = (Array.isArray(yaDicho) ? yaDicho : [yaDicho]).map(normal).filter(Boolean);
    const repetida = t => { const k = normal(t); return dichos.some(d => d === k || (d.length > 15 && k.length > 15 && (d.includes(k) || k.includes(d)))); };
    const reales = barajar((frases[tipo] || []).filter(f => !repetida(f.t) && fraseUtil(f, CANAL)), semilla).slice(0, 3).map(f => {
      const t = rellenarNombre(f.t, n);
      return { etiqueta: 'Como soléis responder', propia: true, texto: EMPIEZA_SALUDO.test(t) ? t : saludo + t };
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

  function peticionIA(contacto, mensajes, estilo, ficha, usuario, frasesTipo = [], canal = 'whatsapp') {
    const yo = usuario || 'la persona del equipo';
    const otro = primero(contacto.nombre) || 'la otra persona';
    const lineas = mensajes.slice(-12).map(m => (m.rol === 'candidato' ? (m.autor || otro) : yo) + ': ' + tapar(m.texto).slice(0, 500).replace(/\n+/g, ' / '));
    return [
      `Medio: ${MEDIO[canal] || canal}`,
      `Responde ${yo} a ${contacto.nombre || otro}${contacto.grupo ? ` en el grupo «${contacto.grupo}»` : ''}.`,
      `Estilo de ${yo}: ${[...estilo.aprendido, estilo.saludo && `saluda con «${estilo.saludo.replace('{nombre}', otro)}»`, estilo.despedida && `se despide con «${estilo.despedida}»`, estilo.emojis === false && 'sin emojis', estilo.emojis === true && 'con algún emoji', estilo.breve && 'muy breve', estilo.notas && `instrucciones: ${estilo.notas}`].filter(Boolean).join('; ') || 'cercano y profesional'}.`,
      frasesTipo.length ? `Frases que usa el equipo en casos parecidos (inspírate en el tono, adáptalas al hilo, no las copies si no encajan):\n${frasesTipo.slice(0, 5).map(f => '- ' + f.t.slice(0, 300).replace(/\n+/g, ' / ')).join('\n')}` : '',
      `Lo que sabe el equipo de ${otro}: ${[...(ficha.notas || []).map(x => x.t), ...Object.entries(ficha.datos || {}).map(([k, v]) => `${k}: ${v}`)].join('; ') || 'nada todavía'}.`,
      `Conversación (de la más antigua a la más reciente):\n${lineas.join('\n')}`,
      `Propón tres respuestas distintas de ${yo} al último mensaje de ${otro}.`
    ].filter(Boolean).join('\n\n');
  }
  globalThis.RespuestasNucleo = Object.freeze({
    NOMBRES_CANAL, K_ESTILO, K_FICHAS, K_FRASES,
    esc, limpio, primero, tapar, telefono, visible, leer, guardar, claveFicha,
    estiloVacio, aprender, detectarDatos, clasificar, CUERPOS, plantillas, correoAutocandidatura, aHTML, sinMarcas,
    prepararFrase, sumarFrase, cosechar, importarTexto, K_DOC, idDoc, cargarDocEnFrases, barajar, ESQUEMA, SISTEMA, peticionIA
  });
})();
