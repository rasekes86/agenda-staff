/* Workí — guía en pantalla interactiva.
 * Resalta lo que hay que hacer en cada paso y avanza sola cuando lo haces:
 * pulsar el botón resaltado, escribir en el campo o elegir una opción.
 * Los pasos que solo informan avanzan con "Siguiente".
 * Funciona en el panel lateral y en el editor de PDF (allí arranca con ?tour=<id>).
 */
(function () {
  'use strict';
  const W = window.Worki;
  if (!W || window.WorkiGuia) return;

  const HINTS = {
    click: '👆 Pulsa lo que está resaltado en rojo',
    dblclick: '👆 Haz doble clic en la zona resaltada',
    input: '⌨️ Escribe en el campo resaltado',
    change: '☑️ Elige una opción en lo resaltado',
    none: 'Cuando lo tengas, pulsa Siguiente'
  };
  const PRAISE = ['¡Bien hecho!', '¡Perfecto!', '¡Eso es!', '¡Genial!', '¡Muy bien!'];

  let root, spot, card, nextBtn, prevBtn, lesson, index = 0, target = null, timer = 0, typingTimer = 0;
  let onEnd = null, finished = false, advancing = false;

  function build() {
    root = document.createElement('div');
    root.className = 'wkg-root';
    root.hidden = true;
    root.innerHTML = `
      <div class="wkg-spot" hidden></div>
      <section class="wkg-card" role="dialog" aria-modal="false" aria-labelledby="wkgTitle">
        <div class="wkg-top">
          <div class="wkg-avatar"></div>
          <div class="wkg-text">
            <div class="wkg-meta"><span id="wkgTitle"></span><span class="wkg-count"></span></div>
            <p class="wkg-say" role="status" aria-live="polite"></p>
            <div class="wkg-chips"></div>
            <p class="wkg-hint"></p>
            <p class="wkg-missing" hidden>Todavía no veo dónde es. Puede que se abra al terminar el paso anterior.</p>
          </div>
        </div>
        <div class="wkg-dots" aria-hidden="true"></div>
        <div class="wkg-nav">
          <button type="button" class="wkg-btn wkg-ghost" data-wkg="exit">Salir</button>
          <button type="button" class="wkg-btn wkg-sec" data-wkg="prev">Anterior</button>
          <button type="button" class="wkg-btn wkg-pri" data-wkg="next">Siguiente</button>
        </div>
      </section>`;
    document.body.appendChild(root);
    spot = root.querySelector('.wkg-spot');
    card = root.querySelector('.wkg-card');
    nextBtn = root.querySelector('[data-wkg="next"]');
    prevBtn = root.querySelector('[data-wkg="prev"]');
    root.addEventListener('click', event => {
      const b = event.target.closest('[data-wkg]');
      if (!b) return;
      if (b.dataset.wkg === 'exit') stop();
      if (b.dataset.wkg === 'prev' && index > 0) show(index - 1);
      if (b.dataset.wkg === 'next') index < lesson.steps.length - 1 ? show(index + 1) : finish();
    });
    document.addEventListener('keydown', event => { if (!root.hidden && event.key === 'Escape') stop(); });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    // Escucha lo que hace la persona para avanzar sola.
    ['click', 'dblclick', 'input', 'change'].forEach(type => document.addEventListener(type, onUserAction, true));
  }

  /* ---------- buscar y colocar ---------- */
  const visible = el => {
    if (!el || root.contains(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  function findTarget(sel) {
    if (!sel) return null;
    for (const part of sel.split(',')) {
      let list = [];
      try { list = [...document.querySelectorAll(part.trim())]; } catch (e) { continue; }
      const found = list.find(visible);
      if (found) return found;
    }
    return null;
  }

  function place() {
    if (!root || root.hidden || !lesson) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    if (target && !visible(target)) target = null;
    const step = lesson.steps[index];
    root.querySelector('.wkg-missing').hidden = finished || !!target || !step?.sel;
    if (!target) {
      spot.hidden = true;
      card.style.left = '50%'; card.style.top = ''; card.style.bottom = '12px'; card.style.transform = 'translateX(-50%)';
      return;
    }
    const r = target.getBoundingClientRect();
    const pad = 5;
    spot.hidden = false;
    spot.style.left = `${r.left - pad}px`; spot.style.top = `${r.top - pad}px`;
    spot.style.width = `${r.width + pad * 2}px`; spot.style.height = `${r.height + pad * 2}px`;
    const cw = Math.min(card.offsetWidth || 340, vw - 16), ch = card.offsetHeight || 170;
    // Debajo si cabe; si no, encima; si tampoco, en la esquina que menos tape.
    let top;
    if (r.bottom + 12 + ch < vh) top = r.bottom + 12;
    else if (r.top - 12 - ch > 0) top = r.top - 12 - ch;
    else top = r.top > vh / 2 ? 8 : vh - ch - 8;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - cw / 2), vw - cw - 8);
    card.style.transform = ''; card.style.bottom = '';
    card.style.left = `${left}px`; card.style.top = `${top}px`;
  }

  /* ---------- pasos ---------- */
  function setAvatar(pose, cls) {
    const av = root.querySelector('.wkg-avatar');
    av.innerHTML = W.POSES[pose]();
    av.classList.remove('wk-point', 'wk-dance'); void av.offsetWidth; av.classList.add(cls);
  }

  function show(i) {
    clearTimeout(typingTimer);
    advancing = false;
    index = i;
    const step = lesson.steps[i];
    const last = i === lesson.steps.length - 1;
    const interactive = step.on && step.on !== 'none';
    root.querySelector('#wkgTitle').innerHTML = `${W.iconHtml(lesson)} ${W.escapeHtml(lesson.title)}`;
    root.querySelector('.wkg-count').textContent = `Paso ${i + 1} de ${lesson.steps.length}`;
    root.querySelector('.wkg-say').innerHTML = W.rich(step.t);
    root.querySelector('.wkg-chips').innerHTML = W.chips(step.ui);
    const hint = root.querySelector('.wkg-hint');
    hint.textContent = HINTS[step.on] || HINTS.none;
    hint.classList.toggle('is-action', interactive);
    root.querySelector('.wkg-dots').innerHTML = lesson.steps.map((_, k) => `<span class="${k < i ? 'is-done' : k === i ? 'is-now' : ''}"></span>`).join('');
    setAvatar('explica', 'wk-point');
    prevBtn.hidden = false;
    prevBtn.disabled = i === 0;
    // En los pasos interactivos "Siguiente" sirve para saltarse el paso.
    nextBtn.textContent = interactive ? (last ? 'Terminar' : 'Saltar paso') : (last ? '¡Terminado!' : 'Siguiente');
    nextBtn.classList.toggle('wkg-sec', interactive);
    nextBtn.classList.toggle('wkg-pri', !interactive);
    target = findTarget(step.sel);
    if (target) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place();
    if (!interactive) nextBtn.focus({ preventScroll: true });
  }

  function advance() {
    if (advancing || finished) return;
    advancing = true;
    clearTimeout(typingTimer);
    root.querySelector('.wkg-say').innerHTML = `<strong>✓ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]}</strong>`;
    root.querySelector('.wkg-chips').innerHTML = '';
    root.querySelector('.wkg-hint').textContent = '';
    setAvatar('feliz', 'wk-point');
    // Espera un momento: el clic suele abrir una ventana o cambiar de pestaña.
    setTimeout(() => {
      if (!lesson || finished) return;
      if (index < lesson.steps.length - 1) show(index + 1); else finish();
    }, 650);
  }

  function onUserAction(event) {
    if (!lesson || finished || advancing || root.hidden) return;
    if (root.contains(event.target)) return;
    const step = lesson.steps[index];
    if (!step?.sel || !step.on || step.on === 'none') return;
    const inside = (target && target.contains(event.target)) ||
      step.sel.split(',').some(part => { try { return !!event.target.closest?.(part.trim()); } catch (e) { return false; } });
    if (!inside) return;
    const t = event.type;
    if (step.on === 'click' && t === 'click') advance();
    else if (step.on === 'dblclick' && t === 'dblclick') advance();
    else if (step.on === 'change' && (t === 'change' || (t === 'click' && event.target.closest('input[type=radio],input[type=checkbox],label')))) advance();
    else if (step.on === 'input' && t === 'input') {
      // Avanza cuando dejas de escribir un momento.
      clearTimeout(typingTimer);
      const value = String(event.target.value || '').trim();
      if (value.length >= 2 || event.target.type === 'range') typingTimer = setTimeout(advance, 1300);
    }
  }

  async function finish() {
    const done = lesson;
    finished = true;
    clearTimeout(typingTimer);
    const { unlocked } = await W.store.update(p => {
      W.markDone(p, done.id);
      if (!p.guided.includes(done.id)) p.guided.push(done.id);
    });
    spot.hidden = true; target = null;
    setAvatar('feliz', 'wk-dance');
    const medals = unlocked.map(a => `${a.icon} ${a.title}`).join(' · ');
    root.querySelector('.wkg-count').textContent = '¡Lección completada!';
    root.querySelector('.wkg-say').innerHTML = W.rich(`¡Lo has hecho genial! Truco del profe: ${done.tip}`) + (medals ? `<br><strong>Nuevo logro:</strong> ${W.escapeHtml(medals)}` : '');
    root.querySelector('.wkg-chips').innerHTML = '';
    root.querySelector('.wkg-hint').textContent = '';
    root.querySelector('.wkg-missing').hidden = true;
    root.querySelector('.wkg-dots').innerHTML = done.steps.map(() => '<span class="is-done"></span>').join('');
    prevBtn.hidden = true;
    nextBtn.textContent = 'Cerrar';
    nextBtn.dataset.wkg = 'exit';
    nextBtn.classList.add('wkg-pri'); nextBtn.classList.remove('wkg-sec');
    place();
    nextBtn.focus({ preventScroll: true });
    if (onEnd) onEnd(true);
  }

  function start(lessonOrId, opts) {
    const l = typeof lessonOrId === 'string' ? W.lesson(lessonOrId) : lessonOrId;
    if (!l) return false;
    if (!root) build();
    lesson = l; onEnd = opts?.onEnd || null; finished = false;
    nextBtn.dataset.wkg = 'next';
    root.hidden = false;
    show(Math.max(0, Math.min(opts?.step || 0, l.steps.length - 1)));
    clearInterval(timer);
    // Vuelve a buscar lo resaltado: aparece cuando se abre una ventana o cambia la pestaña.
    timer = setInterval(() => {
      if (root.hidden || !lesson || finished || advancing) return;
      const t = findTarget(lesson.steps[index]?.sel);
      if (t !== target) target = t;
      place();
    }, 400);
    return true;
  }

  function stop() {
    clearInterval(timer);
    clearTimeout(typingTimer);
    if (root) root.hidden = true;
    target = null; lesson = null; finished = false; advancing = false;
  }

  window.WorkiGuia = { start, stop };

  /* Arranque automático en el editor: pdf-editor-full.html?tour=<id> */
  const tour = new URLSearchParams(location.search).get('tour');
  if (tour && /^[a-z-]+$/.test(tour)) {
    const go = () => setTimeout(() => start(tour), 500);
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
  }
})();
