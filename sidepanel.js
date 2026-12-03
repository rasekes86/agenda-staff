// ============================================
// AGENDA STAFF v5.23.20 - STICKY SIDEBAR
// ============================================

const SUPABASE_URL = 'https://iugutcsukxkxlgpkmzxt.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1Z3V0Y3N1a3hreGxncGttenh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzc5OTExMjksImV4cCI6MjA1MzU2NzEyOX0.PpolAzqqXNBOhRlUVzplqkKeGQxzfed4gH377CidVJE';
const sidepanelInstanceId = crypto.randomUUID?.() || `panel-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// State
let currentUser = null;
let session = null;
let refreshSessionPromise = null;
let events = {};
let collapsed = new Set();
let manuallyExpanded = new Set(); // Days manually expanded by user
let expandedEvents = new Set();
let editingId = null;
let dragId = null;
let dragDate = null;
let calDate = new Date();
let viewStartDate = new Date();
const VISIBLE_DAYS = 30;

/* ============================================
   UPCOMING VACATION REQUESTS
   ============================================ */
const VACATION_SHEET_ID = '1A6RVZZFeLsh-KAQzcmruwekxQH35JgUrhKz9JhtV7cs';
const VACATION_SHEETS = [
  { year: 2026, title: 'SOLICITUD DE VACACIONES 2026', gid: '387505224' },
  { year: 2027, title: 'SOLICITUD DE VACACIONES 2027', gid: '2046650432' }
];
const VACATION_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
let vacationSearchTimer = null, vacationRequestController = null, vacationSearchSequence = 0;
let vacationRowsCache = null, vacationRowsCacheAt = 0, vacationRowsPromise = null;
const VACATION_ROWS_CACHE_MS = 2 * 60 * 1000;
let vacationAccessToken = null;
let vacationConnectionCheckSequence = 0;

function normalizeVacationName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function vacationSearchTokens(value) { return normalizeVacationName(value).split(/\s+/).filter(token => token.length >= 2); }
function vacationCellText(cell) {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'object') return String(cell.f ?? cell.v ?? '');
  return String(cell);
}
async function getVacationAccessToken(interactive = false) {
  if (vacationAccessToken) return vacationAccessToken;
  if (!chrome.identity?.getAuthToken) throw new Error('La autorización de Google no está disponible. Actualiza la extensión y vuelve a intentarlo.');
  try {
    const result = await chrome.identity.getAuthToken({ interactive });
    const token = typeof result === 'string' ? result : result?.token;
    if (!token) throw new Error('Google no devolvió una autorización válida.');
    vacationAccessToken = token;
    return token;
  } catch (error) {
    const detail = String(error?.message || '').trim();
    if (!interactive) throw new Error('Pulsa «Conectar con Google» para autorizar la consulta desde esta extensión.');
    if (/access_denied|user.?denied|cancel/i.test(detail)) throw new Error('No se concedió el permiso de Google. Comprueba la cuenta seleccionada y vuelve a intentarlo.');
    throw new Error('Google no pudo autorizar la extensión. Detalle: ' + (detail || 'sin información adicional') + '. Comprueba que la extensión mantiene su ID autorizado y que has elegido una cuenta con acceso a la hoja.');
  }
}

function renderVacationConnectionUI(state) {
  const button = $('btnVacationConnect');
  const status = $('vacationConnectionStatus');
  if (!button || !status) return;
  const connected = state === 'connected';
  const checking = state === 'checking';
  button.hidden = connected || checking;
  status.hidden = !connected && !checking;
  status.classList.toggle('is-connected', connected);
  status.textContent = connected ? '✓ Cuenta de Google conectada' : checking ? 'Comprobando conexión con Google…' : '';
}
async function refreshVacationConnectionUI() {
  const checkSequence = ++vacationConnectionCheckSequence;
  renderVacationConnectionUI('checking');
  try {
    if (!chrome.identity?.getAuthToken) throw new Error('Google Identity no disponible');
    const result = await chrome.identity.getAuthToken({ interactive: false });
    const token = typeof result === 'string' ? result : result?.token;
    if (!token) throw new Error('No hay una autorización guardada');
    vacationAccessToken = token;
    if (checkSequence === vacationConnectionCheckSequence) renderVacationConnectionUI('connected');
  } catch {
    if (checkSequence !== vacationConnectionCheckSequence) return;
    vacationAccessToken = null;
    renderVacationConnectionUI('disconnected');
  }
}

async function authorizeVacationAccess() {
  setVacationFeedback('Conectando con Google…');
  try {
    await getVacationAccessToken(true);
    renderVacationConnectionUI('connected');
    setVacationFeedback('Google autorizado. Ya puedes buscar a la persona.');
    const query = $('vacationSearch').value.trim();
    if (normalizeVacationName(query).replace(/\s/g, '').length >= 3) searchVacationPeople(query);
    else $('vacationSearch').focus();
  } catch (error) {
    setVacationFeedback(error.message || 'No se pudo autorizar Google.', true);
  }
}

function vacationMonthInText(value) {
  const text = normalizeVacationName(value);
  return VACATION_MONTHS.findIndex(month => text.includes(month));
}
function appendVacationDates(target, firstDay, lastDay, month, year) {
  if (!Number.isInteger(month) || month < 0 || month > 11 || firstDay < 1 || lastDay > 31 || lastDay < firstDay) return;
  for (let day = firstDay; day <= lastDay; day++) {
    const date = new Date(year, month, day);
    if (date.getFullYear() === year && date.getMonth() === month && date.getDate() === day) target.push(date);
  }
}
function resolveVacationYear(value, fallbackYear) {
  const year = Number(value);
  return Number.isInteger(year) ? (year < 100 ? 2000 + year : year) : fallbackYear;
}
function parseVacationRequestDates(detail, year, monthContext = -1) {
  const text = String(detail || '').toLowerCase(), dates = [];
  const monthPattern = '(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|\\d{1,2})';
  const rangeRegex = new RegExp('(?:del?\\s*)?(\\d{1,2})\\s*(?:al|a|hasta|[-–])\\s*(\\d{1,2})\\s*(?:de\\s*)?(?:[/.-]\\s*)?' + monthPattern + '(?:\\s*(?:de\\s*)?(\\d{2,4}))?', 'gi');
  for (const m of text.matchAll(rangeRegex)) {
    const monthToken = m[3], month = /^\d+$/.test(monthToken) ? Number(monthToken) - 1 : VACATION_MONTHS.indexOf(monthToken);
    appendVacationDates(dates, Number(m[1]), Number(m[2]), month, resolveVacationYear(m[4], year));
  }
  const monthList = new RegExp('((?:\\d{1,2}\\s*(?:(?:,|y|e)\\s*|\\s+)\\d{1,2})*)\\s*(?:de\\s*)?(' + monthPattern + ')', 'gi');
  for (const m of text.matchAll(monthList)) {
    const monthToken = m[3], month = /^\d+$/.test(monthToken) ? Number(monthToken) - 1 : VACATION_MONTHS.indexOf(monthToken);
    for (const day of (m[1].match(/\\d{1,2}/g) || [])) appendVacationDates(dates, Number(day), Number(day), month, year);
  }
  const numericList = /((?:\d{1,2}\s*(?:(?:,|y|e)\s*|\s+)\d{1,2})*)\s*[/. -]\s*(\d{1,2})(?:\s*[/. -]\s*(\d{2,4}))?/g;
  for (const m of text.matchAll(numericList)) {
    const month = Number(m[2]) - 1, requestYear = resolveVacationYear(m[3], year);
    for (const day of (m[1].match(/\d{1,2}/g) || [])) appendVacationDates(dates, Number(day), Number(day), month, requestYear);
  }
  const singleDate = /(\d{1,2})\s*[/. -]\s*(\d{1,2})(?:\s*[/. -]\s*(\d{2,4}))?/g;
  for (const m of text.matchAll(singleDate)) appendVacationDates(dates, Number(m[1]), Number(m[1]), Number(m[2]) - 1, resolveVacationYear(m[3], year));
  if (monthContext >= 0) {
    const contextualList = /(?:d[ií]as?\s*)?(\d{1,2}(?:\s*(?:,|y|e)\s*\d{1,2})+)/g;
    for (const m of text.matchAll(contextualList))
      for (const day of (m[1].match(/\d{1,2}/g) || [])) appendVacationDates(dates, Number(day), Number(day), monthContext, year);
    const contextualRange = /(?:del?\s*)?(\d{1,2})\s*(?:al|a|hasta|[-–])\s*(\d{1,2})(?!\s*[/. -]\s*\d{1,2})/g;
    for (const m of text.matchAll(contextualRange)) appendVacationDates(dates, Number(m[1]), Number(m[2]), monthContext, year);
  }
  return Array.from(new Map(dates.map(date => [date.getTime(), date])).values()).sort((x, y) => x - y);
}
function getUpcomingVacationDates(detail, year, monthContext) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return parseVacationRequestDates(detail, year, monthContext).filter(date => date >= today);
}
async function queryVacationSheets() {
  if (vacationRequestController) vacationRequestController.abort();
  const controller = new AbortController(); vacationRequestController = controller;
  let timeoutId;
  try {
    timeoutId = setTimeout(() => controller.abort(), 25000);
    const token = await getVacationAccessToken(false);
    const url = new URL('https://sheets.googleapis.com/v4/spreadsheets/' + VACATION_SHEET_ID + '/values:batchGet');
    VACATION_SHEETS.forEach(sheet => url.searchParams.append('ranges', "'" + sheet.title + "'!A:H"));
    url.searchParams.append('ranges', "'VACACIONES MAD 2026'!C:C");
    url.searchParams.append('ranges', "'VACACIONES MAD 2026'!T:T");
    url.searchParams.set('majorDimension', 'ROWS');
    const response = await fetch(url.toString(), { method: 'GET', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.error?.message || '';
      if (response.status === 401) {
        vacationAccessToken = null;
        await chrome.identity.removeCachedAuthToken?.({ token }).catch(() => {});
        renderVacationConnectionUI('disconnected');
      }
      throw new Error(detail ? 'Google no pudo consultar la hoja: ' + detail : 'No se pudo acceder a las hojas. Comprueba el permiso de lectura.');
    }

    const ranges = payload.valueRanges || [];
    const requests = VACATION_SHEETS.flatMap((sheet, index) => {
      let monthContext = -1;
      const sheetRequests = [];
      (ranges[index]?.values || []).forEach(sourceRow => {
        const cells = (sourceRow || []).map(vacationCellText);
        const foundMonth = vacationMonthInText(cells.join(' '));
        if (foundMonth >= 0) monthContext = foundMonth;
        const name = (cells[3] || '').trim(), normalized = normalizeVacationName(name);
        if (!name || ['nombre', 'nombre trabajador', 'trabajador'].includes(normalized)) return;
        const detail = (cells[6] || '').trim();
        if (!detail) return;
        const upcomingDates = getUpcomingVacationDates(detail, sheet.year, monthContext);
        if (!upcomingDates.length) return;
        sheetRequests.push({ year: sheet.year, name, days: (cells[5] || '').trim(), detail,
          approver: (cells[7] || '').trim(), upcomingDates });
      });
      return sheetRequests;
    });

    const balanceNames = ranges[2]?.values || [];
    const balanceTotals = ranges[3]?.values || [];
    const balanceLength = Math.max(balanceNames.length, balanceTotals.length);
    const balances = Array.from({ length: balanceLength }, (_, index) => ({
      name: vacationCellText(balanceNames[index]?.[0]).trim(),
      total: vacationCellText(balanceTotals[index]?.[0]).trim()
    })).filter(row => row.name && !['nombre', 'trabajador'].includes(normalizeVacationName(row.name)));
    return { requests, balances };
  } finally {
    clearTimeout(timeoutId);
    if (vacationRequestController === controller) vacationRequestController = null;
  }
}

function setVacationFeedback(message, isError = false) {
  const feedback = $('vacationFeedback'); feedback.textContent = message; feedback.classList.toggle('is-error', isError);
}
function closeVacationModal() {
  $('vacationModal').classList.remove('show'); $('vacationModal').setAttribute('aria-hidden', 'true');
  clearTimeout(vacationSearchTimer); vacationSearchSequence++;
  if (vacationRequestController) vacationRequestController.abort();
}
function openVacationModal() {
  clearTimeout(vacationSearchTimer); vacationSearchSequence++;
  if (vacationRequestController) vacationRequestController.abort();
  const modal = $('vacationModal'); modal.classList.add('show'); modal.setAttribute('aria-hidden', 'false');
  void refreshVacationConnectionUI();
  $('vacationSearch').value = ''; $('vacationSearchResults').replaceChildren(); $('vacationDetail').replaceChildren();
  setVacationFeedback('Escribe al menos 3 letras para buscar.');
  requestAnimationFrame(() => $('vacationSearch').focus());
}
function renderVacationPeople(data, query, sequence) {
  const resultBox = $('vacationSearchResults'); resultBox.replaceChildren();
  const tokens = vacationSearchTokens(query), unique = new Map();
  [...data.requests, ...data.balances].forEach(row => {
    const normalized = normalizeVacationName(row.name);
    if (tokens.every(token => normalized.includes(token)) && !unique.has(normalized)) unique.set(normalized, row.name);
  });
  if (!unique.size) { setVacationFeedback('No se encontraron coincidencias. Prueba con otro nombre o apellido.'); return; }
  const names = Array.from(unique.values()).sort((x, y) => x.localeCompare(y, 'es'));
  setVacationFeedback(names.length >= 20 ? 'Hay varias coincidencias; añade otro apellido para precisar.' : 'Selecciona una persona para ver su saldo y solicitudes.');
  names.forEach(name => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'vacation-person-option'; button.textContent = name;
    button.addEventListener('click', () => loadVacationDetails(name, sequence)); resultBox.appendChild(button);
  });
}
function formatVacationDays(value) {
  const text = String(value || '').trim(); if (!text) return '—';
  const numeric = Number(text.replace(',', '.'));
  return Number.isFinite(numeric) ? new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(numeric) : text;
}
function formatVacationDate(date) {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(date).replace(/\./g, '');
}
function formatUpcomingVacationDates(dates) {
  const ranges = []; let first = null, previous = null;
  const flush = () => {
    if (!first) return;
    ranges.push(first.getTime() === previous.getTime() ? formatVacationDate(first) : 'del ' + formatVacationDate(first) + ' al ' + formatVacationDate(previous));
  };
  dates.forEach(date => {
    if (!first) { first = previous = date; return; }
    const next = new Date(previous); next.setDate(next.getDate() + 1);
    if (date.getTime() === next.getTime()) { previous = date; return; }
    flush(); first = previous = date;
  });
  flush(); return ranges.join(' · ');
}
function appendVacationField(card, labelText, valueText, className = '') {
  const field = document.createElement('p'); field.className = 'vacation-request-field' + (className ? ' ' + className : '');
  const label = document.createElement('strong'); label.textContent = labelText + ': ';
  const value = document.createElement('span'); value.textContent = valueText || '—';
  field.append(label, value); card.appendChild(field);
}
function renderVacationDetails(requests, selectedName, balance) {
  const container = $('vacationDetail'); container.replaceChildren();
  const heading = document.createElement('h4'); heading.className = 'vacation-detail-name'; heading.textContent = selectedName; container.appendChild(heading);

  const summary = document.createElement('div'); summary.className = 'vacation-total';
  const strong = document.createElement('strong'); strong.textContent = balance?.total ? formatVacationDays(balance.total) : '—';
  const label = document.createElement('span'); label.textContent = 'días pendientes totales (2025 y 2026)';
  summary.append(strong, label); container.appendChild(summary);

  if (!requests.length) {
    const empty = document.createElement('p'); empty.className = 'vacation-empty';
    empty.textContent = 'No hay solicitudes con fechas desde hoy en adelante.';
    container.appendChild(empty); return;
  }
  requests.forEach(request => {
    const card = document.createElement('section'); card.className = 'vacation-detail-card vacation-request-card';
    const title = document.createElement('h5'); title.className = 'vacation-request-title'; title.textContent = 'Solicitud ' + request.year; card.appendChild(title);
    appendVacationField(card, 'Fechas desde hoy', formatUpcomingVacationDates(request.upcomingDates), 'vacation-request-dates');
    appendVacationField(card, 'Días solicitados', formatVacationDays(request.days));
    appendVacationField(card, 'Detalle de la solicitud', request.detail);
    appendVacationField(card, 'Autoriza / observaciones', request.approver);
    container.appendChild(card);
  });
}
async function loadVacationRows() {
  if (vacationRowsCache && Date.now() - vacationRowsCacheAt < VACATION_ROWS_CACHE_MS) return vacationRowsCache;
  if (vacationRowsPromise) return vacationRowsPromise;
  const pending = queryVacationSheets().then(rows => { vacationRowsCache = rows; vacationRowsCacheAt = Date.now(); return rows; })
    .finally(() => { if (vacationRowsPromise === pending) vacationRowsPromise = null; });
  vacationRowsPromise = pending; return pending;
}
async function searchVacationPeople(query) {
  const sequence = ++vacationSearchSequence, tokens = vacationSearchTokens(query);
  $('vacationDetail').replaceChildren();
  if (normalizeVacationName(query).replace(/\s/g, '').length < 3 || !tokens.length) {
    $('vacationSearchResults').replaceChildren(); setVacationFeedback('Escribe al menos 3 letras para buscar.'); return;
  }
  setVacationFeedback('Buscando saldo y solicitudes de 2026 y 2027…');
  try {
    const data = await loadVacationRows();
    if (sequence !== vacationSearchSequence) return;
    renderVacationPeople(data, query, sequence);
  } catch (error) {
    if (sequence !== vacationSearchSequence || error.name === 'AbortError') return;
    $('vacationSearchResults').replaceChildren(); setVacationFeedback(error.message || 'No se pudieron consultar las hojas.', true);
  }
}
async function loadVacationDetails(name, searchSequence) {
  const sequence = ++vacationSearchSequence; $('vacationDetail').replaceChildren(); setVacationFeedback('Consultando saldo y solicitudes…');
  try {
    const data = await loadVacationRows();
    if (sequence !== vacationSearchSequence || searchSequence > sequence) return;
    const normalized = normalizeVacationName(name);
    const requests = data.requests.filter(row => normalizeVacationName(row.name) === normalized)
      .sort((x, y) => x.upcomingDates[0] - y.upcomingDates[0]);
    const balance = data.balances.find(row => normalizeVacationName(row.name) === normalized) || null;
    setVacationFeedback('Datos actualizados desde las hojas.');
    renderVacationDetails(requests, name, balance);
  } catch (error) {
    if (sequence !== vacationSearchSequence || error.name === 'AbortError') return;
    setVacationFeedback(error.message || 'No se pudieron consultar las solicitudes.', true);
  }
}
function handleVacationSearchInput() {
  clearTimeout(vacationSearchTimer); vacationSearchSequence++;
  if (vacationRequestController) vacationRequestController.abort();
  $('vacationSearchResults').replaceChildren(); $('vacationDetail').replaceChildren();
  const query = $('vacationSearch').value.trim();
  if (normalizeVacationName(query).replace(/\s/g, '').length < 3) { setVacationFeedback('Escribe al menos 3 letras para buscar.'); return; }
  vacationSearchTimer = setTimeout(() => searchVacationPeople(query), 350);
}


// Notification settings
let notificationSettings = {
  enabled: true,
  minutesBefore: 5,
  sound: 'bell'
};

// Current reminder banner
let currentReminder = null;

// PDF state
let pdfImages = [];
let pdfOrientation = 'portrait';
let mergePdfs = [];
let splitPdfFile = null;

// Word to PDF state
let wordFile = null;

// PDF Editor state
let editorPdfBytes = null;
let editorPdfDoc = null;
let editorCurrentPage = 1;
let editorTotalPages = 0;
let editorElements = {}; // Elements per page: { pageNum: [elements] }
let editorScale = 1;
let editorCanvas = null;
let selectedElement = null;



// DOM
const $ = id => document.getElementById(id);
const EGUZ_ALLOWED_EMAIL = 'eguzkine.urrejola@workout-events.com';

async function hasEguzAccess() {
  const stored = await chrome.storage.local.get(['session', 'user']);
  const expiresAt = Number(stored.session?.expires_at || 0);
  return Boolean(stored.session?.access_token && (!expiresAt || expiresAt > Math.floor(Date.now() / 1000)) &&
    String(stored.user?.email || '').trim().toLowerCase() === EGUZ_ALLOWED_EMAIL);
}
const daysList = $('daysList');
const modalOverlay = $('modalOverlay');
const toast = $('toast');

// ============================================
// AUTHENTICATION
// ============================================

async function checkSession() {
  try {
    const stored = await chrome.storage.local.get(['session', 'user']);
    
    if (stored.session && stored.user) {
      const expiresAt = stored.session.expires_at;
      const now = Math.floor(Date.now() / 1000);
      const isExpired = expiresAt && (expiresAt - now < 300);
      
      if (isExpired && stored.session.refresh_token) {
        const refreshed = await refreshSession(stored.session.refresh_token);
        if (refreshed) {
          showMainScreen();
          return;
        } else {
          await clearSession();
          showAuthScreen();
          return;
        }
      }
      
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${stored.session.access_token}`
        }
      });
      
      if (res.ok) {
        session = stored.session;
        currentUser = stored.user;
        showMainScreen();
      } else {
        if (stored.session.refresh_token) {
          const refreshed = await refreshSession(stored.session.refresh_token);
          if (refreshed) {
            const newStored = await chrome.storage.local.get(['session', 'user']);
            session = newStored.session;
            currentUser = newStored.user;
            showMainScreen();
            return;
          }
        }
        await clearSession();
        showAuthScreen();
      }
    } else {
      showAuthScreen();
    }
  } catch (err) {
    console.error('Session check error:', err);
    showAuthScreen();
  }
}

