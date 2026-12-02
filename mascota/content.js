(() => {
  if (window.top !== window || window.__eguzFox) return;
  window.__eguzFox = true;

  const DEFAULTS = { enabled: false, size: 0.72, sleepAfter: 30, disabledSites: [] };
  const ALLOWED_EMAIL = 'eguzkine.urrejola@workout-events.com';
  const BASE = 0.5;          // sprites are stored at 2x; this keeps them sharp
  const host = location.hostname;
  const url = (p) => chrome.runtime.getURL(p);
  const sessionIsValid = (session) => {
    const expiresAt = Number(session?.expires_at || 0);
    return Boolean(session?.access_token && (!expiresAt || expiresAt > Math.floor(Date.now() / 1000)));
  };

  let settings = { ...DEFAULTS };
  let data, dataPromise, root, img, bubble, wrap;
  let running = false;
  let isAllowedUser = false;
  let isPinnedWindow = false;
  let browserWindowId = null;
  let restoredPosition = null;
  let rafId = null;
  let lastPaint = 0;
  let visibilityHandler = null;
  let fullscreenHandler = null;
  const FRAME_INTERVAL = 1000 / 30;
  const activityEvents = ['mousemove', 'keydown', 'scroll', 'pointerdown'];

  // ---------- state ----------
  const fox = {
    x: 200, y: 0, vy: 0, dir: 1,
    state: 'idle', anim: 'idle', frame: 0, frameT: 0, fps: 6,
    timer: 0, targetX: 0, loopsLeft: 0, queue: [],
    dragging: false, lastActive: performance.now(), sleeping: false,
  };

  const FPS = { idle: 3, walk: 10, wave: 6, jump: 1, peek: 4, sit: 1, liedown: 8, snooze: 3, curl: 3 };

  // ---------- setup ----------
  async function refreshUserAccess() {
    const stored = await chrome.storage.local.get(['session', 'user']);
    isAllowedUser = Boolean(
      sessionIsValid(stored.session) &&
      String(stored.user?.email || '').trim().toLowerCase() === ALLOWED_EMAIL
    );
  }

  async function refreshPinnedWindow() {
    const stored = await chrome.storage.local.get(['eguzPinnedWindowId', 'eguzPosition']);
    isPinnedWindow = browserWindowId != null && stored.eguzPinnedWindowId === browserWindowId;
    restoredPosition = stored.eguzPosition || null;
  }

  async function refreshPageAuthorization() {
    await refreshUserAccess();
    await refreshPinnedWindow();
    await apply();
  }

  async function init() {
    const [local, stored, context] = await Promise.all([
      chrome.storage.local.get(['session', 'user', 'eguzPinnedWindowId', 'eguzPosition']),
      chrome.storage.sync.get(DEFAULTS),
      chrome.runtime.sendMessage({ type: 'EGUZ_GET_WINDOW_CONTEXT' }).catch(() => null),
    ]);
    browserWindowId = context?.windowId ?? null;
    isAllowedUser = Boolean(
      sessionIsValid(local.session) &&
      String(local.user?.email || '').trim().toLowerCase() === ALLOWED_EMAIL
    );
    isPinnedWindow = browserWindowId != null && local.eguzPinnedWindowId === browserWindowId;
    restoredPosition = local.eguzPosition || null;
    settings = { ...DEFAULTS, ...stored };

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local') {
        if (changes.user || changes.session) {
          void refreshPageAuthorization();
          return;
        }
        if (changes.eguzPinnedWindowId) void refreshPinnedWindow().then(apply);
        if (changes.eguzPosition && isPinnedWindow) {
          restoredPosition = changes.eguzPosition.newValue || null;
          applyStoredPosition(restoredPosition);
        }
        return;
      }
      if (areaName !== 'sync') return;
      for (const key of Object.keys(changes)) settings[key] = changes[key].newValue;
      void apply();
    });
    await apply();
  }

  async function ensureFrames() {
    if (data) return data;
    if (!dataPromise) {
      dataPromise = fetch(url('mascota/frames.json'))
        .then((response) => {
          if (!response.ok) throw new Error('No se pudieron cargar los datos de Eguz.');
          return response.json();
        })
        .catch((error) => { dataPromise = null; throw error; });
    }
    data = await dataPromise;
    return data;
  }

  async function apply() {
    const on = isAllowedUser && isPinnedWindow && settings.enabled && !settings.disabledSites.includes(host);
    if (!on) {
      if (running) unmount();
      return;
    }
    try {
      await ensureFrames();
      if (!running && isAllowedUser && isPinnedWindow && settings.enabled && !settings.disabledSites.includes(host)) {
        const local = await chrome.storage.local.get('eguzPosition');
        restoredPosition = local.eguzPosition || restoredPosition;
        if (isAllowedUser && isPinnedWindow && settings.enabled) mount();
      }
    } catch (error) {
      console.warn('[Eguz]', error);
    }
  }

  function mount() {
    wrap = document.createElement('div');
    wrap.style.cssText = 'all:initial;position:fixed;left:0;bottom:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    root = wrap.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .fox{position:fixed;bottom:0;left:0;pointer-events:auto;cursor:grab;user-select:none;
             -webkit-user-drag:none;image-rendering:auto;filter:drop-shadow(0 3px 3px rgba(0,0,0,.18));
             transform-origin:50% 100%;will-change:transform;}
        .fox.drag{cursor:grabbing}
        .bubble{position:fixed;bottom:0;left:0;font:600 13px/1.2 system-ui,-apple-system,sans-serif;
             color:#5a1d10;background:#fff;border:2px solid #5a1d10;border-radius:12px;padding:4px 9px;
             white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .25s}
        .bubble.show{opacity:1}
      </style>
      <div class="bubble"></div>
      <img class="fox" draggable="false" alt="">`;
    img = root.querySelector('.fox');
    bubble = root.querySelector('.bubble');
    document.documentElement.appendChild(wrap);
    attachPointer();
    activityEvents.forEach((eventName) =>
      window.addEventListener(eventName, onUserActivity, { passive: true, capture: true })
    );
    visibilityHandler = () => {
      if (!running) return;
      if (document.hidden) {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
      } else if (rafId === null) {
        last = performance.now();
        lastPaint = 0;
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', visibilityHandler);
    fullscreenHandler = () => {
      if (wrap) wrap.style.display = document.fullscreenElement ? 'none' : '';
    };
    document.addEventListener('fullscreenchange', fullscreenHandler);
    if (restoredPosition && Number.isFinite(restoredPosition.x) && Number.isFinite(restoredPosition.y)) {
      fox.x = Math.max(40, Math.min(innerWidth - 40, restoredPosition.x * innerWidth));
      fox.y = Math.max(0, Math.min(innerHeight - 40, restoredPosition.y * innerHeight));
      fox.vy = 0;
    } else {
      fox.x = Math.min(innerWidth - 120, 120 + Math.random() * 300);
      fox.y = 0;
    }
    fox.lastActive = performance.now();
    setState('idle');
    running = true;
    last = performance.now();
    lastPaint = 0;
    if (!document.hidden) rafId = requestAnimationFrame(tick);
  }

  function applyStoredPosition(position) {
    if (!running || !isPinnedWindow || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || fox.dragging) return;
    fox.x = Math.max(40, Math.min(innerWidth - 40, position.x * innerWidth));
    fox.y = Math.max(0, Math.min(innerHeight - 40, position.y * innerHeight));
    fox.vy = 0;
  }

  function unmount() {
    running = false;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    activityEvents.forEach((eventName) =>
      window.removeEventListener(eventName, onUserActivity, { capture: true })
    );
    if (visibilityHandler) document.removeEventListener('visibilitychange', visibilityHandler);
    if (fullscreenHandler) document.removeEventListener('fullscreenchange', fullscreenHandler);
    visibilityHandler = null;
    fullscreenHandler = null;
    wrap && wrap.remove();
    wrap = null;
  }

  // ---------- animation helpers ----------
  function play(anim, opts = {}) {
    fox.anim = anim;
    fox.frame = opts.reverse ? data.anims[anim].length - 1 : 0;
    fox.frameT = 0;
    fox.fps = opts.fps || FPS[anim];
    fox.reverse = !!opts.reverse;
    fox.once = !!opts.once;
    fox.onEnd = opts.onEnd || null;
  }

  function frameName() {
    const list = data.anims[fox.anim];
    let n = list[Math.max(0, Math.min(list.length - 1, fox.frame))];
    const flippable = ['walk', 'wave', 'jump'].includes(fox.anim);
    if (flippable && fox.dir < 0) n += '_L';
    return n;
  }

  function say(text, ms = 2200) {
    bubble.textContent = text;
    bubble.classList.add('show');
    clearTimeout(say.t);
    say.t = setTimeout(() => bubble.classList.remove('show'), ms);
  }

  // ---------- state machine ----------
  function setState(s) {
    fox.state = s;
    fox.sleeping = false;
    switch (s) {
      case 'idle':
        fox.timer = 2 + Math.random() * 4;
        play('idle');
        break;
      case 'walk': {
        const w = innerWidth, m = 60;
        let t;
        do { t = m + Math.random() * (w - 2 * m); } while (Math.abs(t - fox.x) < 120 && w > 400);
        fox.targetX = t;
        fox.dir = t > fox.x ? 1 : -1;
        play('walk');
        break;
      }
      case 'wave':
        play('wave', { once: false });
        fox.timer = 2.2;
        say(pick(['¡Hola! 👋', '¡Ánimo!', '¿Un descanso?', '¡Hey!']));
        break;
      case 'peek':
        fox.peekY = -1; // starts hidden, rises
        play('peek');
        fox.timer = 4.5;
        break;
      case 'sleep':
        fox.sleeping = true;
        play('sit', { fps: 1.2, once: true, onEnd: () =>
          play('liedown', { once: true, onEnd: () => {
            play('snooze');
            fox.timer = 25 + Math.random() * 20; // after a while, curl up
            say('zzz…', 2500);
          } })
        });
        fox.timer = 999;
        break;
      case 'curl':
        fox.sleeping = true;
        play('curl', { fps: 2 });
        fox.timer = 9999;
        break;
    }
  }

  function goToSleep() {
    if (fox.sleeping || fox.dragging) return;
    fox.y = 0;
    setState('sleep');
  }

  function wake(then) {
    if (!fox.sleeping) { then ? then() : setState('idle'); return; }
    fox.sleeping = false;
    fox.state = 'waking';
    say('¿Eh? 😳', 1500);
    play('liedown', { reverse: true, once: true, fps: 12, onEnd: () =>
      play('sit', { reverse: true, once: true, fps: 2, onEnd: () => (then ? then() : setState('wave')) })
    });
  }

  function hop() {
    fox.state = 'hop';
    fox.vy = 520 * scale();
    play('jump');
    say(pick(['¡Yuju!', '¡Jiji!', '¡Hop!']), 1200);
  }

  function nextAfterIdle() {
    const r = Math.random();
    if (r < 0.62) setState('walk');
    else if (r < 0.8) setState('wave');
    else if (r < 0.9) setState('peek');
    else setState('idle');
  }

  // ---------- loop ----------
  let last = 0;
  function tick(now) {
    if (!running || document.hidden) { rafId = null; return; }
    rafId = requestAnimationFrame(tick);
    if (now - lastPaint < FRAME_INTERVAL) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    lastPaint = now;
    update(dt, now);
    render();
  }

  function update(dt, now) {
    // animation frames
    fox.frameT += dt;
    const spf = 1 / fox.fps;
    while (fox.frameT >= spf) {
      fox.frameT -= spf;
      const len = data.anims[fox.anim].length;
      const step = fox.reverse ? -1 : 1;
      let f = fox.frame + step;
      if (f >= len || f < 0) {
        if (fox.once) {
          f = fox.reverse ? 0 : len - 1;
          const cb = fox.onEnd; fox.onEnd = null; fox.once = false;
          fox.frame = f;
          if (cb) cb();
          break;
        }
        f = fox.reverse ? len - 1 : 0;
      }
      fox.frame = f;
    }

    if (fox.dragging) return;

    // gravity (after hops / drops)
    if (fox.y > 0 || fox.vy !== 0) {
      fox.vy -= 1500 * scale() * dt;
      fox.y += fox.vy * dt;
      if (fox.y <= 0) {
        fox.y = 0; fox.vy = 0;
        if (fox.state === 'hop' || fox.state === 'fall') setState('wave');
      }
    }

    // auto-nap when the user is away
    const idleFor = (now - fox.lastActive) / 1000;
    if (!fox.sleeping && fox.state !== 'waking' && fox.y === 0 && idleFor > settings.sleepAfter) goToSleep();

    fox.timer -= dt;
    switch (fox.state) {
      case 'idle':
        if (fox.timer <= 0) nextAfterIdle();
        break;
      case 'walk': {
        const speed = 75 * scale();
        fox.x += fox.dir * speed * dt;
        if ((fox.dir > 0 && fox.x >= fox.targetX) || (fox.dir < 0 && fox.x <= fox.targetX)) {
          fox.x = fox.targetX;
          setState(Math.random() < 0.25 ? 'wave' : 'idle');
        }
        break;
      }
      case 'wave':
        if (fox.timer <= 0) setState('idle');
        break;
      case 'peek':
        // rise for 0.6s, stay, then sink and reappear walking
        if (fox.timer > 3.9) fox.peekY = -1 + (4.5 - fox.timer) / 0.6;
        else if (fox.timer > 0.6) fox.peekY = 0;
        else fox.peekY = -1 + fox.timer / 0.6;
        if (fox.timer <= 0) { fox.peekY = 0; setState('walk'); }
        break;
      case 'sleep':
        if (fox.anim === 'snooze' && fox.timer <= 0) setState('curl');
        break;
    }
    fox.x = Math.max(40, Math.min(innerWidth - 40, fox.x));
  }

  function scale() { return BASE * settings.size; }

  function render() {
    const name = frameName();
    const src = url(`mascota/sprites/${name}.webp`);
    if (img.dataset.src !== src) { img.src = src; img.dataset.src = src; }
    const [w, h] = data.sizes[name];
    const s = scale();
    const W = w * s, H = h * s;
    img.style.width = W + 'px';
    img.style.height = H + 'px';
    let y = fox.y;
    if (fox.state === 'peek' && fox.peekY < 0) y = fox.peekY * H;
    img.style.transform = `translate(${fox.x - W / 2}px, ${-y}px)`;
    const bw = bubble.offsetWidth;
    bubble.style.transform = `translate(${Math.max(4, Math.min(innerWidth - bw - 4, fox.x - bw / 2 + W * 0.25))}px, ${-(y + H + 6)}px)`;
  }

  // ---------- interaction ----------
  function attachPointer() {
    let down = null;
    img.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      img.setPointerCapture(e.pointerId);
      down = { x: e.clientX, y: e.clientY, fx: fox.x, fy: fox.y, moved: false, t: performance.now() };
    });
    img.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) > 6) {
        down.moved = true;
        fox.dragging = true;
        fox.sleeping = false;
        fox.state = 'drag';
        play('jump');
        img.classList.add('drag');
        say('¡Eh, bájame! 😆', 1500);
      }
      if (down.moved) {
        fox.dir = dx >= 0 ? 1 : -1;
        fox.x = down.fx + dx;
        fox.y = Math.max(0, down.fy - dy);
      }
    });
    img.addEventListener('pointerup', (e) => {
      if (!down) return;
      const wasDrag = down.moved;
      down = null;
      img.classList.remove('drag');
      if (wasDrag) {
        fox.dragging = false;
        restoredPosition = { x: Math.max(0, Math.min(1, fox.x / Math.max(1, innerWidth))), y: Math.max(0, Math.min(1, fox.y / Math.max(1, innerHeight))) };
        void chrome.storage.local.set({ eguzPosition: restoredPosition });
        fox.vy = 0;
        fox.state = 'fall';
        if (fox.y === 0) setState('wave');
      } else {
        onClick();
      }
    });
  }

  let clickTimer = null;
  function onClick() {
    // two quick clicks = nap; one click = hop (or wake up)
    if (clickTimer) {
      clearTimeout(clickTimer); clickTimer = null;
      if (!fox.sleeping) goToSleep();
      return;
    }
    clickTimer = setTimeout(() => {
      clickTimer = null;
      if (fox.sleeping) wake();
      else if (fox.y === 0 && fox.state !== 'waking') hop();
    }, 230);
  }

  function onUserActivity(e) {
    fox.lastActive = performance.now();
    // a real mouse move wakes him only if the cursor gets close
    if (fox.state === 'curl' || fox.state === 'sleep') {
      if (e.type === 'keydown' || e.type === 'scroll') return; // keep napping while user works
      if (e.type === 'mousemove' && Math.abs(e.clientX - fox.x) < 60 && innerHeight - e.clientY < 90) wake();
    }
  }

  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  init().catch((err) => console.warn('[Eguz]', err));
})();
