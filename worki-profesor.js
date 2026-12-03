/* Workí, el profesor de Agenda Staff — pestaña propia en el panel lateral (botón W).
 * Lecciones paso a paso con réplicas de los botones, guía en pantalla, buscador
 * ("Pregúntale a Workí"), logros y diploma. Usa worki-core.js y worki-guia.js.
 */
(function () {
  'use strict';
  const W = window.Worki;
  const championshipEnabled = () => window.WorkiMonedas?.CHAMPIONSHIP_ENABLED === true;
  if (!W) return;

  const GREETINGS = [
    '¡Hola! Soy Workí, tu profe de Agenda Staff. Pulsa sobre mí y te sugiero algo que aprender.',
    '¿Qué aprendemos hoy? Elige una lección, pregúntame o pulsa sobre mí.'
  ];
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const $ = id => document.getElementById(id);

  let panel, avatar, bubble, views, backBtn, opener = null;
  let progress = null, current = null, step = 0, suggestion = null;

  function build() {
    panel = document.createElement('div');
    panel.className = 'wkp-panel';
    panel.id = 'workiPanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'wkpTitle');
    panel.innerHTML = `
      <header class="wkp-head">
        <button type="button" class="wkp-icon-btn" data-wkp="back" aria-label="Volver a las lecciones" hidden>←</button>
        <h3 id="wkpTitle"><span class="wkp-w" aria-hidden="true">W</span> Workí · Profesor</h3>
        <button type="button" class="wkp-trophy" data-wkp="badges" aria-label="Mis monedas W y logros" title="Mis monedas W y logros">
          <img src="worki-moneda.png" alt="" width="22" height="22"><span class="wkp-coin-count">0</span>
        </button>
        <button type="button" class="wkp-icon-btn" data-wkp="close" aria-label="Cerrar">&times;</button>
      </header>
      <div class="wkp-body">
        <section class="wkp-hero">
          <button type="button" class="wkp-avatar" data-wkp="avatar" aria-label="Pulsa a Workí para que te sugiera algo"></button>
          <div class="wkp-bubble" role="status" aria-live="polite"></div>
        </section>

        <section class="wkp-view" data-view="home">
          <form class="wkp-ask" role="search">
            <label for="wkpAsk" class="wkp-sr">Pregúntale a Workí</label>
            <input id="wkpAsk" type="search" autocomplete="off" placeholder="Oye, Workí: ¿cómo junto dos PDF?">
            <button type="submit" class="wkp-ask-btn" aria-label="Preguntar">→</button>
          </form>
          <p class="wkp-question-privacy">No incluyas DNI, nombres de trabajadores ni datos confidenciales. Las dudas sin respuesta pueden enviarse al equipo de tutoriales.</p>
          <div class="wkp-results" hidden></div>
          <button type="button" class="wkp-btn wkp-btn-sec wkp-full" data-wkp="questions" hidden>📋 Dudas pendientes</button>
          <div class="wkp-progress-home"></div>
          <ul class="wkp-lessons" role="list"></ul>
          <button type="button" class="wkp-btn wkp-btn-sec wkp-full wkp-to-top" data-wkp="top">↑ Volver arriba</button>
        </section>

        <section class="wkp-view" data-view="questions" hidden>
          <h4>Dudas pendientes</h4>
          <p class="wkp-question-privacy">Consultas recibidas para preparar nuevos tutoriales.</p>
          <label>Estado <select class="wkp-question-filter"><option value="all">Todos</option><option value="pendiente">Pendientes</option><option value="en_desarrollo">En desarrollo</option><option value="resuelta">Resueltas</option></select></label>
          <button type="button" class="wkp-btn wkp-btn-sec" data-wkp="refresh-questions">Actualizar</button>
          <div class="wkp-question-list" aria-live="polite"></div>
        </section>
        <section class="wkp-view" data-view="lesson" hidden>
          <div class="wkp-lesson-top">
            <span class="wkp-lesson-icon" aria-hidden="true"></span>
            <h4 class="wkp-lesson-title"></h4>
          </div>
          <div class="wkp-choose">
            <p class="wkp-choose-q">¿Cómo quieres aprenderlo?</p>
            <div class="wkp-parts"></div>
            <button type="button" class="wkp-mode wkp-mode-std" data-wkp="guide">
              <span class="wkp-mode-icon" aria-hidden="true">🧭</span>
              <span><strong>Enséñame en pantalla</strong><small>Workí te señala cada botón y avanza solo cuando lo haces.</small></span>
            </button>
            <button type="button" class="wkp-mode wkp-mode-std" data-wkp="written">
              <span class="wkp-mode-icon" aria-hidden="true">📖</span>
              <span><strong>Ver los pasos escritos</strong><small>Lee el paso a paso aquí, a tu ritmo.</small></span>
            </button>
            <div class="wkp-video-btns"></div>
            <button type="button" class="wkp-btn wkp-btn-sec wkp-full wkp-back-lessons" data-wkp="back">← Volver a las lecciones</button>
          </div>
          <div class="wkp-video" hidden></div>
          <div class="wkp-written" hidden>
          <div class="wkp-steps-meta"><span class="wkp-step-count"></span><div class="wkp-bar"><div class="wkp-bar-fill"></div></div></div>
          <ol class="wkp-steps"></ol>
          <div class="wkp-nav">
            <button type="button" class="wkp-btn wkp-btn-sec" data-wkp="prev">Anterior</button>
            <button type="button" class="wkp-btn wkp-btn-pri" data-wkp="next">Siguiente</button>
          </div>
          <button type="button" class="wkp-btn wkp-btn-action" data-wkp="action" hidden></button>
          <button type="button" class="wkp-switch" data-wkp="guide">🧭 Mejor enséñamelo en pantalla</button>
          <button type="button" class="wkp-btn wkp-btn-sec wkp-full wkp-back-lessons" data-wkp="back">← Volver a las lecciones</button>
          </div>
        </section>

        <section class="wkp-view" data-view="badges" hidden>
          <div class="wkp-tabs" role="tablist" aria-label="Estadísticas y logros">
            <button type="button" role="tab" class="wkp-tab" data-wkp="tab" data-tab="ranking" ${championshipEnabled() ? "" : "hidden style=\"display:none\""}>🥇 Campeonato</button>
            <button type="button" role="tab" class="wkp-tab" data-wkp="tab" data-tab="stats">📊 Mis números</button>
            <button type="button" role="tab" class="wkp-tab" data-wkp="tab" data-tab="logros">🎖️ Logros</button>
          </div>
          <div class="wkp-tabpanel" data-tab="ranking" role="tabpanel" hidden>
            <ol class="wkp-ranking"></ol>
            <p class="wkp-rank-note">Cada PDF bien generado con una plantilla = 1 moneda W (un documento colectivo rellenado = 1 moneda). Cada 50 monedas = 1 trofeo 🏆.</p>
          </div>
          <div class="wkp-tabpanel" data-tab="stats" role="tabpanel" hidden>
            <div class="wkp-stats"></div>
          </div>
          <div class="wkp-tabpanel" data-tab="logros" role="tabpanel" hidden>
            <ul class="wkp-badges" role="list"></ul>
            <div class="wkp-diploma-box"></div>
          </div>
        </section>
      </div>`;
    document.body.appendChild(panel);
    avatar = panel.querySelector('[data-wkp="avatar"]');
    bubble = panel.querySelector('.wkp-bubble');
    backBtn = panel.querySelector('[data-wkp="back"]');
    views = [...panel.querySelectorAll('.wkp-view')];

    panel.addEventListener('click', onClick);
    panel.querySelector('.wkp-ask').addEventListener('submit', event => { event.preventDefault(); ask(); });
    panel.querySelector('.wkp-question-filter').addEventListener('change', () => void renderQuestions());
    panel.querySelector('#wkpAsk').maxLength = 500;
    panel.querySelector('#wkpAsk').addEventListener('input', event => { if (!event.target.value.trim()) clearResults(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && panel && !panel.hidden) close(); });
  }

  /* ---------- Workí habla y se mueve ---------- */
  function say(html, pose, anim) {
    avatar.innerHTML = W.POSES[pose || 'explica']();
    bubble.innerHTML = html;
    bubble.classList.remove('wkp-pop'); void bubble.offsetWidth; bubble.classList.add('wkp-pop');
    animate(anim || 'wk-point');
  }
  function animate(cls) {
    avatar.classList.remove('wk-point', 'wk-dance', 'wkp-hop'); void avatar.offsetWidth; avatar.classList.add(cls);
  }
  const announce = unlocked => unlocked.length
    ? `<span class="wkp-unlock">${unlocked.map(a => `${a.icon} Nuevo logro: <strong>${W.escapeHtml(a.title)}</strong>`).join('<br>')}</span>` : '';

  /* Workí se levanta el birrete al saludar. */
  function tipHat() {
    avatar.classList.remove('wk-hat'); void avatar.offsetWidth; avatar.classList.add('wk-hat');
  }

  /* ---------- vistas ---------- */
  function showView(name) {
    views.forEach(v => { v.hidden = v.dataset.view !== name; });
    backBtn.hidden = name === 'home';
    panel.querySelector('.wkp-body').scrollTop = 0;
  }

  function renderHome() {
    current = null;
    showView('home');
    const done = progress.done;
    panel.querySelector('.wkp-lessons').innerHTML = W.LESSONS.map((l, i) => `
      ${l.group && l.group !== W.LESSONS[i - 1]?.group ? `<li class="wkp-group" role="presentation">${W.escapeHtml(l.group)}</li>` : ''}
      <li><button type="button" class="wkp-card${done.includes(l.id) ? ' is-done' : ''}" data-wkp="open" data-id="${l.id}">
        <span class="wkp-card-icon" aria-hidden="true">${l.icon}</span>
        <span class="wkp-card-text"><strong>${W.escapeHtml(l.title)}</strong><small>${W.escapeHtml(l.sub)}</small></span>
        <span class="wkp-card-state" aria-label="${done.includes(l.id) ? 'Completada' : 'Pendiente'}">${done.includes(l.id) ? '✓' : '›'}</span>
      </button></li>`).join('');
    const n = done.filter(id => W.lesson(id)).length;
    panel.querySelector('.wkp-progress-home').innerHTML = n
      ? `Has completado <strong>${n} de ${W.LESSONS.length}</strong> lecciones <span class="wkp-mini-bar"><span style="width:${(n / W.LESSONS.length) * 100}%"></span></span>`
      : 'Elige una lección';
  }

  function openLesson(id) {
    current = W.lesson(id);
    if (!current) return;
    step = 0;
    showView('lesson');
    panel.querySelector('.wkp-lesson-icon').textContent = current.icon;
    panel.querySelector('.wkp-lesson-title').textContent = current.title;
    say(W.rich(current.intro), 'explica', 'wkp-hop');
    panel.querySelector('.wkp-choose').hidden = false;
    panel.querySelector('.wkp-written').hidden = true;
    const parentLesson = current.parent ? W.lesson(current.parent) : null;
    panel.querySelectorAll('.wkp-back-lessons').forEach(b => { b.textContent = parentLesson ? `← Volver a ${parentLesson.title}` : '← Volver a las lecciones'; });
    // Lección con partes (Modificar PDFs): primero se elige qué hacer.
    const parts = (current.parts || []).map(id => W.lesson(id)).filter(Boolean);
    panel.querySelector('.wkp-choose-q').textContent = parts.length ? '¿Qué quieres hacer?' : '¿Cómo quieres aprenderlo?';
    panel.querySelectorAll('.wkp-mode-std').forEach(b => { b.hidden = !!parts.length; });
    panel.querySelector('.wkp-parts').innerHTML = parts.map(pt => `
      <button type="button" class="wkp-mode${progress.done.includes(pt.id) ? ' is-done' : ''}" data-wkp="open" data-id="${pt.id}">
        <span class="wkp-mode-icon" aria-hidden="true">${pt.icon}</span>
        <span class="wkp-mode-text"><strong>${W.escapeHtml(pt.title)}</strong><small>${W.escapeHtml(pt.sub)}</small></span>
        <span class="wkp-card-state" aria-label="${progress.done.includes(pt.id) ? 'Completada' : 'Pendiente'}">${progress.done.includes(pt.id) ? '✓' : '›'}</span>
      </button>`).join('');
    const player = panel.querySelector('.wkp-video');
    player.hidden = true; player.innerHTML = '';
    const vids = current.videos;
    panel.querySelector('.wkp-video-btns').innerHTML = vids === undefined ? '' : vids.length
      ? vids.map((v, i) => `<button type="button" class="wkp-mode wkp-mode-video" data-wkp="video" data-index="${i}">
          <span class="wkp-mode-icon" aria-hidden="true">${v.kind === 'doc' ? '📄' : '🎬'}</span>
          <span class="wkp-mode-text"><strong>${v.kind === 'doc' ? `Ver: ${W.escapeHtml(v.label)}` : `Ver el vídeo${v.label ? `: ${W.escapeHtml(v.label)}` : ''}`}</strong><small>${v.kind === 'doc' ? 'Resumen de un vistazo (se abre en Google Drive).' : 'Mira cómo se hace de principio a fin (se abre en Google Drive).'}</small></span></button>`).join('')
      : `<button type="button" class="wkp-mode wkp-mode-video is-soon" disabled>
          <span class="wkp-mode-icon" aria-hidden="true">🎬</span>
          <span><strong>Ver el vídeo</strong><small>Próximamente: el vídeo de esta lección estará disponible muy pronto.</small></span></button>`;
    panel.querySelector('.wkp-choose .wkp-mode:not([hidden])')?.focus();
  }

  /* Vídeo: un enlace se abre en otra pestaña; un archivo de la extensión se ve aquí mismo. */
  function playVideo(i) {
    const video = current?.videos?.[i];
    const src = video?.src;
    if (!src) return;
    if (/^https:\/\//i.test(src)) {
      try { chrome.tabs.create({ url: src }); } catch (e) { window.open(src, '_blank', 'noopener'); }
      say(W.rich(`Te he abierto ${video.kind === 'doc' ? 'el documento' : 'el vídeo'} en otra pestaña (entra con tu cuenta de Workout). Después, prueba **Enséñame en pantalla** para practicarlo.`), 'explica', 'wk-point');
      return;
    }
    if (!/^[\w\-\/]+\.(mp4|webm)$/i.test(src)) return;
    const player = panel.querySelector('.wkp-video');
    player.innerHTML = `<video controls autoplay playsinline preload="metadata" src="${W.escapeHtml(src)}" aria-label="Vídeo: ${W.escapeHtml(current.title)}${video.label ? ` (${W.escapeHtml(video.label)})` : ''}"></video>
      <button type="button" class="wkp-switch" data-wkp="guide">🧭 Ahora practícalo en pantalla</button>`;
    player.hidden = false;
    player.querySelector('video').scrollIntoView({ block: 'nearest' });
    say(W.rich('¡Palomitas listas! 🍿 Cuando termines, practícalo en pantalla.'), 'feliz', 'wkp-hop');
  }

  function showWritten() {
    panel.querySelector('.wkp-video').hidden = true;
    panel.querySelector('.wkp-video').innerHTML = '';
    panel.querySelector('.wkp-choose').hidden = true;
    panel.querySelector('.wkp-written').hidden = false;
    step = 0;
    renderStep();
    panel.querySelector('[data-wkp="next"]').focus();
  }

  function renderStep() {
    const total = current.steps.length;
    const last = step === total - 1;
    panel.querySelector('.wkp-step-count').textContent = `Paso ${step + 1} de ${total}`;
    panel.querySelector('.wkp-bar-fill').style.width = `${((step + 1) / total) * 100}%`;
    panel.querySelector('.wkp-steps').innerHTML = current.steps.map((s, i) =>
      `<li class="${i < step ? 'is-past' : i === step ? 'is-now' : 'is-next'}"${i === step ? ' aria-current="step"' : ''}>
        <span>${W.rich(s.t)}</span>${i === step && s.ui?.length ? `<span class="wkp-ui">${W.chips(s.ui)}</span>` : ''}</li>`).join('');
    panel.querySelector('[data-wkp="prev"]').disabled = step === 0;
    panel.querySelector('[data-wkp="next"]').textContent = last ? '¡Terminado!' : 'Siguiente';
    const action = panel.querySelector('[data-wkp="action"]');
    action.hidden = true;
    if (current.action) action.textContent = current.action.label;
    animate('wk-point');
    panel.querySelector('.wkp-steps .is-now')?.scrollIntoView({ block: 'nearest' });
  }

  async function finishLesson() {
    const l = current;
    const { progress: p, unlocked } = await W.store.update(pr => W.markDone(pr, l.id));
    progress = p;
    say(W.rich(`¡Lección aprendida! Truco del profe: ${l.tip}`) + announce(unlocked), 'feliz', 'wk-dance');
    const action = panel.querySelector('[data-wkp="action"]');
    action.hidden = !l.action;
    action.focus();
    if (unlocked.some(a => a.id === 'graduacion')) setTimeout(() => renderBadges('logros'), 1800);
  }

  /* ---------- sugerencias y buscador ---------- */
  function suggest() {
    if (current) { say(W.rich(`Truco del profe: ${current.tip}`), 'explica', 'wkp-hop'); return; }
    const pending = W.LESSONS.filter(l => !progress.done.includes(l.id));
    if (!pending.length) {
      const l = pick(W.LESSONS);
      say(W.rich(`¡Ya lo dominas todo! Un truco de "${l.title}": ${l.tip}`), 'feliz', 'wk-dance');
      return;
    }
    const pool = pending.filter(x => x.id !== suggestion);
    const l = pick(pool.length ? pool : pending);
    suggestion = l.id;
    say(W.rich(`Te sugiero aprender: **${l.title}**. ${l.sub}.`) + ' <button type="button" class="wkp-link" data-wkp="start-suggested">Empezar</button>', 'explica', 'wkp-hop');
  }

  function clearResults() {
    const box = panel.querySelector('.wkp-results');
    box.hidden = true; box.innerHTML = '';
  }

  let lastQuestion = '';
  let sendingQuestion = false;
  let questionRequestId = null;
  let questionsRevision = 0;
  async function refreshQuestionsAccess() {
    const button = panel?.querySelector('[data-wkp="questions"]');
    if (!button) return;
    button.hidden = true;
    try { button.hidden = !(await window.WorkiDudas.isAdmin()); } catch {}
  }
  async function sendQuestion() {
    if (sendingQuestion || !lastQuestion) return;
    const question = lastQuestion;
    sendingQuestion = true;
    const button = panel.querySelector('[data-wkp="send-question"]');
    if (button) button.disabled = true;
    try {
      await window.WorkiDudas.submit(question, questionRequestId);
      lastQuestion = '';
      if(typeof loadEvents==='function')void loadEvents();
      say('Tu duda se ha enviado al equipo de tutoriales. ¡Gracias por ayudarnos a mejorar!', 'feliz', 'wkp-hop');
      clearResults();
    } catch (e) {
      say(W.escapeHtml(e.message || 'No se pudo enviar la duda. Puedes volver a intentarlo.'), 'piensa', 'wkp-hop');
      if (button) button.disabled = false;
    } finally { sendingQuestion = false; }
  }
  async function renderQuestions() {
    const seq = ++questionsRevision;
    const list = panel.querySelector('.wkp-question-list');
    const filter = panel.querySelector('.wkp-question-filter').value;
    list.textContent = 'Cargando dudas…';
    try {
      if (!(await window.WorkiDudas.isAdmin())) throw new Error('No tienes permiso para consultar las dudas.');
      const rows = await window.WorkiDudas.list();
      if (seq !== questionsRevision) return;
      const grouped = new Map();
      for (const row of rows) {
        const key = W.norm(row.question).trim().replace(/\s+/g,' ');
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(row);
      }
      const groups = [...grouped.values()].sort((a,b) => b.length-a.length);
      list.replaceChildren();
      for (const group of groups) {
        const visible = group.filter(r => filter === 'all' || r.status === filter);
        if (!visible.length) continue;
        const card = document.createElement('article');
        card.className = 'wkp-question-card';
        const title = document.createElement('strong'); title.textContent = group[0].question;
        const meta = document.createElement('small'); meta.textContent = group.length + ' consulta(s) · ' + new Date(group[0].created_at).toLocaleDateString('es-ES');
        const status = document.createElement('select'); status.setAttribute('aria-label','Estado de la duda');
        const allSame = group.every(r => r.status === group[0].status);
        if (!allSame) { const opt = new Option('Estados distintos',''); opt.disabled=true; status.add(opt); }
        for (const [v,l] of [['pendiente','Pendiente'],['en_desarrollo','En desarrollo'],['resuelta','Resuelta']]) status.add(new Option(l,v));
        status.value=allSame?group[0].status:'';
        status.addEventListener('change',async()=>{
          status.disabled=true;
          try { await window.WorkiDudas.setStatus(group.map(r=>r.id),status.value); if(typeof loadEvents==='function')void loadEvents(); await renderQuestions(); }
          catch(e){ status.disabled=false; status.value=allSame?group[0].status:''; say(W.escapeHtml(e.message||'No se pudo actualizar.'),'piensa','wk-point'); }
        });
        card.append(title,meta,status); list.append(card);
      }
      if (!list.children.length) list.textContent='No hay dudas en este estado.';
    } catch(e) { if(seq===questionsRevision) list.textContent=e.message||'No se pudieron cargar las dudas.'; }
  }
  async function openQuestions() {
    if (!(await window.WorkiDudas.isAdmin().catch(()=>false))) return;
    current=null; showView('questions'); say('Aquí podéis revisar las preguntas que aún no tienen tutorial.','explica','wk-point'); await renderQuestions();
  }
  async function ask() {
    const q = panel.querySelector('#wkpAsk').value.trim();
    if (!q) return;
    const found = W.search(q);
    const { progress: p, unlocked } = await W.store.update(pr => { pr.asked += 1; });
    progress = p;
    const box = panel.querySelector('.wkp-results');
    if (!found.length) {
      lastQuestion=q.slice(0,500); questionRequestId=crypto.randomUUID();
      box.hidden=false;
      box.innerHTML='<button type="button" class="wkp-btn wkp-btn-sec wkp-full" data-wkp="send-question">Enviar duda al equipo de tutoriales</button>';
      say('Hmm… todavía no tengo una lección sobre eso. Si quieres, envía tu duda al equipo de tutoriales. No incluyas datos personales ni confidenciales.' + announce(unlocked), 'piensa', 'wkp-hop');
      return;
    }
    box.hidden = false;
    box.innerHTML = found.map(l => `<button type="button" class="wkp-result" data-wkp="open" data-id="${l.id}"><span aria-hidden="true">${l.icon}</span> ${W.escapeHtml(l.title)} <span aria-hidden="true">›</span></button>`).join('');
    say(W.rich(found.length === 1 ? `¡Eso lo sé! Mira la lección **${found[0].title}**.` : `Creo que buscas **${found[0].title}**. También te puede servir lo de abajo.`) + announce(unlocked), 'explica', 'wk-point');
  }

  /* ---------- logros y diploma ---------- */
  /* ---------- campeonato, estadísticas y logros ---------- */
  const M = () => window.WorkiMonedas;
  const TROPHY_EVERY = window.WorkiMonedas?.TROPHY_EVERY || 50;
  let champ = { tab: championshipEnabled() ? 'ranking' : 'stats', data: null, error: null, local: null };
  const trophies = n => Math.floor((Number(n) || 0) / TROPHY_EVERY);
  const fmt = n => Number(n || 0).toLocaleString('es-ES');
  const coinImg = size => `<img src="worki-moneda.png" alt="" width="${size}" height="${size}">`;

  async function loadChampionship() {
    champ.error = null; champ.data = null;
    try { champ.local = await M()?.localStats(); } catch (e) { champ.local = null; }
    if (championshipEnabled()) {
      try { await M()?.flush(); champ.data = await M()?.ranking(); } catch (e) { champ.error = e?.reason || 'offline'; }
    }
    updateCoinBadge();
  }

  function myRow() {
    if (!champ.data) return null;
    return champ.data.rows.find(r => r.user_id === champ.data.me) || null;
  }

  function updateCoinBadge() {
    const el = panel?.querySelector('.wkp-coin-count');
    if (!el) return;
    const mine = myRow();
    el.textContent = fmt(mine ? mine.total : champ.local?.total || 0);
  }

  async function renderBadges(tab) {
    current = null;
    showView('badges');
    champ.tab = tab || champ.tab || 'stats';
    if (!championshipEnabled() && champ.tab === 'ranking') champ.tab = 'stats';
    renderTabs();
    panel.querySelector('.wkp-ranking').innerHTML = '<li class="wkp-rank-empty">Cargando el campeonato…</li>';
    say(W.rich(championshipEnabled() ? '¡Te doy la bienvenida al campeonato! Cada PDF bien generado te da una **moneda W** y cada 50, un **trofeo** 🏆.' : 'Aquí tienes tus **monedas W**, estadísticas personales y logros.'), 'feliz', 'wkp-hop');
    await loadChampionship();
    renderTabs();
  }

  function renderTabs() {
    if (!championshipEnabled() && champ.tab === 'ranking') champ.tab = 'stats';
    panel.querySelectorAll('.wkp-tab').forEach(b => {
      const on = b.dataset.tab === champ.tab;
      b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on));
    });
    panel.querySelectorAll('.wkp-tabpanel').forEach(p => { p.hidden = p.dataset.tab !== champ.tab; });
    if (champ.tab === 'ranking') renderRanking();
    if (champ.tab === 'stats') renderStats();
    if (champ.tab === 'logros') renderLogros();
  }

  function renderRanking() {
    if (!championshipEnabled()) return;
    const list = panel.querySelector('.wkp-ranking');
    if (champ.error) {
      const msg = {
        login: 'Inicia sesión en Agenda Staff para ver el campeonato del equipo.',
        setup: 'El campeonato del equipo aún no está activado: falta crear la tabla de monedas en la base de datos. Tus monedas se van guardando y aparecerán en cuanto se active.',
        offline: 'No he podido cargar el campeonato ahora mismo. Tus monedas están a salvo; vuelve a intentarlo en un rato.'
      }[champ.error] || '';
      list.innerHTML = `<li class="wkp-rank-empty">${W.escapeHtml(msg)}<br><strong>Tus monedas: ${coinImg(16)} ${fmt(champ.local?.total)}</strong></li>`;
      return;
    }
    if (!champ.data) return;
    const key = 'total';
    const rows = champ.data.rows.filter(r => Number(r[key]) > 0).sort((a, b) => b[key] - a[key]);
    if (!rows.length) { list.innerHTML = '<li class="wkp-rank-empty">Todavía nadie tiene monedas. ¡La primera puede ser tuya!</li>'; return; }
    const medal = i => ['🥇', '🥈', '🥉'][i] || `${i + 1}`;
    list.innerHTML = rows.map((r, i) => {
      const me = r.user_id === champ.data.me;
      const name = String(r.user_name || 'Usuario');
      return `<li class="wkp-rank${me ? ' is-me' : ''}${i < 3 ? ' is-top' : ''}">
        <span class="wkp-rank-pos" aria-label="Puesto ${i + 1}">${medal(i)}</span>
        <span class="wkp-rank-avatar" aria-hidden="true">${W.escapeHtml(name.charAt(0).toUpperCase())}</span>
        <span class="wkp-rank-name">${W.escapeHtml(name)}${me ? ' <em>(tú)</em>' : ''}${trophies(r[key]) ? `<span class="wkp-rank-trophies" title="${trophies(r[key])} ${trophies(r[key]) === 1 ? 'trofeo' : 'trofeos'}">🏆 ${trophies(r[key])}</span>` : ''}</span>
        <span class="wkp-rank-coins">${coinImg(18)} ${fmt(r[key])}</span>
      </li>`;
    }).join('');
    const pos = rows.findIndex(r => r.user_id === champ.data.me);
    if (pos === 0) say(W.rich('¡Vas en **primer puesto** del campeonato! 🥇'), 'feliz', 'wk-dance');
    else if (pos > 0) say(W.rich(`Vas en el puesto **${pos + 1}**. Te faltan **${fmt(rows[pos - 1][key] - rows[pos][key] + 1)} monedas** para adelantar a ${rows[pos - 1].user_name || 'la persona de delante'}.`), 'explica', 'wk-point');
  }

  function trophyCard(total) {
    const got = trophies(total);
    const into = total % TROPHY_EVERY;
    const left = TROPHY_EVERY - into;
    return `<div class="wkp-stat wkp-stat-trophy">
      <div class="wkp-trophy-row"><span class="wkp-trophy-icons" aria-hidden="true">${got ? '🏆'.repeat(Math.min(got, 5)) + (got > 5 ? ` ×${got}` : '') : '🏆'}</span>
        <span><strong>${fmt(got)}</strong> <small>${got === 1 ? 'trofeo' : 'trofeos'}</small></span></div>
      <div class="wkp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${TROPHY_EVERY}" aria-valuenow="${into}" aria-label="Progreso hacia el siguiente trofeo"><div class="wkp-bar-fill wkp-bar-gold" style="width:${(into / TROPHY_EVERY) * 100}%"></div></div>
      <small>${left === 1 ? 'Te falta 1 PDF' : `Te faltan ${left} PDF`} para el siguiente trofeo</small>
    </div>`;
  }

  function renderStats() {
    const mine = myRow();
    const s = mine || champ.local || {};
    const total = Number(s.total) || 0;
    const issues = (Number(s.sin_firma) || 0) + (Number(s.errores) || 0);
    const rate = total + issues ? Math.round((total / (total + issues)) * 100) : null;
    const card = (icon, value, label) => `<div class="wkp-stat"><span class="wkp-stat-icon" aria-hidden="true">${icon}</span><strong>${value}</strong><small>${label}</small></div>`;
    panel.querySelector('.wkp-stats').innerHTML =
      `<div class="wkp-stat wkp-stat-hero">${coinImg(54)}<div class="wkp-hero-count"><strong>${fmt(total)}</strong><small>${total === 1 ? 'moneda W' : 'monedas W'}</small></div></div>` +
      trophyCard(total) +
      card('📄', fmt(total), 'PDF bien generados') +
      card('⚙️', fmt(s.generaciones), 'veces generando') +
      card('👥', fmt(s.personas), 'personas procesadas') +
      card('✅', rate === null ? '—' : `${rate} %`, 'sin incidencias') +
      card('✍️', fmt(s.sin_firma), 'sin firma guardada') +
      card('⚠️', fmt(s.errores), 'con error') +
      `<p class="wkp-rank-note">${mine ? 'Datos del campeonato del equipo.' : 'Estadísticas personales de este navegador.'}</p>`;
  }

  function renderLogros() {
    const got = progress.badges;
    panel.querySelector('.wkp-badges').innerHTML = W.ACHIEVEMENTS.map(a => `
      <li class="wkp-badge${got.includes(a.id) ? ' is-on' : ''}">
        <span class="wkp-badge-icon" aria-hidden="true">${got.includes(a.id) ? a.icon : '🔒'}</span>
        <span><strong>${W.escapeHtml(a.title)}</strong><small>${W.escapeHtml(a.desc)}</small></span>
        <span class="wkp-sr">${got.includes(a.id) ? 'Conseguido' : 'Bloqueado'}</span>
      </li>`).join('');
    const box = panel.querySelector('.wkp-diploma-box');
    if (got.includes('graduacion')) {
      box.innerHTML = `<div class="wkp-diploma">${diplomaSvg()}</div>
        <button type="button" class="wkp-btn wkp-btn-pri wkp-full" data-wkp="download-diploma">⬇ Descargar diploma</button>`;
      say(W.rich('¡Enhorabuena! Te has graduado en Agenda Staff. ¡Aquí tienes tu diploma!'), 'feliz', 'wk-dance');
    } else {
      const left = W.LESSONS.length - progress.done.filter(id => W.lesson(id)).length;
      box.innerHTML = `<p class="wkp-diploma-hint">🎓 Te ${left === 1 ? 'falta 1 lección' : `faltan ${left} lecciones`} para conseguir el diploma de Workí.</p>`;
      say(W.rich(`Llevas **${got.length} de ${W.ACHIEVEMENTS.length}** logros. ¡Sigue así!`), 'explica', 'wkp-hop');
    }
  }

  function personName() {
    const n = ($('userName')?.textContent || '').trim();
    return n && n !== 'Usuario' ? n : '';
  }

  /* Sello dorado con cintas, texto circular y la W en el centro. */
  function sealSvg(cx, cy, scale = 1, opacity = 1) {
    const pts = [];
    for (let i = 0; i < 48; i++) {
      const r = i % 2 ? 50 : 56, a = (Math.PI * 2 * i) / 48;
      pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
    }
    return `<g opacity="${opacity}" transform="translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})">
      <path d="M${cx - 30},${cy + 30} L${cx - 40},${cy + 68} L${cx - 28},${cy + 62} L${cx - 18},${cy + 74} L${cx - 8},${cy + 40} Z" fill="#B0141A"/>
      <path d="M${cx + 30},${cy + 30} L${cx + 40},${cy + 68} L${cx + 28},${cy + 62} L${cx + 18},${cy + 74} L${cx + 8},${cy + 40} Z" fill="#E42320"/>
      <polygon points="${pts.join(' ')}" fill="#C9961A"/>
      <circle cx="${cx}" cy="${cy}" r="46" fill="#F2C744" stroke="#9C7412" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="30" fill="none" stroke="#9C7412" stroke-width="1.2"/>
      <defs><path id="wkSealArc" d="M${cx - 38},${cy} a38,38 0 1,1 76,0 a38,38 0 1,1 -76,0"/></defs>
      <text font-family="Arial, sans-serif" font-size="8.6" font-weight="700" letter-spacing="1.6" fill="#6B4E0C"><textPath href="#wkSealArc" startOffset="0" textLength="232" lengthAdjust="spacing">ACADEMIA WORKÍ ★ AGENDA STAFF ★</textPath></text>
      <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="34" fill="#B0141A">W</text>
    </g>`;
  }

  function diplomaSvg() {
    const name = W.escapeHtml(personName() || 'Equipo Workout');
    const date = new Date(progress.graduatedAt || Date.now()).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
    const worki = W.POSES.feliz().replace('<svg class="wk-svg" viewBox="-12 -6 362 284"', '<svg x="622" y="398" width="128" height="101" viewBox="-12 -6 362 284"');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 560" role="img" aria-label="Diploma de Agenda Staff para ${name}">
      <rect width="800" height="560" fill="#FFFDF8"/>
      <rect x="18" y="18" width="764" height="524" fill="none" stroke="#E42320" stroke-width="6"/>
      <rect x="32" y="32" width="736" height="496" fill="none" stroke="#1B1F3B" stroke-width="1.5"/>
      <rect x="60" y="62" width="44" height="44" fill="#E42320"/><text x="82" y="96" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="34" fill="#fff">W</text>
      <text x="400" y="128" text-anchor="middle" font-family="Georgia, serif" font-size="44" fill="#1B1F3B">Diploma</text>
      <text x="400" y="164" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" letter-spacing="4" fill="#B0141A">AGENDA STAFF · ACADEMIA WORKÍ</text>
      <text x="400" y="222" text-anchor="middle" font-family="Arial, sans-serif" font-size="15" fill="#64748B">Se otorga, el día ${W.escapeHtml(date)}, a</text>
      <text x="400" y="272" text-anchor="middle" font-family="Georgia, serif" font-size="38" font-style="italic" fill="#1B1F3B">${name}</text>
      <line x1="200" y1="292" x2="600" y2="292" stroke="#CBD5E1" stroke-width="1.5"/>
      <text x="400" y="330" text-anchor="middle" font-family="Arial, sans-serif" font-size="17" fill="#334155">por completar las ${W.LESSONS.length} lecciones de Agenda Staff</text>
      <text x="400" y="356" text-anchor="middle" font-family="Arial, sans-serif" font-size="17" fill="#334155">con el profesor Workí.</text>
      <text x="400" y="442" text-anchor="middle" font-family="'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', 'Apple Chancery', cursive" font-style="italic" font-size="34" fill="#1B1F3B">Workí</text>
      <line x1="300" y1="452" x2="500" y2="452" stroke="#1B1F3B" stroke-width="1.2"/>
      <text x="400" y="474" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#64748B">Profesor de Agenda Staff</text>
      ${sealSvg(690, 100, 0.62, 0.5)}
      <g aria-hidden="true">
        <circle cx="612" cy="404" r="3.5" fill="#FF6B00"/><rect x="748" y="396" width="6" height="6" fill="#2E6BFF" transform="rotate(25 751 399)"/>
        <circle cx="604" cy="452" r="3" fill="#22A06B"/><rect x="640" y="384" width="6" height="6" fill="#F5B700" transform="rotate(-20 643 387)"/>
        <circle cx="742" cy="380" r="3" fill="#E42320"/><rect x="606" y="482" width="5" height="5" fill="#FF8A80" transform="rotate(15 608 484)"/>
      </g>
      ${worki}
    </svg>`;
  }

  function downloadDiploma() {
    const svg = diplomaSvg();
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600; canvas.height = 1120;
      canvas.getContext('2d').drawImage(img, 0, 0, 1600, 1120);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'Diploma_Agenda_Staff_Worki.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }, 'image/png');
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  /* ---------- acciones ---------- */
  function guide() {
    const l = current;
    if (!l) return;
    if (l.where === 'editor') { W.openEditor(l, true); say(W.rich('¡Te espero en el editor! Allí te iré señalando cada botón y avanzaremos según lo vayas haciendo.'), 'explica', 'wk-point'); return; }
    close();
    window.WorkiGuia?.start(l, {
      onEnd: () => W.store.load().then(p => { progress = p; })
    });
  }

  function runAction(a) {
    if (!a) return;
    if (a.type === 'editor') { W.openEditor(current); return; }
    close();
    const el = a.target ? $(a.target) : a.selector ? document.querySelector(a.selector) : null;
    el?.click();
  }

  function onClick(event) {
    const el = event.target.closest('[data-wkp]');
    if (!el) return;
    const what = el.dataset.wkp;
    if (what === 'close') close();
    else if (what === 'back') {
      if (current?.parent && el.closest('.wkp-view[data-view="lesson"]')) openLesson(current.parent);
      else { renderHome(); say(pick(GREETINGS), 'explica', 'wkp-hop'); }
    }
    else if (what === 'questions') void openQuestions();
    else if (what === 'refresh-questions') void renderQuestions();
    else if (what === 'send-question') void sendQuestion();
    else if (what === 'badges') renderBadges(championshipEnabled() ? 'ranking' : 'stats');
    else if (what === 'tab') { champ.tab = el.dataset.tab; renderTabs(); }
    else if (what === 'avatar') { suggest(); tipHat(); }
    else if (what === 'open') openLesson(el.dataset.id);
    else if (what === 'start-suggested' && suggestion) openLesson(suggestion);
    else if (what === 'guide') guide();
    else if (what === 'written') showWritten();
    else if (what === 'top') {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      panel.querySelector('.wkp-body').scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      panel.querySelector('#wkpAsk').focus({ preventScroll: true });
    }
    else if (what === 'video') playVideo(Number(el.dataset.index) || 0);
    else if (what === 'prev' && step > 0) { step--; renderStep(); }
    else if (what === 'next') { if (step < current.steps.length - 1) { step++; renderStep(); } else finishLesson(); }
    else if (what === 'action') runAction(current?.action);
    else if (what === 'download-diploma') downloadDiploma();
  }

  async function open() {
    if (!panel) build();
    window.WorkiGuia?.stop();
    opener = document.activeElement;
    progress = await W.store.load();
    panel.querySelector('#wkpAsk').value = '';
    clearResults();
    renderHome();
    say(pick(GREETINGS), 'explica', 'wkp-hop');
    panel.hidden = false;
    $('btnWorki')?.setAttribute('aria-expanded', 'true');
    void loadChampionship();
    void refreshQuestionsAccess();
    panel.querySelector('#wkpAsk').focus();
  }

  function close() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    $('btnWorki')?.setAttribute('aria-expanded', 'false');
    if (opener && typeof opener.focus === 'function') opener.focus();
  }

  function init() {
    const button = $('btnWorki');
    if (!button) return;
    button.setAttribute('aria-expanded', 'false');
    const icon = button.querySelector('.btn-worki-w');
    if (icon) { icon.outerHTML = `<span class="btn-worki-icon" aria-hidden="true">${W.POSES.mini()}</span>`; }
    button.addEventListener('click', () => (panel && !panel.hidden ? close() : open()));
  }

  window.WorkiProfesor = { open, close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