async function refreshSession(refreshToken) {
  if (refreshSessionPromise) return refreshSessionPromise;
  refreshSessionPromise = (async () => {
    console.log('Refreshing session...');
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresh_token: refreshToken })
    });
    
    if (!res.ok) {
      console.log('Refresh failed:', res.status);
      return false;
    }

    const data = await res.json();
    if (!data?.access_token || !data?.refresh_token) return false;
    if (!data.expires_at && data.expires_in) {
      data.expires_at = Math.floor(Date.now() / 1000) + Number(data.expires_in);
    }
    const stored = await chrome.storage.local.get(['user']);
    const refreshedUser = data.user ? {
      id: data.user.id,
      email: data.user.email,
      name: data.user.user_metadata?.name || data.user.email?.split('@')[0] || stored.user?.name
    } : stored.user;
    if (!refreshedUser?.id) return false;

    await chrome.storage.local.set({
      session: data,
      user: refreshedUser
    });
    session = data;
    currentUser = refreshedUser;
    console.log('Session refreshed successfully');
    return true;
  })();
  try {
    return await refreshSessionPromise;
  } catch (err) {
    console.error('Refresh error:', err);
    return false;
  } finally {
    refreshSessionPromise = null;
  }
}

async function saveSession(sessionData, userData) {
  await chrome.storage.local.set({
    session: sessionData,
    user: userData
  });
}

async function clearSession() {
  await chrome.storage.local.remove(['session', 'user']);
  session = null;
  currentUser = null;
}

function showAuthScreen() {
  $('authScreen').style.display = 'flex';
  $('mainScreen').style.display = 'none';
}

async function showMainScreen() {
  $('authScreen').style.display = 'none';
  $('mainScreen').style.display = 'flex';
  chrome.runtime.sendMessage({ type: 'SCAN_GMAIL_PERSONNEL' }).catch(() => {});
  
  viewStartDate = new Date();
  viewStartDate.setHours(0, 0, 0, 0);
  
  if (currentUser) {
    $('userName').textContent = currentUser.name || 'Usuario';
    $('userEmail').textContent = currentUser.email || '';
    $('userAvatar').textContent = (currentUser.name || currentUser.email || 'U')[0].toUpperCase();
  }
  
  await loadNotificationSettings();
  
  try {
    await chrome.runtime.sendMessage({ type: 'START_NOTIFICATION_CHECK' });
  } catch (err) {
    console.log('Could not start notification check:', err);
  }
  
  loadEvents();
}

async function loadNotificationSettings() {
  try {
    const stored = await chrome.storage.local.get(['notificationSettings']);
    if (stored.notificationSettings) {
      notificationSettings = { ...notificationSettings, ...stored.notificationSettings };
    }
    updateNotificationUI();
  } catch (err) {
    console.error('Error loading notification settings:', err);
  }
}

function updateNotificationUI() {
  const toggle = $('notifToggle');
  const minutesSelect = $('notifMinutes');
  const soundSelect = $('notifSound');
  
  if (toggle) toggle.checked = notificationSettings.enabled;
  if (minutesSelect) minutesSelect.value = notificationSettings.minutesBefore;
  if (soundSelect) soundSelect.value = notificationSettings.sound;
}

async function saveNotificationSettings() {
  notificationSettings = {
    enabled: $('notifToggle').checked,
    minutesBefore: parseInt($('notifMinutes').value),
    sound: $('notifSound').value
  };
  
  await chrome.storage.local.set({ notificationSettings });
  scheduleNotifications();
  showToast('Configuración guardada');
}

