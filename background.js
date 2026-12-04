// Background Service Worker for AGENDA STAFF
// v5.23.20 - Con notificaciones (excluye eventos completados)

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId });
  if (tab.url?.startsWith('https://mail.google.com/')) {
    scanGmailPersonnel(tab.id);
  }
});

// Set side panel behavior
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.tabs.onActivated.addListener(async activeInfo => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url?.startsWith('https://mail.google.com/')) scanGmailPersonnel(tab.id);
  } catch (_) {}
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url?.startsWith('https://mail.google.com/')) scanGmailPersonnel(tabId);
});

chrome.tabs.onRemoved.addListener(async tabId => {
  const crop = await getPendingSignatureCrop();
  if (crop?.cropperTabId === tabId) cancelSignatureCrop();
});

// ============================================
// CONSTANTS
// ============================================
const NOTIFICATION_CHECK_INTERVAL_MS = 30000;  // Check notifications every 30s
const MIDNIGHT_CLEANUP_INTERVAL_MS = 60000;    // Check for midnight every 60s
const BADGE_DISPLAY_DURATION_MS = 3000;        // Show badge icon for 3s
const NOTIFICATION_WINDOW_MINUTES = 1;         // Only notify within 1-minute window
const WHITE_TOLERANCE = 25;                    // Screenshot white removal tolerance

// ============================================
// NOTIFICATION SYSTEM
// ============================================

let notificationCheckInterval = null;
let scheduledEvents = [];
let notifiedEvents = new Set();
let pendingSignatureCrop = null;
let signatureCropConfirmationPromise = null;
const screenshotRequestsByTab = new Map();

async function getPendingSignatureCrop() {
  if (pendingSignatureCrop) return pendingSignatureCrop;
  const stored = await chrome.storage.session.get('pendingSignatureCrop');
  return stored.pendingSignatureCrop || null;
}

async function clearPendingSignatureCrop() {
  pendingSignatureCrop = null;
  await chrome.storage.session.remove('pendingSignatureCrop');
}

// Listen for messages from sidepanel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Respuestas sugeridas (rama de prueba): Alt+R en WhatsApp, Gmail o Chatwoot abre el panel.
  if (message?.type === 'RIA_ABRIR_PANEL' && sender.tab?.windowId !== undefined) {
    chrome.sidePanel.open({ windowId: sender.tab.windowId })
      .then(() => setTimeout(() => chrome.runtime.sendMessage({ ria: 'abrir' }).catch(() => {}), 500))
      .catch(() => {});
    return false;
  }
  if (message.type === 'START_NOTIFICATION_CHECK') {
    startNotificationCheck();
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'SCHEDULE_NOTIFICATIONS') {
    // Only schedule events that are NOT completed
    scheduledEvents = message.events.filter(ev => !ev.completed);
    console.log('Scheduled events (excluding completed):', scheduledEvents.length);
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'TEST_NOTIFICATION') {
    showTestNotification(message.title);
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'START_SCREENSHOT') {
    handleStartScreenshot(message.requestId);
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'AGENDA_START_SIGNER_REGION_CAPTURE') {
    handleStartSignerRegionCapture(message)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.type === 'CAPTURE_AREA') {
    captureAndProcessArea(message.rect, sender.tab, message.selectedText)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.type === 'SCREENSHOT_CANCELLED') {
    const request = screenshotRequestsByTab.get(sender.tab?.id);
    screenshotRequestsByTab.delete(sender.tab?.id);
    if (request?.purpose === 'signer-region') {
      notifySidepanel({ type: 'SIGNER_REGION_TEXT_CAPTURE_CANCELLED', requestId: request.requestId });
    } else {
      notifySidepanel({ type: 'SCREENSHOT_CANCELLED', requestId: typeof request === 'string' ? request : request?.requestId });
    }
    sendResponse({ success: true });
    return true;
  }
  
  if (message.type === 'SCREENSHOT_ERROR') {
    const request = screenshotRequestsByTab.get(sender.tab?.id);
    screenshotRequestsByTab.delete(sender.tab?.id);
    if (request?.purpose === 'signer-region') {
      notifySidepanel({ type: 'SIGNER_REGION_TEXT_CAPTURE_ERROR', error: message.error, requestId: request.requestId });
    } else {
      notifySidepanel({ type: 'SCREENSHOT_ERROR', error: message.error, requestId: typeof request === 'string' ? request : request?.requestId });
    }
    sendResponse({ success: true });
    return true;
  }

  if (message.type === 'SCAN_GMAIL_PERSONNEL') {
    scanActiveGmailTab()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_REQUEST_GMAIL_SCAN' && sender.tab?.id) {
    scanGmailPersonnel(sender.tab.id)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_UPLOAD_GMAIL_SIGNATURE') {
    uploadGmailSignature(message)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_GET_CAPTURE_TABS') {
    getSignatureCaptureTabs(sender.tab?.id)
      .then(tabs => sendResponse({ success: true, tabs }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_START_SIGNATURE_CROP') {
    startSignatureCrop(message, sender.tab)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_GET_SIGNATURE_CROP_SOURCE') {
    if (!pendingSignatureCrop || sender.tab?.id !== pendingSignatureCrop.cropperTabId) {
      sendResponse({ success: false, error: 'La sesión de recorte ha caducado' });
    } else {
      sendResponse({ success: true, name: pendingSignatureCrop.name, dataUrl: pendingSignatureCrop.sourceDataUrl });
    }
    return true;
  }

  if (message.type === 'AGENDA_CONFIRM_SIGNATURE_CROP') {
    confirmSignatureCrop(message, sender.tab)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'AGENDA_CANCEL_SIGNATURE_CROP') {
    cancelSignatureCrop().then(() => sendResponse({ success: true }));
    return true;
  }
});

