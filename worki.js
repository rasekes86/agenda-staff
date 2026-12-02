/* Workí, la mascota de Workout, en el editor de PDF de Agenda Staff.
 *
 * Solo aparece en dos momentos:
 *   1. Al confirmar y generar: salta mientras los PDF se generan y se guardan.
 *   2. En "Proceso finalizado": celebra (o se sorprende si no se generó nada).
 *
 * API (todas las llamadas son seguras aunque Workí no esté cargado: window.Worki?.start()):
 *   Worki.start(texto)          muestra a Workí saltando
 *   Worki.pause()               lo oculta un momento (p. ej. mientras revisas firmas)
 *   Worki.finish({count, text, autoHide})  celebra el resultado
 *   Worki.hide()                lo oculta
 *   Worki.setLight(bool)        tema claro/oscuro
 *
 * Sin dependencias, sin código en línea ni permisos nuevos (válido para Manifest V3).
 * No captura clics: nunca tapa botones del editor.
 */
(function () {
  'use strict';

  const RED = '#E42320';
  const INK = '#1B1F3B';

  const ARMS_UP =
    `<line x1="45" y1="110" x2="8" y2="58" stroke="${RED}" stroke-width="18" stroke-linecap="round"/>` +
    `<line x1="255" y1="110" x2="292" y2="58" stroke="${RED}" stroke-width="18" stroke-linecap="round"/>`;
  const HANDS_UP =
    `<circle cx="6" cy="54" r="14" fill="#fff" stroke="${INK}" stroke-width="3"/>` +
    `<circle cx="294" cy="54" r="14" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
  const ARMS_SIDE =
    `<line x1="45" y1="130" x2="10" y2="110" stroke="${RED}" stroke-width="18" stroke-linecap="round"/>` +
    `<line x1="255" y1="130" x2="290" y2="110" stroke="${RED}" stroke-width="18" stroke-linecap="round"/>`;
  const HANDS_SIDE =
    `<circle cx="7" cy="108" r="14" fill="#fff" stroke="${INK}" stroke-width="3"/>` +
    `<circle cx="293" cy="108" r="14" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
  const BODY =
    `<polyline points="50,40 100,210 150,90 200,210 250,40" fill="none" stroke="${RED}" stroke-width="70" stroke-linejoin="round" stroke-linecap="round"/>`;
  const SHOES =
    `<ellipse cx="98" cy="252" rx="32" ry="14" fill="${INK}"/><ellipse cx="202" cy="252" rx="32" ry="14" fill="${INK}"/>` +
    `<path d="M70,258 L126,258 M174,258 L230,258" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
  const HEADSET =
    `<path d="M104,95 C104,40 196,40 196,95" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>` +
    `<circle cx="104" cy="97" r="10" fill="${INK}"/><circle cx="196" cy="97" r="10" fill="${INK}"/>`;
  const FACE_HAPPY =
    `<path d="M110,132 Q127,110 144,132 M156,132 Q173,110 190,132" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>` +
    `<ellipse cx="106" cy="155" rx="9" ry="5" fill="#FF8A80"/><ellipse cx="194" cy="155" rx="9" ry="5" fill="#FF8A80"/>` +
    `<path d="M130,150 Q150,186 170,150 Z" fill="${INK}"/>`;
  const FACE_OOPS =
    `<ellipse cx="126" cy="124" rx="19" ry="24" fill="#fff"/><ellipse cx="174" cy="124" rx="19" ry="24" fill="#fff"/>` +
    `<circle cx="126" cy="124" r="6" fill="${INK}"/><circle cx="174" cy="124" r="6" fill="${INK}"/>` +
    `<ellipse cx="150" cy="166" rx="8" ry="10" fill="${INK}"/>`;
  const CONFETTI =
    `<g class="wk-confetti"><circle cx="30" cy="0" r="6" fill="#FF6B00"/><circle cx="275" cy="-8" r="6" fill="#2E6BFF"/>` +
    `<rect x="148" y="-26" width="10" height="10" fill="#FF8A80" transform="rotate(20 153 -21)"/>` +
    `<circle cx="215" cy="-20" r="5" fill="#22A06B"/><rect x="72" y="-18" width="9" height="9" fill="#F5B700" transform="rotate(-15 76 -14)"/></g>`;

  const svg = (inner) => `<svg viewBox="-10 -30 340 320" aria-hidden="true" focusable="false">${inner}</svg>`;
  const POSES = {
    jump: svg(ARMS_UP + BODY + HANDS_UP + SHOES + HEADSET + FACE_HAPPY),
    celebrate: svg(CONFETTI + ARMS_UP + BODY + HANDS_UP + SHOES + HEADSET + FACE_HAPPY),
    oops: svg(ARMS_SIDE + BODY + HANDS_SIDE + SHOES + HEADSET + FACE_OOPS)
  };

  let el = null;
  let bubble = null;
  let figure = null;
  let state = 'hidden';
  let light = false;
  let hideTimer = 0;

  function mount() {
    if (el) return;
    el = document.createElement('div');
    el.className = 'wk-root';
    el.hidden = true;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="wk-bubble"></div><div class="wk-figure"></div><div class="wk-shadow"></div>';
    bubble = el.querySelector('.wk-bubble');
    figure = el.querySelector('.wk-figure');
    el.classList.toggle('wk-light', light);
    (document.body || document.documentElement).appendChild(el);
  }

  function show(pose, mode, text) {
    mount();
    clearTimeout(hideTimer);
    figure.innerHTML = POSES[pose];
    bubble.textContent = text;
    el.classList.remove('wk-jump', 'wk-celebrate', 'wk-oops', 'wk-out');
    void el.offsetWidth; // reinicia la animación
    el.classList.add(mode);
    el.hidden = false;
  }

  const Worki = {
    start(text) {
      state = 'working';
      show('jump', 'wk-jump', text || '¡Generando y guardando tus PDF!');
    },
    pause() {
      if (!el || state !== 'working') return;
      state = 'paused';
      el.hidden = true;
    },
    finish(opts) {
      const o = opts || {};
      state = 'done';
      const count = typeof o.count === 'number' ? o.count : null;
      if (count === 0) {
        show('oops', 'wk-oops', o.text || 'No se ha generado ningún PDF. Revisa el aviso.');
      } else {
        const text = o.text || (count === 1 ? '¡PDF generado y guardado!' : count ? `¡${count} PDF generados y guardados!` : '¡Hecho!');
        show('celebrate', 'wk-celebrate', text);
      }
      if (o.autoHide) hideTimer = setTimeout(Worki.hide, o.autoHide);
    },
    hide() {
      clearTimeout(hideTimer);
      state = 'hidden';
      if (!el || el.hidden) return;
      el.classList.add('wk-out');
      hideTimer = setTimeout(() => { if (state === 'hidden' && el) el.hidden = true; }, 250);
    },
    setLight(value) {
      light = Boolean(value);
      if (el) el.classList.toggle('wk-light', light);
    },
    get state() { return state; }
  };

  window.Worki = Worki;
})();