// Login
async function handleLogin(e) {
  e.preventDefault();
  
  const email = $('loginEmail').value.trim();
  const password = $('loginPassword').value;
  const errorEl = $('loginError');
  const btn = $('btnLogin');
  
  if (!email || !password) {
    showAuthError(errorEl, 'Completa todos los campos');
    return;
  }
  
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Entrando...';
  btn.querySelector('.btn-loader').style.display = 'block';
  errorEl.classList.remove('show');
  
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password })
    });
    
    const data = await res.json();
    
    if (!res.ok) {
      throw new Error(data.error_description || data.message || 'Error al iniciar sesión');
    }
    
    session = data;
    currentUser = {
      id: data.user.id,
      email: data.user.email,
      name: data.user.user_metadata?.name || data.user.email.split('@')[0]
    };
    
    await saveSession(session, currentUser);
    showMainScreen();
    
  } catch (err) {
    showAuthError(errorEl, err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Entrar';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// Register
async function handleRegister(e) {
  e.preventDefault();
  
  const name = $('registerName').value.trim();
  const email = $('registerEmail').value.trim();
  const password = $('registerPassword').value;
  const errorEl = $('registerError');
  const btn = $('btnRegister');
  
  if (!name || !email || !password) {
    showAuthError(errorEl, 'Completa todos los campos');
    return;
  }
  
  if (password.length < 6) {
    showAuthError(errorEl, 'La contraseña debe tener al menos 6 caracteres');
    return;
  }
  
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Creando cuenta...';
  btn.querySelector('.btn-loader').style.display = 'block';
  errorEl.classList.remove('show');
  
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ 
        email, 
        password,
        data: { name }
      })
    });
    
    const data = await res.json();
    
    if (!res.ok) {
      if (data.message?.includes('already registered')) {
        throw new Error('Este email ya está registrado');
      }
      throw new Error(data.error_description || data.message || 'Error al registrar');
    }
    
    if (data.session && data.user) {
      session = data.session;
      currentUser = {
        id: data.user.id,
        email: data.user.email,
        name: data.user.user_metadata?.name || name
      };
      
      await saveSession(session, currentUser);
      showMainScreen();
      showToast('¡Cuenta creada correctamente!');
    } else if (data.user) {
      showAuthError(errorEl, '✓ Cuenta creada. Revisa tu email para confirmarla y luego inicia sesión.');
      setTimeout(() => {
        document.querySelector('[data-tab="login"]').click();
        $('loginEmail').value = email;
      }, 2000);
    } else {
      throw new Error('Respuesta inesperada del servidor');
    }
    
  } catch (err) {
    showAuthError(errorEl, err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Crear Cuenta';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// Logout
async function handleLogout() {
  clearWorkiTasks();
  clearNotasStaff();
  try {
    if (session?.access_token) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${session.access_token}`
        }
      });
    }
  } catch (err) {
    console.log('Logout error:', err);
  }
  
  await clearSession();
  events = {};
  showAuthScreen();
  $('userDropdown').classList.remove('show');
}

function showAuthError(el, msg) {
  el.textContent = msg;
  el.classList.add('show');
}

// ============================================
// SUPABASE API WITH AUTH
// ============================================

async function api(method, body, query = '') {
  if (!session || !session.access_token) {
    const stored = await chrome.storage.local.get(['session']);
    if (stored.session && stored.session.access_token) {
      session = stored.session;
    } else {
      throw new Error('No hay sesión activa. Por favor, inicia sesión de nuevo.');
    }
  }

  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - now < 60 && session.refresh_token) {
    const refreshed = await refreshSession(session.refresh_token);
    if (!refreshed) {
      await handleLogout();
      throw new Error('Sesión expirada. Por favor, inicia sesión de nuevo.');
    }
  }
  
  const url = `${SUPABASE_URL}/rest/v1/calendar_events${query}`;
  const opts = {
    method,
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    }
  };
  if (body) opts.body = JSON.stringify(body);
  
  console.log('API Call:', method, url, body ? JSON.stringify(body) : 'no body');
  
  const res = await fetch(url, opts);
  console.log('API Response:', res.status, res.statusText);
  
  if (!res.ok) {
    const errText = await res.text();
    if (res.status === 401 || res.status === 403) {
      if (session.refresh_token) {
        const refreshed = await refreshSession(session.refresh_token);
        if (refreshed) {
          const newStored = await chrome.storage.local.get(['session']);
          session = newStored.session;
          opts.headers.Authorization = `Bearer ${session.access_token}`;
          const retryRes = await fetch(url, opts);
          if (retryRes.ok) {
            if (method === 'DELETE') return {};
            return retryRes.json();
          }
          console.error('API retry error:', await retryRes.text());
        }
      }
      await handleLogout();
      throw new Error('Sesión expirada. Por favor, inicia sesión de nuevo.');
    }
    console.error('API Error:', errText);
    throw new Error(errText || `Error ${res.status}: ${res.statusText}`);
  }
  if (method === 'DELETE') return {};
  return res.json();
}

// ============================================
// INIT
// ============================================


const UPDATE_NOTICE_KEY = 'agendaStaffUpdateNotice';
const UPDATE_NOTICE_DISMISSED_KEY = 'agendaStaffDismissedUpdateVersion';
const UPDATE_CHECKED_AT_KEY = 'agendaStaffUpdateCheckedAt';
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/detail/agenda-staff/ekcchmladlgpeclelelmiknlhdaknnhj';

function compareExtensionVersions(left, right) {
  const parts = value => String(value || '').replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10) || 0);
  const a = parts(left), b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference) return difference;
  }
  return 0;
}

async function renderExtensionUpdateNotice(update) {
  const banner = $('updateNotice');
  if (!banner || !update?.version) return;
  const stored = await chrome.storage.local.get(UPDATE_NOTICE_DISMISSED_KEY);
  const currentVersion = chrome.runtime.getManifest().version;
  if (stored[UPDATE_NOTICE_DISMISSED_KEY] === update.version) {
    banner.hidden = true;
    return;
  }

  const title = $('updateNoticeTitle');
  const detail = $('updateNoticeDetail');
  const link = $('updateNoticeStoreLink');
  if (update.status === 'available' && compareExtensionVersions(update.version, currentVersion) > 0) {
    title.textContent = 'Nueva versión disponible: v' + update.version;
    detail.textContent = 'Chrome Web Store la instalará automáticamente. Cierra y vuelve a abrir Agenda Staff para que Chrome pueda aplicarla.';
  } else if (update.status === 'installed' && compareExtensionVersions(update.version, currentVersion) <= 0) {
    title.textContent = 'Agenda Staff se ha actualizado a v' + update.version;
    detail.textContent = update.previousVersion
      ? 'Versión anterior: v' + update.previousVersion
      : 'Ya tienes instalada la última versión.';
  } else {
    banner.hidden = true;
    return;
  }

  link.href = CHROME_WEB_STORE_URL;
  banner.dataset.version = update.version;
  banner.hidden = false;
}

async function loadExtensionUpdateNotice() {
  try {
    const stored = await chrome.storage.local.get(UPDATE_NOTICE_KEY);
    await renderExtensionUpdateNotice(stored[UPDATE_NOTICE_KEY]);
  } catch (error) {
    console.debug('No se pudo mostrar el aviso de actualización:', error);
  }
  void checkChromeStoreForUpdate();
}

// Chrome already checks the Web Store periodically. Ask for an immediate check
// at most every six hours when someone opens Agenda Staff, so new releases are
// noticed sooner without repeatedly calling the updater.
async function checkChromeStoreForUpdate() {
  try {
    const stored = await chrome.storage.local.get(UPDATE_CHECKED_AT_KEY);
    if (Date.now() - Number(stored[UPDATE_CHECKED_AT_KEY] || 0) < UPDATE_CHECK_INTERVAL_MS) return;
    await chrome.storage.local.set({ [UPDATE_CHECKED_AT_KEY]: Date.now() });
    const result = await chrome.runtime.requestUpdateCheck();
    if (result?.status === 'update_available' && compareExtensionVersions(result.version, chrome.runtime.getManifest().version) > 0) {
      const update = { status: 'available', version: result.version, detectedAt: Date.now() };
      await chrome.storage.local.set({ [UPDATE_NOTICE_KEY]: update });
      await renderExtensionUpdateNotice(update);
    }
  } catch (error) {
    console.debug('No se pudo comprobar si hay una actualización en Chrome Web Store:', error);
  }
}

async function dismissExtensionUpdateNotice() {
  const banner = $('updateNotice');
  const version = banner?.dataset.version;
  if (version) await chrome.storage.local.set({ [UPDATE_NOTICE_DISMISSED_KEY]: version });
  if (banner) banner.hidden = true;
}

if (chrome.runtime.onUpdateAvailable) {
  chrome.runtime.onUpdateAvailable.addListener(details => {
    const update = { status: 'available', version: details.version, detectedAt: Date.now() };
    void chrome.storage.local.set({ [UPDATE_NOTICE_KEY]: update });
    void renderExtensionUpdateNotice(update);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  void loadExtensionUpdateNotice();
  console.log('AGENDA STAFF v5.23.20 iniciado...');
  
  // Configure PDF.js worker after library is loaded
  if (typeof pdfjsLib !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf.worker.min.js');
    console.log('PDF.js worker configured');
  } else {
    console.log('PDF.js library not loaded - PDF preview will use placeholder');
  }
  
  checkSession();
  setupListeners();
});

// Event Listeners
function setupListeners() {
  // Auth tabs
  document.querySelectorAll('.auth-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      
      if (tab.dataset.tab === 'login') {
        $('loginForm').style.display = 'block';
        $('registerForm').style.display = 'none';
      } else {
        $('loginForm').style.display = 'none';
        $('registerForm').style.display = 'block';
      }
    });
  });
  
  // Auth forms
  $('loginForm').addEventListener('submit', handleLogin);
  $('registerForm').addEventListener('submit', handleRegister);
  
  $('btnDismissUpdate').addEventListener('click', dismissExtensionUpdateNotice);

  // User menu
  $('btnUser').addEventListener('click', (e) => {
    e.stopPropagation();
    $('userDropdown').classList.toggle('show');
  });
  
  document.addEventListener('click', () => {
    $('userDropdown').classList.remove('show');
  });
  
  $('btnLogout').addEventListener('click', handleLogout);

  const eguzButton = $('btnToggleEguz');
  const eguzLabel = $('eguzToggleLabel');
  const refreshEguzToggle = async () => {
    const allowed = await hasEguzAccess();
    eguzButton.hidden = !allowed;
    if (!allowed) return;
    const stored = await chrome.storage.sync.get({ enabled: false });
    eguzButton.setAttribute('aria-pressed', String(Boolean(stored.enabled)));
    eguzLabel.textContent = stored.enabled ? 'Eguz está activado' : 'Eguz está desactivado';
    eguzButton.title = stored.enabled ? 'Desactivar Eguz en las páginas' : 'Activar Eguz en las páginas';
  };
  void refreshEguzToggle();
  eguzButton.addEventListener('click', async () => {
    if (!await hasEguzAccess()) return;
    const stored = await chrome.storage.sync.get({ enabled: false });
    await chrome.storage.sync.set({ enabled: !stored.enabled });
    await refreshEguzToggle();
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if ((areaName === 'sync' && changes.enabled) ||
        (areaName === 'local' && (changes.user || changes.session))) {
      void refreshEguzToggle();
    }
  });
  
  // Add event button
  $('btnAddEvent').addEventListener('click', () => openModal());
  
  // Screenshot button
  $('btnScreenshot').addEventListener('click', startScreenshot);
  
  // Toggle calendar visibility
  $('btnToggleCal').addEventListener('click', () => {
    document.querySelector('.mini-calendar').classList.toggle('hidden');
  });
  
  // Modal buttons
  $('btnCloseModal').addEventListener('click', closeModal);
  $('btnCancel').addEventListener('click', closeModal);
  modalOverlay.addEventListener('click', e => {
    if (e.target === modalOverlay) closeModal();
  });
  
  // Form submit
  $('eventForm').addEventListener('submit', handleSubmit);
  
  // Calendar navigation
  $('btnPrevMonth').addEventListener('click', () => {
    calDate.setMonth(calDate.getMonth() - 1);
    renderCal();
  });
  $('btnNextMonth').addEventListener('click', () => {
    calDate.setMonth(calDate.getMonth() + 1);
    renderCal();
  });
  $('btnToday').addEventListener('click', () => {
    calDate = new Date();
    renderCal();
  });
  
  // Event delegation for days list (clicks)
  daysList.addEventListener('click', handleDaysClick);
  
  // Vacation lookup
  $('btnVacations').addEventListener('click', openVacationModal);
  $('btnVacationConnect').addEventListener('click', authorizeVacationAccess);
  $('closeVacationModal').addEventListener('click', closeVacationModal);
  $('vacationModal').addEventListener('click', event => {
    if (event.target === $('vacationModal')) closeVacationModal();
  });
  $('vacationSearch').addEventListener('input', handleVacationSearchInput);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('vacationModal').classList.contains('show')) closeVacationModal();
  });
  
  $('closeSettings').addEventListener('click', () => {
    $('settingsModal').classList.remove('show');
  });
  
  $('notifToggle').addEventListener('change', saveNotificationSettings);
  $('notifMinutes').addEventListener('change', saveNotificationSettings);
  $('notifSound').addEventListener('change', saveNotificationSettings);
  
  $('btnTestNotif').addEventListener('click', testNotification);
  
  // Reminder banner buttons
  $('btnReminderDone').addEventListener('click', dismissReminder);
  $('btnReminderSnooze5').addEventListener('click', () => snoozeReminder(5));
  $('btnReminderSnooze15').addEventListener('click', () => snoozeReminder(15));
  
  // PDF Converter
  setupPdfListeners();
  
  // Signatures Manager
  setupSignatureListeners();
  // Drag events
  daysList.addEventListener('dragstart', handleDragStart);
  daysList.addEventListener('dragend', handleDragEnd);
  daysList.addEventListener('dragover', handleDragOver);
  daysList.addEventListener('dragleave', handleDragLeave);
  daysList.addEventListener('drop', handleDrop);
  
  // Calendar click and tooltip
  const calGrid = $('calGrid');
  calGrid.addEventListener('click', handleCalClick);
  calGrid.addEventListener('pointerenter', handleCalHover, true);
  calGrid.addEventListener('pointerleave', handleCalLeave, true);
}

// Handle calendar day hover (tooltip)
let currentTooltipDay = null;
let lastCalClick = { date: null, time: 0 };

function handleCalHover(e) {
  const day = e.target.closest('.cal-day');
  if (!day || day === currentTooltipDay) return;
  
  currentTooltipDay = day;
  
  const count = parseInt(day.dataset.count) || 0;
  if (count === 0) return;
  
  const tip = day.dataset.tip || '';
  if (!tip) return;
  
  const items = tip.split('||').filter(t => t);
  if (items.length === 0) return;
  
  const tooltip = $('calTip');
  tooltip.innerHTML = items.map(item => `<div class="tip-item">${esc(item)}</div>`).join('');
  
  const rect = day.getBoundingClientRect();
  tooltip.style.left = (rect.left + rect.width / 2) + 'px';
  tooltip.style.top = (rect.top - 8) + 'px';
  tooltip.style.transform = 'translate(-50%, -100%)';
  tooltip.classList.add('show');
}

function handleCalLeave(e) {
  const day = e.target.closest('.cal-day');
  if (!day) return;
  currentTooltipDay = null;
  $('calTip').classList.remove('show');
}

function handleCalClick(e) {
  const day = e.target.closest('.cal-day');
  if (!day) return;
  
  const targetDate = day.dataset.date;
  const now = Date.now();
  
  // Check for double click (within 300ms on same date)
  if (lastCalClick.date === targetDate && now - lastCalClick.time < 300) {
    // Double click - open modal to add event
    lastCalClick = { date: null, time: 0 };
    openModal(null, targetDate);
  } else {
    // Single click - navigate to the day
    lastCalClick = { date: targetDate, time: now };
    navigateToDate(targetDate);
  }
}

// Navigate to a specific date in the days list
function navigateToDate(targetDate) {
  const target = new Date(targetDate + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const rangeStart = new Date(viewStartDate);
  rangeStart.setHours(0, 0, 0, 0);
  const rangeEnd = new Date(rangeStart);
  rangeEnd.setDate(rangeEnd.getDate() + VISIBLE_DAYS);
  
  const isInRange = target >= rangeStart && target < rangeEnd;
  
  if (!isInRange) {
    // Set view start to show the target date
    // For past dates, start from the target date itself
    // For future dates, start a few days before
    viewStartDate = new Date(target);
    if (target >= today) {
      viewStartDate.setDate(viewStartDate.getDate() - 3);
    }
    viewStartDate.setHours(0, 0, 0, 0);
    
    renderDays();
  }
  
  document.querySelectorAll('.day-row.highlighted').forEach(el => {
    el.classList.remove('highlighted');
  });
  
  // Calculate if this day is in the "open by default" range
  const daysFromToday = Math.floor((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const isOpenByDefault = daysFromToday >= 0 && daysFromToday <= 2;
  
  // Expand the day we're navigating to
  if (isOpenByDefault) {
    // For days open by default, remove from collapsed if present
    if (collapsed.has(targetDate)) {
      collapsed.delete(targetDate);
      renderDays();
    }
  } else {
    // For days collapsed by default, add to manuallyExpanded
    if (!manuallyExpanded.has(targetDate)) {
      manuallyExpanded.add(targetDate);
      renderDays();
    }
  }
  
  setTimeout(() => {
    const dayRow = document.querySelector(`.day-row[data-date="${targetDate}"]`);
    if (dayRow) {
      dayRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      dayRow.classList.add('highlighted');
      
      setTimeout(() => {
        dayRow.classList.remove('highlighted');
      }, 2000);
    }
  }, 100);
}

function handleDaysClick(e) {
  const expandBtn = e.target.closest('.btn-expand');
  if (expandBtn) {
    const evtId = expandBtn.dataset.id;
    if (expandedEvents.has(evtId)) {
      expandedEvents.delete(evtId);
    } else {
      expandedEvents.add(evtId);
    }
    renderDays();
    return;
  }
  
  const completeBtn = e.target.closest('.btn-complete');
  if (completeBtn) {
    const id=completeBtn.dataset.id;
    toggleCompleted(id);
    return;
  }
  
  const dayHeader = e.target.closest('.day-header');
  if (dayHeader) {
    const dayRow = dayHeader.closest('.day-row');
    const dateKey = dayRow.dataset.date;
    
    // Determine if this day is in the "open by default" range (today + 2 days)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateObj = new Date(dateKey + 'T00:00:00');
    const daysFromToday = Math.floor((dateObj.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    const isOpenByDefault = daysFromToday >= 0 && daysFromToday <= 2;
    
    if (isOpenByDefault) {
      // For days that are open by default: use collapsed set
      if (collapsed.has(dateKey)) {
        collapsed.delete(dateKey);
      } else {
        collapsed.add(dateKey);
      }
    } else {
      // For days that are collapsed by default: use manuallyExpanded set
      if (manuallyExpanded.has(dateKey)) {
        manuallyExpanded.delete(dateKey);
      } else {
        manuallyExpanded.add(dateKey);
      }
    }
    renderDays();
    return;
  }
  
  const editBtn = e.target.closest('.btn-edit');
  if (editBtn) {
    openModal(editBtn.dataset.id);
    return;
  }
  
  const delBtn = e.target.closest('.btn-del');
  if (delBtn) {
    deleteEvent(delBtn.dataset.id);
    return;
  }
}

async function toggleCompleted(id) {
  let evt = null;
  let evtDate = null;
  for (const d in events) {
    const found = events[d].find(e => e.id === id);
    if (found) { evt = found; evtDate = d; break; }
  }
  
  if (!evt) return;
  
  const newStatus = !evt.completed;
  
  try {
    setStatus('sync', 'Actualizando...');
    await api('PATCH', { completed: newStatus }, `?id=eq.${id}`);
    evt.completed = newStatus;
    setStatus('ok', 'Sincronizado');
    renderDays();
    renderCal();
    
    // Re-schedule notifications (excludes completed events)
    scheduleNotifications();
    
    showToast(newStatus ? 'Tarea completada' : 'Tarea pendiente');
  } catch (err) {
    console.error(err);
    setStatus('err', 'Error');
    showToast('Error al actualizar');
  }
}

// Drag & Drop
function handleDragStart(e) {
  const row = e.target.closest('.event-row');
  if (!row) return;
  dragId = row.dataset.id;
  dragDate = row.dataset.date;
  row.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
}

function handleDragEnd(e) {
  const row = e.target.closest('.event-row');
  if (row) row.classList.remove('dragging');
  document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
  dragId = null;
  dragDate = null;
}

function handleDragOver(e) {
  e.preventDefault();
  const dayRow = e.target.closest('.day-row');
  if (dayRow) dayRow.classList.add('drag-over');
}

function handleDragLeave(e) {
  const dayRow = e.target.closest('.day-row');
  if (dayRow) dayRow.classList.remove('drag-over');
}

async function handleDrop(e) {
  e.preventDefault();
  const dayRow = e.target.closest('.day-row');
  if (!dayRow) return;
  
  dayRow.classList.remove('drag-over');
  const newDate = dayRow.dataset.date;
  
  if (!dragId || !dragDate || dragDate === newDate) return;
  
  try {
    setStatus('sync', 'Moviendo...');
    await api('PATCH', { date: newDate }, `?id=eq.${dragId}`);
    
    const oldList = events[dragDate] || [];
    const idx = oldList.findIndex(ev => ev.id === dragId);
    if (idx !== -1) {
      const [evt] = oldList.splice(idx, 1);
      evt.date = newDate;
      if (!events[newDate]) events[newDate] = [];
      events[newDate].push(evt);
      if (oldList.length === 0) delete events[dragDate];
    }
    
    setStatus('ok', 'Sincronizado');
    renderDays();
    renderCal();
    showToast('Evento movido');
  } catch (err) {
    console.error(err);
    setStatus('err', 'Error');
    showToast('Error al mover');
  }
}

// Render Days List
function renderDays() {
  const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 
                       'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  let html = '';
  
  for (let i = 0; i < VISIBLE_DAYS; i++) {
    const date = new Date(viewStartDate);
    date.setDate(date.getDate() + i);
    const key = fmtDate(date);
    const list = events[key] || [];
    const isToday = date.getTime() === today.getTime();
    
    // Calculate days from today (0 = today, 1 = tomorrow, etc.)
    const daysFromToday = Math.floor((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    const isOpenByDefault = daysFromToday >= 0 && daysFromToday <= 2;
    
    // Logic: Today + next 2 days are open by default (user can collapse them)
    // Other days are collapsed by default (user can expand them via manuallyExpanded)
    let isCol;
    if (isOpenByDefault) {
      isCol = collapsed.has(key);
    } else {
      isCol = !manuallyExpanded.has(key);
    }
    
    html += `
      <div class="day-row ${isToday ? 'today' : ''} ${isCol ? 'collapsed' : ''} ${list.length === 0 ? 'no-events' : ''}" data-date="${key}">
        <div class="day-header">
          <div class="day-date">
            <div class="day-name">${isToday ? 'HOY' : dayNames[date.getDay()]}</div>
            <div class="day-num">${date.getDate()} ${monthNames[date.getMonth()]}</div>
          </div>
          <div class="day-info">
            <span class="day-count">${list.length} evento${list.length !== 1 ? 's' : ''}</span>
            <div class="day-dots">
              ${list.slice(0, 4).map(ev => `<span class="day-dot ${ev.completed ? 'completed' : ''}" style="background:${ev.completed ? '#86efac' : ev.color}"></span>`).join('')}
            </div>
          </div>
          <div class="day-toggle">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </div>
        </div>
        <div class="day-events">
          ${list.length > 0 ? list.map(ev => {
            const isExpanded = expandedEvents.has(ev.id);
            const isOwn = ev.user_id === currentUser.id;
            const publicBadge = ev.is_public ? '<span class="event-public">🌍 Público</span>' : '';
            const authorName = !isOwn && ev.user_name ? `<span class="event-author">por ${esc(ev.user_name)}</span>` : '';
            return `
            <div class="event-row ${ev.completed ? 'completed' : ''} ${!isOwn ? 'shared-event' : ''}" draggable="${isOwn}" data-id="${ev.id}" data-date="${ev.date}">
              <span class="event-color ${ev.completed ? 'completed' : ''}" style="background:${ev.completed ? '#86efac' : ev.color}"></span>
              <div class="event-content">
                <div class="event-title">${ev.completed ? '✓ ' : ''}${esc(ev.title)}${publicBadge}${authorName}</div>
                ${ev.time ? `<div class="event-time">${fmtTime(ev.time)}</div>` : ''}
                ${isExpanded && ev.description ? `<div class="event-details">${esc(ev.description)}</div>` : ''}
              </div>
              <div class="event-btns">
                <button class="evt-btn btn-expand" data-id="${ev.id}" title="${isExpanded ? 'Ocultar detalles' : 'Ver detalles'}">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="transform: ${isExpanded ? 'rotate(180deg)' : 'rotate(0)'}">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
                ${isOwn ? `
                <button class="evt-btn btn-complete" data-id="${ev.id}" title="${ev.completed ? 'Desmarcar' : 'Completar'}">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                </button>
                <button class="evt-btn btn-edit" data-id="${ev.id}" title="Editar">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </button>
                <button class="evt-btn del btn-del" data-id="${ev.id}" title="Eliminar">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                  </svg>
                </button>
                ` : ''}
              </div>
            </div>
          `}).join('') : '<div class="no-events">Sin eventos</div>'}
        </div>
      </div>
    `;
  }
  
  daysList.innerHTML = html;
}

// Render Mini Calendar
function renderCal() {
  const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 
                       'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  
  $('calMonth').textContent = `${monthNames[calDate.getMonth()]} ${calDate.getFullYear()}`;
  
  const year = calDate.getFullYear();
  const month = calDate.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  
  let start = first.getDay();
  start = start === 0 ? 6 : start - 1;
  
  const days = last.getDate();
  const prev = new Date(year, month, 0).getDate();
  
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  let html = '';
  
  // Prev month days
  for (let i = start - 1; i >= 0; i--) {
    const d = prev - i;
    const dt = new Date(year, month - 1, d);
    const key = fmtDate(dt);
    const evts = events[key] || [];
    const tooltip = evts.map(e => `${e.completed ? '✓ ' : ''}${e.time ? fmtTime(e.time)+' ' : ''}${e.title}`).join('||');
    html += `<div class="cal-day other ${evts.length === 0 ? 'empty' : ''}" data-date="${key}" data-tip="${esc(tooltip)}" data-count="${evts.length}">${d}
      <div class="cal-dots">${evts.slice(0, 3).map(e => `<span class="cal-dot ${e.completed ? 'completed' : ''}" style="background:${e.completed ? '#86efac' : e.color}"></span>`).join('')}</div>
    </div>`;
  }
  
  // Current month
  for (let d = 1; d <= days; d++) {
    const dt = new Date(year, month, d);
    const key = fmtDate(dt);
    const evts = events[key] || [];
    const isToday = dt.getTime() === today.getTime();
    const tooltip = evts.map(e => `${e.completed ? '✓ ' : ''}${e.time ? fmtTime(e.time)+' ' : ''}${e.title}`).join('||');
    html += `<div class="cal-day ${isToday ? 'today' : ''} ${evts.length === 0 ? 'empty' : ''}" data-date="${key}" data-tip="${esc(tooltip)}" data-count="${evts.length}">${d}
      <div class="cal-dots">${evts.slice(0, 3).map(e => `<span class="cal-dot ${e.completed ? 'completed' : ''}" style="background:${e.completed ? '#86efac' : e.color}"></span>`).join('')}</div>
    </div>`;
  }
  
  // Next month
  const rem = 42 - (start + days);
  for (let d = 1; d <= rem; d++) {
    const dt = new Date(year, month + 1, d);
    const key = fmtDate(dt);
    const evts = events[key] || [];
    const tooltip = evts.map(e => `${e.completed ? '✓ ' : ''}${e.time ? fmtTime(e.time)+' ' : ''}${e.title}`).join('||');
    html += `<div class="cal-day other ${evts.length === 0 ? 'empty' : ''}" data-date="${key}" data-tip="${esc(tooltip)}" data-count="${evts.length}">${d}
      <div class="cal-dots">${evts.slice(0, 3).map(e => `<span class="cal-dot ${e.completed ? 'completed' : ''}" style="background:${e.completed ? '#86efac' : e.color}"></span>`).join('')}</div>
    </div>`;
  }
  
  $('calGrid').innerHTML = html;
}

// Modal
function openModal(id = null, date = null) {
  editingId = id;
  
  if (id) {
    let evt = null;
    for (const d in events) {
      const found = events[d].find(e => e.id === id);
      if (found) { evt = found; break; }
    }
    
    if (evt) {
      $('modalTitle').textContent = 'Editar Evento';
      $('inputTitle').value = evt.title;
      $('inputDate').value = evt.date;
      $('inputTime').value = evt.time || '';
      $('inputDesc').value = evt.description || '';
      $('inputPublic').checked = evt.is_public || false;
      
      const radio = document.querySelector(`input[name="color"][value="${evt.color}"]`);
      if (radio) radio.checked = true;
    }
  } else {
    $('modalTitle').textContent = 'Nuevo Evento';
    $('inputTitle').value = '';
    $('inputDate').value = date || fmtDate(new Date());
    $('inputTime').value = '';
    $('inputDesc').value = '';
    $('inputPublic').checked = false;
    $('c1').checked = true;
  }
  
  modalOverlay.classList.add('show');
  $('inputTitle').focus();
}

function closeModal() {
  modalOverlay.classList.remove('show');
  editingId = null;
}

// Handle form submit
async function handleSubmit(e) {
  e.preventDefault();
  
  const title = $('inputTitle').value.trim();
  const date = $('inputDate').value;
  const time = $('inputTime').value;
  const desc = $('inputDesc').value.trim();
  const color = document.querySelector('input[name="color"]:checked').value;
  const isPublic = $('inputPublic').checked;
  
  if (!title || !date) {
    showToast('Título y fecha requeridos');
    return;
  }
  
  try {
    setStatus('sync', 'Guardando...');
    
    if (editingId) {
      let oldDate = null;
      let oldCompleted = false;
      for (const d in events) {
        const found = events[d].find(e => e.id === editingId);
        if (found) { oldDate = d; oldCompleted = found.completed; break; }
      }
      
      await api('PATCH', { title, date, time: time || null, description: desc || null, color, is_public: isPublic, user_name: currentUser.name }, `?id=eq.${editingId}`);
      
      if (oldDate) {
        events[oldDate] = events[oldDate].filter(e => e.id !== editingId);
        if (events[oldDate].length === 0) delete events[oldDate];
      }
      if (!events[date]) events[date] = [];
      events[date].push({ id: editingId, title, date, time, description: desc, color, completed: oldCompleted, is_public: isPublic, user_id: currentUser.id, user_name: currentUser.name });
      
      showToast('Evento actualizado');
    } else {
      if (!currentUser || !currentUser.id) {
        throw new Error('Usuario no identificado. Por favor, recarga la página.');
      }
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
      console.log('Creating event with user_id:', currentUser.id);
      await api('POST', { id, title, date, time: time || null, description: desc || null, color, completed: false, user_id: currentUser.id, user_name: currentUser.name, is_public: isPublic });
      
      if (!events[date]) events[date] = [];
      events[date].push({ id, title, date, time, description: desc, color, completed: false, is_public: isPublic, user_id: currentUser.id, user_name: currentUser.name });
      
      showToast('Evento creado');
    }
    
    setStatus('ok', 'Sincronizado');
    closeModal();
    renderDays();
    renderCal();
    
    // Schedule notifications for upcoming events
    scheduleNotifications();
  } catch (err) {
    console.error('Error al guardar evento:', err);
    setStatus('err', 'Error');
    showToast('Error: ' + (err.message || 'Error al guardar'));
  }
}

// Delete
async function deleteEvent(id) {
  if (!confirm('¿Eliminar este evento?')) return;
  
  try {
    setStatus('sync', 'Eliminando...');
    await api('DELETE', null, `?id=eq.${id}`);
    
    for (const d in events) {
      events[d] = events[d].filter(e => e.id !== id);
      if (events[d].length === 0) delete events[d];
    }
    
    setStatus('ok', 'Sincronizado');
    renderDays();
    renderCal();
    showToast('Evento eliminado');
  } catch (err) {
    console.error(err);
    setStatus('err', 'Error');
    showToast('Error al eliminar');
  }
}

// Load Events
/* Tareas privadas de Workí: independientes del calendario, con RLS en Supabase. */
let workiTasksSequence=0;
let workiTasksOwner=null;
function clearWorkiTasks(){
  ++workiTasksSequence;
  workiTasksOwner=null;
  const section=$('workiTasks');
  if(section){section.hidden=true;$('workiTasksList').replaceChildren();$('workiTasksCount').textContent='0';}
}
async function refreshWorkiTasks(userId=currentUser?.id){
  const section=$('workiTasks'),list=$('workiTasksList');
  if(!section||!list||!userId||!session||!window.WorkiDudas){clearWorkiTasks();return;}
  if(workiTasksOwner!==userId){clearWorkiTasks();workiTasksOwner=userId;}
  const seq=++workiTasksSequence;
  const valid=()=>seq===workiTasksSequence&&currentUser?.id===userId&&!!session;
  try{
    const allowed=await window.WorkiDudas.isAdmin();
    if(!valid())return;
    if(!allowed){clearWorkiTasks();return;}
    const rows=await window.WorkiDudas.list();
    if(!valid())return;
    const pending=rows.filter(q=>q.status==='pendiente'||q.status==='en_desarrollo');
    $('workiTasksCount').textContent=String(pending.length);
    list.replaceChildren();
    for(const q of pending){
      const row=document.createElement('div');row.className='worki-task-row';
      const text=document.createElement('div');text.className='worki-task-text';
      const title=document.createElement('span');title.textContent=q.question;
      const status=document.createElement('small');status.textContent=q.status==='en_desarrollo'?'En desarrollo':'Pendiente';
      text.append(title,status);
      const button=document.createElement('button');button.type='button';button.className='worki-task-done';button.title='Marcar como resuelta';button.setAttribute('aria-label','Marcar como resuelta: '+q.question);button.textContent='✓';
      button.addEventListener('click',async()=>{
        if(button.disabled||currentUser?.id!==userId)return;
        button.disabled=true;
        try{
          await window.WorkiDudas.setStatus([q.id],'resuelta');
          if(currentUser?.id===userId){showToast('Duda de Workí resuelta');await refreshWorkiTasks(userId);}
        }catch(e){if(currentUser?.id===userId){showToast(e.message||'No se pudo resolver la duda');button.disabled=false;}}
      });
      row.append(text,button);list.append(row);
    }
    if(!pending.length){const empty=document.createElement('p');empty.className='worki-task-empty';empty.textContent='No hay dudas pendientes.';list.append(empty);}
    section.hidden=false;
  }catch(e){if(valid()){clearWorkiTasks();console.warn('Workí: no se pudieron cargar las tareas privadas',e);}}
}

/* Notas Staff: notas compartidas del equipo (Guardia). Todos leen, escriben, tachan y borran. */
let notasStaffSequence=0;
let notasStaffTimer=null;
let notasStaffBound=false;
function clearNotasStaff(){
  ++notasStaffSequence;
  clearInterval(notasStaffTimer);notasStaffTimer=null;
  const section=$('notasStaff');
  if(section){section.hidden=true;$('notasStaffList').replaceChildren();$('notasStaffCount').textContent='0';}
}
function formatNotaDate(iso){
  const d=new Date(iso),now=new Date();
  const time=d.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
  const yest=new Date(now);yest.setDate(now.getDate()-1);
  if(d.toDateString()===now.toDateString())return 'hoy '+time;
  if(d.toDateString()===yest.toDateString())return 'ayer '+time;
  return d.toLocaleDateString('es-ES',{day:'numeric',month:'short'})+' '+time;
}
function shortAuthor(a){const s=String(a||'');return s.includes('@')?s.split('@')[0]:s||'Alguien';}
function bindNotasStaff(){
  if(notasStaffBound)return;
  const form=$('notasStaffForm'),input=$('notasStaffInput');
  if(!form||!input)return;
  notasStaffBound=true;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const btn=form.querySelector('button');
    if(btn.disabled||!input.value.trim())return;
    btn.disabled=true;
    try{await window.NotasStaff.add(input.value);input.value='';await refreshNotasStaff();}
    catch(e){showToast(e.message||'No se pudo guardar la nota');}
    finally{btn.disabled=false;input.focus();}
  });
}
async function refreshNotasStaff(userId=currentUser?.id,purge=false){
  const section=$('notasStaff'),list=$('notasStaffList');
  if(!section||!list||!userId||!session||!window.NotasStaff){clearNotasStaff();return;}
  bindNotasStaff();
  const seq=++notasStaffSequence;
  const valid=()=>seq===notasStaffSequence&&currentUser?.id===userId&&!!session;
  try{
    if(purge)await window.NotasStaff.purge();
    const rows=await window.NotasStaff.list();
    if(!valid())return;
    $('notasStaffCount').textContent=String(rows.filter(n=>!n.hecho).length);
    list.replaceChildren();
    for(const n of rows){
      const important=window.NotasStaff.isImportant(n.texto);
      const row=document.createElement('div');row.className='worki-task-row notas-staff-row'+(n.hecho?' is-done':'')+(important?' is-important':'');
      const check=document.createElement('button');check.type='button';check.className='notas-staff-check';
      check.textContent=n.hecho?'✓':'';check.title=n.hecho?'Desmarcar':'Marcar como hecha';
      check.setAttribute('aria-pressed',String(!!n.hecho));check.setAttribute('aria-label',(n.hecho?'Desmarcar: ':'Marcar como hecha: ')+n.texto);
      const text=document.createElement('div');text.className='worki-task-text';
      const body=document.createElement('span');body.className='notas-staff-text';body.textContent=n.texto;
      const meta=document.createElement('small');
      meta.textContent=shortAuthor(n.autor)+' · '+formatNotaDate(n.created_at)+(n.hecho&&n.hecho_por?' · hecha por '+shortAuthor(n.hecho_por):'')+(important?' · fija':'');
      text.append(body,meta);
      const del=document.createElement('button');del.type='button';del.className='notas-staff-del';del.textContent='×';del.title='Borrar nota';del.setAttribute('aria-label','Borrar nota: '+n.texto);
      check.addEventListener('click',async()=>{check.disabled=true;try{await window.NotasStaff.setDone(n.id,!n.hecho);await refreshNotasStaff(userId);}catch(e){showToast(e.message);check.disabled=false;}});
      del.addEventListener('click',async()=>{
        if(del.dataset.confirm!=='1'){del.dataset.confirm='1';del.textContent='¿Borrar?';del.classList.add('is-confirm');setTimeout(()=>{if(del.isConnected){del.dataset.confirm='';del.textContent='×';del.classList.remove('is-confirm');}},3000);return;}
        del.disabled=true;try{await window.NotasStaff.remove(n.id);showToast('Nota borrada');await refreshNotasStaff(userId);}catch(e){showToast(e.message);del.disabled=false;}
      });
      row.append(check,text,del);list.append(row);
    }
    if(!rows.length){const empty=document.createElement('p');empty.className='worki-task-empty';empty.textContent='No hay notas. Escribe la primera arriba.';list.append(empty);}
    section.hidden=false;
    if(!notasStaffTimer)notasStaffTimer=setInterval(()=>{if(!document.hidden&&document.activeElement!==$('notasStaffInput'))void refreshNotasStaff();},60000);
  }catch(e){if(valid()){clearNotasStaff();console.warn('Notas Staff: no disponibles (¿falta ejecutar supabase/notas_staff.sql?)',e);}}
}

// Aviso de las 18:30: abre y resalta la caja de Notas Staff si el panel está abierto.
chrome.runtime?.onMessage?.addListener(message=>{
  if(message?.type!=='NOTAS_STAFF_REMINDER')return;
  void refreshNotasStaff().then(()=>{
    const section=$('notasStaff');if(!section||section.hidden)return;
    section.querySelector('details').open=true;
    section.scrollIntoView({behavior:'smooth',block:'start'});
    section.classList.remove('is-reminder');void section.offsetWidth;section.classList.add('is-reminder');
  });
});

async function loadEvents() {
  if (!session || !currentUser) {
    console.log('No session, skipping load');
    return;
  }
  
  try {
    setStatus('sync', 'Cargando...');
    
    // Load events: own events OR public events from others
    const query = `?select=*&or=(user_id.eq.${currentUser.id},is_public.eq.true)&order=date.asc&order=time.asc`;
    const loadingUserId=currentUser.id;
    const data = await api('GET', null, query);
    void refreshWorkiTasks(loadingUserId);
    void refreshNotasStaff(loadingUserId, true);
    if(!currentUser || currentUser.id!==loadingUserId)return;
    
    events = {};
    const eventsList = [];
    
    if (data && data.length > 0) {
      data.forEach(ev => {
        if (!events[ev.date]) events[ev.date] = [];
        events[ev.date].push({
          id: ev.id,
          title: ev.title,
          date: ev.date,
          time: ev.time,
          description: ev.description,
          color: ev.color,
          completed: ev.completed || false,
          is_public: ev.is_public || false,
          user_id: ev.user_id,
          user_name: ev.user_name && ev.user_name !== 'Usuario' ? ev.user_name : null
        });
        
        // Add to flat list for notifications (only own events with time AND NOT completed)
        if (ev.user_id === currentUser.id && ev.time && !ev.completed) {
          eventsList.push(ev);
        }
      });
    }
    
    setStatus('ok', 'Sincronizado');
    renderDays();
    renderCal();
    
    // Schedule notifications for upcoming events (excludes completed)
    scheduleNotifications(eventsList);
  } catch (err) {
    console.error('Load error:', err);
    setStatus('err', 'Error');
    showToast('Error de conexión: ' + err.message);
    
    if (err.message.includes('expirada') || err.message.includes('401') || err.message.includes('403')) {
      handleLogout();
    }
  }
}

// Schedule notifications - ONLY for events that are NOT completed
function scheduleNotifications(eventsList) {
  if (!eventsList) {
    // Build events list from current events (exclude completed)
    eventsList = [];
    for (const date in events) {
      events[date].forEach(ev => {
        // Only include own events with time AND NOT completed
        if (ev.user_id === currentUser?.id && ev.time && !ev.completed) {
          eventsList.push(ev);
        }
      });
    }
  }
  
  chrome.runtime.sendMessage({
    type: 'SCHEDULE_NOTIFICATIONS',
    events: eventsList
  });
}

// Test notification
function testNotification() {
  chrome.runtime.sendMessage({
    type: 'TEST_NOTIFICATION',
    title: 'Prueba de notificación 📅'
  });
  showToast('Notificación de prueba enviada');
}

// Show reminder banner
function showReminderBanner(event) {
  currentReminder = event;
  const banner = $('reminderBanner');
  
  $('reminderTitle').textContent = event.title;
  $('reminderTime').textContent = event.time ? fmtTime(event.time) : '';
  
  banner.classList.add('show');
}

// Dismiss reminder
function dismissReminder() {
  $('reminderBanner').classList.remove('show');
  currentReminder = null;
}

// Snooze reminder
function snoozeReminder(minutes) {
  if (currentReminder) {
    chrome.runtime.sendMessage({
      type: 'SCHEDULE_NOTIFICATIONS',
      events: [{
        ...currentReminder,
        id: `snooze_${Date.now()}`
      }]
    });
    showToast(`Recordatorio pospuesto ${minutes} minutos`);
  }
  dismissReminder();
}

// ============================================
// PDF TOOLS
// ============================================

function setupPdfListeners() {
  // Null-safe helper: add event listener only if element exists
  const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };
  
  // Open PDF modal
  on('btnPdf', 'click', openFullPdfEditor);
  on('closePdfModal', 'click', closePdfModal);
  
  // PDF Editor (simplified - no tabs)
  on('pdfEditorUpload', 'click', () => { const f = $('editorFileInput'); if (f) f.click(); });
  on('editorFileInput', 'change', handleEditorFileSelect);
  const upload = $('pdfEditorUpload');
  if (upload) {
    upload.addEventListener('dragover', (e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); });
    upload.addEventListener('dragleave', (e) => e.currentTarget.classList.remove('drag-over'));
    upload.addEventListener('drop', handleEditorDrop);
  }
  on('btnAddText', 'click', () => addTextToPdf());
  on('btnAddImage', 'click', () => addImageToPdf());
  on('btnAddSignature', 'click', () => addSignatureToPdf());
  on('btnClearEditor', 'click', clearPdfEditor);
  on('btnPrevPage', 'click', () => navigateEditorPage(-1));
  on('btnNextPage', 'click', () => navigateEditorPage(1));
  on('btnSavePdf', 'click', saveEditedPdf);
  on('btnOpenFullEditor', 'click', openFullPdfEditor);
}

function openPdfModal() {
  // Show the modal in fullscreen mode (occupy entire sidepanel)
  $('pdfModal').classList.add('show', 'fullscreen');
  
  // Hide header, calendar and days list when modal is open
  document.querySelector('.header').style.display = 'none';
  document.querySelector('.days-section').style.display = 'none';
  document.querySelector('.mini-calendar').style.display = 'none';
}

function closePdfModal() {
  $('pdfModal').classList.remove('show', 'fullscreen');
  
  // Restore header and days list when modal is closed
  document.querySelector('.header').style.display = '';
  document.querySelector('.days-section').style.display = '';
  
  // Only show mini-calendar if it was NOT hidden before (respect the hidden class)
  const miniCal = document.querySelector('.mini-calendar');
  if (miniCal) {
    // Remove any inline display style, let the CSS class control visibility
    miniCal.style.display = '';
  }
}

// Image to PDF functions
function handlePdfDragOver(e) {
  e.preventDefault();
  $('pdfDropzone').classList.add('drag-over');
}

function handlePdfDragLeave(e) {
  $('pdfDropzone').classList.remove('drag-over');
}

function handlePdfDrop(e) {
  e.preventDefault();
  $('pdfDropzone').classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
  if (files.length > 0) {
    addPdfImages(files);
  }
}

function handlePdfFileSelect(e) {
  const files = Array.from(e.target.files);
  if (files.length > 0) {
    addPdfImages(files);
  }
}

async function addPdfImages(files) {
  for (const file of files) {
    const reader = new FileReader();
    const dataUrl = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    pdfImages.push({ name: file.name, dataUrl });
  }
  renderPdfPreview();
}

function renderPdfPreview() {
  if (pdfImages.length === 0) {
    $('pdfPreviewArea').style.display = 'none';
    return;
  }
  
  $('pdfPreviewArea').style.display = 'block';
  $('pdfPreviewList').innerHTML = pdfImages.map((img, i) => `
    <div class="pdf-preview-item">
      <img src="${img.dataUrl}" alt="${img.name}">
      <span class="pdf-preview-name">${img.name}</span>
      <button class="pdf-remove-btn" data-index="${i}">✕</button>
    </div>
  `).join('');
  
  // Add remove listeners
  document.querySelectorAll('.pdf-remove-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const index = parseInt(e.target.dataset.index);
      pdfImages.splice(index, 1);
      renderPdfPreview();
    });
  });
}

function clearPdfFiles() {
  pdfImages = [];
  $('pdfPreviewArea').style.display = 'none';
  $('pdfFileInput').value = '';
}

function selectOrientation(orient) {
  pdfOrientation = orient;
  document.querySelectorAll('.pdf-option-btn').forEach(btn => btn.classList.remove('active'));
  $(orient === 'portrait' ? 'btnPortrait' : 'btnLandscape').classList.add('active');
}

async function convertToPdf() {
  if (pdfImages.length === 0) {
    showToast('Añade al menos una imagen');
    return;
  }
  
  const btn = $('btnConvertPdf');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Convirtiendo...';
  btn.querySelector('.btn-loader').style.display = 'block';
  
  try {
    const { jsPDF } = window.jspdf;
    const pageSize = $('pdfPageSize').value;
    
    // Determine orientation and size
    let orientation = pdfOrientation;
    let pageWidth, pageHeight;
    
    switch (pageSize) {
      case 'a4':
        pageWidth = orientation === 'portrait' ? 210 : 297;
        pageHeight = orientation === 'portrait' ? 297 : 210;
        break;
      case 'letter':
        pageWidth = orientation === 'portrait' ? 215.9 : 279.4;
        pageHeight = orientation === 'portrait' ? 279.4 : 215.9;
        break;
      case 'legal':
        pageWidth = orientation === 'portrait' ? 215.9 : 355.6;
        pageHeight = orientation === 'portrait' ? 355.6 : 215.9;
        break;
      case 'fit':
        // Will be determined per image
        break;
    }
    
    const pdf = new jsPDF({
      orientation: pageSize === 'fit' ? 'portrait' : orientation,
      unit: 'mm',
      format: pageSize === 'fit' ? 'a4' : pageSize
    });
    
    for (let i = 0; i < pdfImages.length; i++) {
      if (i > 0) pdf.addPage();
      
      const img = pdfImages[i];
      const imgEl = await createImageBitmap(await (await fetch(img.dataUrl)).blob());
      
      if (pageSize === 'fit') {
        // Fit page to image
        const imgWidth = imgEl.width * 0.264583; // px to mm
        const imgHeight = imgEl.height * 0.264583;
        pdf.internal.pageSize.setWidth(imgWidth);
        pdf.internal.pageSize.setHeight(imgHeight);
        pdf.addImage(img.dataUrl, 'JPEG', 0, 0, imgWidth, imgHeight);
      } else {
        // Fit image to page with margins
        const margin = 10;
        const maxWidth = pageWidth - margin * 2;
        const maxHeight = pageHeight - margin * 2;
        
        const imgRatio = imgEl.width / imgEl.height;
        let finalWidth = maxWidth;
        let finalHeight = finalWidth / imgRatio;
        
        if (finalHeight > maxHeight) {
          finalHeight = maxHeight;
          finalWidth = finalHeight * imgRatio;
        }
        
        const x = (pageWidth - finalWidth) / 2;
        const y = (pageHeight - finalHeight) / 2;
        
        pdf.addImage(img.dataUrl, 'JPEG', x, y, finalWidth, finalHeight);
      }
    }
    
    pdf.save('documento.pdf');
    showToast('PDF creado correctamente');
    closePdfModal();
    clearPdfFiles();
    
  } catch (err) {
    console.error('Error creating PDF:', err);
    showToast('Error al crear PDF: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Convertir a PDF →';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// Merge PDFs functions
function handleMergeDragOver(e) {
  e.preventDefault();
  $('mergeDropzone').classList.add('drag-over');
}

function handleMergeDragLeave(e) {
  $('mergeDropzone').classList.remove('drag-over');
}

function handleMergeDrop(e) {
  e.preventDefault();
  $('mergeDropzone').classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf');
  if (files.length > 0) {
    addMergeFiles(files);
  }
}

function handleMergeFileSelect(e) {
  const files = Array.from(e.target.files);
  if (files.length > 0) {
    addMergeFiles(files);
  }
}

async function addMergeFiles(files) {
  for (const file of files) {
    const arrayBuffer = await file.arrayBuffer();
    mergePdfs.push({ name: file.name, data: arrayBuffer });
  }
  renderMergePreview();
}

function renderMergePreview() {
  if (mergePdfs.length === 0) {
    $('mergePreviewArea').style.display = 'none';
    return;
  }
  
  $('mergePreviewArea').style.display = 'block';
  $('mergePreviewList').innerHTML = mergePdfs.map((pdf, i) => `
    <div class="pdf-preview-item" draggable="true" data-index="${i}">
      <span class="pdf-icon">📄</span>
      <span class="pdf-preview-name">${pdf.name}</span>
      <button class="pdf-remove-btn" data-index="${i}">✕</button>
    </div>
  `).join('');
  
  document.querySelectorAll('#mergePreviewList .pdf-remove-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const index = parseInt(e.target.dataset.index);
      mergePdfs.splice(index, 1);
      renderMergePreview();
    });
  });
}

function clearMergeFiles() {
  mergePdfs = [];
  $('mergePreviewArea').style.display = 'none';
  $('mergeFileInput').value = '';
}

async function mergePdfsAction() {
  if (mergePdfs.length < 2) {
    showToast('Añade al menos 2 PDFs para juntar');
    return;
  }
  
  const btn = $('btnMergePdf');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Juntando...';
  btn.querySelector('.btn-loader').style.display = 'block';
  
  try {
    // Use pdf-lib from global scope
    const PDFLib = window.PDFLib;
    if (!PDFLib) {
      throw new Error('pdf-lib no está cargado. Recarga la página.');
    }
    
    const mergedPdf = await PDFLib.PDFDocument.create();
    
    for (const pdfFile of mergePdfs) {
      const pdfDoc = await PDFLib.PDFDocument.load(pdfFile.data);
      const pages = await mergedPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
      pages.forEach(page => mergedPdf.addPage(page));
    }
    
    const pdfBytes = await mergedPdf.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = 'documento_combinado.pdf';
    a.click();
    URL.revokeObjectURL(url);
    
    showToast('PDFs combinados correctamente');
    closePdfModal();
    clearMergeFiles();
    
  } catch (err) {
    console.error('Error merging PDFs:', err);
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Juntar PDFs →';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// Split PDF functions
function handleSplitDragOver(e) {
  e.preventDefault();
  $('splitDropzone').classList.add('drag-over');
}

function handleSplitDragLeave(e) {
  $('splitDropzone').classList.remove('drag-over');
}

function handleSplitDrop(e) {
  e.preventDefault();
  $('splitDropzone').classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf');
  if (files.length > 0) {
    setSplitFile(files[0]);
  }
}

function handleSplitFileSelect(e) {
  const files = Array.from(e.target.files);
  if (files.length > 0) {
    setSplitFile(files[0]);
  }
}

async function setSplitFile(file) {
  const arrayBuffer = await file.arrayBuffer();
  splitPdfFile = { name: file.name, data: arrayBuffer };
  
  $('splitPreviewArea').style.display = 'block';
  $('splitFileInfo').innerHTML = `
    <span class="pdf-icon">📄</span>
    <span>${file.name}</span>
  `;
}

function clearSplitFile() {
  splitPdfFile = null;
  $('splitPreviewArea').style.display = 'none';
  $('splitFileInput').value = '';
}

async function splitPdfAction() {
  if (!splitPdfFile) {
    showToast('Selecciona un PDF para separar');
    return;
  }
  
  const btn = $('btnSplitPdf');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Separando...';
  btn.querySelector('.btn-loader').style.display = 'block';
  
  try {
    // Use pdf-lib from global scope
    const PDFLib = window.PDFLib;
    if (!PDFLib) {
      throw new Error('pdf-lib no está cargado');
    }
    
    const pdfDoc = await PDFLib.PDFDocument.load(splitPdfFile.data);
    const pageCount = pdfDoc.getPageCount();
    
    showToast(`Separando ${pageCount} páginas en PDFs...`);
    
    for (let i = 0; i < pageCount; i++) {
      const newPdf = await PDFLib.PDFDocument.create();
      const [page] = await newPdf.copyPages(pdfDoc, [i]);
      newPdf.addPage(page);
      
      const pdfBytes = await newPdf.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      
      const a = document.createElement('a');
      a.href = url;
      a.download = `pagina_${i + 1}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    }
    
    showToast(`${pageCount} PDFs creados correctamente`);
    closePdfModal();
    clearSplitFile();
    
  } catch (err) {
    console.error('Error splitting PDF:', err);
    showToast('Error al separar PDF: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Separar en PDFs →';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// ============================================
// SCREENSHOT FUNCTIONALITY
// ============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SCREENSHOT_RESULT') {
    if (message.requestId !== sidepanelInstanceId) return;
    handleScreenshotResult(message.dataUrl);
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'SCREENSHOT_CANCELLED') {
    if (message.requestId !== sidepanelInstanceId) return;
    $('btnScreenshot').classList.remove('capturing');
    showToast('Captura cancelada');
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'SCREENSHOT_ERROR') {
    if (message.requestId !== sidepanelInstanceId) return;
    $('btnScreenshot').classList.remove('capturing');
    showToast('Error: ' + message.error);
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'AGENDA_SIGNATURE_CROP_SAVED' && message.context === 'sidepanel') {
    showToast(`✓ Firma sustituida: ${message.name}`);
    invalidateSignatureIndex();
    previewAllSignatures();
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'SHOW_REMINDER') {
    showReminderBanner(message.event);
    sendResponse({ success: true });
    return true;
  }
});

async function startScreenshot() {
  const btn = $('btnScreenshot');
  btn.classList.add('capturing');
  
  try {
    await chrome.runtime.sendMessage({ type: 'START_SCREENSHOT', requestId: sidepanelInstanceId });
  } catch (err) {
    console.error('Error starting screenshot:', err);
    btn.classList.remove('capturing');
    showToast('Error al iniciar captura');
  }
}

async function handleScreenshotResult(dataUrl) {
  const btn = $('btnScreenshot');
  btn.classList.remove('capturing');
  
  if (!dataUrl) {
    showToast('Error: No se recibió la imagen');
    return;
  }
  
  try {
    const response = await fetch(dataUrl);
    if (!response.ok) throw new Error('Error convirtiendo datos');
    const blob = await response.blob();
    
    if (!blob || blob.size === 0) throw new Error('Blob vacío');

    const previewAction = await showSidepanelCropPreview(dataUrl);
    if (previewAction === 'repeat') {
      await startScreenshot();
      return;
    }
    if (previewAction === 'save-signature') {
      const signatureName = await askCroppedSignatureName();
      if (!signatureName) {
        showToast('Guardado cancelado');
        return;
      }
      showToast(`Guardando firma de ${signatureName}…`);
      const result = await chrome.runtime.sendMessage({
        type: 'AGENDA_UPLOAD_GMAIL_SIGNATURE',
        name: signatureName,
        imageUrl: dataUrl,
        svgData: ''
      });
      if (!result?.success) throw new Error(result?.error || 'No se ha podido guardar la firma');
      invalidateSignatureIndex();
      showToast(`✓ Firma guardada: ${result.name || signatureName}`);
      return;
    }
    if (previewAction !== 'confirm') {
      showToast('Captura cancelada');
      return;
    }
    
    // Try clipboard first
    let clipboardSuccess = false;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);
      clipboardSuccess = true;
    } catch (clipErr) {
      console.log('Clipboard no disponible:', clipErr.message);
    }
    
    // Always download the confirmed transparent PNG so it is immediately
    // available for uploading as a signature. Clipboard is only an extra.
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')
    ].join('-') + '-' + [
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0')
    ].join('');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `firma-recortada-${stamp}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(clipboardSuccess
      ? '✅ Firma PNG descargada y copiada'
      : '✅ Firma PNG transparente descargada');
  } catch (err) {
    console.error('Error processing screenshot:', err);
    showToast('Error al procesar: ' + err.message);
  }
}

function showSidepanelCropPreview(dataUrl) {
  return new Promise(resolve => {
    document.querySelector('.sidepanel-crop-preview-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'sidepanel-crop-preview-overlay';
    overlay.innerHTML = `
      <div class="sidepanel-crop-preview-card">
        <h3>Confirma el recorte</h3>
        <p>Comprueba la transparencia y cómo se verá aproximadamente sobre un documento.</p>
        <div class="sidepanel-crop-preview-checker"><img src="${dataUrl}" alt="Recorte transparente"></div>
        <small data-resolution>Calculando resolución…</small>
        <div class="sidepanel-crop-document">
          <div class="sidepanel-crop-lines"></div>
          <div class="sidepanel-crop-signature-box"><span>Firma</span><img src="${dataUrl}" alt="Recorte sobre documento"></div>
        </div>
        <div class="sidepanel-crop-preview-actions">
          <button type="button" data-action="repeat">Repetir</button>
          <button type="button" data-action="cancel">Cancelar</button>
          <button type="button" class="save-signature" data-action="save-signature">Guardar en firmas</button>
          <button type="button" class="confirm" data-action="confirm">Descargar PNG</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const image = new Image();
    image.onload = () => {
      const lowResolution = image.naturalWidth < 400 || image.naturalHeight < 100;
      const label = overlay.querySelector('[data-resolution]');
      label.textContent = lowResolution
        ? `${image.naturalWidth} × ${image.naturalHeight} píxeles · Resolución baja`
        : `${image.naturalWidth} × ${image.naturalHeight} píxeles reales · PNG sin pérdida`;
      label.classList.toggle('low-resolution', lowResolution);
    };
    image.src = dataUrl;
    overlay.querySelectorAll('[data-action]').forEach(button => {
      button.addEventListener('click', () => {
        const action = button.dataset.action;
        overlay.remove();
        resolve(action);
      });
    });
  });
}