async function getSignatureCaptureTabs(sourceTabId) {
  const tabs = await chrome.tabs.query({});
  return tabs
    .filter(tab => tab.id && tab.id !== sourceTabId && /^(https?|file):/i.test(tab.url || ''))
    .map(tab => ({ id: tab.id, windowId: tab.windowId, title: tab.title || tab.url || 'Pestaña sin título', url: tab.url || '' }));
}

async function startSignatureCrop(message, sourceTab) {
  const name = String(message.name || '').trim();
  const targetTabId = Number(message.tabId);
  if (!sourceTab?.id) {
    [sourceTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  }
  if (!name || !targetTabId || !sourceTab?.id) throw new Error('No se ha podido preparar el recorte');
  const targetTab = await chrome.tabs.get(targetTabId);
  if (!targetTab?.id || !/^(https?|file):/i.test(targetTab.url || '')) throw new Error('Esta pestaña no permite realizar capturas');
  pendingSignatureCrop = {
    name,
    context: String(message.context || 'gmail'),
    target: message.target || null,
    sourceTabId: sourceTab.id,
    sourceWindowId: sourceTab.windowId,
    targetTabId: targetTab.id,
    targetWindowId: targetTab.windowId
  };
  await chrome.windows.update(targetTab.windowId, { focused: true });
  await chrome.tabs.update(targetTab.id, { active: true });
  await new Promise(resolve => setTimeout(resolve, 250));
  pendingSignatureCrop.sourceDataUrl = await chrome.tabs.captureVisibleTab(targetTab.windowId, { format: 'png' });
  if (!pendingSignatureCrop.sourceDataUrl) throw new Error('No se ha podido capturar la pestaña seleccionada');
  const cropperTab = await chrome.tabs.create({
    windowId: targetTab.windowId,
    url: 'about:blank',
    active: true
  });
  pendingSignatureCrop.cropperTabId = cropperTab.id;
  await chrome.storage.session.set({
    pendingSignatureCrop: {
      name: pendingSignatureCrop.name,
      context: pendingSignatureCrop.context,
      target: pendingSignatureCrop.target,
      sourceTabId: pendingSignatureCrop.sourceTabId,
      sourceWindowId: pendingSignatureCrop.sourceWindowId,
      targetTabId: pendingSignatureCrop.targetTabId,
      targetWindowId: pendingSignatureCrop.targetWindowId,
      cropperTabId: pendingSignatureCrop.cropperTabId
    }
  });
  await chrome.tabs.update(cropperTab.id, { url: chrome.runtime.getURL('signature-crop.html') });
  return { success: true };
}

async function confirmSignatureCrop(message, senderTab) {
  if (signatureCropConfirmationPromise) return signatureCropConfirmationPromise;
  signatureCropConfirmationPromise = confirmSignatureCropOnce(message, senderTab);
  try {
    return await signatureCropConfirmationPromise;
  } finally {
    signatureCropConfirmationPromise = null;
  }
}

async function confirmSignatureCropOnce(message, senderTab) {
  const activeCrop = await getPendingSignatureCrop();
  if (!activeCrop || senderTab?.id !== activeCrop.cropperTabId) throw new Error('La sesión de recorte ha caducado');
  const crop = { ...activeCrop };
  const result = await uploadGmailSignature({ name: crop.name, imageUrl: message.imageUrl, svgData: message.svgData || '' });
  try {
    const savedMessage = {
      type: 'AGENDA_SIGNATURE_CROP_SAVED',
      name: crop.name,
      imageUrl: message.imageUrl,
      svgData: message.svgData || '',
      context: crop.context || 'gmail',
      target: crop.target || null
    };
    if (crop.context === 'sidepanel') await chrome.runtime.sendMessage(savedMessage);
    else await chrome.tabs.sendMessage(crop.sourceTabId, savedMessage);
    await chrome.windows.update(crop.sourceWindowId, { focused: true });
    await chrome.tabs.update(crop.sourceTabId, { active: true });
  } catch (_) {}
  await clearPendingSignatureCrop();
  if (crop.cropperTabId) setTimeout(() => chrome.tabs.remove(crop.cropperTabId).catch(() => {}), 250);
  return result;
}

async function cancelSignatureCrop() {
  const crop = await getPendingSignatureCrop();
  await clearPendingSignatureCrop();
  if (!crop) return;
  try {
    await chrome.windows.update(crop.sourceWindowId, { focused: true });
    await chrome.tabs.update(crop.sourceTabId, { active: true });
  } catch (_) {}
  if (crop.cropperTabId) setTimeout(() => chrome.tabs.remove(crop.cropperTabId).catch(() => {}), 150);
}

async function uploadGmailSignature(message) {
  const name = String(message.name || '').trim();
  const imageUrl = String(message.imageUrl || '');
  if (!name || !imageUrl.startsWith('data:image/png;base64,')) throw new Error('La firma seleccionada no es válida');
  const stored = await chrome.storage.local.get(['session', 'user']);
  if (!stored.session?.access_token || !stored.user?.id) throw new Error('Abre Agenda Staff e inicia sesión');
  const configUrl = 'https://iugutcsukxkxlgpkmzxt.supabase.co';
  const configKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1Z3V0Y3N1a3hreGxncGttenh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzc5OTExMjksImV4cCI6MjA1MzU2NzEyOX0.PpolAzqqXNBOhRlUVzplqkKeGQxzfed4gH377CidVJE';
  const signatureBody = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2),
    name: name.toUpperCase(),
    image_url: imageUrl,
    svg_data: message.svgData || null,
    vector_version: message.svgData ? 1 : 0,
    user_id: stored.user.id,
    user_name: stored.user.name || stored.user.email || 'Usuario'
  };
  const lookupUrl = new URL(`${configUrl}/rest/v1/signatures`);
  lookupUrl.searchParams.set('select', 'id,name');
  lookupUrl.searchParams.set('name', `eq.${signatureBody.name}`);
  lookupUrl.searchParams.set('limit', '20');
  const lookupResponse = await fetch(lookupUrl.toString(), {
    headers: { apikey: configKey, Authorization: `Bearer ${stored.session.access_token}` }
  });
  const existingRows = lookupResponse.ok ? await lookupResponse.json() : [];
  const existing = existingRows[0] || null;
  const saveUrl = existing
    ? `${configUrl}/rest/v1/signatures?id=eq.${encodeURIComponent(existing.id)}`
    : `${configUrl}/rest/v1/signatures`;
  if (existing) delete signatureBody.id;
  let response = await fetch(saveUrl, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      apikey: configKey,
      Authorization: `Bearer ${stored.session.access_token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(signatureBody)
  });
  if (!response.ok && message.svgData && /svg_data|vector_version|schema cache/i.test(await response.clone().text())) {
    delete signatureBody.svg_data;
    delete signatureBody.vector_version;
    response = await fetch(saveUrl, {
      method: existing ? 'PATCH' : 'POST',
      headers: { apikey: configKey, Authorization: `Bearer ${stored.session.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(signatureBody)
    });
  }
  if (!response.ok) throw new Error('No se ha podido guardar la firma');
  // Remove duplicate legacy rows only after the selected master was saved.
  if (existingRows.length > 1) {
    await Promise.allSettled(existingRows.slice(1).map(row => fetch(
      `${configUrl}/rest/v1/signatures?id=eq.${encodeURIComponent(row.id)}`,
      { method: 'DELETE', headers: { apikey: configKey, Authorization: `Bearer ${stored.session.access_token}` } }
    )));
  }
  return { success: true, name: name.toUpperCase() };
}

