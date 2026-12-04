// Pruebas de «Respuestas sugeridas con IA» (rama de prueba).
// 1) Comprobaciones de código (siempre).
// 2) Prueba de extremo a extremo con la extensión cargada en Chromium sobre copias simplificadas
//    de WhatsApp Web, Gmail y Chatwoot (solo si Playwright está instalado).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const manifest = JSON.parse(read('manifest.json'));
const cs = manifest.content_scripts.find(c => c.js.includes('respuestas-ia.js'));
assert.ok(cs, 'respuestas-ia.js está en content_scripts');
for (const m of ['https://web.whatsapp.com/*', 'https://mail.google.com/*', 'https://chatwoot.workout-events.net/*']) assert.ok(cs.matches.includes(m), m);
assert.deepEqual(cs.js, ['respuestas-nucleo.js', 'respuestas-ia.js'], 'el lector carga primero la lógica compartida');
const content = read('respuestas-ia.js'), nucleo = read('respuestas-nucleo.js'), panelJs = read('respuestas-panel.js'), sidepanel = read('sidepanel.html');
assert.ok(!/fetch\(|XMLHttpRequest/.test(content + nucleo + panelJs.replace(/fetch\(`https:\/\/docs\.google\.com\/document\/d\/\$\{id\}\/export\?format=txt`/, '')), 'gratis: solo lee el Google Doc del equipo, ningún otro servidor');
assert.ok(panelJs.includes('LanguageModel'), 'usa la IA integrada de Chrome');
assert.ok(/id="respuestasIA"[\s\S]*<details>/.test(sidepanel) && sidepanel.includes('respuestas-panel.js'), 'desplegable en el panel lateral');
assert.ok(!/\.click\(\)[^;]*send|Enter.*dispatch/i.test(content), 'el lector no envía mensajes');
// Lógica: autocandidatura por correo
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
require(path.join(ROOT, 'respuestas-nucleo.js'));
const N = globalThis.RespuestasNucleo;
assert.equal(N.clasificar('buenas, os adjunto mi currículum, me gustaría trabajar con vosotros'), 'autocandidatura');
assert.equal(N.clasificar('lo siento, no voy a poder ir el domingo, estoy con fiebre'), 'baja');
const auto = N.plantillas('Os adjunto mi CV', 'Iker', N.estiloVacio(), {}, {}, '', 'gmail');
assert.ok(auto.fija && /, Iker\.\n\nMuchas gracias por tu interés en formar parte de Workout Events/.test(auto.respuestas[0].texto) && /Un saludo y gracias,$/.test(auto.respuestas[0].texto));
assert.ok(/<b>Consulta nuestro Portal de Empleo:<\/b>/.test(N.aHTML(auto.respuestas[0].texto)) && /<a href="https:\/\/empleo\.workout-group\.com">/.test(N.aHTML(auto.respuestas[0].texto)));
const frDoc = {}; N.cargarDocEnFrases('Baja:\n\nNo pasa nada, {nombre}. Cuídate mucho y me dices para el próximo', frDoc);
assert.ok(N.plantillas('no puedo ir, estoy malo', 'Ana', N.estiloVacio(), {}, frDoc, [], 'chatwoot').respuestas.some(r => /No pasa nada, Ana/.test(r.texto)), 'el documento se usa en Chatwoot');
assert.ok(!N.plantillas('no puedo ir, estoy malo', 'Ana', N.estiloVacio(), {}, frDoc, [], 'whatsapp').respuestas.some(r => /No pasa nada/.test(r.texto)), 'el documento no se usa en WhatsApp');
assert.ok(!N.plantillas('no puedo ir, estoy malo', 'Ana', N.estiloVacio(), {}, frDoc, ['No pasa nada, {nombre}. Cuídate mucho y me dices para el próximo'], 'chatwoot').respuestas.some(r => /No pasa nada/.test(r.texto)), 'no repite lo ya escrito');
delete globalThis.chrome;
console.log('Respuestas IA: comprobaciones de código OK');

let playwright;
try { playwright = require('playwright'); } catch (_) { console.log('Playwright no instalado: se omite la prueba en navegador'); process.exit(0); }

const BASE = `<meta charset="utf-8"><style>body{font-family:sans-serif;margin:0;padding:20px}[contenteditable]{border:1px solid #999;min-height:40px;padding:6px;white-space:pre-wrap}</style>`;
const SEND = `<script>
document.getElementById('send').onclick=()=>{const b=document.getElementById('box');const t=b.innerText.trim();if(!t)return;
 const d=document.createElement('div');d.className='sent';d.textContent=t;document.body.appendChild(d);b.innerHTML='';};
</script>`;
const PAGES = {
  'https://web.whatsapp.com/': `${BASE}<div id="main"><header><span title="Lucía Martín">Lucía Martín</span></header>
   <div class="message-out"><div class="copyable-text" data-pre-plain-text="[14 oct, 10:00] Dani: "><span class="selectable-text">Hola Lucía, te quitamos de noviembre. Gracias!</span></div></div>
   <div class="message-in"><div class="copyable-text" data-pre-plain-text="[4/12, 13:58] Lucía Martín: "><span class="selectable-text">Hola!! Ya terminé los exámenes, ¿tenéis algo para diciembre? Mi DNI es 12345678Z</span></div></div>
   <footer><div id="box" contenteditable="true" role="textbox"></div><button id="send">Enviar</button></footer></div>${SEND}`,
  'https://web.whatsapp.com/v2': `${BASE}<div id="main"><header><span title="+34 655 111 222">+34 655 111 222</span></header>
   <div data-id="true_34655111222@c.us_AAA"><div class="copyable-text"><span class="selectable-text">Hola, ¿sigues disponible?</span></div></div>
   <div data-id="false_34655111222@c.us_BBB"><div class="copyable-text"><span class="selectable-text">Sí! Puedo todo diciembre, vivo en Alcalá y tengo coche</span></div></div>
   <footer><div id="box" contenteditable="true" role="textbox"></div><button id="send">Enviar</button></footer></div>${SEND}`,
  'https://web.whatsapp.com/v3': `${BASE}<div id="main" style="width:900px"><header><span title="Julia Cantos Laboral">Julia Cantos Laboral</span></header>
   <div style="display:flex;flex-direction:column;gap:6px">
    <div role="row" style="display:flex;justify-content:center"><span style="width:880px">HOY</span></div>
    <div role="row" style="display:flex;justify-content:flex-end"><div><span dir="ltr">Hola Julia, ¿te viene bien el sábado?</span><span>14:01</span></div></div>
    <div role="row" style="display:flex;justify-content:flex-start"><div><span dir="ltr">Lo siento, al final el sábado no puedo, me ha salido un examen. El domingo sí</span><span>14:03</span></div></div>
   </div>
   <footer><div id="box" contenteditable="true" role="textbox"></div><button id="send">Enviar</button></footer></div>${SEND}`,
  'https://web.whatsapp.com/v4': `${BASE}<div id="main"><header><span title="STAFF DELEGACIONES">STAFF DELEGACIONES</span><span title="Ana, Carlos, Diana, Tú">Ana, Carlos, Diana, Tú</span></header>
   <div class="message-out"><div class="copyable-text" data-pre-plain-text="[16:42, 4/12/2026] Évora: "><span class="selectable-text">okay, muchas gracias, disfrutad la fiesta jeje</span></div></div>
   <div class="message-in"><span>Carlos Director</span><div class="copyable-text" data-pre-plain-text="[16:45, 4/12/2026] Carlos Director: "><div role="button" aria-label="Mensaje citado"><span dir="auto">Tú</span><span class="quoted-mention selectable-text">okay, muchas gracias, disfrutad la fiesta jeje</span></div><span class="selectable-text">Lo siento, al final no puedo ir el sábado, estoy malo</span><span>16:45</span></div></div>
   <footer><div id="box" contenteditable="true" role="textbox"></div><button id="send">Enviar</button></footer></div>${SEND}`,
  'https://mail.google.com/mail/u/0/': `${BASE}<title>Recibidos - rrhh@workout-events.com - Gmail</title>
   <div role="main"><div data-message-id="#msg-1"><span email="carlos.ruiz@example.com" name="Carlos Ruiz">Carlos Ruiz</span><div class="ii gt">Buenas, ya os mandé el DNI pero no sé qué más falta. El número de la seguridad social dónde lo saco?<br><br><p><i>“Es responsabilidad del cliente facilitar el listado de los trabajadores. <b>Workout Events no se hará responsable</b>”.</i></p><div class="gmail_signature"><img src="x.png" alt="Personal de Guardia"></div>Carlos Ruiz<br>Gestor de nada<br>carlos.ruiz@example.com<br>M. 600 111 222</div></div></div>
   <div id="box" contenteditable="true" role="textbox" g_editable="true"></div><button id="send">Enviar</button>${SEND}`,
  'https://mail.google.com/mail/u/1/': `${BASE}<title>Recibidos - rrhh@workout-events.com - Gmail</title>
   <div role="main"><div data-message-id="#msg-2"><span email="iker.perez@example.com" name="Iker Pérez">Iker Pérez</span><div class="ii gt">Buenas tardes, os escribo porque me gustaría formar parte de vuestro equipo.</div><span class="aV3">CV Iker Pérez.pdf</span></div></div>
   <div id="box" contenteditable="true" role="textbox" g_editable="true"></div><button id="send">Enviar</button>${SEND}`,
  'https://chatwoot.workout-events.net/app/accounts/1/conversations/2': `${BASE}
   <div><div><span>MG</span><div><b>Marta Gil</b><span>#49933 • Workout Business</span></div></div><button>Resolver</button></div><aside><h3>Conversaciones</h3></aside><a href="tel:+34 699 111 222">+34 699 111 222</a>
   <ul class="conversation-panel">
    <li class="left"><div class="message-text__wrap">Hola, mañana no puedo ir, estoy con fiebre</div></li>
    <li class="right"><div class="message-text__wrap">Tranquila Marta, recupérate que lo primero es la salud 💪 Ya busco a alguien que te cubra.</div></li>
    <li class="left"><div class="message-text__wrap">Gracias!!</div></li>
    <li class="right"><div class="message-text__wrap">A ti guapa</div></li>
    <li class="left"><div class="message-text__wrap">Al final tampoco podré ir el sábado, sigo mala<br><br>Dec 4, 1:12 PM</div></li></ul>
   <div class="reply-box"><div id="box" class="ProseMirror" contenteditable="true"></div></div><button id="send">Enviar</button>${SEND}`,
  'https://chatwoot.workout-events.net/app/accounts/1/conversations/1': `${BASE}
   <div class="conversation-header"><span class="user--name">Andrés López</span></div><a href="tel:+34 612 345 678">+34 612 345 678</a>
   <ul class="conversation-panel"><li class="left"><div class="message-text__wrap">La conversación fue marcada por Eguzkiñe</div></li><li class="left"><div class="message-text__wrap">Lo siento mucho pero no voy a poder ir al evento del domingo, estoy con fiebre</div></li></ul>
   <div class="reply-box"><div id="box" class="ProseMirror" contenteditable="true"></div></div><button id="send">Enviar</button>${SEND}`
};

const STUB = () => {
  self.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => JSON.stringify({ tipo: 'Prueba', resumen: 'Simulada', respuestas: [1, 2, 3].map(i => ({ etiqueta: 'P' + i, texto: '¡Hola! Propuesta ' + i + '\n\nUn abrazo' })), datos: [{ campo: 'Disponibilidad', valor: 'Diciembre' }] }),
      destroy() {},
      async clone() { return this; }
    })
  };
};