function askCroppedSignatureName() {
  return new Promise(resolve => {
    document.querySelector('.sidepanel-crop-name-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'sidepanel-crop-name-overlay';
    overlay.innerHTML = `
      <form class="sidepanel-crop-name-card">
        <h3>Guardar firma</h3>
        <p>Escribe el nombre completo con el que se buscará esta firma.</p>
        <input type="text" autocomplete="off" placeholder="APELLIDO 1 APELLIDO 2, NOMBRE" required>
        <div>
          <button type="button" data-cancel>Cancelar</button>
          <button type="submit" class="confirm">Guardar firma</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('input');
    const finish = value => {
      overlay.remove();
      resolve(String(value || '').replace(/\s+/g, ' ').trim());
    };
    overlay.querySelector('[data-cancel]').addEventListener('click', () => finish(''));
    overlay.addEventListener('click', event => { if (event.target === overlay) finish(''); });
    overlay.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      if (input.value.trim()) finish(input.value);
    });
    setTimeout(() => input.focus(), 0);
  });
}

// Helpers
function setStatus(type, text) {
  const avatar = $('userAvatar');
  // Map type to valid status: 'sync', 'ok', 'err'
  const status = type || 'ok';
  avatar.dataset.status = status;
}

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
}

function fmtDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hr = parseInt(h);
  const ap = hr >= 12 ? 'PM' : 'AM';
  return `${hr % 12 || 12}:${m} ${ap}`;
}

function esc(txt) {
  const div = document.createElement('div');
  div.textContent = txt;
  return div.innerHTML;
}

// Sync every 30s
setInterval(() => {
  if (currentUser && session) {
    loadEvents();
  }
}, 30000);

// Auto-refresh token every 50 minutes
setInterval(async () => {
  if (session && session.refresh_token) {
    const stored = await chrome.storage.local.get(['session']);
    if (stored.session && stored.session.refresh_token) {
      const success = await refreshSession(stored.session.refresh_token);
      if (success) {
        const newStored = await chrome.storage.local.get(['session']);
        session = newStored.session;
        console.log('Token auto-refreshed');
      }
    }
  }
}, 50 * 60 * 1000);

// ============================================
// WORD TO PDF
// ============================================

function handleWordDragOver(e) {
  e.preventDefault();
  $('wordDropzone').classList.add('drag-over');
}

function handleWordDragLeave(e) {
  $('wordDropzone').classList.remove('drag-over');
}

function handleWordDrop(e) {
  e.preventDefault();
  $('wordDropzone').classList.remove('drag-over');
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    processWordFile(files[0]);
  }
}

function handleWordFileSelect(e) {
  const file = e.target.files[0];
  if (file) processWordFile(file);
}

function processWordFile(file) {
  const validTypes = [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'
  ];
  const ext = file.name.split('.').pop().toLowerCase();
  
  if (!validTypes.includes(file.type) && !['docx', 'doc'].includes(ext)) {
    showToast('Por favor, selecciona un archivo Word (.docx o .doc)');
    return;
  }
  
  wordFile = file;
  $('wordFileInfo').innerHTML = `<span style="font-size:16px">📝</span> ${file.name}`;
  $('wordPreviewArea').style.display = 'block';
  $('wordDropzone').style.display = 'none';
}

function clearWordFile() {
  wordFile = null;
  $('wordPreviewArea').style.display = 'none';
  $('wordDropzone').style.display = 'block';
  $('wordFileInput').value = '';
}

async function convertWordToPdf() {
  if (!wordFile) {
    showToast('Selecciona un archivo Word');
    return;
  }
  
  const btn = $('btnWordToPdf');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Convirtiendo...';
  btn.querySelector('.btn-loader').style.display = 'inline-block';
  
  try {
    // Read the Word file
    const arrayBuffer = await wordFile.arrayBuffer();
    
    // Check if mammoth is available (use window.mammoth for global access)
    const mammothLib = window.mammoth;
    if (!mammothLib) {
      throw new Error('La librería mammoth no está cargada. Recarga la extensión.');
    }
    
    const result = await mammothLib.convertToHtml({ arrayBuffer });
    const html = result.value;
    
    // Create PDF from HTML using jspdf
    if (typeof window.jspdf === 'undefined') {
      throw new Error('La librería jsPDF no está cargada. Recarga la extensión.');
    }
    
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    
    // Parse HTML and add to PDF
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    tempDiv.style.width = '170mm';
    document.body.appendChild(tempDiv);
    
    // Extract text content
    const textContent = tempDiv.innerText || tempDiv.textContent;
    const lines = doc.splitTextToSize(textContent, 180);
    
    let y = 20;
    const pageHeight = doc.internal.pageSize.height;
    
    for (let i = 0; i < lines.length; i++) {
      if (y > pageHeight - 20) {
        doc.addPage();
        y = 20;
      }
      doc.text(lines[i], 15, y);
      y += 7;
    }
    
    document.body.removeChild(tempDiv);
    
    // Download PDF
    const fileName = wordFile.name.replace(/\.(docx|doc)$/i, '.pdf');
    doc.save(fileName);
    
    showToast('✅ PDF creado correctamente');
    clearWordFile();
    
  } catch (err) {
    console.error('Word to PDF error:', err);
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Convertir a PDF →';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

async function loadMammoth() {
  // Check if mammoth is already loaded (from local script in HTML)
  if (typeof mammoth !== 'undefined') {
    return Promise.resolve();
  }
  // If not loaded, show error - we can't load external scripts in Chrome extension
  return Promise.reject(new Error('mammoth.js no está disponible. Recarga la extensión.'));
}

// ============================================
// PDF EDITOR
// ============================================

function handleEditorDrop(e) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    loadPdfForEditor(files[0]);
  }
}

function handleEditorFileSelect(e) {
  const file = e.target.files[0];
  if (file) loadPdfForEditor(file);
}

async function loadPdfForEditor(file) {
  if (file.type !== 'application/pdf' && !file.name.endsWith('.pdf')) {
    showToast('Por favor, selecciona un archivo PDF');
    return;
  }
  
  // Check if PDFLib is available (use window.PDFLib for global access)
  const pdfLib = window.PDFLib;
  if (!pdfLib) {
    showToast('Error: La librería PDFLib no está cargada. Recarga la extensión.');
    return;
  }
  
  // Ensure modal is open
  const pdfModal = $('pdfModal');
  if (pdfModal && !pdfModal.classList.contains('show')) {
    openPdfModal();
  }
  
  try {
    const arrayBuffer = await file.arrayBuffer();
    editorPdfBytes = new Uint8Array(arrayBuffer);
    
    // Load with pdf-lib
    const { PDFDocument } = pdfLib;
    editorPdfDoc = await PDFDocument.load(editorPdfBytes);
    editorTotalPages = editorPdfDoc.getPageCount();
    editorCurrentPage = 1;
    
    // Initialize elements for each page
    editorElements = {};
    for (let i = 1; i <= editorTotalPages; i++) {
      editorElements[i] = [];
    }
    
    // Render first page
    await renderEditorPage();
    
    // Show UI (with null checks)
    const uploadEl = $('pdfEditorUpload');
    const navEl = $('pdfEditorNav');
    const saveBtn = $('btnSavePdf');
    
    if (uploadEl) uploadEl.style.display = 'none';
    if (navEl) navEl.style.display = 'flex';
    if (saveBtn) saveBtn.style.display = 'flex';
    
    showToast(`PDF cargado: ${editorTotalPages} páginas`);
    
  } catch (err) {
    console.error('Error loading PDF:', err);
    showToast('Error al cargar el PDF');
  }
}

async function renderEditorPage() {
  if (!editorPdfDoc) {
    console.error('renderEditorPage: No PDF document loaded');
    return;
  }
  
  const container = $('pdfEditorPages');
  
  // Ensure elements array exists for current page
  if (!editorElements[editorCurrentPage]) {
    editorElements[editorCurrentPage] = [];
  }
  
  try {
    // Get page dimensions first (before clearing container)
    const page = editorPdfDoc.getPage(editorCurrentPage - 1);
    const { width, height } = page.getSize();
    
    // Calculate scale to fit container (max width ~280px)
    editorScale = Math.min(280 / width, 400 / height, 1);
    
    // Create canvas for rendering
    const canvasContainer = document.createElement('div');
    canvasContainer.className = 'pdf-canvas-container';
    canvasContainer.style.position = 'relative';
    
    const canvas = document.createElement('canvas');
    canvas.width = width * editorScale;
    canvas.height = height * editorScale;
    editorCanvas = canvas;
    
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Try to render with pdf.js if available, otherwise show placeholder
    let renderSuccess = false;
    if (typeof pdfjsLib !== 'undefined') {
      try {
        const pdfJsDoc = await pdfjsLib.getDocument(editorPdfBytes).promise;
        const pdfJsPage = await pdfJsDoc.getPage(editorCurrentPage);
        const viewport = pdfJsPage.getViewport({ scale: editorScale });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await pdfJsPage.render({ canvasContext: ctx, viewport }).promise;
        renderSuccess = true;
      } catch (e) {
        console.log('pdf.js render failed, using placeholder:', e);
      }
    }
    
    // If pdf.js failed, draw placeholder
    if (!renderSuccess) {
      drawPlaceholder(ctx, canvas.width, canvas.height);
    }
    
    canvasContainer.appendChild(canvas);
    
    // Create overlay for elements
    const overlay = document.createElement('div');
    overlay.className = 'pdf-editor-overlay';
    overlay.id = 'editorOverlay';
    overlay.style.width = canvas.width + 'px';
    overlay.style.height = canvas.height + 'px';
    
    // Render existing elements for this page
    const pageElements = editorElements[editorCurrentPage] || [];
    pageElements.forEach((el, idx) => {
      const elDiv = createEditorElement(el, idx);
      overlay.appendChild(elDiv);
    });
    
    canvasContainer.appendChild(overlay);
    
    // Only clear container AFTER canvas is fully prepared
    container.innerHTML = '';
    container.appendChild(canvasContainer);
    
    // Update page info
    $('currentPageNum').textContent = editorCurrentPage;
    $('totalPages').textContent = editorTotalPages;
    
  } catch (err) {
    console.error('Error rendering PDF page:', err);
    // Show error message in container instead of leaving it empty
    container.innerHTML = `<div class="pdf-error" style="padding: 20px; text-align: center; color: #dc2626;">
      <p>Error al renderizar la página</p>
      <p style="font-size: 12px; color: #666;">${err.message}</p>
      <button onclick="renderEditorPage()" style="margin-top: 10px; padding: 8px 16px; cursor: pointer;">Reintentar</button>
    </div>`;
  }
}

function drawPlaceholder(ctx, width, height) {
  ctx.fillStyle = '#f0f0f0';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#999';
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Página ${editorCurrentPage}`, width / 2, height / 2);
}

function createEditorElement(el, idx) {
  const div = document.createElement('div');
  div.className = `pdf-element pdf-element-${el.type}`;
  div.dataset.idx = idx;
  div.style.left = (el.x * editorScale) + 'px';
  div.style.top = (el.y * editorScale) + 'px';
  
  if (el.type === 'text') {
    // Create text span (to allow child elements like name label)
    const textSpan = document.createElement('span');
    textSpan.textContent = el.text;
    div.appendChild(textSpan);
    div.style.fontSize = (el.size || 14) * editorScale + 'px';
    div.style.color = el.color || '#000';
    
    // Show name label for DNI/NIE texts
    if (el.name) {
      const nameLabel = document.createElement('div');
      nameLabel.className = 'text-name-label';
      nameLabel.textContent = el.name;
      div.appendChild(nameLabel);
      div.title = `DNI de: ${el.name}`;
    }
  } else if (el.type === 'image' || el.type === 'signature') {
    const img = document.createElement('img');
    img.src = el.src;
    img.style.width = (el.width * editorScale) + 'px';
    img.style.height = 'auto';
    img.draggable = false;
    div.appendChild(img);
    div.style.background = 'transparent';
  }
  
  // Delete button
  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'pdf-element-delete';
  deleteBtn.textContent = '✕';
  deleteBtn.onclick = (e) => {
    e.stopPropagation();
    // Ensure the page array exists
    if (editorElements[editorCurrentPage]) {
      editorElements[editorCurrentPage].splice(idx, 1);
      renderEditorPage();
    }
  };
  div.appendChild(deleteBtn);
  
  // Make draggable
  makeElementDraggable(div, el);
  
  return div;
}

function makeElementDraggable(div, el) {
  let isDragging = false;
  let startX, startY, origX, origY;
  
  div.addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('pdf-element-delete')) return;
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origX = el.x * editorScale;
    origY = el.y * editorScale;
    div.classList.add('selected');
    selectedElement = { div, el };
  });
  
  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    div.style.left = (origX + dx) + 'px';
    div.style.top = (origY + dy) + 'px';
  });
  
  document.addEventListener('mouseup', (e) => {
    if (!isDragging) return;
    isDragging = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    el.x = Math.max(0, (origX + dx) / editorScale);
    el.y = Math.max(0, (origY + dy) / editorScale);
    div.classList.remove('selected');
  });
}