async function scanActiveGmailTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith('https://mail.google.com/')) {
    return { success: false, skipped: true, error: 'La pestaña activa no es Gmail' };
  }
  return scanGmailPersonnel(tab.id);
}

async function scanGmailPersonnel(tabId) {
  try {
    const stored = await chrome.storage.local.get(['session']);
    const configUrl = 'https://iugutcsukxkxlgpkmzxt.supabase.co';
    const configKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1Z3V0Y3N1a3hreGxncGttenh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzc5OTExMjksImV4cCI6MjA1MzU2NzEyOX0.PpolAzqqXNBOhRlUVzplqkKeGQxzfed4gH377CidVJE';
    const headers = { apikey: configKey };
    if (stored.session?.access_token) headers.Authorization = `Bearer ${stored.session.access_token}`;
    const response = await fetch(`${configUrl}/rest/v1/signatures?select=name&order=name.asc`, { headers });
    if (!response.ok) throw new Error('No se ha podido consultar la base de firmas');
    const signatures = await response.json();

    await chrome.scripting.executeScript({ target: { tabId }, files: ['gmail-signature-overlay.js'] });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['gmail-signature-overlay.css'] });
    await chrome.tabs.sendMessage(tabId, {
      type: 'AGENDA_SCAN_GMAIL_SIGNATURES',
      signatureNames: signatures.map(signature => signature.name).filter(Boolean)
    });
    return { success: true, signatures: signatures.length };
  } catch (error) {
    console.error('Gmail personnel scan error:', error);
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'AGENDA_GMAIL_SCAN_ERROR', error: error.message });
    } catch (_) {}
    return { success: false, error: error.message };
  }
}

