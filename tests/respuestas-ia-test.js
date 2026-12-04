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
const content = read('respuestas-ia.js');
const local = read('ia-local.js');
assert.ok(!/fetch\(|XMLHttpRequest|sendMessage/.test(content + local), 'gratis y local: no llama a ningún servidor');
assert.ok(local.includes('LanguageModel'), 'usa la IA integrada de Chrome');
assert.ok(manifest.web_accessible_resources.some(w => w.resources.includes('ia-local.html')));
assert.ok(!/\.click\(\)[^;]*send|Enter.*dispatch/i.test(content.replace(/\$\('addNota'\)\.click\(\)/, '')), 'el script no envía mensajes');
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
  'https://mail.google.com/mail/u/0/': `${BASE}<title>Recibidos - rrhh@workout-events.com - Gmail</title>
   <div role="main"><div data-message-id="#msg-1"><span email="carlos.ruiz@example.com" name="Carlos Ruiz">Carlos Ruiz</span><div class="ii gt">Buenas, ya os mandé el DNI pero no sé qué más falta. El número de la seguridad social dónde lo saco?</div></div></div>
   <div id="box" contenteditable="true" role="textbox" g_editable="true"></div><button id="send">Enviar</button>${SEND}`,
  'https://chatwoot.workout-events.net/app/accounts/1/conversations/1': `${BASE}
   <div class="conversation-header"><span class="user--name">Andrés López</span></div><a href="tel:+34 612 345 678">+34 612 345 678</a>
   <ul class="conversation-panel"><li class="left"><div class="message-text__wrap">La conversación fue marcada por Eguzkiñe</div></li><li class="left"><div class="message-text__wrap">Lo siento mucho pero no voy a poder ir al evento del domingo, estoy con fiebre</div></li></ul>
   <div class="reply-box"><div id="box" class="ProseMirror" contenteditable="true"></div></div><button id="send">Enviar</button>${SEND}`,
  'https://chatwoot.workout-events.net/app/accounts/1/conversations/2': `${BASE}
   <div class="conversation-header"><span class="user--name">Marta Gil</span></div><a href="tel:+34 699 111 222">+34 699 111 222</a>
   <ul class="conversation-panel">
    <li class="left"><div class="message-text__wrap">Hola, mañana no puedo ir, estoy con fiebre</div></li>
    <li class="right"><div class="message-text__wrap">Tranquila Marta, recupérate que lo primero es la salud 💪 Ya busco a alguien que te cubra.</div></li>
    <li class="left"><div class="message-text__wrap">Gracias!!</div></li>
    <li class="right"><div class="message-text__wrap">A ti guapa</div></li>
    <li class="left"><div class="message-text__wrap">Al final tampoco podré ir el sábado, sigo mala</div></li></ul>
   <div class="reply-box"><div id="box" class="ProseMirror" contenteditable="true"></div></div><button id="send">Enviar</button>${SEND}`
};

const STUB = () => {
  self.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => JSON.stringify({ tipo: 'Prueba', resumen: 'Simulada', respuestas: [1, 2, 3].map(i => ({ etiqueta: 'P' + i, texto: '¡Hola! Propuesta ' + i + '\n\nUn abrazo' })), datos: [{ campo: 'Disponibilidad', valor: 'Diciembre' }] }),
      destroy() {}
    })
  };
};