function addTextToPdf() {
  if (!editorPdfDoc) {
    showToast('Primero carga un PDF');
    return;
  }
  
  // Create text input modal
  const modal = document.createElement('div');
  modal.className = 'pdf-text-input-modal';
  modal.innerHTML = `
    <h4>📝 Añadir texto</h4>
    <textarea id="textInputText" placeholder="Escribe el texto...&#10;&#10;Puedes añadir múltiples líneas:&#10;NOMBRE APELLIDOS 12345678A&#10;OTRO NOMBRE X1234567B" style="min-height: 120px;"></textarea>
    <input type="number" id="textInputSize" placeholder="Tamaño de fuente" value="14" min="8" max="72">
    <input type="color" id="textInputColor" value="#000000" title="Color del texto">
    <div class="pdf-text-input-actions">
      <button class="btn-cancel" id="cancelTextBtn">Cancelar</button>
      <button class="btn-add" id="addTextBtn">Añadir</button>
    </div>
  `;
  document.body.appendChild(modal);
  
  const closeModal = () => modal.remove();
  
  modal.querySelector('#cancelTextBtn').onclick = closeModal;
  modal.querySelector('#addTextBtn').onclick = () => {
    const text = modal.querySelector('#textInputText').value.trim();
    const size = parseInt(modal.querySelector('#textInputSize').value) || 14;
    const color = modal.querySelector('#textInputColor').value;
    
    if (!text) {
      showToast('Escribe un texto');
      return;
    }
    
    // Ensure the elements array for current page exists
    if (!editorElements[editorCurrentPage]) {
      editorElements[editorCurrentPage] = [];
    }
    
    // DNI/NIE patterns
    const dniPatterns = [
      /\b\d{8}[A-Za-z]\b/g,           // DNI: 12345678A
      /\b[XYZ]\d{7}[A-Za-z]\b/g,      // NIE: X1234567A
      /\b\d{8}-[A-Za-z]\b/g,          // DNI con guión: 12345678-A
      /\b[XYZ]\d{7}-[A-Za-z]\b/g      // NIE con guión: X1234567-A
    ];
    
    // Check if text has multiple lines
    const lines = text.split(/\n|\r\n|\r/).map(l => l.trim()).filter(l => l);
    
    let startX = 50;
    let startY = 50;
    
    if (lines.length > 1) {
      // Multi-line mode: process each line
      let currentY = startY;
      let totalCreated = 0;
      
      lines.forEach(line => {
        let foundDni = null;
        let textWithoutDni = line;
        
        // Search for DNI/NIE in line
        for (const pattern of dniPatterns) {
          const match = line.match(pattern);
          if (match) {
            foundDni = match[0];
            textWithoutDni = line.replace(pattern, '').replace(/\s+/g, ' ').trim();
            break;
          }
        }
        
        if (foundDni && textWithoutDni) {
          // Create name text
          editorElements[editorCurrentPage].push({
            type: 'text',
            text: textWithoutDni,
            x: startX,
            y: currentY,
            size,
            color
          });
          
          // Create DNI text with name reference
          editorElements[editorCurrentPage].push({
            type: 'text',
            text: foundDni,
            x: startX,
            y: currentY + size + 3,
            size,
            color,
            name: textWithoutDni  // Store name for tooltip
          });
          
          currentY += (size * 2) + 15; // Space between pairs
          totalCreated += 2;
        } else if (line) {
          // No DNI found, add as single text
          editorElements[editorCurrentPage].push({
            type: 'text',
            text: line,
            x: startX,
            y: currentY,
            size,
            color
          });
          currentY += size + 10;
          totalCreated++;
        }
      });
      
      showToast(`${totalCreated} textos creados (${lines.length} líneas)`);
    } else {
      // Single line mode
      let foundDni = null;
      let textWithoutDni = text;
      
      for (const pattern of dniPatterns) {
        const match = text.match(pattern);
        if (match) {
          foundDni = match[0];
          textWithoutDni = text.replace(pattern, '').replace(/\s+/g, ' ').trim();
          break;
        }
      }
      
      if (foundDni && textWithoutDni) {
        // Create two separate text elements
        editorElements[editorCurrentPage].push({
          type: 'text',
          text: textWithoutDni,
          x: startX,
          y: startY,
          size,
          color
        });
        
        editorElements[editorCurrentPage].push({
          type: 'text',
          text: foundDni,
          x: startX,
          y: startY + size + 3,
          size,
          color,
          name: textWithoutDni  // Store name for tooltip
        });
        
        showToast('Texto separado: Nombre + DNI/NIE');
      } else {
        // Single text element
        editorElements[editorCurrentPage].push({
          type: 'text',
          text,
          x: startX,
          y: startY,
          size,
          color
        });
      }
    }
    
    closeModal();
    renderEditorPage();
  };
}