function startNotificationCheck() {
  // Clear existing interval
  if (notificationCheckInterval) {
    clearInterval(notificationCheckInterval);
  }
  
  // Check every 30 seconds
  notificationCheckInterval = setInterval(checkNotifications, NOTIFICATION_CHECK_INTERVAL_MS);
  
  // Also check immediately
  checkNotifications();
  
  console.log('Notification check started');
}

async function checkNotifications() {
  // Load notification settings
  const stored = await chrome.storage.local.get(['notificationSettings']);
  const settings = stored.notificationSettings || { enabled: true, minutesBefore: 5 };
  
  if (!settings.enabled) return;
  
  const now = new Date();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  const currentDate = formatDate(now);
  
  for (const event of scheduledEvents) {
    // Skip if already notified or if completed
    if (notifiedEvents.has(event.id) || event.completed) continue;
    
    // Check if event is today
    if (event.date !== currentDate) continue;
    
    // Parse event time
    if (!event.time) continue;
    const [hours, minutes] = event.time.split(':').map(Number);
    const eventTime = hours * 60 + minutes;
    const notifyTime = eventTime - settings.minutesBefore;
    
    // Check if it's time to notify (within 1 minute window)
    if (currentTime >= notifyTime && currentTime <= notifyTime + NOTIFICATION_WINDOW_MINUTES) {
      await showEventNotification(event, settings);
      notifiedEvents.add(event.id);
    }
  }
  
  // Clear old notified events at midnight
  if (now.getHours() === 0 && now.getMinutes() === 0) {
    notifiedEvents.clear();
  }
}