async function probar(conIA) {
  const ctx = await playwright.chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium', // «chromium» = modo sin ventana que admite extensiones
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`]
  });
  if (conIA) await ctx.addInitScript(`(${STUB})()`);
  await ctx.route('https://docs.google.com/document/d/*/export*', r => r.fulfill({ contentType: 'text/plain; charset=utf-8', body: '\uFEFFBAJA\nNo pasa nada, {nombre}. Cuídate mucho y cuando estés mejor me dices para el próximo 💪\n\n1 A / 2 A / 3 B / 4 A\n------------------\n\nEVENTO PASADO\nEl evento ya pasó./////////// El equipo para este evento ya está completado ///////////// Si estás interesado en este tipo de eventos, bájate la APP de Workout y regístrate.\n\nNÓMINAS\nHola {nombre}! Las nóminas las descargas desde la app, en Mis nóminas.' }));
  for (const host of new Set(Object.keys(PAGES).map(u => new URL(u).origin))) await ctx.route(host + '/**', r => r.fulfill({ contentType: 'text/html', body: PAGES[r.request().url()] || PAGES[Object.keys(PAGES).find(u => u.startsWith(host))] }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const panel = await ctx.newPage();
  const errores = [];
  panel.on('pageerror', e => errores.push('panel: ' + e.message));
  await panel.goto(`chrome-extension://${id}/respuestas-panel.html`);
  await panel.locator('#iaTxt').filter({ hasNotText: 'Comprobando' }).waitFor({ state: 'attached', timeout: 10000 });
  const estado = await panel.locator('#iaTxt').textContent();
  assert.ok(conIA ? /activa/.test(estado) : /Sin IA|no puede/.test(estado), 'estado IA = ' + estado);
  for (const url of Object.keys(PAGES)) {
    const p = await ctx.newPage();
    p.on('pageerror', e => errores.push(url + ': ' + e.message));
    await p.goto(url);
    const tabId = await panel.evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, p.url());
    // Espera a que el lector de la página esté listo.
    await panel.evaluate(async t => { for (let i = 0; i < 50; i++) { try { if (await chrome.tabs.sendMessage(t, { ria: 'leer' })) return; } catch (_) {} await new Promise(r => setTimeout(r, 200)); } }, tabId);
    await panel.evaluate(t => RespuestasPanel.fijarPestana(t), tabId);
    assert.ok(await panel.isVisible('#respuestasIA'), url + ': el desplegable aparece en esta web');
    assert.ok(/WhatsApp|Gmail|Chatwoot/.test(await panel.locator('.ria-canal').innerText()), url + ': nombre del canal');
    if (!(await panel.evaluate(() => document.querySelector('#respuestasIA details').open))) await panel.click('#respuestasIA summary');
    await panel.waitForSelector('#res .sg', { timeout: 15000 }).catch(async e => { console.log('FALLA', url, errores, await panel.locator('#respuestasIA').innerText().catch(() => ''), await panel.locator('#res').innerHTML()); throw e; });
    await panel.waitForTimeout(1300); // las propuestas no deben borrarse solas
    assert.equal(await panel.locator('#res .sg').count(), 3, url + ': tres propuestas');
    const res = await panel.locator('#res').innerText();
    const propias = !conIA && url.endsWith('/conversations/1');
    const autocand = url.endsWith('/mail/u/1/');
    assert.ok(autocand ? /Autocandidatura/.test(res) && res.includes('Respuesta habitual del equipo') : conIA ? res.includes('IA de Chrome') : propias ? res.includes('Con vuestras frases') : /Respuestas tipo|Con vuestras frases/.test(res), url + ': origen de las propuestas: ' + res.slice(0, 200));
    const conv = await panel.locator('#conv').innerText();
    assert.ok(!/No encuentro mensajes|No puedo leer/.test(conv), url + ': lee la conversación: ' + conv);
    if (autocand) assert.ok(/(Buenos días|Buenas tardes|Buenas noches), Iker\./.test(res) && res.includes('Consulta nuestro Portal de Empleo:'), 'plantilla de autocandidatura: ' + res.slice(0, 300));
    if (!conIA && url.endsWith('/conversations/1')) assert.ok(/Baja para un evento/.test(res), 'clasifica la baja y salta el aviso del sistema: ' + res);
    if (!conIA && url.endsWith('/mail/u/0/')) assert.ok(/Duda sobre documentos/.test(res), 'lee Gmail por data-message-id: ' + res);
    if (!conIA && url === 'https://web.whatsapp.com/') assert.ok(/Disponibilidad\s+Diciembre/.test(res), 'detecta disponibilidad: ' + res);
    if (!conIA && url.endsWith('/v3')) assert.ok(/Cambio de disponibilidad/.test(res) && /No disponible\s+sábado/.test(res), 'lee WhatsApp por posición: ' + res);
    if (url.endsWith('/v4')) assert.ok(/Carlos Director · en STAFF DELEGACIONES/.test(conv) && (conIA || /no puedo ir el sábado/.test(conv)) && !/okay|fiesta/.test(conv), 'grupo: quién escribe y sin la cita: ' + conv);
    if (url.endsWith('/v4')) {
      assert.equal(await panel.locator('[data-rel="companero"]').getAttribute('aria-pressed'), 'true', 'grupo del equipo: compañero');
      if (!conIA) assert.ok(/Compañero/.test(res) && !/okay|fiesta|eventos que tenemos/.test(res), 'grupo: respuestas de compañero: ' + res);
      await panel.click('[data-rel="candidato"]');
      await panel.waitForFunction(() => /Baja para un evento/.test(document.querySelector('#respuestasIA .ria-cuerpo').shadowRoot.getElementById('res').innerText), null, { timeout: 5000 });
    }
    if (url.endsWith('/mail/u/0/')) assert.ok(!/600 111 222|Gestor|responsabilidad|responsable/.test(conv) && /seguridad social/.test(conv), 'Gmail sin firma ni aviso legal: ' + conv);
    if (url.endsWith('/conversations/2')) assert.ok(/Marta Gil/.test(conv) && !/Conversaciones|Dec 4/.test(conv), 'Chatwoot: nombre de la cabecera y sin hora: ' + conv);
    if (!conIA && url.endsWith('/v2')) assert.ok(/Ciudad\s+Alcalá/.test(res) && /Vehículo/.test(res), 'lee WhatsApp por data-id: ' + res);
    if (propias) {
      assert.ok(/Tranquila Andrés, recupérate que lo primero es la salud/.test(res), 'reutiliza la respuesta real del equipo de otro chat: ' + res);
      assert.ok(/No pasa nada, Andrés/.test(res) && !/\/\/\/|1 A \//.test(res), 'usa el documento de Chatwoot (sin barras ni trozos sueltos): ' + res);
      await panel.click('#docBuscar summary');
      await panel.fill('#docQ', 'nómina');
      assert.ok(/Mis nóminas/.test(await panel.locator('#docLista').innerText()), 'buscador del documento');
    }
    if (!conIA && url.endsWith('/conversations/2')) {
      assert.ok(!/Tranquila Marta|A ti guapa/.test(res), 'no propone lo que ya está escrito en el chat: ' + res);
      await panel.click('#ajustes summary');
      await panel.click('#docDet summary');
      await panel.fill('#docUrl', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit?tab=t.0');
      await panel.click('#docVincular');
      await panel.waitForFunction(() => /\d+ respuestas/.test(document.querySelector('#respuestasIA .ria-cuerpo').shadowRoot.getElementById('estilo').innerText), null, { timeout: 5000 });
      await panel.click('#frasesDet summary');
      await panel.fill('#fPegar', 'Documentos:\n\nHola {nombre}! Pásame foto del DNI por las dos caras cuando puedas porfa 🙏\n\n- Recibido!! Mil gracias, ya te tengo todo 😊');
      await panel.click('#fImportar');
      await panel.waitForTimeout(300);
      assert.ok(/Frases aprendidas · \d+ guardadas/.test(await panel.locator('#estilo').innerText()), 'muestra las frases guardadas');
    }
    await panel.click('[data-usar="0"]');
    await p.waitForFunction(() => document.getElementById('box').innerText.length > 10, null, { timeout: 5000 });
    if (autocand) {
      const html = await p.locator('#box').innerHTML();
      assert.ok(/<b>Consulta nuestro Portal de Empleo:<\/b>/.test(html) && /<a href="https:\/\/play\.google\.com/.test(html) && /<li>/.test(html), 'formato del correo en Gmail: ' + html.slice(0, 300));
    }
    assert.equal(await p.locator('.sent').count(), 0, url + ': no envía nada solo');
    await p.bringToFront();
    await p.click('#box');
    await p.keyboard.press('Control+End');
    await p.keyboard.type('\nBesos, Évora');
    await p.click('#send');
    await p.waitForTimeout(1500);
    assert.equal(await p.locator('.sent').count(), 1);
    await panel.bringToFront();
    if (!(await panel.isVisible('#nota'))) await panel.click('#ficha summary');
    await panel.fill('#nota', 'Prefiere que la llamen por la tarde');
    await panel.click('#addNota');
    await panel.waitForTimeout(300);
    assert.ok((await panel.locator('#ficha').innerText()).includes('llamen por la tarde'), url + ': guarda nota en la ficha');
    if (process.env.SHOT) await panel.screenshot({ path: `/tmp/ria-${conIA ? 'ia' : 'tipo'}-${new URL(url).hostname}${new URL(url).pathname.replace(/\W+/g, '-')}.png`, fullPage: true });
    console.log('OK', conIA ? 'IA de Chrome' : 'respuestas tipo', '·', url);
    await p.close();
  }
  // Fuera de estas webs, el desplegable no aparece.
  const otra = await ctx.newPage();
  await ctx.route('https://otra.example.org/**', r => r.fulfill({ contentType: 'text/html', body: 'Otra web' }));
  await otra.goto('https://otra.example.org/');
  await panel.evaluate(async () => RespuestasPanel.fijarPestana((await chrome.tabs.query({})).find(t => t.url === 'https://otra.example.org/').id));
  assert.ok(/Abre WhatsApp, Gmail o Chatwoot/.test(await panel.locator('.ria-canal').innerText()) && !(await panel.isVisible('#dentro')), 'en otras webs solo indica dónde funciona');
  const est = await sw.evaluate(() => chrome.storage.local.get(['respuestasIA.estilo', 'respuestasIA.fichas', 'respuestasIA.frases.v2']));
  const fr = est['respuestasIA.frases.v2'] || {};
  assert.ok((fr.baja || []).some(f => f.t.startsWith('Tranquila {nombre}, recupérate')), 'guarda la frase con {nombre}: ' + JSON.stringify(fr.baja));
  assert.ok(!JSON.stringify(fr).includes('Marta'), 'no guarda nombres');
  if (!conIA) assert.equal((fr.documentos || []).filter(f => /Pásame foto del DNI|Recibido!! Mil gracias/.test(f.t)).length, 2, 'importa frases pegadas: ' + JSON.stringify(fr.documentos));
  assert.equal(est['respuestasIA.estilo'].despedida, 'Besos, Évora', 'aprende la despedida retocada');
  assert.ok(est['respuestasIA.fichas']['tel:+34612345678'], 'ficha de Chatwoot por teléfono');
  assert.ok(est['respuestasIA.fichas']['mail:carlos.ruiz@example.com'], 'ficha de Gmail por correo');
  assert.deepEqual(errores, []);
  await ctx.close();
}

(async () => {
  await probar(false);
  await probar(true);
  console.log('Respuestas IA: prueba en navegador OK (WhatsApp, Gmail, Chatwoot; con y sin IA de Chrome)');
})().catch(e => { console.error(e); process.exit(1); });