function addImageToPdf() {
  if (!editorPdfDoc) {
    showToast('Primero carga un PDF');
    return;
  }
  
  // Ensure the elements array for current page exists
  if (!editorElements[editorCurrentPage]) {
    editorElements[editorCurrentPage] = [];
  }
  
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        // Scale image to fit
        let width = img.width;
        let height = img.height;
        const maxSize = 150;
        if (width > maxSize || height > maxSize) {
          const ratio = Math.min(maxSize / width, maxSize / height);
          width *= ratio;
          height *= ratio;
        }
        
        editorElements[editorCurrentPage].push({
          type: 'image',
          src: ev.target.result,
          x: 50,
          y: 50,
          width,
          height
        });
        renderEditorPage();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

async function addSignatureToPdf() {
  if (!editorPdfDoc) {
    showToast('Primero carga un PDF');
    return;
  }
  
  // Ensure the elements array for current page exists
  if (!editorElements[editorCurrentPage]) {
    editorElements[editorCurrentPage] = [];
  }
  
  // Open signature search modal
  $('signaturesModal').classList.add('show');
  resetSignatureState();
  
  // Override the download function temporarily
  window.selectSignatureForEditor = (url, name, vectorUrl = '') => {
    const preferredSource = url || vectorUrl;
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      const maxSize = 120;
      if (width > maxSize || height > maxSize) {
        const ratio = Math.min(maxSize / width, maxSize / height);
        width *= ratio;
        height *= ratio;
      }
      
      // Ensure the page array exists
      if (!editorElements[editorCurrentPage]) {
        editorElements[editorCurrentPage] = [];
      }
      
      editorElements[editorCurrentPage].push({
        type: 'signature',
        src: preferredSource,
        fallbackSrc: url,
        vectorSrc: '',
        x: 50,
        y: 50,
        width,
        height,
        name
      });
      
      $('signaturesModal').classList.remove('show');
      renderEditorPage();
      showToast('Firma añadida');
    };
    img.src = preferredSource;
  };
}

function openFullPdfEditor() {
  // Open the full-screen PDF editor in a new tab
  chrome.tabs.create({
    url: chrome.runtime.getURL('pdf-editor-full.html')
  });
}

function clearPdfEditor() {
  if (!editorPdfDoc) return;
  
  if (confirm('¿Eliminar todos los elementos añadidos?')) {
    for (let i = 1; i <= editorTotalPages; i++) {
      editorElements[i] = [];
    }
    renderEditorPage();
  }
}

function navigateEditorPage(delta) {
  const newPage = editorCurrentPage + delta;
  if (newPage >= 1 && newPage <= editorTotalPages) {
    editorCurrentPage = newPage;
    renderEditorPage();
  }
}

async function saveEditedPdf() {
  if (!editorPdfDoc) return;
  
  const btn = $('btnSavePdf');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Guardando...';
  btn.querySelector('.btn-loader').style.display = 'inline-block';
  
  try {
    // Get PDFLib from window
    const pdfLib = window.PDFLib;
    const { PDFDocument, rgb, StandardFonts } = pdfLib;
    
    // Load fonts
    const helveticaFont = await editorPdfDoc.embedFont(StandardFonts.Helvetica);
    
    // Process each page
    for (let pageNum = 1; pageNum <= editorTotalPages; pageNum++) {
      const page = editorPdfDoc.getPage(pageNum - 1);
      const { width, height } = page.getSize();
      const elements = editorElements[pageNum] || [];
      
      for (const el of elements) {
        // Convert from display coordinates to PDF coordinates
        const pdfX = el.x;
        const pdfY = height - el.y - (el.size || 20); // PDF Y is from bottom
        
        if (el.type === 'text') {
          // Draw text
          const color = hexToRgb(el.color || '#000000');
          page.drawText(el.text, {
            x: pdfX,
            y: pdfY,
            size: el.size || 14,
            font: helveticaFont,
            color: rgb(color.r / 255, color.g / 255, color.b / 255)
          });
        } else if (el.type === 'image' || el.type === 'signature') {
          // Embed image
          try {
            const embedSource = el.type === 'signature' ? (el.fallbackSrc || el.src) : el.src;
            const imageBytes = await fetch(embedSource).then(r => r.arrayBuffer());
            let image;
            
            if (embedSource.includes('image/png')) {
              image = await editorPdfDoc.embedPng(imageBytes);
            } else {
              image = await editorPdfDoc.embedJpg(imageBytes);
            }
            
            page.drawImage(image, {
              x: pdfX,
              y: height - el.y - el.height,
              width: el.width,
              height: el.height
            });
          } catch (imgErr) {
            console.error('Error embedding image:', imgErr);
          }
        }
      }
    }
    
    // Save and download
    const pdfBytes = await editorPdfDoc.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'documento-editado.pdf';
    a.click();
    URL.revokeObjectURL(url);
    
    showToast('✅ PDF guardado correctamente');
    
    // Reset editor
    editorPdfDoc = await PDFDocument.load(editorPdfBytes);
    for (let i = 1; i <= editorTotalPages; i++) {
      editorElements[i] = [];
    }
    renderEditorPage();
    
  } catch (err) {
    console.error('Save error:', err);
    showToast('Error al guardar: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Guardar PDF →';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : { r: 0, g: 0, b: 0 };
}

// ============================================
// SIGNATURE IMAGE PROCESSING
// Removes white backgrounds, trims transparent borders
// so signatures look clean and are properly cropped.
// ============================================

/**
 * Process a signature image: remove white bg + trim transparent borders.
 * Returns a PNG data URL of the cleaned, trimmed signature.
 */
async function processAndTrimSignature(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      const w = canvas.width, h = canvas.height;
      
      // Step 1: Remove the paper while preserving and reinforcing faint ink.
      const threshold = 248;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a === 0) continue;
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        const inkStrength = Math.max(0, Math.min(1, (threshold - luminance) / 185));
        let alpha = inkStrength <= 0
          ? 0
          : Math.round(a * Math.min(1, Math.pow(inkStrength, 0.58) * 1.35));

        if (alpha < 18) alpha = 0;
        else alpha = alpha <= 24 ? 24
          : alpha <= 48 ? 48
          : alpha <= 80 ? 80
          : alpha <= 120 ? 120
          : alpha <= 168 ? 168
          : alpha <= 216 ? 216
          : 255;
        data[i + 3] = alpha;

        if (alpha === 0) {
          // Remove the hidden white matte responsible for bright halos when
          // transparent PNGs are resized or embedded into the final PDF.
          data[i] = 0;
          data[i + 1] = 0;
          data[i + 2] = 0;
        } else {
          const maxChannel = Math.max(r, g, b);
          if (maxChannel > 80) {
            const factor = 80 / maxChannel;
            data[i] = Math.round(r * factor);
            data[i + 1] = Math.round(g * factor);
            data[i + 2] = Math.round(b * factor);
          }
        }
      }
      
      ctx.putImageData(imageData, 0, 0);
      
      // Step 2: Trim transparent borders
      const trimmedSrc = (function trimCanvas(cv) {
        const c = cv.getContext('2d', { willReadFrequently: true });
        const cw = cv.width, ch = cv.height;
        if (cw === 0 || ch === 0) return cv.toDataURL('image/png');
        const id = c.getImageData(0, 0, cw, ch);
        const d = id.data;
        let top = ch, bottom = 0, left = cw, right = 0;
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const idx = (y * cw + x) * 4;
            if (d[idx + 3] > 20) {
              if (y < top) top = y;
              if (y > bottom) bottom = y;
              if (x < left) left = x;
              if (x > right) right = x;
            }
          }
        }
        if (top >= bottom || left >= right) return cv.toDataURL('image/png');
        const pad = 10;
        top = Math.max(0, top - pad);
        left = Math.max(0, left - pad);
        bottom = Math.min(ch, bottom + pad);
        right = Math.min(cw, right + pad);
        const tw = right - left, th = bottom - top;
        const tc = document.createElement('canvas');
        tc.width = tw; tc.height = th;
        tc.getContext('2d').drawImage(cv, left, top, tw, th, 0, 0, tw, th);
        return tc.toDataURL('image/png');
      })(canvas);
      
      resolve(trimmedSrc);
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

// ============================================
// SIGNATURES MANAGER
// ============================================

// Signature state
let signatureSearchTerm = '';
let signatureFile = null;
let signaturePreviewUrl = null;

// Setup signature listeners
function setupSignatureListeners() {
  // Null-safe helper
  const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };

  // Open signatures modal - fullscreen in sidepanel
  on('btnSignatures', 'click', () => {
    // Show modal in fullscreen mode
    $('signaturesModal')?.classList.add('show', 'fullscreen');
    
    // Hide header, calendar and days list
    const header = document.querySelector('.header');
    const days = document.querySelector('.days-section');
    const miniCal = document.querySelector('.mini-calendar');
    if (header) header.style.display = 'none';
    if (days) days.style.display = 'none';
    if (miniCal) miniCal.style.display = 'none';
    
    const searchInput = $('signatureSearchInput');
    if (searchInput) searchInput.focus();
    // Reset state
    resetSignatureState();
  });

  // Close signatures modal
  on('closeSignaturesModal', 'click', closeSignaturesModal);
  
  // Close on click outside
  const sigModal = $('signaturesModal');
  if (sigModal) sigModal.addEventListener('click', (e) => {
    if (e.target === sigModal) closeSignaturesModal();
  });

  // Search button
  on('btnSearchSignature', 'click', searchSignatures);

  // View all signatures button
  on('btnViewAllSignatures', 'click', loadAllSignatures);

  // Preview all signatures button
  on('btnPreviewSignatures', 'click', previewAllSignatures);

  // Find raster signatures whose source resolution is too low for clean PDF output.
  on('btnLowQualitySignatures', 'click', reviewLowQualitySignatures);

  // Export every original signature in one ZIP, preserving its database name.
  on('btnDownloadAllSignatures', 'click', downloadAllSignatures);

  // Temporarily remove vector masters while retaining every PNG fallback.
  on('btnClearAllSignatureVectors', 'click', clearAllSignatureVectors);

  // Dropzone click
  on('signatureDropzone', 'click', () => {
    const fi = $('signatureFileInput');
    if (fi) fi.click();
  });

  // File input change
  on('signatureFileInput', 'change', handleSignatureFileSelect);

  // Drag and drop
  const dropzone = $('signatureDropzone');
  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handleSignatureFile(files[0]);
      }
    });
  }

  // Clear signature preview
  on('btnClearSignature', 'click', () => {
    clearSignaturePreview();
  });

  // Upload signature
  on('btnUploadSignature', 'click', uploadSignature);

  // Bulk upload toggle
  on('btnToggleBulk', 'click', () => {
    const content = $('signaturesBulkContent');
    if (content) {
      const isVisible = content.style.display !== 'none';
      content.style.display = isVisible ? 'none' : 'block';
    }
  });

  // Bulk dropzone click
  on('bulkDropzone', 'click', () => {
    const fi = $('bulkFileInput');
    if (fi) fi.click();
  });

  // Bulk file input change
  on('bulkFileInput', 'change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleBulkUpload(e.target.files);
    }
  });

  // Bulk drag and drop
  const bulkZone = $('bulkDropzone');
  if (bulkZone) {
    bulkZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      bulkZone.classList.add('drag-over');
    });
    bulkZone.addEventListener('dragleave', () => {
      bulkZone.classList.remove('drag-over');
    });
    bulkZone.addEventListener('drop', (e) => {
      e.preventDefault();
      bulkZone.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleBulkUpload(e.dataTransfer.files);
      }
    });
  }
}

function closeSignaturesModal() {
  $('signaturesModal').classList.remove('show', 'fullscreen');
  
  // Restore header, calendar and days list
  document.querySelector('.header').style.display = '';
  document.querySelector('.days-section').style.display = '';
  const miniCal = document.querySelector('.mini-calendar');
  if (miniCal) {
    miniCal.style.display = '';
  }
  
  resetSignatureState();
}

function resetSignatureState() {
  signatureSearchTerm = '';
  signatureFile = null;
  signaturePreviewUrl = null;
  $('signatureSearchInput').value = '';
  $('signaturesResults').innerHTML = `
    <div class="signatures-empty">
      <div class="signatures-empty-icon">🔍</div>
      <div class="signatures-empty-text">Pega nombres y pulsa buscar</div>
    </div>
  `;
  $('signaturesUploadSection').style.display = 'none';
  $('signaturePreviewArea').style.display = 'none';
  $('newSignatureName').value = '';
}

// Helper function to remove DNI/NIE from a string
// DNI format: 8 digits + 1 letter (e.g., 12345678A)
// NIE format: X/Y/Z + 7 digits + 1 letter (e.g., X1234567A)
function removeDniNie(text) {
  // Remove DNI pattern: 8 digits followed by a letter
  // Remove NIE pattern: X, Y, or Z followed by 7 digits and a letter
  return text
    .replace(/\s*\d{8}[A-Za-z]\s*/gi, ' ')  // DNI: 8 digits + letter
    .replace(/\s*[XYZ]\d{7}[A-Za-z]\s*/gi, ' ')  // NIE: X/Y/Z + 7 digits + letter
    .replace(/\s+/g, ' ')  // Normalize multiple spaces to single space
    .trim();
}

// Search signatures in Supabase (one name per line - commas are part of the name)
function signatureNameTokenKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .sort()
    .join('|');
}

function signatureNamesMatch(searchedName, storedName) {
  const searchedKey = signatureNameTokenKey(searchedName);
  const storedKey = signatureNameTokenKey(storedName);
  if (!searchedKey || !storedKey) return false;
  if (searchedKey === storedKey) return true;
  const searchedTokens = searchedKey.split('|');
  const storedTokens = storedKey.split('|');
  if (searchedTokens.length === 1) return storedTokens.some(token => token.startsWith(searchedTokens[0]));
  return searchedTokens.length === storedTokens.length && searchedTokens.every(token => storedTokens.includes(token));
}

function signaturePreferredSource(signature) {
  return signature?.image_url || signature?.svg_data || '';
}

let signatureIndexCache = null;
let signatureIndexCachedAt = 0;
const SIGNATURE_INDEX_TTL = 60 * 1000;

function signatureRequestHeaders() {
  const headers = { apikey: SUPABASE_KEY };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return headers;
}

async function fetchSignatureRead(url) {
  let response = await fetch(url, { headers: signatureRequestHeaders() });
  if (response.status !== 401) return response;

  if (session?.refresh_token && await refreshSession(session.refresh_token)) {
    const stored = await chrome.storage.local.get(['session']);
    session = stored.session || session;
    response = await fetch(url, { headers: signatureRequestHeaders() });
    if (response.status !== 401) return response;
  }

  // Signature reads are publicly permitted by the existing RLS policy. An
  // expired user JWT must not make an otherwise valid read request fail.
  return fetch(url, { headers: { apikey: SUPABASE_KEY } });
}

function invalidateSignatureIndex() {
  signatureIndexCache = null;
  signatureIndexCachedAt = 0;
  signatureCandidateCache.clear();
}

async function getSignatureIndex() {
  if (signatureIndexCache && Date.now() - signatureIndexCachedAt < SIGNATURE_INDEX_TTL) {
    return signatureIndexCache;
  }
  const response = await fetchSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name&order=name.asc&limit=5000`);
  if (!response.ok) throw new Error(`No se ha podido consultar la base de firmas (${response.status})`);
  signatureIndexCache = await response.json();
  signatureIndexCachedAt = Date.now();
  return signatureIndexCache;
}

async function getSignatureAssets(ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
  if (!uniqueIds.length) return [];
  const results = [];
  for (let offset = 0; offset < uniqueIds.length; offset += 50) {
    const batch = uniqueIds.slice(offset, offset + 50).join(',');
    const response = await fetchSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name,image_url,svg_data&id=in.(${encodeURIComponent(batch)})`);
    if (!response.ok) throw new Error(`No se han podido cargar las firmas encontradas (${response.status})`);
    results.push(...await response.json());
  }
  return results;
}

const signatureCandidateCache = new Map();