async function showEventNotification(event, settings) {
  // Check notification permission before creating
  try {
    const hasPermission = await chrome.permissions.contains({ permissions: ['notifications'] });
    if (!hasPermission) {
      console.log('Notification permission not granted, skipping notification');
      return;
    }
  } catch (err) {
    console.log('Could not check notification permission:', err);
    return;
  }
  
  // Create Chrome notification
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: '📅 Recordatorio: ' + event.title,
    message: `A las ${formatTime(event.time)} - ${event.title}`,
    priority: 2,
    requireInteraction: true
  });
  
  // Play sound via offscreen document
  if (settings.sound !== 'none') {
    await playNotificationSound(settings.sound);
  }
  
  // Send to sidepanel for banner
  try {
    await chrome.runtime.sendMessage({
      type: 'SHOW_REMINDER',
      event: event
    });
  } catch (err) {
    console.log('Could not send to sidepanel');
  }
}

function showTestNotification(title) {
  // Check notification permission before creating
  chrome.permissions.contains({ permissions: ['notifications'] }, (granted) => {
    if (!granted) {
      console.log('Notification permission not granted');
      return;
    }
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: title || '🔔 Prueba de notificación',
      message: 'Las notificaciones están funcionando correctamente',
      priority: 2
    });

    playNotificationSound('bell');
  });
}

async function playNotificationSound(soundType) {
  // Create offscreen document for audio playback
  try {
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT']
    });
    
    if (existingContexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Reproducir sonido de notificación'
      });
    }
    
    await chrome.runtime.sendMessage({ type: 'PLAY_SOUND', sound: soundType });
  } catch (err) {
    console.log('Could not play sound:', err);
  }
}

// ============================================
// SCREENSHOT FUNCTIONALITY
// ============================================

async function handleStartScreenshot(requestId) {
  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab || !tab.id) {
      throw new Error('No hay pestaña activa');
    }
    
    // Check if tab.url exists before using startsWith
    if (tab.url && (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://'))) {
      throw new Error('No se puede capturar páginas de Chrome');
    }

    screenshotRequestsByTab.set(tab.id, requestId);
    
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['screenshot-selector.js']
    });
    
  } catch (err) {
    console.error('Error starting screenshot:', err);
    if (tab?.id) screenshotRequestsByTab.delete(tab.id);
    notifySidepanel({ type: 'SCREENSHOT_ERROR', error: err.message, requestId });
  }
}

async function handleStartSignerRegionCapture(message) {
  const targetTabId = Number(message.tabId);
  const requestId = String(message.requestId || '');
  if (!targetTabId || !requestId) throw new Error('Solicitud de captura incompleta');
  const targetTab = await chrome.tabs.get(targetTabId);
  if (!/^(https?|file):/i.test(targetTab?.url || '')) throw new Error('Selecciona una pestaña web o un archivo abierto en Chrome');

  screenshotRequestsByTab.set(targetTabId, { purpose: 'signer-region', requestId });
  try {
    await chrome.scripting.executeScript({ target: { tabId: targetTabId }, files: ['screenshot-selector.js'] });
    return { success: true };
  } catch (error) {
    screenshotRequestsByTab.delete(targetTabId);
    throw new Error('No se pudo activar la selección en esa pestaña. Comprueba que sea una página web abierta en Chrome.');
  }
}

