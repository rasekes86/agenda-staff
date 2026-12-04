// Agenda Staff · IA gratuita de Chrome (Gemini Nano, API Prompt)
// Esta página va en un marco pequeño dentro del panel de respuestas. Funciona dentro del ordenador:
// las conversaciones no salen del navegador y no hay coste. Si el ordenador no la admite, el panel
// usa las respuestas tipo sin IA.
(() => {
  const PERMITIDOS = ['https://web.whatsapp.com', 'https://mail.google.com', 'https://chatwoot.workout-events.net'];
  const IDIOMA = { expectedInputs: [{ type: 'text', languages: ['es'] }], expectedOutputs: [{ type: 'text', languages: ['es'] }] };
  const $ = id => document.getElementById(id);
  let estado = 'comprobando';
  let origen = null;

  const TEXTOS = {
    no: 'Este ordenador no tiene la IA de Chrome. Se usan respuestas tipo.',
    unavailable: 'Este ordenador no cumple los requisitos de la IA de Chrome. Se usan respuestas tipo.',
    downloadable: 'IA gratuita de Chrome disponible: se descarga una vez (unos 2 GB).',
    downloading: 'Descargando la IA de Chrome…',
    available: 'IA de Chrome activa (gratuita, sin salir del ordenador).'
  };

  function pintar(e, extra) {
    estado = e;
    $('txt').textContent = extra || TEXTOS[e] || e;
    $('activar').hidden = e !== 'downloadable';
    $('fila').classList.toggle('on', e === 'available');
    if (origen) parent.postMessage({ agendaIA: 'estado', estado: e }, origen);
  }

  async function comprobar() {
    if (!('LanguageModel' in self)) return pintar('no');
    try { pintar(await LanguageModel.availability(IDIOMA)); } catch (_) { pintar('no'); }
  }

  function crear(opciones = {}) {
    return LanguageModel.create({
      ...IDIOMA,
      ...opciones,
      monitor(m) { m.addEventListener('downloadprogress', e => pintar('downloading', `Descargando la IA de Chrome… ${Math.round(e.loaded * 100)}%`)); }
    });
  }

  // La descarga necesita un clic de la persona dentro de este marco.
  $('activar').addEventListener('click', async () => {
    try { pintar('downloading'); const s = await crear(); s.destroy(); pintar('available'); }
    catch (_) { await comprobar(); }
  });

  window.addEventListener('message', async ev => {
    if (ev.source !== parent || !PERMITIDOS.includes(ev.origin)) return;
    const m = ev.data || {};
    origen = ev.origin;
    if (m.agendaIA === 'estado') return parent.postMessage({ agendaIA: 'estado', estado }, origen);
    if (m.agendaIA !== 'proponer') return;
    const responder = datos => parent.postMessage({ agendaIA: 'respuesta', id: m.id, ...datos }, origen);
    if (estado !== 'available') return responder({ ok: false, error: estado });
    let sesion;
    try {
      sesion = await crear({ initialPrompts: [{ role: 'system', content: String(m.sistema || '') }] });
      const texto = await sesion.prompt(String(m.peticion || ''), { responseConstraint: m.esquema });
      responder({ ok: true, resultado: JSON.parse(texto) });
    } catch (e) {
      responder({ ok: false, error: e?.name === 'QuotaExceededError' ? 'conversación demasiado larga' : (e?.message || 'error') });
    } finally {
      sesion?.destroy?.();
    }
  });

  comprobar();
})();