async function getSignatureCandidates(searchTerms) {
  const groups = await Promise.all(searchTerms.map(async term => {
    const tokens = String(term || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort((a, b) => b.length - a.length);
    const token = tokens[0];
    if (!token) return [];
    const cacheKey = token.toLocaleUpperCase('es-ES');
    const cached = signatureCandidateCache.get(cacheKey);
    if (cached && Date.now() - cached.at < SIGNATURE_INDEX_TTL) return cached.rows;
    const query = encodeURIComponent(`*${token}*`);
    const response = await fetchSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name&name=ilike.${query}&order=name.asc&limit=500`);
    if (!response.ok) throw new Error(`No se ha podido consultar la base de firmas (${response.status})`);
    const rows = await response.json();
    signatureCandidateCache.set(cacheKey, { at: Date.now(), rows });
    return rows;
  }));
  return groups.flat();
}

async function searchSignatures() {
  const searchInput = $('signatureSearchInput').value.trim();

  if (!searchInput) {
    showToast('Introduce un nombre para buscar');
    return;
  }

  // Split ONLY by newlines (Enter) - commas can be part of the name!
  // Example: "GARCIA, JUAN" is ONE complete name, not two names
  // Also remove DNI/NIE from each term automatically
  const searchTerms = searchInput.split('\n')
    .map(term => removeDniNie(term.trim()))
    .filter(term => term.length > 0);

  if (searchTerms.length === 0) {
    showToast('Introduce un nombre para buscar');
    return;
  }

  signatureSearchTerm = searchInput;

  // Show loading
  $('signaturesResults').innerHTML = '<div class="signatures-loading"></div>';

  try {
    let matchedSignatures = [];
    const foundNames = [];

    const storedSignatures = await getSignatureCandidates(searchTerms);
    searchTerms.forEach(term => {
      storedSignatures.filter(sig => signatureNamesMatch(term, sig.name)).forEach(sig => {
        if (!matchedSignatures.some(item => item.id === sig.id)) matchedSignatures.push(sig);
        foundNames.push(sig.name);
      });
    });

    const allSignatures = await getSignatureAssets(matchedSignatures.map(signature => signature.id));

    // Sort alphabetically by name
    allSignatures.sort((a, b) => a.name.localeCompare(b.name));

    // Render with missing names highlighted in red
    renderSignatureResultsWithMissing(allSignatures, searchTerms, foundNames);

  } catch (err) {
    console.error('Search error:', err);
    $('signaturesResults').innerHTML = `<div class="signatures-empty-text">Error: ${esc(err.message)}</div>`;
  }
}

// Render signatures with missing names in red (for sidepanel)
function renderSignatureResultsWithMissing(signatures, searchedTerms, foundNames) {
  const missingNames = searchedTerms.filter(term => {
    return !foundNames.some(found => signatureNamesMatch(term, found));
  });
  
  let html = '';
  
  // Show found signatures
  if (signatures.length > 0) {
    html += `<div class="signature-found-header">✓ Encontradas (${signatures.length})</div>`;
    signatures.forEach(sig => {
      // Display name in uppercase
      const displayName = sig.name.toUpperCase();
      html += `
        <div class="signature-result-item signature-found" data-id="${sig.id}" data-name="${esc(displayName)}" title="Clic para ${window.selectSignatureForEditor ? 'seleccionar' : 'descargar'}">
          <span class="signature-result-name">${esc(displayName)}</span>
          <div class="signature-actions">
            <button class="signature-delete-btn" data-id="${sig.id}" data-name="${esc(displayName)}" title="Eliminar firma">🗑️</button>
            <svg class="signature-download-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
          </div>
        </div>
      `;
    });
  }
  
  // Show missing names in red with upload option
  if (missingNames.length > 0) {
    html += `<div class="signature-missing-header">⚠ No encontradas (${missingNames.length})</div>`;
    missingNames.forEach(name => {
      // Display in uppercase
      const displayName = name.toUpperCase();
      html += `
        <div class="signature-result-item signature-missing">
          <span class="signature-missing-name">${esc(displayName)}</span>
          <button class="signature-upload-btn-sidepanel" data-name="${esc(displayName)}">📤 Subir</button>
        </div>
      `;
    });
  }
  
  // If nothing found at all
  if (signatures.length === 0 && missingNames.length === 0) {
    showSignaturesUploadSection(searchedTerms.join(', '));
    return;
  }
  
  $('signaturesResults').innerHTML = html;
  $('signaturesUploadSection').style.display = 'none';

  // Add click handlers for found signatures
  document.querySelectorAll('.signature-result-item.signature-found').forEach(item => {
    item.addEventListener('click', (e) => {
      // Don't trigger if clicking delete button
      if (e.target.classList.contains('signature-delete-btn')) return;
      
      if (window.selectSignatureForEditor) {
        // Called from PDF editor
        const signature = signatures.find(candidate => String(candidate.id) === item.dataset.id);
        window.selectSignatureForEditor(signature?.image_url || signaturePreferredSource(signature), item.dataset.name, signature?.svg_data || '');
      } else {
        // Normal download
        const signature = signatures.find(candidate => String(candidate.id) === item.dataset.id);
        downloadSignature(signaturePreferredSource(signature), item.dataset.name);
      }
    });
  });
  
  // Add click handlers for delete buttons
  document.querySelectorAll('.signature-delete-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm('¿Eliminar la firma de "' + btn.dataset.name + '"?')) {
        deleteSignatureFromSidepanel(btn.dataset.id, btn.dataset.name);
      }
    });
  });
  
  // Add click handlers for missing signatures upload button
  document.querySelectorAll('.signature-upload-btn-sidepanel').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      quickUploadMissingSignature(btn.dataset.name);
    });
  });
}

function showSignaturePreview(url, name, id) {
  // Remove existing overlay if any
  const existing = document.querySelector('.sig-preview-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'sig-preview-overlay';
  overlay.innerHTML = `
    <div class="sig-preview-card">
      <img src="${url}" alt="${esc(name)}">
      <div class="sig-preview-name">${esc(name)}</div>
      <div class="sig-preview-actions">
        ${window.selectSignatureForEditor ? `
          <button class="sig-btn-preview-select" id="sigPreviewSelect">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>
            Seleccionar
          </button>
        ` : ''}
        <button class="sig-btn-preview-download" id="sigPreviewDownload">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          Descargar
        </button>
        <button class="sig-btn-preview-delete" id="sigPreviewDelete">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          Eliminar
        </button>
        <button class="sig-btn-preview-close" id="sigPreviewClose">Cerrar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  // Close
  overlay.querySelector('#sigPreviewClose').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  // Download
  overlay.querySelector('#sigPreviewDownload').addEventListener('click', () => {
    downloadSignature(url, name);
  });

  // Delete
  overlay.querySelector('#sigPreviewDelete').addEventListener('click', async () => {
    if (confirm(`¿Eliminar la firma "${name}"?`)) {
      await deleteSignature(id);
      overlay.remove();
    }
  });

  // Select for editor
  const selectBtn = overlay.querySelector('#sigPreviewSelect');
  if (selectBtn) {
    selectBtn.addEventListener('click', () => {
      window.selectSignatureForEditor(url, name);
      overlay.remove();
    });
  }
}

// Delete a signature from sidepanel
async function deleteSignatureFromSidepanel(id, name) {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?id=eq.${id}`, {
      method: 'DELETE',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      }
    });
    
    if (!response.ok) {
      const errText = await response.text();
      console.error('Delete error:', errText);
      throw new Error('Error al eliminar: ' + response.status);
    }
    
    showToast('✓ Firma eliminada: ' + name);
    
    // Re-run search to update results
    invalidateSignatureIndex();
    searchSignatures();
    
  } catch (err) {
    console.error('Delete error:', err);
    showToast('Error: ' + err.message);
  }
}

// Quick upload a missing signature from sidepanel
async function quickUploadMissingSignature(name) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    showToast('Subiendo firma de ' + name + '...');
    
    try {
      // Convert to base64
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      
      // Process signature: remove white background and trim transparent borders
      let processedImage = base64;
      try {
        processedImage = await processAndTrimSignature(base64);
      } catch (err) {
        console.warn('Signature processing failed, using original:', err);
      }
      // Upload to Supabase
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
      const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        },
        body: JSON.stringify({
          id,
          name: name.toUpperCase(),
          image_url: processedImage,
          svg_data: null,
          vector_version: 0,
          user_id: currentUser.id,
          user_name: currentUser.name
        })
      });
      
      if (!response.ok) {
        const errText = await response.text();
        console.error('Upload error:', errText);
        throw new Error('Error al subir firma');
      }
      
      showToast('✓ Firma subida: ' + name);
      
      // Re-run search to update results
      invalidateSignatureIndex();
      searchSignatures();
      
    } catch (err) {
      console.error('Upload error:', err);
      showToast('Error: ' + err.message);
    }
  };
  
  input.click();
}

function renderSignatureResults(signatures, isAlphabetical = false) {
  let html = '';
  let currentLetter = '';
  
  signatures.forEach(sig => {
    // Display name in uppercase
    const displayName = sig.name.toUpperCase();
    
    // Add letter separator for alphabetical view
    if (isAlphabetical) {
      const firstLetter = displayName.charAt(0);
      if (firstLetter !== currentLetter) {
        currentLetter = firstLetter;
        html += `<div class="signature-letter-sep">${currentLetter}</div>`;
      }
    }
    
    // Simple item: just name, clickable to download or select for editor
    html += `
      <div class="signature-result-item" data-id="${sig.id}" data-name="${esc(displayName)}" title="Clic para ${window.selectSignatureForEditor ? 'seleccionar' : 'descargar'}">
        <span class="signature-result-name">${esc(displayName)}</span>
        <svg class="signature-download-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
      </div>
    `;
  });

  $('signaturesResults').innerHTML = html;
  $('signaturesUploadSection').style.display = 'none';

  // Add click handlers - click anywhere on item to download or select for editor
  document.querySelectorAll('.signature-result-item').forEach(item => {
    item.addEventListener('click', () => {
      if (window.selectSignatureForEditor) {
        // Called from PDF editor
        const signature = signatures.find(candidate => String(candidate.id) === item.dataset.id);
        window.selectSignatureForEditor(signature?.image_url || signaturePreferredSource(signature), item.dataset.name, signature?.svg_data || '');
      } else {
        // Normal download
        const signature = signatures.find(candidate => String(candidate.id) === item.dataset.id);
        downloadSignature(signaturePreferredSource(signature), item.dataset.name);
      }
    });
  });
}

// Load all signatures sorted alphabetically
async function loadAllSignatures() {
  // Show loading
  $('signaturesResults').innerHTML = '<div class="signatures-loading"></div>';

  try {
    // Query all signatures ordered by name
    const query = `?select=*&order=name.asc`;
    const url = `${SUPABASE_URL}/rest/v1/signatures${query}`;
    
    const res = await fetch(url, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      }
    });

    if (!res.ok) {
      if (res.status === 404) {
        $('signaturesResults').innerHTML = `
          <div class="signatures-empty">
            <div class="signatures-empty-icon">📭</div>
            <div class="signatures-empty-text">No hay firmas guardadas</div>
          </div>
        `;
        $('signaturesUploadSection').style.display = 'block';
        return;
      }
      throw new Error('Error al cargar firmas');
    }

    const signatures = await res.json();

    if (signatures && signatures.length > 0) {
      renderSignatureResults(signatures, true); // true = alphabetical view with separators
    } else {
      $('signaturesResults').innerHTML = `
        <div class="signatures-empty">
          <div class="signatures-empty-icon">📭</div>
          <div class="signatures-empty-text">No hay firmas guardadas</div>
        </div>
      `;
      $('signaturesUploadSection').style.display = 'block';
    }

  } catch (err) {
    console.error('Load all error:', err);
    $('signaturesResults').innerHTML = `
      <div class="signatures-empty">
        <div class="signatures-empty-icon">⚠️</div>
        <div class="signatures-empty-text">Error al cargar firmas</div>
      </div>
    `;
    $('signaturesUploadSection').style.display = 'block';
  }
}

// Preview all signatures with images in a grid
async function previewAllSignatures() {
  // Show loading
  $('signaturesResults').innerHTML = '<div class="signatures-loading"></div>';
  $('signaturesUploadSection').style.display = 'none';

  try {
    // Query all signatures ordered by name
    const query = `?select=*&order=name.asc`;
    const url = `${SUPABASE_URL}/rest/v1/signatures${query}`;

    const res = await fetch(url, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      }
    });

    if (!res.ok) {
      if (res.status === 404) {
        $('signaturesResults').innerHTML = `
          <div class="signatures-empty">
            <div class="signatures-empty-icon">📭</div>
            <div class="signatures-empty-text">No hay firmas guardadas</div>
          </div>
        `;
        return;
      }
      throw new Error('Error al cargar firmas');
    }

    const signatures = await res.json();

    if (!signatures || signatures.length === 0) {
      $('signaturesResults').innerHTML = `
        <div class="signatures-empty">
          <div class="signatures-empty-icon">📭</div>
          <div class="signatures-empty-text">No hay firmas guardadas</div>
        </div>
      `;
      return;
    }

    // Render signatures in preview grid
    let html = `
      <div class="signatures-preview-header">
        <span>📷 Vista previa de firmas (${signatures.length})</span>
        <button class="btn-close-preview" id="btnClosePreview" title="Cerrar vista previa">✕</button>
      </div>
      <div class="signatures-preview-grid">
    `;

    signatures.forEach(sig => {
      const displayName = sig.name || 'Sin nombre';
      html += `
        <div class="signature-preview-card" data-id="${sig.id}" data-name="${esc(displayName)}">
          <div class="signature-preview-image-container">
            <img src="${esc(signaturePreferredSource(sig))}" alt="${esc(displayName)}" class="signature-preview-image">
          </div>
          <div class="signature-preview-name">${esc(displayName)}</div>
          <div class="signature-preview-recrop-hint">✂ Recortar y sustituir</div>
          <button class="signature-preview-delete" data-id="${sig.id}" data-name="${esc(displayName)}" title="Eliminar firma">🗑️</button>
        </div>
      `;
    });

    html += '</div>';
    $('signaturesResults').innerHTML = html;

    // Add click handler for close button
    $('btnClosePreview').addEventListener('click', () => {
      $('signaturesResults').innerHTML = `
        <div class="signatures-empty">
          <div class="signatures-empty-icon">🔍</div>
          <div class="signatures-empty-text">Busca una firma o pulsa el botón de lista</div>
        </div>
      `;
    });

    // Add click handlers for delete buttons
    document.querySelectorAll('.signature-preview-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const name = btn.dataset.name;
        if (confirm(`¿Eliminar la firma de "${name}"?`)) {
          try {
            await deleteSignatureFromPreview(id, name);
            // Remove the card from DOM
            const card = btn.closest('.signature-preview-card');
            if (card) {
              card.style.opacity = '0';
              card.style.transform = 'scale(0.8)';
              setTimeout(() => {
                card.remove();
                // Update count
                const header = document.querySelector('.signatures-preview-header span');
                if (header) {
                  const remaining = document.querySelectorAll('.signature-preview-card').length;
                  header.textContent = `📷 Vista previa de firmas (${remaining})`;
                }
              }, 300);
            }
          } catch (err) {
            showToast('Error al eliminar: ' + err.message);
          }
        }
      });
    });

    document.querySelectorAll('.signature-preview-card').forEach(card => {
      card.addEventListener('click', event => {
        if (event.target.closest('.signature-preview-delete')) return;
        openSidepanelSignatureCrop(card.dataset.name);
      });
    });

  } catch (err) {
    console.error('Preview error:', err);
    $('signaturesResults').innerHTML = `
      <div class="signatures-empty">
        <div class="signatures-empty-icon">⚠️</div>
        <div class="signatures-empty-text">Error al cargar firmas</div>
      </div>
    `;
  }
}

function readSignaturePixelSize(source) {
  return new Promise(resolve => {
    if (!source) { resolve({ width: 0, height: 0, failed: true }); return; }
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight, failed: false });
    image.onerror = () => resolve({ width: 0, height: 0, failed: true });
    image.src = source;
  });
}

async function reviewLowQualitySignatures() {
  const results = $('signaturesResults');
  results.innerHTML = '<div class="signatures-loading"></div><div class="signatures-quality-progress">Analizando dimensiones reales…</div>';
  $('signaturesUploadSection').style.display = 'none';

  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?select=id,name,image_url&order=name.asc&limit=10000`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      }
    });
    if (!response.ok) throw new Error('No se han podido consultar las firmas');
    const signatures = await response.json();
    const lowQuality = [];
    const batchSize = 12;

    for (let start = 0; start < signatures.length; start += batchSize) {
      const batch = signatures.slice(start, start + batchSize);
      const sizes = await Promise.all(batch.map(signature => readSignaturePixelSize(signature.image_url)));
      batch.forEach((signature, index) => {
        const size = sizes[index];
        if (size.failed || size.width < 400 || size.height < 100) {
          lowQuality.push({ ...signature, ...size, score: Math.min(size.width / 400, size.height / 100) });
        }
      });
      const progress = results.querySelector('.signatures-quality-progress');
      if (progress) progress.textContent = `Analizadas ${Math.min(start + batchSize, signatures.length)} de ${signatures.length}…`;
    }

    lowQuality.sort((a, b) => a.score - b.score || String(a.name).localeCompare(String(b.name), 'es'));
    if (!lowQuality.length) {
      results.innerHTML = `<div class="signatures-preview-header"><span>✓ Todas tienen resolución suficiente</span><button class="btn-close-preview" id="btnClosePreview">✕</button></div><div class="signatures-empty"><div class="signatures-empty-icon">✅</div><div class="signatures-empty-text">No se han encontrado PNG por debajo de 400 × 100 px.</div></div>`;
    } else {
      results.innerHTML = `<div class="signatures-preview-header"><span>⚠ Baja resolución (${lowQuality.length})</span><button class="btn-close-preview" id="btnClosePreview">✕</button></div><div class="signatures-quality-note">Se muestran primero las de peor calidad. Pulsa una para recortarla y sustituirla.</div><div class="signatures-preview-grid">${lowQuality.map(signature => {
        const displayName = signature.name || 'Sin nombre';
        const resolution = signature.failed ? 'No se puede leer' : `${signature.width} × ${signature.height} px`;
        return `<div class="signature-preview-card low-quality" data-name="${esc(displayName)}"><div class="signature-preview-image-container"><img src="${esc(signature.image_url || '')}" alt="${esc(displayName)}" class="signature-preview-image"></div><div class="signature-preview-name">${esc(displayName)}</div><div class="signature-preview-resolution">${resolution}</div><div class="signature-preview-recrop-hint">✂ Recortar y sustituir</div></div>`;
      }).join('')}</div>`;
    }

    $('btnClosePreview')?.addEventListener('click', () => {
      results.innerHTML = '<div class="signatures-empty"><div class="signatures-empty-icon">🔍</div><div class="signatures-empty-text">Busca una firma o utiliza una de las vistas</div></div>';
    });
    results.querySelectorAll('.signature-preview-card.low-quality').forEach(card => {
      card.addEventListener('click', () => openSidepanelSignatureCrop(card.dataset.name));
    });
  } catch (error) {
    console.error('Low-quality signature review error:', error);
    results.innerHTML = `<div class="signatures-empty"><div class="signatures-empty-icon">⚠️</div><div class="signatures-empty-text">${esc(error.message)}</div></div>`;
    $('signaturesUploadSection').style.display = 'block';
  }
}

async function openSidepanelSignatureCrop(name) {
  document.querySelector('.sidepanel-signature-crop-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'sidepanel-signature-crop-overlay';
  overlay.innerHTML = `
    <div class="sidepanel-signature-crop-card">
      <div class="sidepanel-signature-crop-title">
        <div><strong>Recortar y sustituir</strong><span>${esc(name)}</span></div>
        <button type="button" data-close aria-label="Cerrar">×</button>
      </div>
      <p>Selecciona la pestaña donde tengas visible la firma correcta.</p>
      <div class="sidepanel-signature-crop-tabs"><div class="signatures-loading"></div></div>
    </div>`;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('[data-close]').addEventListener('click', close);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });

  try {
    const result = await chrome.runtime.sendMessage({ type: 'AGENDA_GET_CAPTURE_TABS' });
    if (!result?.success) throw new Error(result?.error || 'No se han podido consultar las pestañas');
    const list = overlay.querySelector('.sidepanel-signature-crop-tabs');
    list.innerHTML = '';
    if (!result.tabs?.length) {
      list.innerHTML = '<div class="signatures-empty-text">Abre primero el documento que contiene la firma.</div>';
      return;
    }
    result.tabs.forEach(tab => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sidepanel-signature-crop-tab';
      const title = document.createElement('strong');
      title.textContent = tab.title || 'Pestaña sin título';
      const location = document.createElement('span');
      try { location.textContent = new URL(tab.url).hostname || tab.url; }
      catch (_) { location.textContent = tab.url || ''; }
      button.append(title, location);
      button.addEventListener('click', async () => {
        button.disabled = true;
        title.textContent = 'Preparando recorte…';
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'AGENDA_START_SIGNATURE_CROP',
            name,
            tabId: tab.id,
            context: 'sidepanel',
            target: { kind: 'signature-manager' }
          });
          if (!response?.success) throw new Error(response?.error || 'No se ha podido iniciar el recorte');
          close();
        } catch (error) {
          button.disabled = false;
          title.textContent = tab.title || 'Pestaña sin título';
          showToast(error.message || 'No se ha podido abrir el recortador');
        }
      });
      list.appendChild(button);
    });
  } catch (error) {
    overlay.querySelector('.sidepanel-signature-crop-tabs').innerHTML = `<div class="signatures-empty-text">${esc(error.message)}</div>`;
  }
}

// Delete signature from preview mode
async function deleteSignatureFromPreview(id, name) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?id=eq.${id}`, {
    method: 'DELETE',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${session.access_token}`,
      'Prefer': 'return=minimal'
    }
  });

  if (!response.ok) {
    throw new Error('Error al eliminar');
  }

  showToast(`Firma de "${name}" eliminada`);
}

function showSignaturesUploadSection(searchTerm) {
  $('signaturesResults').innerHTML = `
    <div class="signatures-empty">
      <div class="signatures-empty-icon">😕</div>
      <div class="signatures-empty-text">No se encontró "${esc(searchTerm)}"</div>
    </div>
  `;
  $('signaturesUploadSection').style.display = 'block';
  $('newSignatureName').value = searchTerm;
  $('signaturePreviewArea').style.display = 'none';
  signatureFile = null;
  signaturePreviewUrl = null;
}

function handleSignatureFileSelect(e) {
  const file = e.target.files[0];
  if (file) handleSignatureFile(file);
}