async function captureAndProcessArea(rect, senderTab, selectedText = '') {
  try {
    const request = screenshotRequestsByTab.get(senderTab?.id);
    const requestId = typeof request === 'string' ? request : request?.requestId;
    const dataUrl = await chrome.tabs.captureVisibleTab(senderTab?.windowId, { format: 'png' });
    
    if (!dataUrl) {
      throw new Error('No se pudo capturar la pantalla');
    }
    
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    
    const img = await createImageBitmap(blob);
    
    const canvas = new OffscreenCanvas(rect.width, rect.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    
    ctx.drawImage(
      img,
      rect.x, rect.y, rect.width, rect.height,
      0, 0, rect.width, rect.height
    );
    
    const imageData = ctx.getImageData(0, 0, rect.width, rect.height);
    const data = imageData.data;
    
    const tolerance = WHITE_TOLERANCE;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      
      if (r > 255 - tolerance && g > 255 - tolerance && b > 255 - tolerance) {
        data[i + 3] = 0;
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
    
    const resultBlob = await canvas.convertToBlob({ type: 'image/png' });
    
    const reader = new FileReader();
    const base64 = await new Promise((resolve, reject) => {
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Error leyendo blob'));
      reader.readAsDataURL(resultBlob);
    });
    
    screenshotRequestsByTab.delete(senderTab?.id);
    if (request?.purpose === 'signer-region') {
      notifySidepanel({
        type: 'SIGNER_REGION_TEXT_CAPTURE_RESULT',
        requestId,
        selectedText: String(selectedText || ''),
        dataUrl: base64
      });
    } else {
      notifySidepanel({ type: 'SCREENSHOT_RESULT', dataUrl: base64, requestId });
    }
    
    return { success: true };
    
  } catch (err) {
    console.error('Error capturing area:', err);
    // Keep the request mapping until screenshot-selector reports
    // SCREENSHOT_ERROR, so the error returns to the initiating panel only.
    throw err;
  }
}

async function notifySidepanel(message) {
  try {
    await chrome.runtime.sendMessage(message);
  } catch (err) {
    console.log('Could not notify sidepanel:', err.message);
  }
}

// ============================================
// CONTEXT MENU
// ============================================

chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'update') {
    const update = {
      status: 'installed',
      version: chrome.runtime.getManifest().version,
      previousVersion: details.previousVersion || '',
      detectedAt: Date.now()
    };
    void chrome.storage.local.set({ agendaStaffUpdateNotice: update });
  }
  if (details.reason === 'update') {
    void chrome.action.setBadgeText({ text: '' });
    void chrome.storage.local.get('agendaStaffUpdateNotifiedVersion').then(stored => {
      if (stored.agendaStaffUpdateNotifiedVersion) {
        chrome.notifications.clear('agenda-staff-update-' + stored.agendaStaffUpdateNotifiedVersion);
      }
    });
  }
  console.log('AGENDA STAFF v5.23.20 instalada');
  
  chrome.contextMenus.create({
    id: "sendToAgenda",
    title: "Enviar a AGENDA STAFF",
    contexts: ["selection"]
  });
});

chrome.runtime.onUpdateAvailable.addListener(details => {
  const update = {
    status: 'available',
    version: details.version,
    detectedAt: Date.now()
  };
  void chrome.storage.local.set({ agendaStaffUpdateNotice: update });
  void chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
  void chrome.action.setBadgeText({ text: '↑' });

  const notificationId = 'agenda-staff-update-' + details.version;
  void chrome.storage.local.get('agendaStaffUpdateNotifiedVersion').then(stored => {
    if (stored.agendaStaffUpdateNotifiedVersion === details.version) return;
    return chrome.storage.local.set({ agendaStaffUpdateNotifiedVersion: details.version }).then(() => {
      chrome.notifications.create(notificationId, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: 'Actualización de Agenda Staff disponible',
        message: 'Chrome la instalará automáticamente. Cierra y vuelve a abrir Agenda Staff para aplicarla.'
      });
    });
  }).catch(error => console.warn('[Agenda Staff] No se pudo mostrar el aviso de actualización:', error));
});


chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "sendToAgenda") {
    const stored = await chrome.storage.local.get(['session', 'user']);
    
    if (!stored.session || !stored.user) {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
      setTimeout(() => chrome.action.setBadgeText({ text: '' }), BADGE_DISPLAY_DURATION_MS);
      return;
    }
    
    const selectedText = info.selectionText.trim();
    sendToSupabase(selectedText, stored.session.access_token, stored.user.id, stored.user.name);
  }
});