async function probar(conIA) {
  const ctx = await playwright.chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium', // «chromium» = modo sin ventana que admite extensiones
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`]
  });
  if (conIA) await ctx.addInitScript(`(${STUB})()`);
  for (const host of new Set(Object.keys(PAGES).map(u => new URL(u).origin))) await ctx.route(host + '/**', r => r.fulfill({ contentType: 'text/html', body: PAGES[r.request().url()] || PAGES[Object.keys(PAGES).find(u => u.startsWith(host))] }));
  const errores = [];
  for (const url of Object.keys(PAGES)) {
    const p = await ctx.newPage();
    p.on('pageerror', e => errores.push(url + ': ' + e.message));
    await p.goto(url);
    await p.waitForSelector('#agenda-respuestas-ia', { state: 'attached', timeout: 10000 });
    if (!(await p.isVisible('#agenda-respuestas-ia #p'))) { await p.waitForSelector('#agenda-respuestas-ia #fab', { state: 'visible' }); await p.click('#agenda-respuestas-ia #fab'); }
    const marco = p.frameLocator('#agenda-respuestas-ia #ia');
    await marco.locator('#txt').filter({ hasNotText: 'Comprobando' }).waitFor({ timeout: 10000 });
    const estado = await marco.locator('#txt').innerText();
    assert.ok(conIA ? /activa/.test(estado) : /no tiene|no cumple/.test(estado), url + ': estado IA = ' + estado);
    await p.click('#agenda-respuestas-ia #proponer');
    await p.waitForSelector('#agenda-respuestas-ia .sg', { timeout: 15000 });
    await p.waitForTimeout(1300); // las propuestas no deben borrarse solas
    assert.equal(await p.locator('#agenda-respuestas-ia .sg').count(), 3, url + ': tres propuestas');
    const res = await p.locator('#agenda-respuestas-ia #res').innerText();
    const propias = !conIA && url.endsWith('/conversations/2');
    assert.ok(conIA ? res.includes('IA de Chrome') : propias ? res.includes('Con vuestras frases') : /Respuestas tipo|Con vuestras frases/.test(res), url + ': origen de las propuestas');
    if (propias) {
      assert.ok(/Tranquila Marta, recupérate que lo primero es la salud/.test(res), 'reutiliza la respuesta real del equipo: ' + res);
      assert.ok(!/A ti guapa/.test(res), 'no repite lo último que ya se dijo');
      await p.click('#agenda-respuestas-ia #estilo #frasesDet summary');
      await p.fill('#agenda-respuestas-ia #fPegar', 'Documentos:\n\nHola {nombre}! Pásame foto del DNI por las dos caras cuando puedas porfa 🙏\n\n- Recibido!! Mil gracias, ya te tengo todo 😊');
      await p.click('#agenda-respuestas-ia #fImportar');
      await p.waitForTimeout(300);
      assert.ok(/Frases del equipo · \d+ guardadas/.test(await p.locator('#agenda-respuestas-ia #estilo').innerText()), 'muestra las frases guardadas');
    }
    const conv = await p.locator('#agenda-respuestas-ia #conv').innerText();
    assert.ok(!/no encuentro/i.test(conv), url + ': lee la conversación');
    if (!conIA && url.includes('chatwoot')) assert.ok(/Baja para un evento/.test(res), 'clasifica la baja y salta el aviso del sistema: ' + res);
    if (!conIA && url.includes('mail.google')) assert.ok(/Duda sobre documentos/.test(res), 'lee Gmail por data-message-id: ' + res);
    if (!conIA && url === 'https://web.whatsapp.com/') assert.ok(/Disponibilidad\s+Diciembre/.test(res), 'detecta disponibilidad: ' + res);
    if (!conIA && url.endsWith('/v3')) assert.ok(/Cambio de disponibilidad/.test(res) && /No disponible\s+sábado/.test(res), 'lee WhatsApp por posición: ' + res);
    if (!conIA && url.endsWith('/v2')) assert.ok(/Ciudad\s+Alcalá/.test(res) && /Vehículo/.test(res), 'lee WhatsApp por data-id: ' + res);
    await p.click('#agenda-respuestas-ia [data-usar="0"]');
    assert.ok((await p.locator('#box').innerText()).length > 10, url + ': deja el texto en el cuadro');
    assert.equal(await p.locator('.sent').count(), 0, url + ': no envía nada solo');
    await p.click('#box');
    await p.keyboard.press('Control+End');
    await p.keyboard.type('\nBesos, Évora');
    await p.click('#send');
    await p.waitForTimeout(1500);
    assert.equal(await p.locator('.sent').count(), 1);
    await p.fill('#agenda-respuestas-ia #nota', 'Prefiere que la llamen por la tarde');
    await p.click('#agenda-respuestas-ia #addNota');
    await p.waitForTimeout(300);
    assert.ok((await p.locator('#agenda-respuestas-ia #ficha').innerText()).includes('llamen por la tarde'), url + ': guarda nota en la ficha');
    if (process.env.SHOT) await p.screenshot({ path: `/tmp/ria-${conIA ? 'ia' : 'tipo'}-${new URL(url).hostname}.png` });
    console.log('OK', conIA ? 'IA de Chrome' : 'respuestas tipo', '·', new URL(url).hostname);
  }
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const est = await sw.evaluate(() => chrome.storage.local.get(['respuestasIA.estilo', 'respuestasIA.fichas', 'respuestasIA.frases']));
  const fr = est['respuestasIA.frases'] || {};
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