function handleSignatureFile(file) {
  // Check if file is an image (handle undefined type)
  const fileType = file.type || '';
  const fileName = file.name || '';
  const isImage = fileType.startsWith('image/') || 
                  /\.(png|jpg|jpeg|gif|webp|bmp|svg)$/i.test(fileName);
  
  if (!isImage) {
    showToast('Por favor, selecciona una imagen');
    return;
  }

  signatureFile = file;

  // Create preview
  const reader = new FileReader();
  reader.onload = (e) => {
    signaturePreviewUrl = e.target.result;
    $('signaturePreviewImg').src = signaturePreviewUrl;
    $('signaturePreviewArea').style.display = 'block';
    $('signatureDropzone').style.display = 'none';
  };
  reader.readAsDataURL(file);
}

function isSvgSignatureFile(file) {
  return file?.type === 'image/svg+xml' || /\.svg$/i.test(file?.name || '');
}

async function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function sanitizeSignatureSvg(file) {
  const source = await file.text();
  const documentSvg = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (documentSvg.querySelector('parsererror') || documentSvg.documentElement?.localName !== 'svg') {
    throw new Error('El archivo SVG no es válido');
  }
  if (!documentSvg.querySelector('path')) throw new Error('El SVG no contiene paths vectoriales reales');
  if (documentSvg.querySelector('image')) throw new Error('El SVG contiene una imagen raster incrustada');
  documentSvg.querySelectorAll('script,foreignObject,iframe,object,embed').forEach(node => node.remove());
  documentSvg.querySelectorAll('*').forEach(node => {
    [...node.attributes].forEach(attribute => {
      if (/^on/i.test(attribute.name) || /^(?:href|xlink:href)$/i.test(attribute.name)) node.removeAttribute(attribute.name);
    });
  });
  const svg = new XMLSerializer().serializeToString(documentSvg.documentElement);
  return { svg, dataUrl: AgendaSignatureVector.svgToDataUrl(svg) };
}

async function prepareSignatureFile(file) {
  if (isSvgSignatureFile(file)) {
    const vector = await sanitizeSignatureSvg(file);
    const dimensions = AgendaSignatureVector.dimensions(vector.svg);
    const scale = Math.min(1, 1600 / Math.max(dimensions.width, dimensions.height));
    const fallbackWidth = Math.max(32, Math.round(dimensions.width * scale));
    const fallbackHeight = Math.max(32, Math.round(dimensions.height * scale));
    return {
      processedImage: await AgendaSignatureVector.renderSvg(vector.svg, fallbackWidth, fallbackHeight),
      svgData: '',
      vectorVersion: 0,
      isSvg: false
    };
  }
  const base64 = await readFileAsDataUrl(file);
  let processedImage = base64;
  try { processedImage = await processAndTrimSignature(base64); }
  catch (error) { console.warn('Signature processing failed, using original:', error); }
  return { processedImage, svgData: '', vectorVersion: 0, isSvg: false };
}

function clearSignaturePreview() {
  signatureFile = null;
  signaturePreviewUrl = null;
  $('signaturePreviewArea').style.display = 'none';
  $('signatureDropzone').style.display = 'block';
  $('signatureFileInput').value = '';
}

// Upload signature to Supabase
async function uploadSignature() {
  if (!signatureFile) {
    showToast('Selecciona una imagen de firma');
    return;
  }

  const name = $('newSignatureName').value.trim();
  if (!name) {
    showToast('Introduce un nombre para la firma');
    return;
  }

  const btn = $('btnUploadSignature');
  btn.disabled = true;
  btn.querySelector('.btn-text').textContent = 'Subiendo...';
  btn.querySelector('.btn-loader').style.display = 'inline-block';

  try {
    const { processedImage, svgData, vectorVersion, isSvg } = await prepareSignatureFile(signatureFile);

    console.log('Subiendo firma:', name);
    console.log('User ID:', currentUser?.id);

    const existing = await checkExistingSignatures([name.toUpperCase()]);
    const existingSignature = existing[name.toUpperCase()];
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
    const payload = {
      name: name.toUpperCase(),
      svg_data: svgData || null,
      vector_version: vectorVersion,
      user_id: currentUser.id,
      user_name: currentUser.name
    };
    // PNG-only mode: every replacement updates the raster master and clears SVG.
    if (!existingSignature || !isSvg) payload.image_url = processedImage;
    const insertRes = await fetch(existingSignature
      ? `${SUPABASE_URL}/rest/v1/signatures?id=eq.${existingSignature.id}`
      : `${SUPABASE_URL}/rest/v1/signatures`, {
      method: existingSignature ? 'PATCH' : 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(existingSignature ? payload : { id, image_url: processedImage, ...payload })
    });

    console.log('Response status:', insertRes.status);
    
    if (!insertRes.ok) {
      const errText = await insertRes.text();
      console.error('Insert error:', errText);
      
      if (insertRes.status === 404) {
        throw new Error('La tabla "signatures" no existe. Ejecuta el SQL en Supabase.');
      }
      if (errText.includes('permission denied') || errText.includes('policy')) {
        throw new Error('Error de permisos. Verifica las políticas RLS en Supabase.');
      }
      throw new Error('Error al guardar: ' + errText);
    }

    const result = await insertRes.json();
    console.log('Firma guardada:', result);

    showToast(existingSignature ? '✅ Firma sustituida correctamente' : '✅ Firma guardada correctamente');
    
    // Reset and close
    resetSignatureState();
    closeSignaturesModal();

  } catch (err) {
    console.error('Upload error:', err);
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = 'Guardar Firma';
    btn.querySelector('.btn-loader').style.display = 'none';
  }
}

// Download signature
async function downloadSignature(url, name) {
  try {
    showToast('Descargando firma...');
    
    const res = await fetch(url);
    const blob = await res.blob();
    
    const downloadUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    const isSvg = /image\/svg/i.test(blob.type) || /^data:image\/svg/i.test(url);
    a.download = `firma-${name.replace(/\s+/g, '-')}.${isSvg ? 'svg' : 'png'}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(downloadUrl);
    
    showToast('✅ Firma descargada');
  } catch (err) {
    console.error('Download error:', err);
    showToast('Error al descargar la firma');
  }
}

function safeSignatureFileName(name) {
  return String(name || 'SIN NOMBRE')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim() || 'SIN NOMBRE';
}

function makeCrc32Table() {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
}

const signatureZipCrcTable = makeCrc32Table();
function signatureCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = signatureZipCrcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipHeader(size) {
  return new Uint8Array(size);
}

function setZip16(target, offset, value) { new DataView(target.buffer).setUint16(offset, value, true); }
function setZip32(target, offset, value) { new DataView(target.buffer).setUint32(offset, value >>> 0, true); }

function signatureDosDate(date = new Date()) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function createStoredZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const dos = signatureDosDate();
  files.forEach(file => {
    const name = encoder.encode(file.name);
    const data = file.bytes;
    const crc = signatureCrc32(data);
    const local = zipHeader(30);
    setZip32(local, 0, 0x04034b50); setZip16(local, 4, 20); setZip16(local, 6, 0x0800);
    setZip16(local, 8, 0); setZip16(local, 10, dos.time); setZip16(local, 12, dos.date);
    setZip32(local, 14, crc); setZip32(local, 18, data.length); setZip32(local, 22, data.length);
    setZip16(local, 26, name.length); setZip16(local, 28, 0);
    localParts.push(local, name, data);

    const central = zipHeader(46);
    setZip32(central, 0, 0x02014b50); setZip16(central, 4, 20); setZip16(central, 6, 20);
    setZip16(central, 8, 0x0800); setZip16(central, 10, 0); setZip16(central, 12, dos.time); setZip16(central, 14, dos.date);
    setZip32(central, 16, crc); setZip32(central, 20, data.length); setZip32(central, 24, data.length);
    setZip16(central, 28, name.length); setZip16(central, 30, 0); setZip16(central, 32, 0);
    setZip16(central, 34, 0); setZip16(central, 36, 0); setZip32(central, 38, 0); setZip32(central, 42, offset);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  });
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = zipHeader(22);
  setZip32(end, 0, 0x06054b50); setZip16(end, 4, 0); setZip16(end, 6, 0);
  setZip16(end, 8, files.length); setZip16(end, 10, files.length);
  setZip32(end, 12, centralSize); setZip32(end, 16, offset); setZip16(end, 20, 0);
  return new Blob([...localParts, ...centralParts, end], { type: 'application/zip' });
}

async function signatureSourceBytes(source) {
  if (!source) throw new Error('Firma sin imagen de respaldo');
  const response = await fetch(source);
  if (!response.ok && !source.startsWith('data:')) throw new Error(`No se pudo descargar (${response.status})`);
  const blob = await response.blob();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type || '' };
}

function signatureFileExtension(source, mimeType) {
  if (/svg/i.test(mimeType) || /^data:image\/svg/i.test(source)) return 'svg';
  if (/jpe?g/i.test(mimeType) || /^data:image\/jpe?g/i.test(source)) return 'jpg';
  if (/webp/i.test(mimeType) || /^data:image\/webp/i.test(source)) return 'webp';
  return 'png';
}

async function downloadAllSignatures() {
  const button = $('btnDownloadAllSignatures');
  if (button) button.disabled = true;
  showToast('Preparando copia de todas las firmas…');
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?select=name,image_url,svg_data&order=name.asc&limit=10000`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }
    });
    if (!response.ok) throw new Error('No se ha podido consultar la base de firmas');
    const signatures = await response.json();
    if (!signatures.length) throw new Error('No hay firmas para descargar');
    const files = [];
    const usedNames = new Map();
    let failed = 0;
    for (let index = 0; index < signatures.length; index++) {
      const signature = signatures[index];
      try {
        const preferredSource = signaturePreferredSource(signature);
        const source = await signatureSourceBytes(preferredSource);
        const base = safeSignatureFileName(signature.name);
        const count = (usedNames.get(base) || 0) + 1;
        usedNames.set(base, count);
        const uniqueName = count === 1 ? base : `${base} (${count})`;
        files.push({ name: `${uniqueName}.${signatureFileExtension(preferredSource, source.type)}`, bytes: source.bytes });
      } catch (error) {
        failed++;
        console.warn(`No se pudo exportar ${signature.name}:`, error);
      }
      if (index % 10 === 0) showToast(`Preparando firmas: ${index + 1}/${signatures.length}`);
    }
    if (!files.length) throw new Error('No se pudo preparar ninguna firma');
    const zip = createStoredZip(files);
    const url = URL.createObjectURL(zip);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `firmas-agenda-staff-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast(`✅ ${files.length} firmas descargadas${failed ? ` · ${failed} con error` : ''}`);
  } catch (error) {
    console.error('Bulk signature download error:', error);
    showToast(`Error: ${error.message}`);
  } finally {
    if (button) button.disabled = false;
  }
}

async function clearAllSignatureVectors() {
  const button = $('btnClearAllSignatureVectors');
  try {
    const countResponse = await fetchSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,image_url&svg_data=not.is.null&limit=10000`);
    if (!countResponse.ok) throw new Error(`No se pudieron consultar los SVG (${countResponse.status})`);
    const rows = await countResponse.json();
    if (!rows.length) {
      showToast('No hay firmas SVG pendientes de eliminar');
      return;
    }

    const safeRows = rows.filter(row => Boolean(row.image_url));
    const protectedRows = rows.length - safeRows.length;
    if (!safeRows.length) {
      showToast(`No se puede eliminar: ${protectedRows} firmas no tienen PNG de respaldo`);
      return;
    }

    const accepted = confirm(
      `Se eliminará el SVG de ${safeRows.length} firmas que tienen PNG de respaldo.` +
      (protectedRows ? `\n\n${protectedRows} firmas solo tienen SVG y se conservarán para evitar perderlas.` : '') +
      '\n\nLos nombres y las imágenes PNG se conservarán. Esta acción no se puede deshacer desde la extensión.\n\n¿Continuar?'
    );
    if (!accepted) return;

    if (button) button.disabled = true;
    showToast(`Eliminando ${safeRows.length} SVG…`);

    const request = () => fetch(`${SUPABASE_URL}/rest/v1/signatures?svg_data=not.is.null&image_url=not.is.null`, {
      method: 'PATCH',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${session?.access_token || ''}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ svg_data: null, vector_version: 0 })
    });

    let response = await request();
    if (response.status === 401 && session?.refresh_token && await refreshSession(session.refresh_token)) {
      response = await request();
    }
    if (!response.ok) throw new Error(`No se pudieron eliminar los SVG (${response.status}): ${await response.text()}`);

    invalidateSignatureIndex();
    showToast(`✅ ${safeRows.length} SVG eliminados; los PNG se han conservado${protectedRows ? ` · ${protectedRows} sin PNG omitidos` : ''}`);
  } catch (error) {
    console.error('Clear signature SVG error:', error);
    showToast(`Error: ${error.message}`);
  } finally {
    if (button) button.disabled = false;
  }
}

// Delete signature
async function deleteSignature(id) {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/signatures?id=eq.${id}`, {
      method: 'DELETE',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`,
        'Prefer': 'return=representation'
      }
    });

    if (!res.ok) throw new Error('Error al eliminar');

    showToast('Firma eliminada');
    searchSignatures();
  } catch (err) {
    console.error('Delete error:', err);
    showToast('Error al eliminar la firma');
  }
}

// ============================================
// BULK UPLOAD SIGNATURES
// ============================================

async function handleBulkUpload(files) {
  if (!session || !currentUser) {
    showToast('Debes iniciar sesión para subir firmas');
    return;
  }

  const totalFiles = files.length;
  if (totalFiles === 0) return;

  // Extract file names (uppercase, without extension)
  const fileData = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const fileName = file.name.replace(/\.[^/.]+$/, '').toUpperCase().trim();
    fileData.push({ file, fileName, base64: null });
  }

  // Check for existing signatures with same names
  showToast('Verificando firmas existentes...');
  
  const existingSignatures = await checkExistingSignatures(fileData.map(f => f.fileName));
  
  // If there are duplicates, ask user what to do
  let actionForDuplicates = 'ask'; // 'ask', 'replace', 'keep', 'skip'
  const duplicates = fileData.filter(f => existingSignatures[f.fileName]);
  
  if (duplicates.length > 0) {
    actionForDuplicates = await askDuplicateAction(duplicates, existingSignatures);
    if (actionForDuplicates === 'cancel') {
      showToast('Carga cancelada');
      return;
    }
  }

  // Show progress UI
  $('bulkProgress').style.display = 'block';
  $('bulkResults').style.display = 'block';
  $('bulkResults').innerHTML = '';
  $('bulkProgressFill').style.width = '0%';
  $('bulkProgressText').textContent = `0 / ${totalFiles}`;

  let successCount = 0;
  let errorCount = 0;
  let skippedCount = 0;
  let replacedCount = 0;

  for (let i = 0; i < fileData.length; i++) {
    const { file, fileName } = fileData[i];
    const existing = existingSignatures[fileName];
    
    // Update progress
    const progress = ((i + 1) / totalFiles) * 100;
    $('bulkProgressFill').style.width = `${progress}%`;
    $('bulkProgressText').textContent = `${i + 1} / ${totalFiles}`;

    // Handle duplicates based on user choice
    if (existing) {
      if (actionForDuplicates === 'skip') {
        skippedCount++;
        $('bulkResults').innerHTML += `
          <div class="bulk-result-item skipped">
            <span class="bulk-result-icon">⊘</span>
            <span class="bulk-result-name">${esc(fileName)} (ya existe)</span>
          </div>
        `;
        continue;
      } else if (actionForDuplicates === 'keep') {
        skippedCount++;
        $('bulkResults').innerHTML += `
          <div class="bulk-result-item skipped">
            <span class="bulk-result-icon">→</span>
            <span class="bulk-result-name">${esc(fileName)} (mantenida)</span>
          </div>
        `;
        continue;
      }
    }

    try {
      const { processedImage, svgData, vectorVersion, isSvg } = await prepareSignatureFile(file);

      // Generate unique ID
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2);

      const payload = {
        name: fileName.toUpperCase(),
        svg_data: svgData || null,
        vector_version: vectorVersion,
        user_id: currentUser.id,
        user_name: currentUser.name
      };
      // PNG-only mode: every replacement updates the raster master and clears SVG.
      if (!existing || !isSvg) payload.image_url = processedImage;

      // Upload to Supabase
      const replacing = Boolean(existing && actionForDuplicates === 'replace');
      const response = await fetch(replacing
        ? `${SUPABASE_URL}/rest/v1/signatures?id=eq.${existing.id}`
        : `${SUPABASE_URL}/rest/v1/signatures`, {
        method: replacing ? 'PATCH' : 'POST',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        },
        body: JSON.stringify(replacing ? payload : { id, image_url: processedImage, ...payload })
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error('Upload error for', fileName, ':', errText);
        throw new Error('Error al subir');
      }

      successCount++;
      if (existing && actionForDuplicates === 'replace') {
        replacedCount++;
      }
      
      // Add to results display
      $('bulkResults').innerHTML += `
        <div class="bulk-result-item success">
          <span class="bulk-result-icon">✓</span>
          <span class="bulk-result-name">${esc(fileName)}${existing && actionForDuplicates === 'replace' ? ' (reemplazada)' : ''}</span>
        </div>
      `;

    } catch (err) {
      errorCount++;
      
      // Add to results display
      $('bulkResults').innerHTML += `
        <div class="bulk-result-item error">
          <span class="bulk-result-icon">✗</span>
          <span class="bulk-result-name">${esc(fileName)}</span>
        </div>
      `;
    }

    // Small delay to avoid rate limiting
    if (i < fileData.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  // Final summary
  let summaryMsg = `✓ ${successCount} subidas`;
  if (replacedCount > 0) summaryMsg += `, ${replacedCount} reemplazadas`;
  if (skippedCount > 0) summaryMsg += `, ${skippedCount} omitidas`;
  if (errorCount > 0) summaryMsg += `, ${errorCount} errores`;
  
  showToast(summaryMsg);
  $('bulkProgressText').textContent = summaryMsg;

  // Clear file input for next batch
  $('bulkFileInput').value = '';
}

// Check if signatures with given names already exist
async function checkExistingSignatures(names) {
  const existing = {};
  
  if (!session) return existing;
  
  try {
    // Query all signatures to check for duplicates (case-insensitive)
    const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?select=id,name`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${session.access_token}`
      }
    });
    
    if (response.ok) {
      const allSigs = await response.json();
      
      // Return matches keyed by the incoming filename, regardless of whether
      // it uses "APELLIDOS NOMBRE" or "NOMBRE APELLIDOS".
      names.forEach(name => {
        const match = allSigs.find(sig => signatureNameTokenKey(sig.name) === signatureNameTokenKey(name));
        if (match) existing[name.toUpperCase()] = match;
      });
    }
  } catch (err) {
    console.error('Error checking existing signatures:', err);
  }
  
  return existing;
}

// Show dialog asking what to do with duplicates
async function askDuplicateAction(duplicates, existingSignatures) {
  return new Promise((resolve) => {
    // Create modal HTML
    const modalHtml = `
      <div class="bulk-duplicate-modal" id="duplicateModal">
        <div class="bulk-duplicate-content">
          <div class="bulk-duplicate-header">
            <h3>⚠️ Firmas duplicadas encontradas</h3>
          </div>
          <div class="bulk-duplicate-body">
            <p>Se encontraron <strong>${duplicates.length}</strong> firma(s) que ya existen:</p>
            <div class="bulk-duplicate-list">
              ${duplicates.slice(0, 5).map(d => `
                <div class="bulk-duplicate-item">
                  <span class="bulk-duplicate-name">${esc(d.fileName)}</span>
                  <span class="bulk-duplicate-status">ya existe</span>
                </div>
              `).join('')}
              ${duplicates.length > 5 ? `<div class="bulk-duplicate-more">...y ${duplicates.length - 5} más</div>` : ''}
            </div>
            <p class="bulk-duplicate-question">¿Qué deseas hacer con los duplicados?</p>
          </div>
          <div class="bulk-duplicate-actions">
            <button class="bulk-duplicate-btn replace" data-action="replace">
              🔄 Reemplazar todas
            </button>
            <button class="bulk-duplicate-btn keep" data-action="keep">
              ✓ Mantener existentes
            </button>
            <button class="bulk-duplicate-btn skip" data-action="skip">
              ⊘ Saltar duplicados
            </button>
            <button class="bulk-duplicate-btn cancel" data-action="cancel">
              ✕ Cancelar todo
            </button>
          </div>
        </div>
      </div>
    `;
    
    // Add modal to page
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    const modal = document.getElementById('duplicateModal');
    
    // Handle button clicks
    modal.querySelectorAll('.bulk-duplicate-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        modal.remove();
        resolve(action);
      });
    });
  });
}