function detectDate(text) {
  const lowerText = text.toLowerCase();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  if (lowerText.includes('hoy') || lowerText.includes('today')) {
    return formatDate(today);
  }
  
  if (lowerText.includes('mañana') || lowerText.includes('manana') || lowerText.includes('tomorrow')) {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return formatDate(tomorrow);
  }
  
  if (lowerText.includes('pasado mañana') || lowerText.includes('pasado manana')) {
    const dayAfter = new Date(today);
    dayAfter.setDate(dayAfter.getDate() + 2);
    return formatDate(dayAfter);
  }
  
  const days = {
    'domingo': 0, 'sunday': 0,
    'lunes': 1, 'monday': 1,
    'martes': 2, 'tuesday': 2,
    'miércoles': 3, 'miercoles': 3, 'wednesday': 3,
    'jueves': 4, 'thursday': 4,
    'viernes': 5, 'friday': 5,
    'sábado': 6, 'sabado': 6, 'saturday': 6
  };
  
  for (const [dayName, dayNum] of Object.entries(days)) {
    if (lowerText.includes(dayName)) {
      const result = new Date(today);
      const currentDay = result.getDay();
      let daysUntil = dayNum - currentDay;
      if (daysUntil <= 0) daysUntil += 7;
      result.setDate(result.getDate() + daysUntil);
      return formatDate(result);
    }
  }
  
  return formatDate(today);
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTime(time) {
  if (!time) return '';
  const [h, m] = time.split(':');
  const hr = parseInt(h);
  const ap = hr >= 12 ? 'PM' : 'AM';
  return `${hr % 12 || 12}:${m} ${ap}`;
}

async function sendToSupabase(content, accessToken, userId, userName) {
  // SUPABASE_URL and SUPABASE_KEY are loaded from supabase-config.js (imported by sidepanel)
  // In service worker context, we need them defined here since scripts don't share scope
  const SUPABASE_URL = 'https://iugutcsukxkxlgpkmzxt.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1Z3V0Y3N1a3hreGxncGttenh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzc5OTExMjksImV4cCI6MjA1MzU2NzEyOX0.PpolAzqqXNBOhRlUVzplqkKeGQxzfed4gH377CidVJE';
  
  const detectedDate = detectDate(content);
  
  const emailMatch = content.match(/[\w.-]+@[\w.-]+\.\w+/);
  const phoneMatch = content.match(/[\+]?[(]?[0-9]{1,4}[)]?[-\s.]?[0-9]{1,4}[-\s.]?[0-9]{1,4}[-\s.]?[0-9]{1,9}/);
  
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
  
  const eventData = {
    id: id,
    title: content,
    date: detectedDate,
    description: content,
    color: emailMatch ? '#10b981' : (phoneMatch ? '#f59e0b' : '#8b5cf6'),
    completed: false,
    user_id: userId,
    user_name: userName || 'Usuario'
  };
  
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/calendar_events`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(eventData)
    });
    
    if (res.ok) {
      chrome.action.setBadgeText({ text: '✓' });
      chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
      setTimeout(() => chrome.action.setBadgeText({ text: '' }), BADGE_DISPLAY_DURATION_MS);
    } else {
      throw new Error('Error saving');
    }
  } catch (err) {
    console.error('Error sending to Supabase:', err);
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), BADGE_DISPLAY_DURATION_MS);
  }
}

// Clean up old notified events periodically
setInterval(() => {
  const now = new Date();
  if (now.getHours() === 0 && now.getMinutes() === 0) {
    notifiedEvents.clear();
    console.log('Cleared notified events for new day');
  }
}, MIDNIGHT_CLEANUP_INTERVAL_MS);

// ============================================
// NOTAS STAFF · aviso diario de guardia a las 18:30
// ============================================
const NOTAS_STAFF_ALARM = 'notas-staff-guardia';
const NOTAS_STAFF_HOUR = 18;
const NOTAS_STAFF_MINUTE = 30;
const NOTAS_STAFF_NOTIFICATION = 'notas-staff-guardia';

function nextNotasStaffTime(from = new Date()) {
  const next = new Date(from);
  next.setHours(NOTAS_STAFF_HOUR, NOTAS_STAFF_MINUTE, 0, 0);
  if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

async function scheduleNotasStaffAlarm() {
  try {
    // Se programa cada día a mano para respetar el cambio de hora (verano/invierno).
    await chrome.alarms.create(NOTAS_STAFF_ALARM, { when: nextNotasStaffTime() });
  } catch (error) {
    console.warn('[Notas Staff] No se pudo programar el aviso de las 18:30:', error);
  }
}

async function fetchNotasStaffPending() {
  const stored = await chrome.storage.local.get(['session']);
  const token = stored.session?.access_token;
  if (!token) return null;
  const url = 'https://iugutcsukxkxlgpkmzxt.supabase.co/rest/v1/notas_staff?select=texto,hecho,created_at&hecho=eq.false&order=created_at.desc&limit=50';
  const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1Z3V0Y3N1a3hreGxncGttenh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzc5OTExMjksImV4cCI6MjA1MzU2NzEyOX0.PpolAzqqXNBOhRlUVzplqkKeGQxzfed4gH377CidVJE';
  try {
    const response = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!response.ok) return null; // sesión caducada o tabla aún no creada: aviso genérico
    const important = text => /^\s*importante\s*:/i.test(String(text || ''));
    const weekAgo = Date.now() - 7 * 864e5;
    return (await response.json())
      .filter(n => important(n.texto) || new Date(n.created_at).getTime() >= weekAgo)
      .sort((a, b) => important(b.texto) - important(a.texto));
  } catch (_) {
    return null;
  }
}

const todayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function inGuardiaWindow(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins >= NOTAS_STAFF_HOUR * 60 + NOTAS_STAFF_MINUTE;
}

// Avisa una sola vez al día, a partir de las 18:30 (si Chrome se abre más tarde, avisa al abrirlo).
async function maybeShowNotasStaffReminder() {
  if (!inGuardiaWindow()) return;
  const { notasStaffLastReminder } = await chrome.storage.local.get('notasStaffLastReminder');
  if (notasStaffLastReminder === todayKey()) return;
  await chrome.storage.local.set({ notasStaffLastReminder: todayKey() });
  await showNotasStaffReminder();
}

async function showNotasStaffReminder() {
  try {
    const granted = await chrome.permissions.contains({ permissions: ['notifications'] });
    if (!granted) return;
  } catch (_) { return; }
  const notes = await fetchNotasStaffPending();
  let message;
  if (notes === null) message = 'Hora de la guardia: abre Agenda Staff y revisa las Notas Staff.';
  else if (!notes.length) message = 'Hora de la guardia: no hay notas pendientes hoy.';
  else {
    const lines = notes.slice(0, 3).map(n => '• ' + String(n.texto).replace(/\s+/g, ' ').slice(0, 90));
    if (notes.length > 3) lines.push(`… y ${notes.length - 3} más`);
    message = lines.join('\n');
  }
  const title = notes && notes.length
    ? `📝 Notas Staff · Guardia (${notes.length} pendiente${notes.length === 1 ? '' : 's'})`
    : '📝 Notas Staff · Guardia';
  await chrome.notifications.clear(NOTAS_STAFF_NOTIFICATION).catch(() => {});
  chrome.notifications.create(NOTAS_STAFF_NOTIFICATION, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
    priority: 2,
    requireInteraction: true
  });
  try { await playNotificationSound('bell'); } catch (_) {}
  chrome.runtime.sendMessage({ type: 'NOTAS_STAFF_REMINDER' }).catch(() => {});
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== NOTAS_STAFF_ALARM) return;
  void (async () => {
    await maybeShowNotasStaffReminder();
    await scheduleNotasStaffAlarm();
  })();
});

chrome.notifications.onClicked.addListener(async notificationId => {
  if (notificationId !== NOTAS_STAFF_NOTIFICATION) return;
  chrome.notifications.clear(notificationId);
  try {
    const win = await chrome.windows.getLastFocused();
    if (win?.id !== undefined) {
      await chrome.windows.update(win.id, { focused: true });
      await chrome.sidePanel.open({ windowId: win.id });
    }
  } catch (_) { /* si Chrome no deja abrir el panel, la persona lo abre con el icono */ }
  setTimeout(() => chrome.runtime.sendMessage({ type: 'NOTAS_STAFF_REMINDER' }).catch(() => {}), 600);
});

chrome.runtime.onInstalled.addListener(() => { void scheduleNotasStaffAlarm(); });
chrome.runtime.onStartup.addListener(() => {
  void chrome.alarms.get(NOTAS_STAFF_ALARM).then(alarm => { if (!alarm) return scheduleNotasStaffAlarm(); });
  void maybeShowNotasStaffReminder();
});
void chrome.alarms.get(NOTAS_STAFF_ALARM).then(alarm => { if (!alarm) return scheduleNotasStaffAlarm(); }).catch(() => {});
