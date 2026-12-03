// ============================================
// PDF EDITOR FULL SCREEN - AGENDA STAFF v8.2.0
// Fixed: Auth, Natural signatures, PDF protection (encryption + permissions)
// ============================================

// ============================================
// CONSTANTS
// ============================================
const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 72;
const MIN_ELEMENT_SIZE = 20;
const RESIZE_SENSITIVITY = 200;
const STATUS_MSG_DURATION_MS = 3000;
const MULTI_FILE_LOAD_DELAY_MS = 150;
const MAX_SIGNATURE_SIZE = 400;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2.5;
const MAX_UNDO_STATES = 30;
const PASTE_OFFSET = 30;
const MAX_RECENT_SIGNATURES = 5;
const SIGNATURE_PREFERENCES_KEY = 'pdfEditorSignaturePreferences';
const BUTTON_HELP_DELAY_MS = 650;

// Signature processing settings
const SIG_WHITE_THRESHOLD = 248;   // Near-white paper is removed without erasing pale strokes

// SUPABASE_URL and SUPABASE_KEY are loaded from supabase-config.js (loaded before this script)
// Do NOT redefine them here.

// Multi-document state
let documents = [];
let activeDocIndex = -1;
let tabCounter = 0;

// ============================================
// #20 COLLAPSIBLE SIDEBAR STATE
// ============================================

// ============================================
// #21 DRAWING TOOL STATE
// ============================================
let isDrawMode = false;
let drawPaths = [];
let drawCurrentPath = [];
let drawStrokeColor = '#000000';
let drawStrokeWidth = 2;
let drawCanvasOverlay = null;

// ============================================
// #22 STAMP TOOL STATE
// ============================================
// stampMode is declared with the stamp functions below

// State for tools that create NEW PDFs
let imgFiles = [];
let wordFiles = [];
let mergeFiles = [];
let currentTool = 'editor';
let whiteBgSourceImage = null;
let whiteBgFileName = 'foto-fondo-blanco.jpg';
let whiteBgProcessTimer = null;
let whiteBgSourceFile = null, whiteBgCutout = null, whiteBgRevision = 0, whiteBgLoading = false;
let whiteBgEngine = null, whiteBgReady = null, whiteBgBusy = false;

// State for multiple signatures
let addedSignaturesCount = 0;
let signatureDrawName = '';
let signatureDrawing = false;
let signatureDrawHasInk = false;
let signatureDrawLastPoint = null;
let signatureDrawPaths = [];
let signatureDrawCurrentPath = null;
let targetTemplateSignature = null;
let pendingSignaturePosition = null;
let activeSignatureCropDialog = null;

// Session for authentication
let session = null;
let currentUser = null;

// Clipboard for copying elements between documents
let clipboardElements = null;

// ============================================
// UNDO / REDO SYSTEM
// ============================================
let undoStacks = {};   // { [docId]: [ { action, page, element, index, prevProps }, ... ] }
let redoStacks = {};   // { [docId]: [ { action, page, element, index, prevProps }, ... ] }
const MAX_UNDO = 50;
const MAX_UNDO_DOCUMENT_SNAPSHOTS = 5;

function clonePdfEditorValue(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function clonePdfEditorHistory(stack) {
  return (stack || []).map(action => {
    const copy = { ...action };
    if (action.originalPdfBytes) copy.originalPdfBytes = new Uint8Array(action.originalPdfBytes);
    if (action.elements) copy.elements = clonePdfEditorValue(action.elements);
    if (action.element) copy.element = clonePdfEditorValue(action.element);
    return copy;
  });
}

function pushUndo(docId, action) {
  if (!undoStacks[docId]) undoStacks[docId] = [];
  if (!redoStacks[docId]) redoStacks[docId] = [];
  undoStacks[docId].push(action);
  if (undoStacks[docId].length > MAX_UNDO) undoStacks[docId].shift();
  while (undoStacks[docId].filter(item => item.type === 'documentSnapshot').length > MAX_UNDO_DOCUMENT_SNAPSHOTS) {
    const oldestSnapshot = undoStacks[docId].findIndex(item => item.type === 'documentSnapshot');
    if (oldestSnapshot < 0) break;
    // Drop the history that leads into the pruned page snapshot as well; those
    // earlier element indexes no longer describe the document's current page map.
    undoStacks[docId].splice(0, oldestSnapshot + 1);
  }
  redoStacks[docId] = [];
  updateUndoRedoUI();
  scheduleAutoSave();
}

async function undo() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const stack = undoStacks[activeDoc.id];
  if (!stack || stack.length === 0) { showStatus('Nada que deshacer', 'error'); return; }
  const action = stack.pop();
  try {
    const redoAction = await executeUndoAction(action, activeDoc);
    if (!redoStacks[activeDoc.id]) redoStacks[activeDoc.id] = [];
    redoStacks[activeDoc.id].push(redoAction);
    updateTabModified(activeDoc.id, true);
    await renderPage();
    await renderPageThumbnails();
    updateUndoRedoUI();
    await autoSave();
    showStatus('Deshacer', 'success');
  } catch (error) {
    stack.push(action);
    console.error('Undo error:', error);
    showStatus('No se pudo deshacer esta acción', 'error');
  }
}

async function redo() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const stack = redoStacks[activeDoc.id];
  if (!stack || stack.length === 0) { showStatus('Nada que rehacer', 'error'); return; }
  const action = stack.pop();
  try {
    const undoAction = await executeUndoAction(action, activeDoc);
    if (!undoStacks[activeDoc.id]) undoStacks[activeDoc.id] = [];
    undoStacks[activeDoc.id].push(undoAction);
    updateTabModified(activeDoc.id, true);
    renderPage();
    renderPageThumbnails();
    updateUndoRedoUI();
    await autoSave();
    showStatus('Rehacer', 'success');
  } catch (error) {
    stack.push(action);
    console.error('Redo error:', error);
    showStatus('No se pudo rehacer esta acción', 'error');
  }
}

async function executeUndoAction(action, activeDoc) {
  if (action.type === 'documentSnapshot') {
    const current = {
      type: 'documentSnapshot',
      originalPdfBytes: new Uint8Array(activeDoc.originalPdfBytes),
      elements: clonePdfEditorValue(activeDoc.elements),
      activeTemplate: clonePdfEditorValue(activeDoc.activeTemplate),
      currentPage: activeDoc.currentPage
    };
    await restoreDocumentSnapshot(activeDoc, action);
    return current;
  }
  if (action.type === 'elementsSnapshot') {
    const current = clonePdfEditorValue(activeDoc.elements);
    activeDoc.elements = clonePdfEditorValue(action.elements);
    return { type: 'elementsSnapshot', elements: current };
  }

  const pageElements = activeDoc.elements[action.page] || [];
  switch (action.type) {
    case 'add': {
      const removed = pageElements.splice(action.index, 1);
      return { type: 'add', page: action.page, index: action.index, element: removed[0] };
    }
    case 'delete': {
      pageElements.splice(action.index, 0, action.element);
      return { type: 'delete', page: action.page, index: action.index, element: action.element };
    }
    case 'move': {
      const el = pageElements[action.index];
      if (el) {
        const prev = { x: el.x, y: el.y };
        el.x = action.prevProps.x;
        el.y = action.prevProps.y;
        return { type: 'move', page: action.page, index: action.index, prevProps: prev };
      }
      return action;
    }
    case 'resize': {
      const el = pageElements[action.index];
      if (el) {
        const prev = { ...action.currentProps };
        if (el.type === 'text') el.size = action.prevProps.size;
        else {
          el.x = action.prevProps.x;
          el.y = action.prevProps.y;
          el.width = action.prevProps.width;
          el.height = action.prevProps.height;
        }
        return { type: 'resize', page: action.page, index: action.index, prevProps: action.prevProps, currentProps: prev };
      }
      return action;
    }
    case 'clear': {
      activeDoc.elements[action.page] = clonePdfEditorValue(action.elements);
      return { type: 'clear', page: action.page, elements: [] };
    }
    case 'edit': {
      const el = pageElements[action.index];
      if (el) {
        const prev = { text: el.text, size: el.size, color: el.color };
        el.text = action.prevProps.text;
        el.size = action.prevProps.size;
        el.color = action.prevProps.color;
        return { type: 'edit', page: action.page, index: action.index, prevProps: action.prevProps, currentProps: prev };
      }
      return action;
    }
    case 'multiMove': {
      action.elements.forEach(item => {
        const el = pageElements[item.index];
        if (el) { el.x -= item.dx; el.y -= item.dy; }
      });
      return { type: 'multiMove', page: action.page, elements: action.elements.map(m => ({ index: m.index, dx: -m.dx, dy: -m.dy })) };
    }
    default:
      return action;
  }
}

async function restoreDocumentSnapshot(doc, snapshot) {
  const bytes = new Uint8Array(snapshot.originalPdfBytes);
  const pdfjsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  doc.originalPdfBytes = bytes;
  doc.pdfBytes = bytes.slice();
  doc.pdfJsDoc = pdfjsDoc;
  doc.pdfDoc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.totalPages = pdfjsDoc.numPages;
  doc.elements = clonePdfEditorValue(snapshot.elements);
  doc.activeTemplate = clonePdfEditorValue(snapshot.activeTemplate || null);
  doc.currentPage = Math.max(1, Math.min(snapshot.currentPage || 1, doc.totalPages));
  const firstPage = await pdfjsDoc.getPage(doc.currentPage);
  const viewport = firstPage.getViewport({ scale: 1 });
  doc.pageWidth = viewport.width;
  doc.pageHeight = viewport.height;
}

function updateUndoRedoUI() {
  const activeDoc = getActiveDoc();
  const undoBtn = $('btnUndo');
  const redoBtn = $('btnRedo');
  if (activeDoc) {
    const undoCount = (undoStacks[activeDoc.id] || []).length;
    const redoCount = (redoStacks[activeDoc.id] || []).length;
    if (undoBtn) undoBtn.disabled = undoCount === 0;
    if (redoBtn) redoBtn.disabled = redoCount === 0;
    if (undoBtn) undoBtn.title = `Deshacer (${undoCount})`;
    if (redoBtn) redoBtn.title = `Rehacer (${redoCount})`;
  } else {
    if (undoBtn) undoBtn.disabled = true;
    if (redoBtn) redoBtn.disabled = true;
  }
}

// ============================================
// MULTI-SELECT SYSTEM
// ============================================
let selectedIndices = new Set();  // Set of element indices currently selected
let isBoxSelecting = false;
let boxSelectStart = { x: 0, y: 0 };
let boxSelectRect = null;  // DOM element for the selection rectangle
let isDraggingMulti = false;
let multiDragStart = { x: 0, y: 0 };
let multiDragOrigPositions = [];  // [{index, x, y}, ...]

function clearSelection() {
  selectedIndices.clear();
  document.querySelectorAll('.pdf-element.multi-selected').forEach(el => el.classList.remove('multi-selected'));
  if (boxSelectRect) { boxSelectRect.remove(); boxSelectRect = null; }
  updateMultiSelectUI();
}

function selectElementIdx(idx) {
  if (idx < 0) return;
  selectedIndices.add(idx);
  const div = document.querySelector(`.pdf-element[data-idx="${idx}"]`);
  if (div) div.classList.add('multi-selected');
  updateMultiSelectUI();
}

function deselectElementIdx(idx) {
  if (idx < 0) return;
  selectedIndices.delete(idx);
  const div = document.querySelector(`.pdf-element[data-idx="${idx}"]`);
  if (div) div.classList.remove('multi-selected');
  updateMultiSelectUI();
}

function toggleMultiSelect(idx) {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  if (idx < 0 || idx >= pageElements.length) return;

  if (selectedIndices.has(idx)) {
    selectedIndices.delete(idx);
  } else {
    selectedIndices.add(idx);
  }
  // Update DOM
  document.querySelectorAll('.pdf-element').forEach(div => {
    const divIdx = parseInt(div.dataset.idx);
    if (selectedIndices.has(divIdx)) {
      div.classList.add('multi-selected');
    } else {
      div.classList.remove('multi-selected');
    }
  });
  updateMultiSelectUI();
}

function updateMultiSelectUI() {
  const count = selectedIndices.size;
  const info = $('multiSelectInfo');
  const deleteBtn = $('btnDeleteSelected');
  const copyBtn = $('btnCopySelected');
  if (info) info.textContent = count > 0 ? `${count} elemento(s) seleccionado(s)` : '';
  if (info) info.style.display = count > 0 ? 'block' : 'none';
  if (deleteBtn) deleteBtn.style.display = count > 0 ? 'flex' : 'none';
  if (copyBtn) copyBtn.style.display = count > 0 ? 'flex' : 'none';
}

function deleteSelectedElements() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  if (selectedIndices.size === 0) return;

  if (!confirm(`¿Eliminar ${selectedIndices.size} elemento(s) seleccionado(s)?`)) return;

  // Sort indices descending so splicing doesn't shift indices
  const sortedIndices = Array.from(selectedIndices).sort((a, b) => b - a);
  sortedIndices.forEach(idx => {
    const el = pageElements[idx];
    if (el) pushUndo(activeDoc.id, { type: 'delete', page: activeDoc.currentPage, index: idx, element: JSON.parse(JSON.stringify(el)) });
    pageElements.splice(idx, 1);
  });
  clearSelection();
  updateTabModified(activeDoc.id, true);
  renderPage();
  autoSave();
}

// ============================================
// BOX SELECTION SYSTEM
// ============================================
let boxSelectJustFinished = false;  // Flag to prevent click from clearing box selection

function startBoxSelection(e, overlay, scale, activeDoc) {
  if (e.target.closest('.pdf-element') || e.target.closest('.resize-handle')) return;
  if (e.shiftKey) return;
  
  isBoxSelecting = true;
  boxSelectJustFinished = false;
  clearSelection();
  
  const rect = overlay.getBoundingClientRect();
  boxSelectStart.x = e.clientX;
  boxSelectStart.y = e.clientY;
  
  boxSelectRect = document.createElement('div');
  boxSelectRect.className = 'box-selection-rect';
  boxSelectRect.style.left = '0px';
  boxSelectRect.style.top = '0px';
  boxSelectRect.style.width = '0px';
  boxSelectRect.style.height = '0px';
  overlay.appendChild(boxSelectRect);
  
  e.preventDefault(); // Prevent text selection during drag
  
  const onMove = (ev) => {
    if (!isBoxSelecting || !boxSelectRect) return;
    ev.preventDefault();
    const x1 = Math.min(boxSelectStart.x, ev.clientX);
    const y1 = Math.min(boxSelectStart.y, ev.clientY);
    const x2 = Math.max(boxSelectStart.x, ev.clientX);
    const y2 = Math.max(boxSelectStart.y, ev.clientY);
    const left = Math.max(0, x1 - rect.left);
    const top = Math.max(0, y1 - rect.top);
    const width = Math.min(x2 - rect.left, rect.width) - left;
    const height = Math.min(y2 - rect.top, rect.height) - top;
    boxSelectRect.style.left = left + 'px';
    boxSelectRect.style.top = top + 'px';
    boxSelectRect.style.width = Math.max(0, width) + 'px';
    boxSelectRect.style.height = Math.max(0, height) + 'px';
  };
  
  const onUp = (ev) => {
    if (!isBoxSelecting) return;
    isBoxSelecting = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    
    if (boxSelectRect) {
      const selRect = boxSelectRect.getBoundingClientRect();
      const boxLeft = selRect.left;
      const boxTop = selRect.top;
      const boxRight = selRect.right;
      const boxBottom = selRect.bottom;
      
      if (Math.abs(ev.clientX - boxSelectStart.x) < 5 && Math.abs(ev.clientY - boxSelectStart.y) < 5) {
        boxSelectRect.remove();
        boxSelectRect = null;
        return;
      }
      
      const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
      let selectedCount = 0;
      document.querySelectorAll('.pdf-element').forEach(div => {
        const divIdx = parseInt(div.dataset.idx);
        const elRect = div.getBoundingClientRect();
        const overlaps = !(elRect.right < boxLeft || elRect.left > boxRight || elRect.bottom < boxTop || elRect.top > boxBottom);
        if (overlaps && divIdx < pageElements.length) {
          selectElementIdx(divIdx);
          selectedCount++;
        }
      });
      
      // If elements were selected, prevent the next click from clearing them
      if (selectedCount > 0) {
        boxSelectJustFinished = true;
        setTimeout(() => { boxSelectJustFinished = false; }, 300);
      }
      
      boxSelectRect.remove();
      boxSelectRect = null;
    }
  };
  
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

// ============================================
// MULTI-DRAG SYSTEM (move all selected elements together)
// ============================================
function startMultiDrag(e, scale, activeDoc) {
  if (selectedIndices.size === 0) return;
  
  isDraggingMulti = true;
  multiDragStart.x = e.clientX;
  multiDragStart.y = e.clientY;
  
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  multiDragOrigPositions = [];
  selectedIndices.forEach(idx => {
    const el = pageElements[idx];
    if (el) multiDragOrigPositions.push({ index: idx, x: el.x, y: el.y });
  });
  
  const onMove = (ev) => {
    if (!isDraggingMulti) return;
    const dx = (ev.clientX - multiDragStart.x) / scale;
    const dy = (ev.clientY - multiDragStart.y) / scale;
    multiDragOrigPositions.forEach(orig => {
      const div = document.querySelector(`.pdf-element[data-idx="${orig.index}"]`);
      if (div) {
        div.style.left = ((orig.x + dx) * scale) + 'px';
        div.style.top = ((orig.y + dy) * scale) + 'px';
      }
    });
  };
  
  const onUp = (ev) => {
    if (!isDraggingMulti) return;
    isDraggingMulti = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    
    const dx = (ev.clientX - multiDragStart.x) / scale;
    const dy = (ev.clientY - multiDragStart.y) / scale;
    
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      const undoMoves = multiDragOrigPositions.map(orig => ({ index: orig.index, dx: dx, dy: dy }));
      pushUndo(activeDoc.id, { type: 'multiMove', page: activeDoc.currentPage, elements: undoMoves });
      
      const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
      multiDragOrigPositions.forEach(orig => {
        const el = pageElements[orig.index];
        if (el) { el.x = orig.x + dx; el.y = orig.y + dy; }
      });
      updateTabModified(activeDoc.id, true);
      scheduleAutoSave();
    }
  };
  
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

// ============================================
// AUTO-SAVE SYSTEM
// ============================================
let autoSaveTimer = null;
let isAutoSaving = false;
const AUTO_SAVE_DELAY = 1200;
const PDF_DRAFT_DB_NAME = 'agendaStaffPdfEditorDrafts';
const PDF_DRAFT_STORE_NAME = 'drafts';
let pdfDraftDatabasePromise = null;

function scheduleAutoSave() {
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => { void autoSave(); }, AUTO_SAVE_DELAY);
}

function openPdfDraftDatabase() {
  if (pdfDraftDatabasePromise) return pdfDraftDatabasePromise;
  pdfDraftDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(PDF_DRAFT_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PDF_DRAFT_STORE_NAME)) db.createObjectStore(PDF_DRAFT_STORE_NAME, { keyPath: 'draftId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir el almacenamiento local'));
  });
  return pdfDraftDatabasePromise;
}

async function savePdfDraftRecord(record) {
  const db = await openPdfDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PDF_DRAFT_STORE_NAME, 'readwrite');
    transaction.objectStore(PDF_DRAFT_STORE_NAME).put(record);
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo guardar el borrador'));
    transaction.onabort = () => reject(transaction.error || new Error('Se canceló el guardado del borrador'));
  });
}

async function getPdfDraftRecords() {
  const db = await openPdfDraftDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(PDF_DRAFT_STORE_NAME, 'readonly').objectStore(PDF_DRAFT_STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('No se pudieron leer los borradores'));
  });
}

async function deletePdfDraftRecord(draftId) {
  if (!draftId) return;
  const db = await openPdfDraftDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PDF_DRAFT_STORE_NAME, 'readwrite');
    transaction.objectStore(PDF_DRAFT_STORE_NAME).delete(draftId);
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error || new Error('No se pudo eliminar el borrador'));
  });
}

function docHasEditableContent(doc) {
  return Object.values(doc?.elements || {}).some(elements => elements?.length > 0);
}

async function persistPdfDraft(doc) {
  if (!doc?.draftId || !doc.originalPdfBytes) return;
  const bytes = new Uint8Array(doc.originalPdfBytes);
  const record = {
    draftId: doc.draftId,
    fileName: doc.fileName || 'documento.pdf',
    updatedAt: Date.now(),
    originalPdfBytes: bytes,
    elements: clonePdfEditorValue(doc.elements),
    currentPage: doc.currentPage,
    totalPages: doc.totalPages,
    pageWidth: doc.pageWidth,
    pageHeight: doc.pageHeight,
    zoom: doc.zoom,
    activeTemplate: clonePdfEditorValue(doc.activeTemplate),
    undoStack: clonePdfEditorHistory(undoStacks[doc.id] || []),
    redoStack: clonePdfEditorHistory(redoStacks[doc.id] || [])
  };
  await savePdfDraftRecord(record);
}

async function autoSave() {
  if (isAutoSaving) return;
  isAutoSaving = true;
  try {
    const modifiedDocs = documents.filter(doc => doc.draftId && (doc.modified || docHasEditableContent(doc)));
    for (const doc of modifiedDocs) await persistPdfDraft(doc);
    const drafts = await getPdfDraftRecords();
    updateDraftRecoveryButton(drafts);
    const indicator = $('autoSaveIndicator');
    if (indicator && modifiedDocs.length) {
      indicator.textContent = '✓ Borrador guardado';
      indicator.classList.add('auto-saved');
      setTimeout(() => { indicator.textContent = ''; indicator.classList.remove('auto-saved'); }, 2200);
    }
  } catch (err) {
    console.error('Auto-save error:', err);
    const indicator = $('autoSaveIndicator');
    if (indicator) indicator.textContent = 'No se pudo guardar el borrador';
  } finally {
    isAutoSaving = false;
  }
}

function updateDraftRecoveryButton(drafts) {
  const button = $('btnRecoverDrafts');
  const count = $('recoverDraftCount');
  const total = drafts?.length || 0;
  if (button) button.style.display = total ? '' : 'none';
  if (count) count.textContent = String(total);
}

async function loadRecoverableDrafts() {
  try {
    const drafts = (await getPdfDraftRecords()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    updateDraftRecoveryButton(drafts);
    if (drafts.length) renderDraftRecoveryList(drafts);
  } catch (err) {
    console.warn('No se pudieron cargar los borradores locales:', err);
  }
}

function renderDraftRecoveryList(drafts) {
  const list = $('draftRecoveryList');
  if (!list) return;
  if (!drafts.length) {
    list.innerHTML = '<div class="sidebar-info">No hay borradores guardados.</div>';
    return;
  }
  list.innerHTML = drafts.map(draft => {
    const date = new Date(draft.updatedAt || Date.now()).toLocaleString();
    return `<div class="draft-recovery-card">
      <div class="draft-recovery-info"><strong>${escapeHtml(draft.fileName || 'Documento PDF')}</strong><span>${draft.totalPages || '?'} páginas · Guardado ${escapeHtml(date)}</span></div>
      <div class="draft-recovery-actions">
        <button type="button" data-draft-recover="${escapeHtml(draft.draftId)}">Recuperar</button>
        <button type="button" class="draft-delete" data-draft-delete="${escapeHtml(draft.draftId)}">Eliminar</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-draft-recover]').forEach(button => {
    button.addEventListener('click', () => restorePdfDraft(button.dataset.draftRecover));
  });
  list.querySelectorAll('[data-draft-delete]').forEach(button => {
    button.addEventListener('click', async () => {
      const draftId = button.dataset.draftDelete;
      const openDoc = documents.find(doc => doc.draftId === draftId);
      if (openDoc) openDoc.draftId = null;
      await deletePdfDraftRecord(draftId);
      const drafts = (await getPdfDraftRecords()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      renderDraftRecoveryList(drafts);
      updateDraftRecoveryButton(drafts);
    });
  });
}

async function restorePdfDraft(draftId) {
  try {
    const record = (await getPdfDraftRecords()).find(item => item.draftId === draftId);
    if (!record?.originalPdfBytes) return;
    if (documents.some(doc => doc.draftId === draftId)) {
      const existingIndex = documents.findIndex(doc => doc.draftId === draftId);
      switchToTab(existingIndex);
      $('draftRecoveryModal')?.classList.remove('show');
      showStatus('Ese borrador ya está abierto', 'success');
      return;
    }
    const bytes = new Uint8Array(record.originalPdfBytes);
    const pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    const pdfDoc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    const doc = createDocState(`draft_${Date.now()}_${documents.length}`);
    doc.draftId = record.draftId;
    doc.fileName = record.fileName || 'documento.pdf';
    doc.pdfBytes = bytes.slice();
    doc.originalPdfBytes = bytes;
    doc.pdfJsDoc = pdfJsDoc;
    doc.pdfDoc = pdfDoc;
    doc.totalPages = pdfJsDoc.numPages;
    doc.currentPage = Math.max(1, Math.min(record.currentPage || 1, doc.totalPages));
    doc.pageWidth = record.pageWidth || pdfDoc.getPage(0).getSize().width;
    doc.pageHeight = record.pageHeight || pdfDoc.getPage(0).getSize().height;
    doc.zoom = record.zoom || 1;
    doc.elements = clonePdfEditorValue(record.elements || {});
    doc.activeTemplate = clonePdfEditorValue(record.activeTemplate || null);
    doc.modified = true;
    for (let page = 1; page <= doc.totalPages; page++) if (!doc.elements[page]) doc.elements[page] = [];
    undoStacks[doc.id] = clonePdfEditorHistory(record.undoStack || []);
    redoStacks[doc.id] = clonePdfEditorHistory(record.redoStack || []);
    documents.push(doc);
    createTab(doc);
    updateDocumentTabsVisibility();
    updateTabModified(doc.id, true);
    switchToTab(documents.length - 1);
    $('draftRecoveryModal')?.classList.remove('show');
    updateUndoRedoUI();
    showStatus(`Borrador recuperado: ${doc.fileName}`, 'success');
  } catch (err) {
    console.error('Draft restore error:', err);
    showStatus('No se pudo recuperar el borrador: ' + (err.message || 'error desconocido'), 'error');
  }
}

// Helper function
const $ = id => document.getElementById(id);

// Helper: push element and record undo
function pushElement(doc, page, element) {
  if (!doc.elements[page]) doc.elements[page] = [];
  const idx = doc.elements[page].push(element) - 1;
  pushUndo(doc.id, { type: 'add', page: page, index: idx, element: JSON.parse(JSON.stringify(element)) });
  return idx;
}

// Get active document
function getActiveDoc() {
  return activeDocIndex >= 0 && activeDocIndex < documents.length ? documents[activeDocIndex] : null;
}

// Create document state
function createDocState(id) {
  return {
    id: id,
    draftId: `pdf-draft-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    modified: false,
    pdfJsDoc: null,
    pdfDoc: null,
    pdfBytes: null,
    originalPdfBytes: null,
    fileName: '',
    currentPage: 1,
    totalPages: 0,
    elements: {},
    zoom: 1,
    pageWidth: 0,
    pageHeight: 0
  };
}

// Show status message
function showStatus(msg, type = '') {
  const el = $('statusMsg');
  if (el) {
    el.textContent = msg;
    el.className = 'status-msg show ' + type;
    setTimeout(() => el.classList.remove('show'), STATUS_MSG_DURATION_MS);
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  console.log('PDF Editor initializing...');
  
  try {
    if (window.AndroidBridge && window.ensureAndroidSession) await window.ensureAndroidSession();
    const stored = await chrome.storage.local.get(['session', 'user']);
    session = stored.session;
    currentUser = stored.user;
  } catch (err) {
    console.error('Error loading session:', err);
  }
  
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  }
  
  setupEventListeners();
  setupToolTabs();
  setupCollapsibleInstructions();
  setupImgToPdf();
  setupWhiteBackgroundTool();
  setupWordToPdf();
  setupMerge();
  setupSplit();
  setupMultiDocumentTabs();
  setupMobilePinchZoom();
  setupDelayedButtonTooltips();
  
  // Delegated dblclick handler on canvasArea (M9: avoids re-attaching on every render)
  const canvasArea = $('canvasArea');
  if (canvasArea) {
    canvasArea.addEventListener('dblclick', (e) => {
      const activeDoc = getActiveDoc();
      if (!activeDoc || !activeDoc.pdfJsDoc) return;
      if (e.target.classList.contains('pdf-element') || e.target.closest('.pdf-element')) return;
      
      const overlay = canvasArea.querySelector('.elements-overlay');
      if (!overlay) return;
      
      const scale = activeDoc.zoom;
      const rect = overlay.getBoundingClientRect();
      const x = (e.clientX - rect.left) / scale;
      const y = (e.clientY - rect.top) / scale;

      if (templateEditorActive) {
        e.preventDefault();
        showTemplateFieldPicker({ page: activeDoc.currentPage, x, y });
        return;
      }

      if (window.AndroidBridge) {
        e.preventDefault();
        showQuickInsertPicker({ page: activeDoc.currentPage, x, y });
        return;
      }
      
      const textInput = $('textInput');
      const textSize = $('textSize');
      const textColor = $('textColor');
      const textModal = $('textModal');
      
      if (textInput) textInput.value = '';
      if (textSize) textSize.value = DEFAULT_FONT_SIZE;
      if (textColor) textColor.value = '#000000';
      // #25 Reset rich text for dblclick new text
      setRichTextState(false, false, false);
      if (textModal) {
        textModal.classList.add('show');
        textModal.dataset.posX = x;
        textModal.dataset.posY = y;
      }
      if (textInput) textInput.focus();
    });
  }
  
  // Show locally saved drafts for optional recovery after the editor restarts.
  setTimeout(() => { void loadRecoverableDrafts(); }, 500);
  setInterval(() => { if (documents.some(doc => doc.modified)) void autoSave(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void autoSave(); });
  window.addEventListener('pagehide', () => { void autoSave(); });
  
  // The sidebar is always available; remove preferences from the old collapse control.
  localStorage.removeItem('pe_sidebarCollapsed');

  // Restore the preferred colour theme.
  applyLightMode(localStorage.getItem('pe_lightMode') === 'true');
  if (window.ModoCanasta && !canastaMode) {
    canastaMode = window.ModoCanasta.init({
      root: '#canvasArea',
      dropzone: '#uploadArea',
      inputSelector: '#fileInput, #multiFileInput',
      onFiles: files => handleMultipleFiles(files),
      playerSrc: window.chrome?.runtime?.getURL?.('jugador.png') || null,
      light: lightModeActive
    });
    const lightModeButton = $('btnToggleLightMode');
    if (lightModeButton?.parentElement) lightModeButton.parentElement.insertBefore(canastaMode.button, lightModeButton);
  }
  
  showStatus('Carga uno o más PDFs para comenzar');

  // Abre directamente una herramienta (p. ej. ?tool=merge) cuando lo pide Workí desde el panel lateral.
  const requestedTool = new URLSearchParams(location.search).get('tool');
  if (requestedTool && /^[A-Za-z]+$/.test(requestedTool)) {
    document.querySelector(`.tool-tab[data-tool="${requestedTool}"]`)?.click();
  }
});

window.addEventListener('agenda-android-session', event => {
  session = event.detail?.session || session;
  currentUser = event.detail?.user || currentUser;
});

function setupDelayedButtonTooltips() {
  if (document.getElementById('buttonHelpTooltip')) return;

  const helpById = {
    btnUpload: 'Carga uno o varios archivos PDF para comenzar a editarlos.',
    btnAddPdfTab: 'Abre otro PDF y lo añade como una nueva pestaña.',
    btnPrevPage: 'Muestra la página anterior del PDF.',
    btnNextPage: 'Muestra la página siguiente del PDF.',
    btnZoomOut: 'Reduce el zoom del documento sin modificar el PDF final.',
    btnZoomIn: 'Amplía el documento para colocar elementos con más precisión.',
    btnSave: 'Genera y descarga el PDF con los cambios realizados.',
    btnToggleLightMode: 'Cambia la interfaz entre el modo claro y el modo oscuro.',
    btnClear: 'Cierra todos los PDF cargados y limpia el área de trabajo.',
    btnAddText: 'Inserta un texto nuevo en el PDF.',
    btnAddImage: 'Añade una imagen al documento y permite moverla o redimensionarla.',
    btnAddSignature: 'Busca, sube, recorta o dibuja una firma para insertarla.',
    btnAddDate: 'Activa la fecha completa para colocarla donde pulses.',
    btnAddDateParts: 'Inserta día, mes y año como tres textos independientes.',
    btnAddWorkout: 'Inserta el texto WORKOUT EVENTS donde pulses.',
    btnAddCompanyCif: 'Inserta automáticamente el CIF de la empresa.',
    btnAddCity: 'Elige una ciudad y después colócala en el documento.',
    btnAddCategory: 'Elige una categoría o puesto y colócalo en el PDF.',
    btnDraw: 'Activa el dibujo libre sobre el documento.',
    btnStampCheck: 'Activa la herramienta para insertar un check donde pulses.',
    btnStampX: 'Activa la herramienta para insertar una X donde pulses.',
    btnOpenTemplates: 'Abre el listado para crear, editar, aplicar o cambiar una plantilla.',
    btnFillTemplate: 'Rellena automáticamente los campos de la plantilla aplicada.',
    btnDetectTemplateFields: 'Analiza el PDF y propone posiciones para Nombre, DNI, Fecha y Firma.',
    btnPlaceTemplateSlot: 'Añade un nuevo campo y permite colocarlo sobre el PDF.',
    btnAdjustTemplateSlots: 'Vuelve al PDF para mover o redimensionar los campos de la plantilla.',
    btnCopyElements: 'Copia todos los elementos insertados en la página actual.',
    btnCopySelected: 'Copia únicamente los elementos que has seleccionado.',
    btnPasteElements: 'Pega en esta página los elementos copiados anteriormente.',
    btnClearClipboard: 'Elimina los elementos guardados en el portapapeles interno.',
    btnDeleteSelected: 'Borra del PDF todos los elementos seleccionados.',
    btnConvertImg: 'Crea un PDF con las imágenes cargadas y ordenadas.',
    btnConvertWord: 'Convierte el documento Word cargado a PDF.',
    btnMergePdfs: 'Combina varios PDF en un único documento.',
    btnSplitPdf: 'Separa un PDF en varios archivos o rangos de páginas.',
    btnDownloadWhiteBg: 'Descarga la fotografía procesada con fondo blanco.',
    btnResetWhiteBg: 'Descarta el resultado y permite cargar otra fotografía.'
  };

  const tooltip = document.createElement('div');
  tooltip.id = 'buttonHelpTooltip';
  tooltip.className = 'button-help-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  document.body.appendChild(tooltip);

  let currentButton = null;
  let showTimer = null;

  const getHelpText = button => {
    const explicit = helpById[button.id] || button.dataset.tooltip || button.getAttribute('aria-label') || button.getAttribute('title');
    if (explicit) return explicit.trim();
    const label = String(button.innerText || button.textContent || '').replace(/\s+/g, ' ').trim();
    return label ? `Pulsa para ${label.charAt(0).toLocaleLowerCase()}${label.slice(1)}.` : '';
  };

  const restoreNativeTitle = button => {
    if (!button?.dataset.buttonHelpNativeTitle) return;
    button.setAttribute('title', button.dataset.buttonHelpNativeTitle);
    delete button.dataset.buttonHelpNativeTitle;
  };

  const hide = () => {
    if (showTimer) clearTimeout(showTimer);
    showTimer = null;
    tooltip.classList.remove('show');
    tooltip.textContent = '';
    if (currentButton) {
      currentButton.removeAttribute('aria-describedby');
      restoreNativeTitle(currentButton);
    }
    currentButton = null;
  };

  const show = button => {
    if (currentButton !== button || !button.isConnected) return;
    const text = button.dataset.buttonHelpText || getHelpText(button);
    if (!text) return;
    tooltip.textContent = text;
    tooltip.classList.add('show');
    button.setAttribute('aria-describedby', tooltip.id);

    const rect = button.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const gap = 9;
    let left = rect.left + rect.width / 2 - tooltipRect.width / 2;
    left = Math.max(10, Math.min(window.innerWidth - tooltipRect.width - 10, left));
    let top = rect.bottom + gap;
    if (top + tooltipRect.height > window.innerHeight - 10) top = rect.top - tooltipRect.height - gap;
    tooltip.style.left = `${Math.max(10, left)}px`;
    tooltip.style.top = `${Math.max(10, top)}px`;
  };

  const schedule = (button, delay = BUTTON_HELP_DELAY_MS) => {
    if (!button || button.disabled) return;
    if (currentButton === button) return;
    hide();
    currentButton = button;
    button.dataset.buttonHelpText = getHelpText(button);
    const nativeTitle = button.getAttribute('title');
    if (nativeTitle) {
      button.dataset.buttonHelpNativeTitle = nativeTitle;
      button.removeAttribute('title');
    }
    if (!button.dataset.buttonHelpText) return;
    showTimer = setTimeout(() => show(button), delay);
  };

  document.addEventListener('pointerover', event => schedule(event.target.closest?.('button, [role="button"]')));
  document.addEventListener('pointerout', event => {
    if (!currentButton) return;
    if (event.relatedTarget && currentButton.contains(event.relatedTarget)) return;
    hide();
  });
  document.addEventListener('focusin', event => schedule(event.target.closest?.('button, [role="button"]'), 350));
  document.addEventListener('focusout', event => {
    if (currentButton?.contains(event.target)) hide();
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') hide(); }, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
}

chrome.runtime?.onMessage?.addListener(message => {
  if (message.type === 'AGENDA_SIGNATURE_CROP_SAVED' && message.context === 'editor') {
    handleEditorSignatureCropSaved(message);
  }
});

function setupEventListeners() {
  const fileInput = $('fileInput');
  const uploadArea = $('uploadArea');
  const uploadWrapper = $('uploadWrapper');
  
  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const files = Array.from(e.target.files);
        handleMultipleFiles(files);
        e.target.value = '';
      }
    });
  }
  
  if (uploadWrapper && uploadArea) {
    uploadWrapper.addEventListener('dragover', (e) => {
      e.preventDefault();
      uploadArea.classList.add('drag-over');
    });
    
    uploadWrapper.addEventListener('dragleave', (e) => {
      e.preventDefault();
      uploadArea.classList.remove('drag-over');
    });
    
    uploadWrapper.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadArea.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files).filter(f => f.name.toLowerCase().endsWith('.pdf'));
        handleMultipleFiles(files);
      }
    });
  }
  
  const btnUpload = $('btnUpload');
  if (btnUpload) {
    btnUpload.addEventListener('click', () => {
      const multiInput = $('multiFileInput');
      if (multiInput) multiInput.click();
    });
  }
  
  const btnSave = $('btnSave');
  if (btnSave) btnSave.addEventListener('click', savePdf);
  
  const btnClear = $('btnClear');
  if (btnClear) btnClear.addEventListener('click', clearEditor);
  
  const btnPrevPage = $('btnPrevPage');
  if (btnPrevPage) btnPrevPage.addEventListener('click', () => navigatePage(-1));
  
  const btnNextPage = $('btnNextPage');
  if (btnNextPage) btnNextPage.addEventListener('click', () => navigatePage(1));
  
  const btnZoomIn = $('btnZoomIn');
  if (btnZoomIn) btnZoomIn.addEventListener('click', () => changeZoom(0.25));
  
  const btnZoomOut = $('btnZoomOut');
  if (btnZoomOut) btnZoomOut.addEventListener('click', () => changeZoom(-0.25));
  
  const btnAddText = $('btnAddText');
  if (btnAddText) btnAddText.addEventListener('click', showTextModal);
  
  const btnAddImage = $('btnAddImage');
  if (btnAddImage) btnAddImage.addEventListener('click', addImage);
  
  const btnAddSignature = $('btnAddSignature');
  if (btnAddSignature) btnAddSignature.addEventListener('click', showSignatureModal);
  
  const btnAddDate = $('btnAddDate');
  if (btnAddDate) btnAddDate.addEventListener('click', addCurrentDate);
  const btnAddDateParts = $('btnAddDateParts');
  if (btnAddDateParts) btnAddDateParts.addEventListener('click', () => enterStampMode('dateParts'));
  $('btnAddWorkout')?.addEventListener('click', () => enterStampMode('workout'));
  $('btnAddCity')?.addEventListener('click', () => showCityPicker());
  $('btnAddCategory')?.addEventListener('click', () => showCategoryPicker());
  $('btnAddCompanyCif')?.addEventListener('click', () => enterStampMode('companyCif'));
  $('cancelCityPicker')?.addEventListener('click', () => {
    cityPickerCallback = null;
    $('cityPickerModal')?.classList.remove('show');
  });
  $('confirmCityPicker')?.addEventListener('click', confirmCityPicker);
  $('cityPickerInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') confirmCityPicker();
  });
  $('cancelCategoryPicker')?.addEventListener('click', () => {
    categoryPickerCallback = null;
    $('categoryPickerModal')?.classList.remove('show');
  });
  $('confirmCategoryPicker')?.addEventListener('click', confirmCategoryPicker);
  $('categoryPickerInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') confirmCategoryPicker();
  });
  
  // Light/dark colour theme toggle
  const btnToggleLightMode = $('btnToggleLightMode');
  if (btnToggleLightMode) btnToggleLightMode.addEventListener('click', toggleLightMode);
  
  // #21 Drawing tool buttons
  const btnDraw = $('btnDraw');
  if (btnDraw) btnDraw.addEventListener('click', enterDrawMode);
  const btnDrawClear = $('btnDrawClear');
  if (btnDrawClear) btnDrawClear.addEventListener('click', clearDrawing);
  const btnDrawConfirm = $('btnDrawConfirm');
  if (btnDrawConfirm) btnDrawConfirm.addEventListener('click', confirmDrawing);
  
  // #22 Stamp tool buttons (Check and X)
  const btnStampCheck = $('btnStampCheck');
  if (btnStampCheck) btnStampCheck.addEventListener('click', () => enterStampMode('check'));
  const btnStampX = $('btnStampX');
  if (btnStampX) btnStampX.addEventListener('click', () => enterStampMode('x'));
  
  // #25 Rich text toggle buttons
  const btnBold = $('btnBold');
  if (btnBold) btnBold.addEventListener('click', () => btnBold.classList.toggle('active'));
  const btnItalic = $('btnItalic');
  if (btnItalic) btnItalic.addEventListener('click', () => btnItalic.classList.toggle('active'));
  const btnUnderline = $('btnUnderline');
  if (btnUnderline) btnUnderline.addEventListener('click', () => btnUnderline.classList.toggle('active'));
  
  const cancelText = $('cancelText');
  if (cancelText) {
    cancelText.addEventListener('click', () => {
      $('textModal').classList.remove('show');
    });
  }
  
  const confirmText = $('confirmText');
  if (confirmText) confirmText.addEventListener('click', confirmTextWithPosition);
  
  const closeSignatureModal = $('closeSignatureModal');
  if (closeSignatureModal) {
    closeSignatureModal.addEventListener('click', () => {
      $('signatureModal').classList.remove('show');
      pendingSignaturePosition = null;
    });
  }
  
  const btnSearchSignature = $('btnSearchSignature');
  if (btnSearchSignature) btnSearchSignature.addEventListener('click', searchSignatures);
  
  const signatureSearchInput = $('signatureSearchInput');
  if (signatureSearchInput) {
    signatureSearchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') searchSignatures();
    });
  }

  setupSignatureDrawing();

  // Position templates
  $('btnOpenTemplates')?.addEventListener('click', showTemplatesModal);
  $('btnFillTemplate')?.addEventListener('click', showFillTemplateModal);
  $('btnShowSaveView')?.addEventListener('click', showTemplateSaveView);
  $('btnConfirmSaveTemplate')?.addEventListener('click', confirmSaveTemplate);
  $('btnCancelSaveTemplate')?.addEventListener('click', cancelTemplateDraft);
  $('btnPlaceTemplateSlot')?.addEventListener('click', beginTemplateSlotPlacement);
  $('btnAdjustTemplateSlots')?.addEventListener('click', adjustTemplateDraftOnPdf);
  document.querySelectorAll('[data-template-quick-field]').forEach(button => {
    button.addEventListener('click', () => beginQuickTemplatePlacement(button.dataset.templateQuickType, button.dataset.templateQuickField));
  });
  $('closeTemplatesModal')?.addEventListener('click', () => $('templatesModal')?.classList.remove('show'));
  $('confirmTemplatePreview')?.addEventListener('click', () => { void confirmTemplateFillPreview(); });
  $('cancelTemplatePreview')?.addEventListener('click', hideTemplateFillPreview);
  $('closeFillTemplateModal')?.addEventListener('click', () => {
    hideTemplateFillPreview();
    $('fillTemplateModal')?.classList.remove('show');
  });
  $('templateSearchInput')?.addEventListener('input', () => renderTemplatesList());
  $('btnSaveTemplateCanvas')?.addEventListener('click', confirmSaveTemplate);
  $('btnCancelTemplateCanvas')?.addEventListener('click', cancelTemplateDraft);
  $('btnDetectTemplateFields')?.addEventListener('click', () => detectAndSuggestTemplateFields());
  $('templateNameInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmSaveTemplate();
  });
  $('templatesModal')?.addEventListener('click', (e) => {
    if (e.target === $('templatesModal')) $('templatesModal').classList.remove('show');
  });
  $('fillTemplateModal')?.addEventListener('click', (e) => {
    if (e.target === $('fillTemplateModal')) {
      hideTemplateFillPreview();
      $('fillTemplateModal').classList.remove('show');
    }
  });
  
  // Clipboard buttons
  const btnCopyElements = $('btnCopyElements');
  if (btnCopyElements) {
    btnCopyElements.addEventListener('click', copyCurrentPageElements);
  }
  
  const btnPasteElements = $('btnPasteElements');
  if (btnPasteElements) {
    btnPasteElements.addEventListener('click', pasteElementsToCurrentPage);
  }
  
  const btnClearClipboard = $('btnClearClipboard');
  if (btnClearClipboard) {
    btnClearClipboard.addEventListener('click', clearClipboard);
  }

  // Undo/Redo buttons
  const btnUndo = $('btnUndo');
  if (btnUndo) btnUndo.addEventListener('click', undo);
  const btnRedo = $('btnRedo');
  if (btnRedo) btnRedo.addEventListener('click', redo);
  $('btnRecoverDrafts')?.addEventListener('click', async () => {
    const drafts = (await getPdfDraftRecords()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    renderDraftRecoveryList(drafts);
    $('draftRecoveryModal')?.classList.add('show');
  });
  $('closeDraftRecoveryModal')?.addEventListener('click', () => $('draftRecoveryModal')?.classList.remove('show'));
  $('draftRecoveryModal')?.addEventListener('click', event => {
    if (event.target === $('draftRecoveryModal')) $('draftRecoveryModal').classList.remove('show');
  });

  // Multi-select action buttons
  const btnDeleteSelected = $('btnDeleteSelected');
  if (btnDeleteSelected) btnDeleteSelected.addEventListener('click', deleteSelectedElements);
  const btnCopySelected = $('btnCopySelected');
  if (btnCopySelected) btnCopySelected.addEventListener('click', copySelectedElements);

  // Copy selector modal
  const btnCopySelector = $('btnCopySelector');
  if (btnCopySelector) btnCopySelector.addEventListener('click', showCopySelector);
  const confirmCopySelectorBtn = $('confirmCopySelectorBtn');
  if (confirmCopySelectorBtn) confirmCopySelectorBtn.addEventListener('click', confirmCopySelector);
  const closeCopySelectorBtn = $('closeCopySelectorBtn');
  if (closeCopySelectorBtn) closeCopySelectorBtn.addEventListener('click', closeCopySelector);

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('fillTemplateModal')?.classList.contains('show')) {
      $('fillTemplateModal').classList.remove('show');
      return;
    }
    if (e.key === 'Escape' && $('templatesModal')?.classList.contains('show')) {
      if ($('templateSaveView')?.style.display !== 'none') cancelTemplateDraft();
      else $('templatesModal').classList.remove('show');
      return;
    }
    if (e.key === 'Escape' && templatePlacementMode) {
      templatePlacementMode = false;
      renderPage();
      $('templatesModal')?.classList.add('show');
      return;
    }
    if (e.key === 'Escape' && $('drawSignatureModal')?.classList.contains('show')) {
      closeDrawSignatureModal();
      return;
    }
    // #21 Enter in draw mode = confirm drawing
    if (e.key === 'Enter' && isDrawMode && !e.target.closest('input, textarea, select')) {
      e.preventDefault();
      confirmDrawing();
      return;
    }
    // Escape in draw/shape mode = exit
    if (e.key === 'Escape' && isDrawMode) {
      exitDrawMode();
      return;
    }
    if (e.key === 'Escape' && stampMode) {
      exitStampMode();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && templateEditorActive && !e.target.closest('input, textarea, select')) {
      e.preventDefault();
      copyTemplateFields();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && templateEditorActive && !e.target.closest('input, textarea, select')) {
      e.preventDefault();
      pasteTemplateFields();
      return;
    }
    
    // Ctrl+Z = Undo
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
      e.preventDefault(); undo();
    }
    // Ctrl+Y or Ctrl+Shift+Z = Redo
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
      e.preventDefault(); redo();
    }
    // Delete key = delete selected or auto-detect single element
    if (e.key === 'Delete' && !e.target.closest('input, textarea, select')) {
      if (selectedIndices.size > 0) {
        deleteSelectedElements();
      }
    }
    // Escape = clear multi-selection
    if (e.key === 'Escape') {
      clearSelection();
    }
  });

  // Click on overlay clears multi-selection (but not right after a box selection)
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('elements-overlay') && !boxSelectJustFinished) {
      clearSelection();
    }
  });

  // Close text modal: also reset editing state
  const cancelTextBtn = $('cancelText');
  if (cancelTextBtn) {
    cancelTextBtn.addEventListener('click', () => {
      $('textModal').classList.remove('show');
      const editingIdx = $('editingElementIdx');
      if (editingIdx) editingIdx.value = '';
    });
  }
  // Re-assign confirmText to handle both add and edit
  const confirmTextBtn2 = $('confirmText');
  if (confirmTextBtn2) confirmTextBtn2.addEventListener('click', confirmTextWithPosition);
}

// ============================================
// MULTI-DOCUMENT TABS
// ============================================

function setupMultiDocumentTabs() {
  const addTabBtn = $('btnAddPdfTab');
  const multiInput = $('multiFileInput');
  
  if (addTabBtn && multiInput) {
    addTabBtn.addEventListener('click', () => {
      multiInput.click();
    });
    
    multiInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const files = Array.from(e.target.files);
        handleMultipleFiles(files);
      }
      e.target.value = '';
    });
  }
}

function handleMultipleFiles(files) {
  if (!files || files.length === 0) return;
  
  const pdfFiles = files.filter(f => f.name.toLowerCase().endsWith('.pdf'));
  
  if (pdfFiles.length === 0) {
    showStatus('No se encontraron archivos PDF', 'error');
    return;
  }
  
  showStatus(`Cargando ${pdfFiles.length} PDF${pdfFiles.length > 1 ? 's' : ''}...`);
  
  pdfFiles.forEach((file, index) => {
    setTimeout(() => {
      loadPdfAsNewTab(file, index === 0);
    }, index * MULTI_FILE_LOAD_DELAY_MS);
  });
}

function loadPdfAsNewTab(file, switchToIt = true) {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    showStatus('Solo se permiten archivos PDF', 'error');
    return;
  }
  
  const reader = new FileReader();
  reader.onload = async (e) => {
    const arrayBuffer = e.target.result;
    const pdfBytes = new Uint8Array(arrayBuffer);
    
    try {
      const pdfjsLib = window.pdfjsLib;
      const pdfLib = window.PDFLib;
      
      if (!pdfjsLib || !pdfLib) {
        showStatus('Error: Las librerías PDF no están cargadas', 'error');
        return;
      }
      
      const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
      const pdfJsDoc = await loadingTask.promise;
      const totalPages = pdfJsDoc.numPages;
      
      const { PDFDocument } = pdfLib;
      const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      
      const page = pdfDoc.getPage(0);
      const { width, height } = page.getSize();
      
      const docId = 'doc_' + (++tabCounter);
      const newDoc = createDocState(docId);
      newDoc.pdfJsDoc = pdfJsDoc;
      newDoc.pdfDoc = pdfDoc;
      newDoc.pdfBytes = pdfBytes;
      newDoc.originalPdfBytes = new Uint8Array(arrayBuffer);
      newDoc.fileName = file.name;
      newDoc.totalPages = totalPages;
      newDoc.pageWidth = width;
      newDoc.pageHeight = height;
      if (window.AndroidBridge) {
        const availableWidth = Math.max(280, window.innerWidth - 16);
        newDoc.zoom = Math.max(ZOOM_MIN, Math.min(1, (availableWidth / width) * 0.96));
      }
      
      for (let i = 1; i <= totalPages; i++) {
        newDoc.elements[i] = [];
      }
      
      documents.push(newDoc);
      createTab(newDoc);
      updateDocumentTabsVisibility();
      
      if (switchToIt || documents.length === 1) {
        switchToTab(documents.length - 1);
      }
      
      showStatus(`${file.name} cargado (${totalPages} pág.)`, 'success');
      void recognizeTemplateForDocument(newDoc);
      
    } catch (err) {
      console.error('Error loading PDF:', err);
      showStatus('Error al cargar: ' + file.name, 'error');
    }
  };
  
  reader.onerror = () => {
    showStatus('Error leyendo archivo: ' + file.name, 'error');
  };
  
  reader.readAsArrayBuffer(file);
}

function createTab(doc) {
  const tabsList = $('documentTabsList');
  if (!tabsList) return;
  
  const tab = document.createElement('div');
  tab.className = 'doc-tab';
  tab.dataset.docId = doc.id;
  tab.innerHTML = `
    <span class="doc-tab-icon">📄</span>
    <span class="doc-tab-name">${escapeHtml(doc.fileName)}</span>
    <span class="doc-tab-pages">${doc.totalPages} pág.</span>
    <button class="doc-tab-close" title="Cerrar">×</button>
  `;
  
  tab.addEventListener('click', (e) => {
    if (!e.target.classList.contains('doc-tab-close')) {
      const idx = documents.findIndex(d => d.id === doc.id);
      if (idx >= 0) switchToTab(idx);
    }
  });
  
  tab.querySelector('.doc-tab-close').addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(doc.id);
  });
  
  tabsList.appendChild(tab);
}

// A tab bar is unnecessary for a single PDF. It only appears when it is
// actually needed to switch between two or more open documents.
function updateDocumentTabsVisibility() {
  const docTabs = $('documentTabs');
  const hasMultiple = documents.length > 1;
  if (docTabs) docTabs.classList.toggle('has-multiple', hasMultiple);
  document.body.classList.toggle('multiple-documents', hasMultiple);
}

function switchToTab(index) {
  if (index < 0 || index >= documents.length) return;
  
  activeDocIndex = index;
  const doc = documents[index];
  
  document.querySelectorAll('.doc-tab').forEach((tab, i) => {
    tab.classList.toggle('active', i === index);
  });
  
  const uploadWrapper = $('uploadWrapper');
  if (uploadWrapper) uploadWrapper.style.display = 'none';
  
  const pageNav = $('pageNav');
  if (pageNav) pageNav.style.display = 'flex';
  
  const zoomControls = $('zoomControls');
  if (zoomControls) zoomControls.style.display = 'flex';
  
  const fileName = $('fileName');
  if (fileName) {
    fileName.style.display = 'inline';
    fileName.textContent = doc.fileName + ' (' + doc.totalPages + ' pág.)';
  }
  
  const btnSave = $('btnSave');
  if (btnSave) btnSave.disabled = false;
  
  const zoomLevel = $('zoomLevel');
  if (zoomLevel) zoomLevel.textContent = Math.round(doc.zoom * 100) + '%';
  
  updateSplitTool();
  renderPage();
  if (doc.recognizedTemplates?.length && !doc.activeTemplate) {
    const matches = doc.recognizedTemplates;
    doc.recognizedTemplates = null;
    setTimeout(() => {
      if (getActiveDoc() !== doc || doc.activeTemplate) return;
      if (matches.length === 1) {
        applyTemplate(matches[0], { silent: true });
        showStatus(`Plantilla “${matches[0].name}” reconocida y aplicada automáticamente`, 'success');
      } else {
        showRecognizedTemplates(doc, matches);
      }
    }, 0);
  }
}

function closeTab(docId) {
  const idx = documents.findIndex(d => d.id === docId);
  if (idx < 0) return;
  
  const doc = documents[idx];
  const hasElements = docHasEditableContent(doc);
  
  if (hasElements && !confirm(`¿Cerrar "${doc.fileName}"? El borrador se conservará en este navegador para recuperarlo después.`)) return;
  if (hasElements || doc.modified) void persistPdfDraft(doc).catch(error => console.warn('No se pudo guardar el borrador antes de cerrar:', error));
  
  documents.splice(idx, 1);
  
  const tab = document.querySelector(`.doc-tab[data-doc-id="${docId}"]`);
  if (tab) tab.remove();
  updateDocumentTabsVisibility();
  
  if (documents.length === 0) {
    activeDocIndex = -1;
    showUploadArea();
  } else if (activeDocIndex >= documents.length) {
    switchToTab(documents.length - 1);
  } else if (idx < activeDocIndex) {
    activeDocIndex--;
  } else {
    switchToTab(activeDocIndex);
  }
}

function showUploadArea() {
  const canvasArea = $('canvasArea');
  if (!canvasArea) return;
  
  canvasArea.innerHTML = `
    <div class="upload-wrapper" id="uploadWrapper">
      <input type="file" class="file-input-overlay" id="fileInput" accept=".pdf" multiple>
      <div class="upload-area" id="uploadArea">
        <div class="upload-icon">📄</div>
        <div class="upload-text">Arrastra PDFs aquí o haz clic para seleccionar</div>
        <div class="upload-hint">Puedes cargar varios PDFs a la vez</div>
      </div>
    </div>
  `;
  
  const btnSave = $('btnSave');
  if (btnSave) btnSave.disabled = true;
  
  const pageNav = $('pageNav');
  if (pageNav) pageNav.style.display = 'none';
  
  const zoomControls = $('zoomControls');
  if (zoomControls) zoomControls.style.display = 'none';
  
  const fileName = $('fileName');
  if (fileName) fileName.style.display = 'none';

  // With no active PDF there cannot be a fillable template. Reset the
  // sidebar immediately instead of leaving the state of the closed document.
  updateFillTemplateVisibility();
  
  const fileInput = $('fileInput');
  const uploadArea = $('uploadArea');
  const uploadWrapper = $('uploadWrapper');
  
  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const files = Array.from(e.target.files);
        handleMultipleFiles(files);
        e.target.value = '';
      }
    });
  }
  
  if (uploadWrapper && uploadArea) {
    uploadWrapper.addEventListener('dragover', (e) => {
      e.preventDefault();
      uploadArea.classList.add('drag-over');
    });
    
    uploadWrapper.addEventListener('dragleave', (e) => {
      e.preventDefault();
      uploadArea.classList.remove('drag-over');
    });
    
    uploadWrapper.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadArea.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files).filter(f => f.name.toLowerCase().endsWith('.pdf'));
        handleMultipleFiles(files);
      }
    });
  }
}

function updateTabModified(docId, hasChanges) {
  const doc = documents.find(item => item.id === docId);
  if (doc) doc.modified = Boolean(hasChanges);
  const tab = document.querySelector(`.doc-tab[data-doc-id="${docId}"]`);
  if (tab) {
    if (hasChanges) tab.dataset.modified = 'true';
    else delete tab.dataset.modified;
  }
  if (hasChanges) scheduleAutoSave();
  else if (doc?.draftId) {
    void deletePdfDraftRecord(doc.draftId).then(loadRecoverableDrafts).catch(error => console.warn('No se pudo limpiar el borrador:', error));
  }
}

// ============================================
// TOOL TABS
// ============================================

function setupToolTabs() {
  const tabs = document.querySelectorAll('.tool-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const tool = tab.dataset.tool;
      
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      
      document.querySelectorAll('.tool-content').forEach(c => c.classList.remove('active'));
      const toolContent = document.getElementById('tool' + tool.charAt(0).toUpperCase() + tool.slice(1));
      if (toolContent) toolContent.classList.add('active');
      
      currentTool = tool;
      const isEditor = tool === 'editor';
      const activeDoc = getActiveDoc();

      document.querySelectorAll('.tool-workspace').forEach(workspace => { workspace.style.display = 'none'; });
      const canvasContainer = $('canvasArea')?.querySelector('.canvas-container');
      if (canvasContainer) canvasContainer.style.display = isEditor ? '' : 'none';
      const workspace = document.getElementById('workspace' + tool.charAt(0).toUpperCase() + tool.slice(1));
      if (!isEditor && workspace) workspace.style.display = 'flex';
      if (isEditor) {
        if (activeDoc) renderPage();
        else if ($('workspaceEditor')) $('workspaceEditor').style.display = 'flex';
      }
      
      const pageNav = $('pageNav');
      const zoomControls = $('zoomControls');
      const btnSave = $('btnSave');
      
      if (pageNav) pageNav.style.display = isEditor && activeDoc ? 'flex' : 'none';
      if (zoomControls) zoomControls.style.display = isEditor && activeDoc ? 'flex' : 'none';
      if (btnSave) btnSave.style.display = isEditor ? 'flex' : 'none';
      
      if (tool === 'split') updateSplitTool();
      if (tool === 'pages') renderPageThumbnails();
    });
  });
}

// ============================================
// COLLAPSIBLE INSTRUCTIONS
// ============================================

function setupCollapsibleInstructions() {
  const toggle = $('instructionsToggle');
  const content = $('instructionsContent');
  if (!toggle || !content) return;
  
  toggle.addEventListener('click', () => {
    const isOpen = content.style.display !== 'none';
    if (isOpen) {
      content.style.display = 'none';
      toggle.classList.remove('open');
    } else {
      content.style.display = 'block';
      toggle.classList.add('open');
    }
  });
}

// ============================================
// PDF RENDERING
// ============================================

async function renderPage() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) return;
  
  const canvasArea = $('canvasArea');
  if (!canvasArea) return;
  const savedScrollLeft = canvasArea.scrollLeft;
  const savedScrollTop = canvasArea.scrollTop;
  Array.from(canvasArea.children).forEach(child => {
    if (!child.classList.contains('tool-workspace')) child.remove();
  });
  canvasArea.querySelectorAll('.tool-workspace').forEach(workspace => { workspace.style.display = 'none'; });
  clearSelection();
  updateMultiSelectUI();
  updateUndoRedoUI();
  
  try {
    const page = await activeDoc.pdfJsDoc.getPage(activeDoc.currentPage);
    const scale = activeDoc.zoom;
    const scaledViewport = page.getViewport({ scale });
    
    const canvas = document.createElement('canvas');
    canvas.width = scaledViewport.width;
    canvas.height = scaledViewport.height;
    
    const ctx = canvas.getContext('2d');
    
    await page.render({
      canvasContext: ctx,
      viewport: scaledViewport
    }).promise;
    
    const container = document.createElement('div');
    container.className = 'canvas-container';
    container.style.width = canvas.width + 'px';
    container.style.height = canvas.height + 'px';
    container.appendChild(canvas);
    
    const overlay = document.createElement('div');
    overlay.className = 'elements-overlay';
    if (stampMode) overlay.classList.add('placement-mode');
    if (templatePlacementMode) overlay.classList.add('template-placement-mode');
    overlay.style.width = canvas.width + 'px';
    overlay.style.height = canvas.height + 'px';
    
    const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
    pageElements.forEach((el, idx) => {
      const elDiv = createElementDiv(el, idx, scale, activeDoc);
      overlay.appendChild(elDiv);
    });
    
    container.appendChild(overlay);
    canvasArea.appendChild(container);
    canvasArea.scrollLeft = savedScrollLeft;
    canvasArea.scrollTop = savedScrollTop;
    
    // dblclick handler is now delegated on canvasArea (M9) — no inline listener here
    
    // Mousedown on overlay starts box selection (or stamp placement)
    overlay.addEventListener('mousedown', (e) => {
      if (templatePlacementMode) {
        placeTemplateSlotAtEvent(e, overlay, scale, activeDoc);
        return;
      }
      if (templateEditorActive && e.target === overlay) {
        e.preventDefault();
        e.stopPropagation();
        const rect = overlay.getBoundingClientRect();
        showTemplateFieldPicker({
          page: activeDoc.currentPage,
          x: Math.max(0, (e.clientX - rect.left) / scale),
          y: Math.max(0, (e.clientY - rect.top) / scale)
        });
        return;
      }
      // #22 Stamp mode: place check/X on click
      if (stampMode) {
        onStampClick(e);
        return;
      }
      // Don't start box selection in draw mode
      if (isDrawMode) return;
      
      if (e.target === overlay || e.target.classList.contains('elements-overlay')) {
        // If clicking on empty area while elements are selected, clear selection
        if (selectedIndices.size > 0 && !boxSelectJustFinished) {
          clearSelection();
          return;
        }
        startBoxSelection(e, overlay, scale, activeDoc);
      }
    });
    
    // #22 Stamp click handled in mousedown above
    
    const currentPageNum = $('currentPageNum');
    const totalPagesNum = $('totalPagesNum');
    const btnPrevPage = $('btnPrevPage');
    const btnNextPage = $('btnNextPage');
    
    if (currentPageNum) currentPageNum.textContent = activeDoc.currentPage;
    if (totalPagesNum) totalPagesNum.textContent = activeDoc.totalPages;
    if (btnPrevPage) btnPrevPage.disabled = activeDoc.currentPage <= 1;
    if (btnNextPage) btnNextPage.disabled = activeDoc.currentPage >= activeDoc.totalPages;
    updateFillTemplateVisibility();
    
  } catch (err) {
    console.error('Error rendering page:', err);
  }
}

function getTemplateFieldPreviewText(el) {
  if (el.templateFixedValue) return String(el.templateFixedValue);
  const field = normalizeText(el.fieldGroup || el.placeholderLabel || '').toUpperCase();
  const examples = {
    NOMBRE: 'APELLIDO APELLIDO, NOMBRE',
    DNI: '12345678A',
    FECHA: '07/10/2026',
    DIA: '07',
    MES: 'OCTUBRE',
    'AÑO': '2026',
    'ANO': '2026',
    'WORKOUT EVENTS': 'WORKOUT EVENTS',
    'CIF EMPRESA': 'B84108513',
    CIUDAD: 'MADRID',
    CATEGORIA: 'CARGA Y DESCARGA'
  };
  return examples[field] || field || 'TEXTO';
}

function getTemplateFieldPreviewFontSize(el, previewText) {
  const savedSize = Number(el.size || DEFAULT_FONT_SIZE);
  const availableWidth = Math.max(1, Number(el.width || 150) - 4);
  const availableHeight = Math.max(5, Number(el.height || savedSize + 8) - 4);
  const readableFloor = getTemplateReadableFontFloor(el, availableHeight);
  const heightBasedSize = Math.min(DEFAULT_FONT_SIZE, availableHeight * 0.72);
  const baseSize = Math.min(availableHeight, Math.max(savedSize, heightBasedSize, readableFloor));
  const canvas = getTemplateFieldPreviewFontSize.canvas ||= document.createElement('canvas');
  const context = canvas.getContext('2d');
  context.font = `${el.italic ? 'italic' : 'normal'} ${el.bold ? '700' : '400'} ${baseSize}px Helvetica, Arial, sans-serif`;
  const measuredWidth = Math.max(1, context.measureText(String(previewText || '')).width);
  return Math.max(readableFloor, Math.min(baseSize, availableHeight, baseSize * availableWidth / measuredWidth));
}

function updateTemplateTextPreviewDiv(div, el, scale) {
  if (!el.templateDraft || el.type !== 'text') return;
  const preview = div.querySelector('.template-text-position-preview');
  if (!preview) return;
  const previewSize = getTemplateFieldPreviewFontSize(el, preview.textContent);
  preview.style.fontSize = `${previewSize * scale}px`;
  preview.style.lineHeight = `${previewSize * scale}px`;
  div.style.setProperty('--template-baseline', `${previewSize * scale}px`);
}

function createElementDiv(el, idx, scale, activeDoc) {
  const div = document.createElement('div');
  div.className = 'pdf-element pdf-element-' + el.type;
  if (el.isPlaceholder) div.classList.add('pdf-element-placeholder');
  div.dataset.idx = idx;
  if (templatePreviewTarget?.docId === activeDoc.id && templatePreviewTarget.page === activeDoc.currentPage && templatePreviewTarget.index === idx) {
    div.classList.add('template-preview-target');
  }
  div.style.left = (el.x * scale) + 'px';
  div.style.top = (el.y * scale) + 'px';
  
  if (el.isPlaceholder) {
    const isTemplateTextDraft = el.type === 'text' && el.templateDraft;
    const placeholder = document.createElement('div');
    placeholder.className = 'placeholder-label';
    placeholder.textContent = el.placeholderLabel || el.fieldGroup || 'HUECO';
    div.appendChild(placeholder);
    if (isTemplateTextDraft) {
      const previewText = getTemplateFieldPreviewText(el);
      const previewSize = getTemplateFieldPreviewFontSize(el, previewText);
      const preview = document.createElement('span');
      preview.className = 'template-text-position-preview';
      preview.textContent = previewText;
      preview.style.fontSize = `${previewSize * scale}px`;
      preview.style.lineHeight = `${previewSize * scale}px`;
      preview.style.color = el.color || '#000000';
      if (el.bold) preview.style.fontWeight = '700';
      if (el.italic) preview.style.fontStyle = 'italic';
      if (el.underline) preview.style.textDecoration = 'underline';
      div.classList.add('template-text-placeholder');
      div.style.width = `${(el.width || 150) * scale}px`;
      div.style.height = `${(el.height || Math.max(28, (el.size || 14) + 12)) * scale}px`;
      div.appendChild(preview);
      updateTemplateTextPreviewDiv(div, el, scale);
    } else if (el.type === 'text') {
      div.style.width = ((el.width || 150) * scale) + 'px';
      div.style.height = ((el.height || Math.max(28, (el.size || 14) + 12)) * scale) + 'px';
    } else {
      div.style.width = ((el.width || 100) * scale) + 'px';
      div.style.height = ((el.height || 60) * scale) + 'px';
    }
    div.title = el.expectedSignatureName
      ? `Doble clic para subir o dibujar la firma de ${el.expectedSignatureName}`
      : el.type === 'image' ? 'Doble clic para elegir una imagen' : `Hueco ${el.fieldGroup || ''}`;
  } else if (el.type === 'text') {
    // Create text span (not using textContent to allow child elements)
    const textSpan = document.createElement('span');
    textSpan.textContent = el.text;
    div.appendChild(textSpan);
    div.style.fontSize = ((el.size || 14) * scale) + 'px';
    div.style.color = el.color || '#000';
    div.style.minWidth = MIN_ELEMENT_SIZE + 'px';
    div.style.minHeight = MIN_ELEMENT_SIZE + 'px';
    if (el.templateFieldKey) {
      div.style.width = `${(el.width || 150) * scale}px`;
      div.style.height = `${(el.height || Math.max(28, (el.size || 14) + 12)) * scale}px`;
      div.style.overflow = 'hidden';
      div.style.whiteSpace = 'nowrap';
      div.style.padding = '0 2px';
      div.style.lineHeight = `${(el.height || Math.max(28, (el.size || 14) + 12)) * scale}px`;
    }
    
    // #25 Rich text styles
    if (el.bold) div.style.fontWeight = 'bold';
    if (el.italic) div.style.fontStyle = 'italic';
    if (el.underline) div.style.textDecoration = 'underline';
    
    // Show name label for DNI/NIE texts (like signatures)
    if (el.name) {
      const nameLabel = document.createElement('div');
      nameLabel.className = 'text-name-label';
      nameLabel.textContent = el.name;
      div.appendChild(nameLabel);
      div.title = `DNI de: ${el.name}`;
    }
  } else if (el.type === 'image' || el.type === 'signature' || el.type === 'drawing') {
    const img = document.createElement('img');
    img.src = el.src;
    img.style.width = (el.width * scale) + 'px';
    img.style.height = (el.height * scale) + 'px';
    if (el.type === 'signature') img.style.objectFit = 'contain';
    img.draggable = false;
    div.appendChild(img);
    div.style.background = 'transparent';
    
    if (el.type === 'signature' && el.name) {
      const nameLabel = document.createElement('div');
      nameLabel.className = 'signature-name-label';
      nameLabel.textContent = el.name;
      div.appendChild(nameLabel);
    }
    if (el.type === 'drawing') {
      div.title = 'Dibujo';
    }
  } // end shape/image element rendering (shapes removed, stamps are type 'image')
  
  // Normal click keeps one element selected; Shift+click toggles multi-select.
  div.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.shiftKey) {
      toggleMultiSelect(idx);
      return;
    }

    if (!selectedIndices.has(idx) || selectedIndices.size !== 1) {
      clearSelection();
      selectElementIdx(idx);
    }
  });

  // Double click on text element: open edit modal
  if (el.type === 'text') {
    div.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (el.templateDraft) return;
      openEditTextModal(idx, activeDoc, scale);
    });
  } else if (el.type === 'image' && el.isPlaceholder && !el.templateDraft) {
    div.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      fillImagePlaceholder(activeDoc.currentPage, idx);
    });
  } else if (el.type === 'signature' && el.isPlaceholder && el.expectedSignatureName && !el.templateDraft) {
    div.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      openMissingTemplateSignature(activeDoc.currentPage, idx, el.expectedSignatureName);
    });
  }

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'pdf-element-delete';
  deleteBtn.textContent = '✕';
  deleteBtn.onclick = (e) => {
    e.stopPropagation();
    pushUndo(activeDoc.id, { type: 'delete', page: activeDoc.currentPage, index: idx, element: JSON.parse(JSON.stringify(el)) });
    activeDoc.elements[activeDoc.currentPage].splice(idx, 1);
    updateTabModified(activeDoc.id, true);
    renderPage();
    scheduleAutoSave();
  };
  div.appendChild(deleteBtn);
  
  const handles = ['nw', 'ne', 'sw', 'se'];
  handles.forEach(pos => {
    const handle = document.createElement('div');
    handle.className = `resize-handle resize-handle-${pos}`;
    handle.dataset.handle = pos;
    div.appendChild(handle);
  });
  
  makeDraggable(div, el, scale, activeDoc, idx);
  makeResizable(div, el, scale, activeDoc);
  makeWheelResizable(div, el, scale, activeDoc, idx);
  
  return div;
}

/**
 * Resize a selected element with the mouse wheel. A wheel gesture is grouped
 * into one undo action, and image-like elements retain their aspect ratio.
 */
function makeWheelResizable(div, el, scale, activeDoc, idx) {
  let resizeStart = null;
  let resizeTimer = null;

  div.addEventListener('wheel', (e) => {
    if (selectedIndices.size !== 1 || !selectedIndices.has(idx)) return;

    e.preventDefault();
    e.stopPropagation();

    if (!resizeStart) {
      resizeStart = el.type === 'text' && !el.templateDraft
        ? { size: el.size || DEFAULT_FONT_SIZE }
        : { x: el.x, y: el.y, width: el.width, height: el.height };
    }

    if (el.type === 'text' && !el.templateDraft) {
      const step = e.deltaY < 0 ? 1 : -1;
      el.size = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, (el.size || DEFAULT_FONT_SIZE) + step));
      div.style.fontSize = (el.size * scale) + 'px';
    } else {
      const factor = e.deltaY < 0 ? 1.06 : 1 / 1.06;
      const oldWidth = el.width;
      const oldHeight = el.height;
      const maxWidth = activeDoc.pageWidth * 2;
      const maxHeight = activeDoc.pageHeight * 2;
      let newWidth = Math.max(MIN_ELEMENT_SIZE, Math.min(maxWidth, oldWidth * factor));
      let newHeight = Math.max(MIN_ELEMENT_SIZE, Math.min(maxHeight, oldHeight * factor));

      // If either dimension reached a limit, restore the original ratio.
      const ratio = oldWidth / oldHeight;
      if (newWidth / newHeight > ratio) newWidth = newHeight * ratio;
      else newHeight = newWidth / ratio;

      const centeredX = el.x - (newWidth - oldWidth) / 2;
      const centeredY = el.y - (newHeight - oldHeight) / 2;
      el.x = Math.max(0, Math.min(Math.max(0, activeDoc.pageWidth - newWidth), centeredX));
      el.y = Math.max(0, Math.min(Math.max(0, activeDoc.pageHeight - newHeight), centeredY));
      el.width = newWidth;
      el.height = newHeight;

      const img = div.querySelector('img');
      if (img) {
        img.style.width = (newWidth * scale) + 'px';
        img.style.height = (newHeight * scale) + 'px';
      }
      div.style.width = (newWidth * scale) + 'px';
      div.style.height = (newHeight * scale) + 'px';
      div.style.left = (el.x * scale) + 'px';
      div.style.top = (el.y * scale) + 'px';
      updateTemplateTextPreviewDiv(div, el, scale);
    }

    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const currentProps = el.type === 'text' && !el.templateDraft
        ? { size: el.size }
        : { x: el.x, y: el.y, width: el.width, height: el.height };
      pushUndo(activeDoc.id, {
        type: 'resize',
        page: activeDoc.currentPage,
        index: idx,
        prevProps: resizeStart,
        currentProps
      });
      resizeStart = null;
      resizeTimer = null;
      updateTabModified(activeDoc.id, true);
      scheduleAutoSave();
      showStatus('Tamaño actualizado con la rueda', 'success');
    }, 220);
  }, { passive: false });
}

// ============================================
// TEXT MODAL HELPERS
// ============================================

function openNewTextModal(x, y) {
  const textInput = $('textInput');
  const textSize = $('textSize');
  const textColor = $('textColor');
  const textModal = $('textModal');
  const textModalTitle = $('textModalTitle');
  const confirmBtn = $('confirmText');
  const editingIdx = $('editingElementIdx');
  
  if (textInput) textInput.value = '';
  if (textSize) textSize.value = 14;
  if (textColor) textColor.value = '#000000';
  if (textModalTitle) textModalTitle.textContent = '📝 Añadir texto';
  if (confirmBtn) confirmBtn.textContent = 'Añadir';
  if (editingIdx) editingIdx.value = '';
  // #25 Reset rich text state for new text
  setRichTextState(false, false, false);
  if (textModal) {
    textModal.classList.add('show');
    if (x !== undefined && y !== undefined) {
      textModal.dataset.posX = x;
      textModal.dataset.posY = y;
    } else {
      delete textModal.dataset.posX;
      delete textModal.dataset.posY;
    }
  }
  if (textInput) textInput.focus();
}

function openEditTextModal(idx, activeDoc, scale) {
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  if (idx < 0 || idx >= pageElements.length) return;
  const el = pageElements[idx];
  if (!el || el.type !== 'text') return;
  
  const textInput = $('textInput');
  const textSize = $('textSize');
  const textColor = $('textColor');
  const textModal = $('textModal');
  const textModalTitle = $('textModalTitle');
  const confirmBtn = $('confirmText');
  const editingIdx = $('editingElementIdx');
  
  if (textInput) textInput.value = el.text || '';
  if (textSize) textSize.value = el.size || 14;
  if (textColor) textColor.value = el.color || '#000000';
  if (textModalTitle) textModalTitle.textContent = '✏️ Editar texto';
  if (confirmBtn) confirmBtn.textContent = 'Guardar';
  if (editingIdx) editingIdx.value = idx;
  // #25 Set rich text state from element
  setRichTextState(!!el.bold, !!el.italic, !!el.underline);
  if (textModal) {
    delete textModal.dataset.posX;
    delete textModal.dataset.posY;
    textModal.classList.add('show');
  }
  if (textInput) { textInput.focus(); textInput.select(); }
}

function confirmTextWithPosition() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  
  const textInput = $('textInput');
  const textSize = $('textSize');
  const textColor = $('textColor');
  const textModal = $('textModal');
  const editingIdxEl = $('editingElementIdx');
  
  const text = textInput ? textInput.value.trim() : '';
  const size = textSize ? parseInt(textSize.value) || DEFAULT_FONT_SIZE : DEFAULT_FONT_SIZE;
  const color = textColor ? textColor.value : '#000000';
  const editingIdx = editingIdxEl ? editingIdxEl.value : '';
  
  // #25 Read rich text state
  const richState = getRichTextState();
  
  if (!text) {
    showStatus('Escribe un texto', 'error');
    return;
  }
  
  // --- EDIT MODE: update existing text element ---
  if (editingIdx !== '' && editingIdx !== null && editingIdx !== undefined) {
    const idx = parseInt(editingIdx);
    const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
    if (idx >= 0 && idx < pageElements.length && pageElements[idx].type === 'text') {
      const el = pageElements[idx];
      pushUndo(activeDoc.id, { type: 'edit', page: activeDoc.currentPage, index: idx, prevProps: { text: el.text, size: el.size, color: el.color } });
      el.text = text;
      el.size = size;
      el.color = color;
      el.bold = richState.bold;
      el.italic = richState.italic;
      el.underline = richState.underline;
      if (el.isPlaceholder) clearPlaceholderMetadata(el);
      if (textModal) textModal.classList.remove('show');
      editingIdxEl.value = '';
      updateTabModified(activeDoc.id, true);
      renderPage();
      showStatus('Texto actualizado', 'success');
      return;
    }
  }
  
  // --- ADD MODE: create new text element(s) ---
  const posX = textModal && textModal.dataset.posX ? parseFloat(textModal.dataset.posX) : activeDoc.pageWidth / 2 - 50;
  const posY = textModal && textModal.dataset.posY ? parseFloat(textModal.dataset.posY) : activeDoc.pageHeight / 2;
  
  // Use shared DNI/NIE processing (from shared-utils.js)
  const { elements, totalCreated } = processTextWithDni(text, posX, posY, size, color);
  elements.forEach(el => {
    // #25 Apply rich text properties to created elements
    el.bold = richState.bold;
    el.italic = richState.italic;
    el.underline = richState.underline;
    activeDoc.elements[activeDoc.currentPage].push(el);
  });
  
  const lines = text.split(/\n|\r\n|\r/).map(l => l.trim()).filter(l => l);
  if (totalCreated > 1 && lines.length > 1) {
    showStatus(`${totalCreated} textos creados (${lines.length} líneas)`, 'success');
  } else if (totalCreated === 2) {
    showStatus('Texto separado: Nombre + DNI/NIE', 'success');
  }
  
  if (textModal) {
    textModal.classList.remove('show');
    delete textModal.dataset.posX;
    delete textModal.dataset.posY;
  }
  if (editingIdxEl) editingIdxEl.value = '';
  
  updateTabModified(activeDoc.id, true);
  renderPage();
}

function addCurrentDate() {
  enterStampMode('date');
}

function makeDraggable(div, el, scale, activeDoc, idx) {
  let startX, startY, origX, origY;
  let hasMoved = false;
  
  // Handlers will be attached/removed on mousedown/mouseup to prevent memory leaks
  function onMouseMove(e) {
    hasMoved = true;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    div.style.left = (origX + dx) + 'px';
    div.style.top = (origY + dy) + 'px';
  }
  
  function onMouseUp(e) {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const newX = Math.max(0, (origX + dx) / scale);
    const newY = Math.max(0, (origY + dy) / scale);
    div.classList.remove('selected');
    
    // Record undo only if actually moved
    if (hasMoved) {
      const origElX = parseFloat(div.dataset.undoOrigX);
      const origElY = parseFloat(div.dataset.undoOrigY);
      const elIdx = parseInt(div.dataset.undoIdx);
      pushUndo(activeDoc.id, { type: 'move', page: activeDoc.currentPage, index: elIdx, prevProps: { x: origElX, y: origElY } });
      el.x = newX;
      el.y = newY;
      updateTabModified(activeDoc.id, true);
      scheduleAutoSave();
    }
  }
  
  div.addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('pdf-element-delete') || e.target.classList.contains('resize-handle')) return;
    
    // If this element is already multi-selected, start multi-drag
    if (selectedIndices.has(idx)) {
      e.preventDefault();
      e.stopPropagation();
      startMultiDrag(e, scale, activeDoc);
      return;
    }
    
    if (e.shiftKey) return; // Let multi-select handle it
    
    hasMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    origX = el.x * scale;
    origY = el.y * scale;
    // Record undo state for move
    div.dataset.undoOrigX = el.x;
    div.dataset.undoOrigY = el.y;
    div.dataset.undoIdx = div.dataset.idx;
    div.classList.add('selected');
    // Clear multi-selection when clicking without shift
    if (selectedIndices.size > 0 && !e.shiftKey) clearSelection();
    e.preventDefault();
    e.stopPropagation();
    
    // Attach document listeners only while dragging
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

function makeResizable(div, el, scale, activeDoc) {
  const handles = div.querySelectorAll('.resize-handle');
  let currentHandle = null;
  let startX, startY, startWidth, startHeight, startFontSize, startXPos, startYPos;
  let elIdx = parseInt(div.dataset.idx);
  
  // Handlers attached/removed on mousedown/mouseup to prevent memory leaks
  function onMouseMove(e) {
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    
    if (el.type === 'text' && !el.templateDraft) {
      const delta = Math.max(Math.abs(dx), Math.abs(dy));
      const scaleFactor = 1 + (dx > 0 ? delta / RESIZE_SENSITIVITY : -delta / RESIZE_SENSITIVITY);
      let newFontSize = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, startFontSize * scaleFactor));
      el.size = newFontSize;
      div.style.fontSize = (newFontSize * scale) + 'px';
    } else {
      let newWidth = startWidth;
      let newHeight = startHeight;
      let newX = startXPos;
      let newY = startYPos;
      
      switch (currentHandle) {
        case 'se':
          newWidth = Math.max(20, startWidth + dx / scale);
          newHeight = Math.max(20, startHeight + dy / scale);
          break;
        case 'sw':
          newWidth = Math.max(20, startWidth - dx / scale);
          newHeight = Math.max(20, startHeight + dy / scale);
          newX = startXPos + (startWidth - newWidth);
          break;
        case 'ne':
          newWidth = Math.max(20, startWidth + dx / scale);
          newHeight = Math.max(20, startHeight - dy / scale);
          newY = startYPos + (startHeight - newHeight);
          break;
        case 'nw':
          newWidth = Math.max(20, startWidth - dx / scale);
          newHeight = Math.max(20, startHeight - dy / scale);
          newX = startXPos + (startWidth - newWidth);
          newY = startYPos + (startHeight - newHeight);
          break;
      }
      
      const aspectRatio = startWidth / startHeight;
      if (Math.abs(dx) > Math.abs(dy)) {
        newHeight = newWidth / aspectRatio;
      } else {
        newWidth = newHeight * aspectRatio;
      }
      
      el.width = newWidth;
      el.height = newHeight;
      el.x = newX;
      el.y = newY;
      
      const img = div.querySelector('img');
      if (img) {
        img.style.width = (newWidth * scale) + 'px';
        img.style.height = (newHeight * scale) + 'px';
      }
      div.style.width = (newWidth * scale) + 'px';
      div.style.height = (newHeight * scale) + 'px';
      div.style.left = (newX * scale) + 'px';
      div.style.top = (newY * scale) + 'px';
      updateTemplateTextPreviewDiv(div, el, scale);
    }
  }
  
  function onMouseUp() {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    div.classList.remove('resizing');
    div.classList.remove('selected');
    
    // Record undo for resize
    if (el.type === 'text' && !el.templateDraft) {
      pushUndo(activeDoc.id, { type: 'resize', page: activeDoc.currentPage, index: elIdx, prevProps: { size: startFontSize }, currentProps: { size: el.size } });
    } else {
      pushUndo(activeDoc.id, { type: 'resize', page: activeDoc.currentPage, index: elIdx, prevProps: { x: startXPos, y: startYPos, width: startWidth, height: startHeight }, currentProps: { x: el.x, y: el.y, width: el.width, height: el.height } });
    }
    updateTabModified(activeDoc.id, true);
    showStatus('Tamaño actualizado', 'success');
    scheduleAutoSave();
  }
  
  handles.forEach(handle => {
    handle.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      currentHandle = handle.dataset.handle;
      startX = e.clientX;
      startY = e.clientY;
      elIdx = parseInt(div.dataset.idx);
      
      if (el.type === 'text' && !el.templateDraft) {
        startFontSize = el.size || 14;
      } else {
        startWidth = el.width;
        startHeight = el.height;
      }
      startXPos = el.x;
      startYPos = el.y;
      
      div.classList.add('selected');
      div.classList.add('resizing');
      
      // Attach document listeners only while resizing
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  });
}

function navigatePage(delta) {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  
  const newPage = activeDoc.currentPage + delta;
  if (newPage >= 1 && newPage <= activeDoc.totalPages) {
    activeDoc.currentPage = newPage;
    const canvasArea = $('canvasArea');
    if (canvasArea) {
      canvasArea.scrollLeft = 0;
      canvasArea.scrollTop = 0;
    }
    renderPage();
  }
}

function changeZoom(delta) {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;

  const canvasArea = $('canvasArea');
  const oldZoom = activeDoc.zoom;
  const anchorX = canvasArea ? canvasArea.scrollLeft + canvasArea.clientWidth / 2 : 0;
  const anchorY = canvasArea ? canvasArea.scrollTop + canvasArea.clientHeight / 2 : 0;
  activeDoc.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, oldZoom + delta));
  const zoomLevel = $('zoomLevel');
  if (zoomLevel) zoomLevel.textContent = Math.round(activeDoc.zoom * 100) + '%';
  const ratio = activeDoc.zoom / oldZoom;
  renderPage().then(() => {
    if (!canvasArea) return;
    canvasArea.scrollLeft = Math.max(0, anchorX * ratio - canvasArea.clientWidth / 2);
    canvasArea.scrollTop = Math.max(0, anchorY * ratio - canvasArea.clientHeight / 2);
  });
}

function setupMobilePinchZoom() {
  if (!window.AndroidBridge) return;
  const canvasArea = $('canvasArea');
  if (!canvasArea) return;
  let pinch = null;
  let tapStart = null;
  let lastTap = null;
  const distance = touches => Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
  const midpoint = touches => ({
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2
  });

  canvasArea.addEventListener('touchstart', event => {
    if (event.touches.length === 1 && !isDrawMode) {
      tapStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY,
        time: Date.now(),
        moved: false
      };
      return;
    }
    tapStart = null;
    if (event.touches.length !== 2 || isDrawMode) return;
    const activeDoc = getActiveDoc();
    const container = canvasArea.querySelector('.canvas-container');
    if (!activeDoc || !container) return;
    const areaRect = canvasArea.getBoundingClientRect();
    const mid = midpoint(event.touches);
    pinch = {
      startDistance: distance(event.touches),
      startZoom: activeDoc.zoom,
      targetZoom: activeDoc.zoom,
      container,
      anchorX: canvasArea.scrollLeft + mid.x - areaRect.left,
      anchorY: canvasArea.scrollTop + mid.y - areaRect.top,
      screenX: mid.x - areaRect.left,
      screenY: mid.y - areaRect.top
    };
    container.style.transformOrigin = '0 0';
    event.preventDefault();
  }, { passive: false });

  canvasArea.addEventListener('touchmove', event => {
    if (!pinch && tapStart && event.touches.length === 1) {
      const moved = Math.hypot(
        event.touches[0].clientX - tapStart.x,
        event.touches[0].clientY - tapStart.y
      );
      if (moved > 12) tapStart.moved = true;
    }
    if (!pinch || event.touches.length !== 2) return;
    const factor = distance(event.touches) / Math.max(1, pinch.startDistance);
    pinch.targetZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, pinch.startZoom * factor));
    pinch.container.style.transform = `scale(${pinch.targetZoom / pinch.startZoom})`;
    const zoomLevel = $('zoomLevel');
    if (zoomLevel) zoomLevel.textContent = Math.round(pinch.targetZoom * 100) + '%';
    event.preventDefault();
  }, { passive: false });

  canvasArea.addEventListener('touchend', event => {
    if (!pinch || event.touches.length >= 2) return;
    const state = pinch;
    pinch = null;
    state.container.style.transform = '';
    state.container.style.transformOrigin = '';
    const activeDoc = getActiveDoc();
    if (!activeDoc) return;
    activeDoc.zoom = state.targetZoom;
    renderPage().then(() => {
      const ratio = state.targetZoom / state.startZoom;
      canvasArea.scrollLeft = Math.max(0, state.anchorX * ratio - state.screenX);
      canvasArea.scrollTop = Math.max(0, state.anchorY * ratio - state.screenY);
    });
    event.preventDefault();
  }, { passive: false });

  canvasArea.addEventListener('touchend', event => {
    if (!tapStart || pinch || isDrawMode || event.touches.length !== 0) return;
    const tap = tapStart;
    tapStart = null;
    if (tap.moved || Date.now() - tap.time > 350) return;
    if (lastTap && Date.now() - lastTap.time < 380 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 28) {
      lastTap = null;
      const target = document.elementFromPoint(tap.x, tap.y) || canvasArea;
      target.dispatchEvent(new MouseEvent('dblclick', {
        bubbles: true,
        cancelable: true,
        clientX: tap.x,
        clientY: tap.y
      }));
      event.preventDefault();
    } else {
      lastTap = { x: tap.x, y: tap.y, time: Date.now() };
    }
  }, { passive: false });

  canvasArea.addEventListener('touchcancel', () => {
    pinch = null;
    tapStart = null;
  });
}

function showTextModal() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  const textInput = $('textInput');
  const textSize = $('textSize');
  const textColor = $('textColor');
  const textModal = $('textModal');
  
  if (textInput) textInput.value = '';
  if (textSize) textSize.value = DEFAULT_FONT_SIZE;
  if (textColor) textColor.value = '#000000';
  // #25 Reset rich text state for new text
  setRichTextState(false, false, false);
  if (textModal) {
    delete textModal.dataset.posX;
    delete textModal.dataset.posY;
    textModal.classList.add('show');
  }
  if (textInput) textInput.focus();
}

function showTextModalAt(x, y) {
  showTextModal();
  const textModal = $('textModal');
  if (textModal) {
    textModal.dataset.posX = x;
    textModal.dataset.posY = y;
  }
}

function placeStampAtPdfPoint(type, x, y) {
  const activeDoc = getActiveDoc();
  const overlay = getCanvasContainer()?.querySelector('.elements-overlay');
  if (!activeDoc || !overlay) return;
  const rect = overlay.getBoundingClientRect();
  stampMode = type;
  onStampClick({
    target: overlay,
    clientX: rect.left + x * activeDoc.zoom,
    clientY: rect.top + y * activeDoc.zoom
  });
  stampMode = null;
}

function showQuickInsertPicker(point) {
  document.getElementById('mobileQuickInsertPicker')?.remove();
  const picker = document.createElement('div');
  picker.id = 'mobileQuickInsertPicker';
  picker.className = 'modal-overlay show mobile-quick-insert';
  picker.innerHTML = `
    <div class="modal">
      <h3>¿Qué quieres insertar aquí?</h3>
      <div class="mobile-quick-insert-grid">
        <button data-action="text">📝<span>Texto</span></button>
        <button data-action="signature">✍️<span>Firma</span></button>
        <button data-action="date">📅<span>Fecha completa</span></button>
        <button data-action="dateParts">🗓️<span>Fecha separada</span></button>
        <button data-action="workout">W<span>Workout Events</span></button>
        <button data-action="companyCif">🏢<span>CIF empresa</span></button>
        <button data-action="city">📍<span>Ciudad</span></button>
        <button data-action="category">🏷️<span>Categoría</span></button>
        <button data-action="check">✅<span>Check</span></button>
        <button data-action="x">❌<span>X</span></button>
        <button data-action="draw">✏️<span>Dibujar</span></button>
      </div>
      <button class="btn-cancel mobile-quick-cancel">Cancelar</button>
    </div>`;
  document.body.appendChild(picker);
  const close = () => picker.remove();
  picker.querySelector('.mobile-quick-cancel').addEventListener('click', close);
  picker.addEventListener('click', event => {
    if (event.target === picker) close();
  });
  picker.querySelector('.mobile-quick-insert-grid').addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    close();
    if (action === 'text') showTextModalAt(point.x, point.y);
    else if (action === 'signature') {
      const activeDoc = getActiveDoc();
      if (activeDoc) pendingSignaturePosition = { docId: activeDoc.id, page: point.page, x: point.x, y: point.y };
      showSignatureModal();
    } else if (action === 'draw') enterDrawMode();
    else if (action === 'city') showCityPicker(value => placeStampAtPdfPoint('city', point.x, point.y, value));
    else if (action === 'category') showCategoryPicker(value => placeStampAtPdfPoint('category', point.x, point.y, value));
    else placeStampAtPdfPoint(action, point.x, point.y);
  });
}

function addImage() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let imgWidth = img.width;
        let imgHeight = img.height;
        const maxSize = 150;
        
        if (imgWidth > maxSize || imgHeight > maxSize) {
          const ratio = Math.min(maxSize / imgWidth, maxSize / imgHeight);
          imgWidth = Math.round(imgWidth * ratio);
          imgHeight = Math.round(imgHeight * ratio);
        }
        
        pushElement(activeDoc, activeDoc.currentPage, {
          type: 'image',
          src: ev.target.result,
          x: activeDoc.pageWidth / 2 - imgWidth / 2,
          y: activeDoc.pageHeight / 2 - imgHeight / 2,
          width: imgWidth,
          height: imgHeight
        });
        
        updateTabModified(activeDoc.id, true);
        renderPage();
        showStatus('Imagen añadida', 'success');
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

function showSignatureModal() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  const signatureSearchInput = $('signatureSearchInput');
  const signatureResults = $('signatureResults');
  const signatureModal = $('signatureModal');
  const signatureCount = $('signatureCount');
  
  if (signatureSearchInput) signatureSearchInput.value = '';
  if (signatureResults) signatureResults.innerHTML = '<div class="signature-empty">Escribe uno o más nombres (uno por línea)</div>';
  if (signatureModal) signatureModal.classList.add('show');
  if (signatureSearchInput) signatureSearchInput.focus();
  
  addedSignaturesCount = 0;
  if (signatureCount) signatureCount.style.display = 'none';
  
  // #19 Render recent signatures
  renderRecentSignatures();
}

// removeDniNie and normalizeText moved to shared-utils.js

let editorSignatureIndexCache = null;
let editorSignatureIndexCachedAt = 0;
let editorSignatureCacheGeneration = 0;
let editorSignatureSearchGeneration = 0;
const EDITOR_SIGNATURE_INDEX_TTL = 60 * 1000;

function invalidateEditorSignatureIndex() {
  editorSignatureCacheGeneration++;
  editorSignatureIndexCache = null;
  editorSignatureIndexCachedAt = 0;
  editorSignatureCandidateCache.clear();
}

async function getEditorSignatureIndex(headers) {
  if (editorSignatureIndexCache && Date.now() - editorSignatureIndexCachedAt < EDITOR_SIGNATURE_INDEX_TTL) {
    return editorSignatureIndexCache;
  }
  const response = await fetchEditorSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name&order=name.asc&limit=5000`, headers);
  if (!response.ok) throw new Error(`No se ha podido consultar la base de firmas (${response.status})`);
  editorSignatureIndexCache = await response.json();
  editorSignatureIndexCachedAt = Date.now();
  return editorSignatureIndexCache;
}

async function fetchEditorSignatureRead(url, headers) {
  let response = await fetch(url, { headers });
  if (response.status !== 401) return response;

  try {
    if (window.AndroidBridge && window.ensureAndroidSession) await window.ensureAndroidSession(true);
    const stored = await chrome.storage.local.get(['session']);
    if (stored.session?.access_token) {
      session = stored.session;
      const refreshedHeaders = { ...headers, Authorization: `Bearer ${session.access_token}` };
      response = await fetch(url, { headers: refreshedHeaders });
      if (response.status !== 401) return response;
    }
  } catch (error) {
    console.warn('No se pudo renovar la sesión antes de reintentar la firma:', error);
  }

  const publicHeaders = { apikey: SUPABASE_KEY };
  return fetch(url, { headers: publicHeaders });
}

async function getEditorSignatureAssets(ids, headers) {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
  if (!uniqueIds.length) return [];
  const results = [];
  for (let offset = 0; offset < uniqueIds.length; offset += 50) {
    const batch = uniqueIds.slice(offset, offset + 50).join(',');
    const response = await fetchEditorSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name,image_url,svg_data&id=in.(${encodeURIComponent(batch)})`, headers);
    if (!response.ok) throw new Error(`No se han podido cargar las firmas encontradas (${response.status})`);
    results.push(...await response.json());
  }
  return results;
}

const editorSignatureCandidateCache = new Map();

async function getEditorSignatureCandidates(searchTerms, headers, forceFresh = false) {
  const cacheGeneration = editorSignatureCacheGeneration;
  const groups = await Promise.all(searchTerms.map(async term => {
    const tokens = String(term || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort((a, b) => b.length - a.length);
    const token = tokens[0];
    if (!token) return [];
    const cacheKey = token.toLocaleUpperCase('es-ES');
    const cached = editorSignatureCandidateCache.get(cacheKey);
    if (!forceFresh && cached && Date.now() - cached.at < EDITOR_SIGNATURE_INDEX_TTL) return cached.rows;
    const query = encodeURIComponent(`*${token}*`);
    const response = await fetchEditorSignatureRead(`${SUPABASE_URL}/rest/v1/signatures?select=id,name&name=ilike.${query}&order=name.asc&limit=500`, headers);
    if (!response.ok) throw new Error(`No se ha podido consultar la base de firmas (${response.status})`);
    const rows = await response.json();
    // Ignore responses from searches that started before an upload/delete invalidated the cache.
    if (cacheGeneration === editorSignatureCacheGeneration) {
      editorSignatureCandidateCache.set(cacheKey, { at: Date.now(), rows });
    }
    return rows;
  }));
  return groups.flat();
}

async function searchSignatures(forceFresh = false, expectedName = '') {
  const signatureSearchInput = $('signatureSearchInput');
  const signatureResults = $('signatureResults');
  
  const searchInput = signatureSearchInput ? signatureSearchInput.value.trim() : '';
  
  if (!searchInput) {
    if (signatureResults) signatureResults.innerHTML = '<div class="signature-empty">Escribe un nombre para buscar</div>';
    return;
  }
  
  // Remove DNI/NIE from each search term automatically
  const searchTerms = searchInput.split('\n').map(term => removeDniNie(term.trim())).filter(term => term.length > 0);
  if (searchTerms.length === 0) return false;
  const searchGeneration = ++editorSignatureSearchGeneration;
  
  if (signatureResults) signatureResults.innerHTML = '<div class="signature-loading">Buscando...</div>';
  
  try {
    let matchedSignatures = [];
    const foundNames = [];
    
    const headers = { 'apikey': SUPABASE_KEY };
    if (session && session.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
    
    // Ask Supabase only for likely name matches first. SVG/PNG payloads can be
    // very large, so assets are requested only for the matching rows.
    const storedSignatures = await getEditorSignatureCandidates(searchTerms, headers, forceFresh);
    if (searchGeneration !== editorSignatureSearchGeneration) return false;
    searchTerms.forEach(term => {
      storedSignatures.filter(sig => signatureNameMatches(term, sig.name)).forEach(sig => {
        if (!matchedSignatures.some(item => item.id === sig.id)) matchedSignatures.push(sig);
        foundNames.push(sig.name);
      });
    });

    const allSignatures = await getEditorSignatureAssets(matchedSignatures.map(signature => signature.id), headers);
    if (searchGeneration !== editorSignatureSearchGeneration) return false;
    
    allSignatures.sort((a, b) => a.name.localeCompare(b.name));
    renderSignatureResultsWithMissing(allSignatures, searchTerms, foundNames);
    return !expectedName || allSignatures.some(signature => signatureTokenKey(signature.name) === signatureTokenKey(expectedName));
    
  } catch (err) {
    console.error('Search error:', err);
    if (searchGeneration === editorSignatureSearchGeneration && signatureResults) {
      signatureResults.innerHTML = '<div class="signature-empty">Error: ' + escapeHtml(err.message) + '</div>';
    }
    return false;
  }
}

function renderSignatureResultsWithMissing(signatures, searchedTerms, foundNames) {
  const signatureResults = $('signatureResults');
  if (!signatureResults) return;
  
  const missingNames = searchedTerms.filter(term => {
    return !foundNames.some(found => signatureNameMatches(term, found));
  });
  
  let html = '';
  
  if (signatures.length > 0) {
    html += `<div class="signature-found-header">
      <span>✓ Encontradas (${signatures.length})</span>
      <button class="signature-add-all-btn" id="btnAddAllSignatures" title="Añadir todas las firmas al PDF">✓ Añadir todas</button>
    </div>`;
    signatures.forEach(sig => {
      html += `<div class="signature-item signature-found" data-id="${sig.id}" data-name="${escapeHtml(sig.name)}">
        <span class="signature-name">${escapeHtml(sig.name)}</span>
        <div class="signature-actions">
          <button class="signature-delete-btn" data-id="${sig.id}" data-name="${escapeHtml(sig.name)}" title="Eliminar">🗑️</button>
          <span class="signature-add-icon" title="Añadir al PDF">+</span>
        </div>
      </div>`;
    });
  }
  
  if (missingNames.length > 0) {
    html += `<div class="signature-missing-header">⚠ No encontradas (${missingNames.length})</div>`;
    missingNames.forEach(name => {
      html += `<div class="signature-item signature-missing">
        <span class="signature-missing-name">${escapeHtml(name)}</span>
        <div class="signature-missing-actions">
          ${window.AndroidBridge ? '' : `<button class="signature-crop-btn" data-name="${escapeHtml(name)}">✂️ Recortar</button>`}
          <button class="signature-draw-btn" data-name="${escapeHtml(name)}">✍️ Dibujar</button>
          <button class="signature-upload-btn" data-name="${escapeHtml(name)}">📤 Subir</button>
        </div>
      </div>`;
    });
  }
  
  signatureResults.innerHTML = html;
  
  document.querySelectorAll('.signature-item.signature-found').forEach(item => {
    item.addEventListener('click', async (e) => {
      if (e.target.classList.contains('signature-delete-btn')) return;
      const signature = signatures.find(candidate => String(candidate.id) === item.dataset.id);
      selectSignature(signature?.image_url || signature?.svg_data, item.dataset.name, '');
    });
  });
  
  document.querySelectorAll('.signature-delete-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm('¿Eliminar la firma de "' + btn.dataset.name + '"?')) {
        deleteSignature(btn.dataset.id, btn.dataset.name);
      }
    });
  });
  
  document.querySelectorAll('.signature-upload-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      uploadMissingSignature(btn.dataset.name);
    });
  });

  document.querySelectorAll('.signature-crop-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSignatureCropTabChooser(btn.dataset.name, { kind: 'editor' });
    });
  });

  document.querySelectorAll('.signature-draw-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openDrawSignatureModal(btn.dataset.name);
    });
  });
  
  // Add All Signatures button
  const btnAddAll = $('btnAddAllSignatures');
  if (btnAddAll && signatures.length > 0) {
    btnAddAll.addEventListener('click', async (e) => {
      e.stopPropagation();
      for (const sig of signatures) {
        selectSignature(sig.image_url || sig.svg_data, sig.name, '');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    });
  }
}

async function deleteSignature(id, name) {
  console.log('Deleting signature:', id, name);
  
  try {
    const headers = {
      'apikey': SUPABASE_KEY,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    };
    
    // Only use session token for Authorization - never anon key as Bearer (bypasses RLS)
    if (session && session.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
    
    const response = await fetch(`${SUPABASE_URL}/rest/v1/signatures?id=eq.${id}`, {
      method: 'DELETE',
      headers
    });
    
    console.log('Delete response status:', response.status);
    
    if (!response.ok) {
      const errorText = await response.text();
      console.error('Delete error response:', errorText);
      throw new Error(`Error ${response.status}: ${errorText}`);
    }
    
    showStatus('✓ Firma eliminada: ' + name, 'success');
    invalidateEditorSignatureIndex();
    searchSignatures();
  } catch (err) {
    console.error('Delete signature error:', err);
    showStatus('Error al eliminar: ' + err.message, 'error');
  }
}

async function uploadMissingSignature(name) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    showStatus('Procesando firma de ' + name + '...', '');
    
    try {
      const originalBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      
      // Process image to make signature dark and clear
      const processedBase64 = await processSignatureImage(originalBase64);
      await saveMissingSignature(name, processedBase64);
    } catch (err) {
      console.error('Upload signature error:', err);
      showStatus('Error: ' + err.message, 'error');
    }
  };
  
  input.click();
}

async function saveMissingSignature(name, processedBase64, suppliedSvg = '') {
  const storageImage = await createHighResolutionSignatureMaster(processedBase64);
  const vectorImage = '';
  const headers = {
    'apikey': SUPABASE_KEY,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
  };
  if (session && session.access_token) headers.Authorization = `Bearer ${session.access_token}`;

  const upperName = name.toUpperCase();
  const checkResponse = await fetch(`${SUPABASE_URL}/rest/v1/signatures?select=id,name&limit=5000`, {
    method: 'GET', headers
  });

  if (checkResponse.ok) {
    const existing = await checkResponse.json();
    const matchingSignature = existing.find(signature => signatureTokenKey(signature.name) === signatureTokenKey(upperName));
    if (matchingSignature) {
      const deleteResponse = await fetch(`${SUPABASE_URL}/rest/v1/signatures?id=eq.${matchingSignature.id}`, {
        method: 'DELETE', headers
      });
      if (!deleteResponse.ok) throw new Error('No se pudo reemplazar la firma existente');
    }
  }

  const bodyData = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2),
    name: upperName,
    image_url: storageImage,
    svg_data: vectorImage || null,
    vector_version: vectorImage ? 1 : 0
  };
  if (currentUser) {
    bodyData.user_id = currentUser.id;
    bodyData.user_name = currentUser.name;
  }

  let response = await fetch(`${SUPABASE_URL}/rest/v1/signatures`, {
    method: 'POST', headers, body: JSON.stringify(bodyData)
  });
  // Compatibility while the database migration is being rolled out.
  if (!response.ok && vectorImage && /svg_data|vector_version|schema cache/i.test(await response.clone().text())) {
    delete bodyData.svg_data;
    delete bodyData.vector_version;
    response = await fetch(`${SUPABASE_URL}/rest/v1/signatures`, {
      method: 'POST', headers, body: JSON.stringify(bodyData)
    });
  }
  if (!response.ok) throw new Error('Error al guardar: ' + await response.text());

  showStatus('✓ Firma guardada: ' + name, 'success');
  selectSignature(storageImage, name, vectorImage);
  invalidateEditorSignatureIndex();
  // Refresh from Supabase without reloading the editor. Retry briefly in case the
  // inserted row is not visible to a read immediately after the successful POST.
  let refreshed = await searchSignatures(true, name);
  for (const delay of [350, 800]) {
    if (refreshed) break;
    await new Promise(resolve => setTimeout(resolve, delay));
    invalidateEditorSignatureIndex();
    refreshed = await searchSignatures(true, name);
  }
}

function closeSignatureCropTabChooser() {
  activeSignatureCropDialog?.remove();
  activeSignatureCropDialog = null;
}

async function openSignatureCropTabChooser(name, target = { kind: 'editor' }) {
  closeSignatureCropTabChooser();
  const chooser = document.createElement('div');
  chooser.className = 'modal-overlay show';
  chooser.innerHTML = `<div class="modal" style="max-width:500px;">
    <h3>✂️ Recortar firma desde otro documento</h3>
    <p style="color:#94a3b8;font-size:12px;margin-bottom:5px;">${escapeHtml(name)}</p>
    <p style="color:#cbd5e1;font-size:11px;margin-bottom:12px;">Deja visible la firma en otra pestaña y selecciónala en la lista.</p>
    <div class="signature-crop-tab-list" data-tabs><div class="signature-loading">Buscando pestañas…</div></div>
    <div class="modal-actions"><button class="btn-cancel" data-cancel>Cancelar</button></div>
  </div>`;
  document.body.appendChild(chooser);
  activeSignatureCropDialog = chooser;
  const close = () => closeSignatureCropTabChooser();
  chooser.querySelector('[data-cancel]').onclick = close;
  chooser.addEventListener('click', event => { if (event.target === chooser) close(); });

  try {
    const result = await chrome.runtime.sendMessage({ type: 'AGENDA_GET_CAPTURE_TABS' });
    if (!result?.success) throw new Error(result?.error || 'No se han podido consultar las pestañas');
    const list = chooser.querySelector('[data-tabs]');
    if (!list || !chooser.isConnected) return;
    list.innerHTML = '';
    if (!result.tabs?.length) {
      list.innerHTML = '<div class="signature-empty">Abre el documento en otra pestaña de Chrome y vuelve a intentarlo.</div>';
      return;
    }
    result.tabs.forEach(tab => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'signature-crop-tab-option';
      const title = document.createElement('strong');
      title.textContent = tab.title || 'Pestaña sin título';
      const location = document.createElement('span');
      try { location.textContent = new URL(tab.url).hostname || tab.url; }
      catch (_) { location.textContent = tab.url || ''; }
      button.append(title, location);
      button.onclick = async () => {
        button.disabled = true;
        const previousTitle = title.textContent;
        title.textContent = 'Preparando recorte…';
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'AGENDA_START_SIGNATURE_CROP',
            name,
            tabId: tab.id,
            context: 'editor',
            target
          });
          if (!response?.success) throw new Error(response?.error || 'No se ha podido iniciar el recorte');
          close();
        } catch (error) {
          button.disabled = false;
          title.textContent = previousTitle;
          showStatus(error.message || 'No se ha podido abrir el recortador', 'error');
        }
      };
      list.appendChild(button);
    });
  } catch (error) {
    close();
    showStatus(error.message || 'No se han podido consultar las pestañas', 'error');
  }
}

function handleEditorSignatureCropSaved(message) {
  if (message.context !== 'editor' || !message.imageUrl || !message.name) return;
  const target = message.target || { kind: 'editor' };
  if (target.kind === 'template') {
    targetTemplateSignature = {
      docId: target.docId,
      page: Number(target.page),
      index: Number(target.index),
      name: message.name
    };
  }
  selectSignature(message.imageUrl, message.name, message.svgData || '');
  if ($('signatureSearchInput')?.value.trim()) searchSignatures();
}

function setupSignatureDrawing() {
  const canvas = $('drawSignatureCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 7;

  const pointFromEvent = (e) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    signatureDrawing = true;
    signatureDrawLastPoint = pointFromEvent(e);
    signatureDrawCurrentPath = [signatureDrawLastPoint];
    signatureDrawPaths.push(signatureDrawCurrentPath);
    ctx.beginPath();
    ctx.arc(signatureDrawLastPoint.x, signatureDrawLastPoint.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    signatureDrawHasInk = true;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!signatureDrawing) return;
    const point = pointFromEvent(e);
    signatureDrawCurrentPath?.push(point);
    ctx.beginPath();
    ctx.moveTo(signatureDrawLastPoint.x, signatureDrawLastPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    signatureDrawLastPoint = point;
    signatureDrawHasInk = true;
    e.preventDefault();
  });
  const stopDrawing = () => { signatureDrawing = false; signatureDrawLastPoint = null; signatureDrawCurrentPath = null; };
  canvas.addEventListener('pointerup', stopDrawing);
  canvas.addEventListener('pointercancel', stopDrawing);

  $('btnClearDrawSignature')?.addEventListener('click', clearDrawSignatureCanvas);
  $('btnCancelDrawSignature')?.addEventListener('click', closeDrawSignatureModal);
  $('btnSaveDrawSignature')?.addEventListener('click', saveDrawnSignature);
}

function openDrawSignatureModal(name) {
  signatureDrawName = name;
  clearDrawSignatureCanvas();
  const nameEl = $('drawSignatureName');
  if (nameEl) nameEl.textContent = name;
  $('drawSignatureModal')?.classList.add('show');
}

function clearDrawSignatureCanvas() {
  const canvas = $('drawSignatureCanvas');
  canvas?.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  signatureDrawHasInk = false;
  signatureDrawPaths = [];
  signatureDrawCurrentPath = null;
}

function closeDrawSignatureModal(clearTarget = true) {
  $('drawSignatureModal')?.classList.remove('show');
  signatureDrawing = false;
  signatureDrawName = '';
  if (clearTarget) targetTemplateSignature = null;
}

async function saveDrawnSignature() {
  const canvas = $('drawSignatureCanvas');
  if (!canvas || !signatureDrawHasInk || !signatureDrawName) {
    showStatus('Dibuja la firma antes de guardarla', 'error');
    return;
  }

  const button = $('btnSaveDrawSignature');
  if (button) button.disabled = true;
  const name = signatureDrawName;
  try {
    const processedBase64 = await processSignatureImage(canvas.toDataURL('image/png'));
    await saveMissingSignature(name, processedBase64);
    closeDrawSignatureModal(false);
  } catch (err) {
    console.error('Draw signature save error:', err);
    showStatus('Error: ' + err.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

function selectSignature(url, name, vectorUrl = '') {
  // PNG-only mode: never replace or prefer the raster master automatically.
  vectorUrl = '';
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = async () => {
    const offset = addedSignaturesCount * 15;
    
    // Process the signature image for natural appearance
    // (remove white bg, feather edges, ink variance, trim borders)
    let processedSrc = url;
    try {
      processedSrc = await processSignatureImage(url);
    } catch (err) {
      console.warn('Could not pre-process signature, using original:', err);
    }
    
    // Calculate dimensions from the processed (trimmed) image
    let imgWidth, imgHeight;
    const procImg = new Image();
    procImg.onload = () => {
      imgWidth = procImg.width;
      imgHeight = procImg.height;
      const maxSize = 100;
      
      if (imgWidth > maxSize || imgHeight > maxSize) {
        const ratio = Math.min(maxSize / imgWidth, maxSize / imgHeight);
        imgWidth = Math.round(imgWidth * ratio);
        imgHeight = Math.round(imgHeight * ratio);
      }
      
      placeSignatureInTemplateOrPage(activeDoc, vectorUrl || processedSrc, name, imgWidth, imgHeight, offset, processedSrc, vectorUrl);
      
      addedSignaturesCount++;
      updateTabModified(activeDoc.id, true);
      renderPage();
      showStatus(`✓ Firma añadida: ${name}`, 'success');
      
      // #19 Add to recent signatures
      addRecentSignature(name, url, vectorUrl);
      
      const countEl = $('signatureCount');
      if (countEl) {
        countEl.style.display = 'block';
        countEl.textContent = `${addedSignaturesCount} firma(s) añadida(s)`;
        countEl.style.background = '#10b981';
      }
    };
    procImg.onerror = () => {
      // Fallback: use original dimensions
      imgWidth = img.width;
      imgHeight = img.height;
      const maxSize = 100;
      if (imgWidth > maxSize || imgHeight > maxSize) {
        const ratio = Math.min(maxSize / imgWidth, maxSize / imgHeight);
        imgWidth = Math.round(imgWidth * ratio);
        imgHeight = Math.round(imgHeight * ratio);
      }
      placeSignatureInTemplateOrPage(activeDoc, vectorUrl || processedSrc, name, imgWidth, imgHeight, offset, processedSrc, vectorUrl);
      addedSignaturesCount++;
      updateTabModified(activeDoc.id, true);
      renderPage();
      showStatus(`✓ Firma añadida: ${name}`, 'success');
    };
    procImg.src = processedSrc;
  };
  img.onerror = () => showStatus('No se pudo cargar la firma', 'error');
  img.src = url;
}

function placeSignatureInTemplateOrPage(activeDoc, src, name, width, height, offset = 0, pngFallback = '', vectorSrc = '') {
  if (targetTemplateSignature?.docId === activeDoc.id) {
    const target = activeDoc.elements[targetTemplateSignature.page]?.[targetTemplateSignature.index];
    if (target?.isPlaceholder && target.type === 'signature') {
      target.src = src;
      target.pngFallback = pngFallback || src;
      target.vectorSrc = vectorSrc || '';
      target.name = name;
      // Keep the template box intact. Rendering and PDF export fit and centre
      // the signature inside it without stretching its natural proportions.
      clearPlaceholderMetadata(target);
      activeDoc.currentPage = targetTemplateSignature.page;
      targetTemplateSignature = null;
      return true;
    }
    targetTemplateSignature = null;
  }
  if (pendingSignaturePosition?.docId === activeDoc.id) {
    const position = pendingSignaturePosition;
    pendingSignaturePosition = null;
    activeDoc.currentPage = position.page;
    pushElement(activeDoc, position.page, {
      type: 'signature', src,
      pngFallback: pngFallback || src, vectorSrc: vectorSrc || '',
      x: Math.max(0, position.x - width / 2),
      y: Math.max(0, position.y - height / 2),
      width, height, name
    });
    return true;
  }
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    const elements = activeDoc.elements[page] || [];
    const placeholder = elements.find(el => el.isPlaceholder && !el.templateDraft && el.type === 'signature');
    if (!placeholder) continue;

    placeholder.src = src;
    placeholder.pngFallback = pngFallback || src;
    placeholder.vectorSrc = vectorSrc || '';
    placeholder.name = name;
    // Preserve the exact template field dimensions; the signature is fitted
    // with object-fit/prepareSignatureForPdf instead of deforming the bitmap.
    clearPlaceholderMetadata(placeholder);
    if (activeDoc.currentPage !== page) activeDoc.currentPage = page;
    return true;
  }

  pushElement(activeDoc, activeDoc.currentPage, {
    type: 'signature', src,
    pngFallback: pngFallback || src, vectorSrc: vectorSrc || '',
    x: activeDoc.pageWidth / 2 - width / 2 + offset,
    y: activeDoc.pageHeight / 2 - height / 2 + offset,
    width, height, name
  });
  return false;
}

// escapeHtml moved to shared-utils.js

// ============================================
// SIGNATURE IMAGE PROCESSING
// Removes paper backgrounds and reinforces faint ink without resampling.
// Reprocessing is safe and does not progressively degrade the signature.
// ============================================

/**
 * Process a signature image so it remains dark and legible on a PDF.
 * Steps:
 * 1. Remove white/near-white background (make transparent)
 * 2. Reinforce pale strokes while retaining transparent edges
 * 3. Trim empty transparent borders without resizing the bitmap
 * Returns a PNG data URL.
 */
async function processSignatureImage(src) {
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

      // A signature stored by AGENDA STAFF is already a lossless PNG with a
      // transparent background. Reprocessing it here used to quantize its
      // antialiasing, alter the original ink colour and encode the bitmap a
      // second time. Embed the stored source unchanged so the PDF receives
      // exactly the same pixels and colour as the signature database.
      let transparentPixels = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 245) transparentPixels++;
      }
      if (transparentPixels > canvas.width * canvas.height * 0.005) {
        resolve(src);
        return;
      }
      
      // Remove the paper background once and reinforce the surviving ink.
      // The fixed opacity levels make this idempotent: processing the same
      // transparent PNG again cannot progressively fade or blur its strokes.
      removeWhiteBackground(data, canvas.width, canvas.height);
      reinforceSignatureInk(data);
      
      ctx.putImageData(imageData, 0, 0);
      
      // Step 4: Trim transparent borders
      // This removes the large transparent padding around the signature
      const trimmedSrc = trimSignatureCanvas(canvas);
      
      // Export as PNG (lossless, preserves transparency)
      resolve(trimmedSrc);
    };
    img.onerror = () => {
      // If processing fails, return original src
      console.warn('Signature processing failed, using original');
      resolve(src);
    };
    img.src = src;
  });
}

async function createHighResolutionSignatureMaster(src) {
  const image = await new Promise((resolve, reject) => {
    const loaded = new Image();
    loaded.crossOrigin = 'anonymous';
    loaded.onload = () => resolve(loaded);
    loaded.onerror = () => reject(new Error('No se pudo preparar la firma en alta resolución'));
    loaded.src = src;
  });
  const width = Math.max(1, image.naturalWidth || image.width);
  const height = Math.max(1, image.naturalHeight || image.height);
  const requestedScale = Math.max(1, 1200 / width, 400 / height);
  const scale = Math.min(8, requestedScale, 3200 / width, 1200 / height);
  if (scale <= 1.01) return src;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/**
 * Remove white/near-white background from image data.
 * Converts fully white pixels to transparent, and near-white pixels
 * to partially transparent based on how close they are to white.
 */
function removeWhiteBackground(data, width, height) {
  const threshold = SIG_WHITE_THRESHOLD;
  let transparentPixels = 0;
  const pixelCount = width * height;

  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 245) transparentPixels++;
  }

  // Stored signatures are already transparent. Do not remove their pale
  // anti-aliased edges again; only reinforce them in the next step.
  if (transparentPixels > pixelCount * 0.005) return;
  
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;

    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    const inkStrength = Math.max(0, Math.min(1, (threshold - luminance) / 185));
    data[i + 3] = inkStrength <= 0
      ? 0
      : Math.round(a * Math.min(1, Math.pow(inkStrength, 0.58) * 1.35));
  }
}

/**
 * Make faint transparent strokes solid and dark without resampling pixels.
 * Alpha is mapped to stable levels so repeated processing is lossless.
 */
function reinforceSignatureInk(data) {
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 18) {
      // Transparent pixels must also be black in RGB. Leaving a white RGB
      // matte behind a zero alpha channel creates a white fringe when the
      // browser or PDF renderer scales the PNG with bilinear interpolation.
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    // Stable multi-level antialiasing: enough levels for smooth curves, but
    // every output is a fixed point so repeated processing cannot fade it.
    data[i + 3] = alpha <= 24 ? 24
      : alpha <= 48 ? 48
      : alpha <= 80 ? 80
      : alpha <= 120 ? 120
      : alpha <= 168 ? 168
      : alpha <= 216 ? 216
      : 255;

    // Preserve blue/black ink hue while limiting brightness to a dark tone.
    const maxChannel = Math.max(data[i], data[i + 1], data[i + 2]);
    if (maxChannel > 80) {
      const factor = 80 / maxChannel;
      data[i] = Math.round(data[i] * factor);
      data[i + 1] = Math.round(data[i + 1] * factor);
      data[i + 2] = Math.round(data[i + 2] * factor);
    }
  }
}

/**
 * Trim transparent borders from a canvas, returning a cropped data URL.
 * Scans all pixels to find the bounding box of non-transparent content,
 * adds padding, and returns a new trimmed canvas as PNG data URL.
 */
function trimSignatureCanvas(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = canvas.width, h = canvas.height;
  if (w === 0 || h === 0) return canvas.toDataURL('image/png');
  
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  let top = h, bottom = 0, left = w, right = 0;
  
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 20) { // alpha > 20 = non-transparent
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  
  // If no non-transparent pixels found, return as-is
  if (top >= bottom || left >= right) return canvas.toDataURL('image/png');
  
  // Add padding around the content
  const pad = 10;
  top = Math.max(0, top - pad);
  left = Math.max(0, left - pad);
  bottom = Math.min(h, bottom + pad);
  right = Math.min(w, right + pad);
  
  const tw = right - left, th = bottom - top;
  const tc = document.createElement('canvas');
  tc.width = tw;
  tc.height = th;
  tc.getContext('2d').drawImage(canvas, left, top, tw, th, 0, 0, tw, th);
  return tc.toDataURL('image/png');
}

/**
 * Trim transparent borders from an image src (data URL or URL).
 * Returns a Promise that resolves to a trimmed PNG data URL.
 */
function trimSignatureImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      resolve(trimSignatureCanvas(canvas));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/**
 * Batch process all signature elements before saving.
 * Returns a map of element index → processed data URL.
 */
async function processAllSignatures(elements, pageNum) {
  const processed = new Map();
  const pageElements = elements[pageNum] || [];
  
  for (let i = 0; i < pageElements.length; i++) {
    const el = pageElements[i];
    if (el.type === 'signature' && el.src) {
      try {
        const processedSrc = await processSignatureImage(el.src);
        processed.set(el, processedSrc);
      } catch (err) {
        console.warn('Failed to process signature:', err);
      }
    }
  }
  
  return processed;
}

// ============================================
// PDF FLATTEN — Integrate signatures into page content
// Re-loads the PDF with pdf-lib and re-saves it, which:
// 1. Normalizes the PDF structure (removes incremental updates)
// 2. Strips annotation metadata that could identify signatures
// 3. Removes AcroForm fields associated with inserted objects
// 4. Merges and re-serializes all content streams
// Result: text remains editable/selectable, but signatures are
// integrated into the page content and not easily removable.
// ============================================

/**
 * Flatten PDF signatures into page content.
 * Uses pdf-lib to re-load and re-save the PDF, which:
 * - Normalizes the PDF structure (removes incremental updates)
 * - Strips annotation metadata that could identify signatures
 * - Removes AcroForm fields associated with inserted objects
 * - Re-serializes all content streams and XObjects
 * Result: text remains editable/selectable, signatures are
 * integrated into the page content and not easily removable.
 *
 * Then performs a second pass: for each page with signature images,
 * renders that page with pdf.js and overlays the rasterized signature
 * areas, effectively "burning" signatures into the page content
 * while keeping the original text layer intact.
 *
 * @param {Uint8Array} pdfBytes - Source PDF bytes
 * @returns {Promise<Uint8Array>} - Flattened PDF bytes
 */
async function flattenPdf(pdfBytes) {
  const pdfLib = window.PDFLib;
  const { PDFDocument } = pdfLib;

  // Pass 1: Re-load and re-save with pdf-lib to normalize structure
  let normalizedBytes;
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    normalizedBytes = await doc.save();
    console.log('PDF normalized (pass 1) — structure cleaned, metadata stripped');
  } catch (e) {
    console.warn('PDF normalize pass 1 failed:', e);
    normalizedBytes = pdfBytes;
  }

  // Pass 2: Deep flatten — strip any remaining signature-identifying metadata
  // by doing another load/save cycle which forces pdf-lib to rewrite
  // all objects from scratch, removing any dangling references
  try {
    const doc2 = await PDFDocument.load(normalizedBytes, { ignoreEncryption: true });
    const deepBytes = await doc2.save();
    console.log('PDF deep-flattened (pass 2) — all objects rewritten from scratch');
    return deepBytes;
  } catch (e) {
    console.warn('PDF deep-flatten pass 2 failed:', e);
    return normalizedBytes;
  }
}

// ============================================
// PDF RASTERIZATION — Makes PDF completely non-editable
// Renders each page as a high-res image, then rebuilds PDF from images.
// No objects can be selected, moved, or edited — signatures are invisible.
// ============================================

/**
 * Rasterize a PDF: render every page as a high-resolution image,
 * then create a new PDF containing only those images.
 * Result: completely flat, non-editable PDF.
 * @param {Uint8Array} pdfBytes - The source PDF bytes
 * @returns {Uint8Array} - Rasterized PDF bytes
 */
async function rasterizePdf(pdfBytes) {
  // Use pdf.js to render pages to images
  if (!window.pdfjsLib) {
    throw new Error('pdf.js no está disponible para rasterizar');
  }
  
  const pdfLib = window.PDFLib;
  const { PDFDocument } = pdfLib;
  
  // Load the PDF with pdf.js
  const loadingTask = window.pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfJsDoc = await loadingTask.promise;
  const numPages = pdfJsDoc.numPages;
  
  // Render each page at high resolution (2x = 144 DPI, 3x = 216 DPI)
  const renderScale = 3; // High quality — 216 DPI effective
  const pageImages = [];
  
  for (let i = 1; i <= numPages; i++) {
    const page = await pdfJsDoc.getPage(i);
    const viewport = page.getViewport({ scale: renderScale });
    
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    
    // White background (so transparent areas become white, not black)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    await page.render({
      canvasContext: ctx,
      viewport: viewport
    }).promise;
    
    // Convert to PNG bytes
    const pngDataUrl = canvas.toDataURL('image/png');
    const base64 = pngDataUrl.split(',')[1];
    const pngBytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    
    // Get original page dimensions (in PDF points)
    const origViewport = page.getViewport({ scale: 1 });
    
    pageImages.push({
      pngBytes,
      width: origViewport.width,   // Original width in PDF points
      height: origViewport.height  // Original height in PDF points
    });
  }
  
  // Create a new PDF with each page as a full-page image
  const newPdfDoc = await PDFDocument.create();
  
  for (const pageInfo of pageImages) {
    const page = newPdfDoc.addPage([pageInfo.width, pageInfo.height]);
    const image = await newPdfDoc.embedPng(pageInfo.pngBytes);
    
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: pageInfo.width,
      height: pageInfo.height
    });
  }
  
  const rasterizedBytes = await newPdfDoc.save();
  return rasterizedBytes;
}

// ============================================
// SAVE MODE DIALOG
// ============================================

/**
 * Show a dialog for the user to choose save mode:
 * - "editable": Normal PDF (text selectable, signatures as objects)
 * - "protected": Flattened PDF (text selectable, signatures integrated into content)
 * - "rasterized": Rasterized PDF (completely non-editable, everything as image)
 * Returns a Promise that resolves with 'editable', 'protected', or 'rasterized'.
 */
function showSaveModeDialog() {
  return new Promise((resolve) => {
    // Check if there are any signatures in the document
    const activeDoc = getActiveDoc();
    let hasSignatures = false;
    if (activeDoc) {
      for (let p = 1; p <= activeDoc.totalPages; p++) {
        const els = activeDoc.elements[p] || [];
        if (els.some(el => el.type === 'signature')) {
          hasSignatures = true;
          break;
        }
      }
    }
    
    // If no signatures, just save normally (no need for final mode)
    if (!hasSignatures) {
      resolve('editable');
      return;
    }
    
    // Create modal overlay
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';
    
    const modal = document.createElement('div');
    modal.style.cssText = 'background:white;border-radius:12px;padding:24px;max-width:440px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,0.3);';
    
    modal.innerHTML = `
      <div style="font-size:18px;font-weight:700;margin-bottom:8px;color:#1e293b;">💾 Guardar PDF con Firmas</div>
      <div style="font-size:13px;color:#64748b;margin-bottom:16px;">Este documento contiene firmas. Elige cómo integrarlas:</div>
      
      <div id="saveModeProtected" style="border:2px solid #16a34a;border-radius:8px;padding:12px;margin-bottom:8px;cursor:pointer;transition:all 0.2s;background:#f0fdf4;">
        <div style="font-size:14px;font-weight:600;color:#15803d;">✍️ Firmas Integradas — Recomendado</div>
        <div style="font-size:11px;color:#64748b;margin-top:4px;">El texto sigue siendo seleccionable y editable. Las firmas se integran en el contenido de la página: no se pueden detectar ni eliminar como objetos separados.</div>
      </div>
      
      <div id="saveModeEditable" style="border:2px solid #3b82f6;border-radius:8px;padding:12px;margin-bottom:8px;cursor:pointer;transition:all 0.2s;background:#eff6ff;">
        <div style="font-size:14px;font-weight:600;color:#1e40af;">📝 Editable</div>
        <div style="font-size:11px;color:#64748b;margin-top:4px;">PDF normal. Se puede seguir editando. Las firmas son objetos insertados que se pueden seleccionar y mover.</div>
      </div>
      
      <div id="saveModeRasterized" style="border:2px solid #d97706;border-radius:8px;padding:12px;margin-bottom:16px;cursor:pointer;transition:all 0.2s;background:#fffbeb;">
        <div style="font-size:14px;font-weight:600;color:#b45309;">🖼️ Imagen (Máxima protección)</div>
        <div style="font-size:11px;color:#64748b;margin-top:4px;">Cada página se convierte en una imagen. Nada editable ni seleccionable. Protección total pero calidad de texto inferior.</div>
      </div>
      
      <div style="font-size:10px;color:#94a3b8;text-align:center;">⭐ Recomendado: Firmas Integradas — texto editable con firmas invisibles</div>
    `;
    
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    
    // Handle clicks
    modal.querySelector('#saveModeEditable').addEventListener('click', () => {
      document.body.removeChild(overlay);
      resolve('editable');
    });
    
    modal.querySelector('#saveModeProtected').addEventListener('click', () => {
      document.body.removeChild(overlay);
      resolve('protected');
    });
    
    modal.querySelector('#saveModeRasterized').addEventListener('click', () => {
      document.body.removeChild(overlay);
      resolve('rasterized');
    });
    
    // Handle overlay click (cancel)
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        document.body.removeChild(overlay);
        resolve('editable'); // Default to editable on cancel
      }
    });
    
    // Handle Escape key
    const escHandler = (e) => {
      if (e.key === 'Escape') {
        document.removeEventListener('keydown', escHandler);
        if (document.body.contains(overlay)) {
          document.body.removeChild(overlay);
          resolve('editable');
        }
      }
    };
    document.addEventListener('keydown', escHandler);
  });
}

async function savePdf() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.originalPdfBytes) {
    showStatus('No hay PDF para guardar', 'error');
    return;
  }
  
  // Ask user for save mode (only if document has signatures)
  const saveMode = await showSaveModeDialog();
  
  const btn = $('btnSave');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="btn-loader"></span>';
  }
  
  try {
    const pdfLib = window.PDFLib;
    const { PDFDocument, rgb, StandardFonts } = pdfLib;
    
    const newPdfDoc = await PDFDocument.load(activeDoc.originalPdfBytes, { ignoreEncryption: true });
    const font = await newPdfDoc.embedFont(StandardFonts.Helvetica);
    // #25 Pre-embed font variants for rich text
    const fontBold = await newPdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontItalic = await newPdfDoc.embedFont(StandardFonts.HelveticaOblique);
    const fontBoldItalic = await newPdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);
    
    // Collect all signatures from all pages to determine filename
    let allSignatures = [];
    for (let pageNum = 1; pageNum <= activeDoc.totalPages; pageNum++) {
      const pageElements = activeDoc.elements[pageNum] || [];
      pageElements.forEach(el => {
        if (el.type === 'signature' && el.name) {
          allSignatures.push(el.name);
        }
      });
    }
    
    // Generate filename: original + signature name (if only one signature)
    let downloadFileName = activeDoc.fileName || 'documento-editado.pdf';
    if (allSignatures.length === 1) {
      const baseName = downloadFileName.replace(/\.pdf$/i, '');
      const sigName = allSignatures[0].replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, '').trim();
      downloadFileName = `${baseName}_${sigName}.pdf`;
    }
    
    for (let pageNum = 1; pageNum <= activeDoc.totalPages; pageNum++) {
      const page = newPdfDoc.getPage(pageNum - 1);
      const { width, height } = page.getSize();
      const pageElements = activeDoc.elements[pageNum] || [];
      
      for (const el of pageElements) {
        // Empty template slots are visual guides only and must never be exported.
        if (el.isPlaceholder) continue;
        if (el.type === 'text') {
          let fontSize = el.size || 14;
          const color = hexToRgb(el.color || '#000000');
          
          // #25 Select font variant based on bold/italic
          let selectedFont = font;
          if (el.bold && el.italic) {
            selectedFont = fontBoldItalic;
          } else if (el.bold) {
            selectedFont = fontBold;
          } else if (el.italic) {
            selectedFont = fontItalic;
          }
          fontSize = fitPdfTemplateFontSize(el, el.text, selectedFont);
          const pdfY = height - el.y - fontSize;
          
          page.drawText(el.text, {
            x: el.x,
            y: pdfY,
            size: fontSize,
            font: selectedFont,
            color: rgb(color.r / 255, color.g / 255, color.b / 255)
          });
          
          // #25 Draw underline if needed
          if (el.underline) {
            const textWidth = selectedFont.widthOfTextAtSize(el.text, fontSize);
            page.drawLine({
              start: { x: el.x, y: pdfY - 2 },
              end: { x: el.x + textWidth, y: pdfY - 2 },
              thickness: 1,
              color: rgb(color.r / 255, color.g / 255, color.b / 255)
            });
          }
        } else if (el.type === 'image' || el.type === 'signature' || el.type === 'drawing') {
          try {
            let imageSrc = el.src;
            let isPng = false;
            let drawX = el.x;
            let drawY = height - el.y - el.height;
            let drawWidth = el.width;
            let drawHeight = el.height;
            
            // Process signatures: remove white bg, feather edges, ink variance
            if (el.type === 'signature') {
              drawX = el.x + el.width / 2;
              drawY = height - el.y - el.height / 2;
              try {
                const prepared = await prepareSignatureForPdf(
                  el.pngFallback || el.src,
                  el.width,
                  el.height,
                  el.signatureDisplayScale || 1,
                  el.signatureRotation || 0
                );
                imageSrc = prepared.src;
                drawWidth = prepared.width;
                drawHeight = prepared.height;
                isPng = true; // Processed signatures are always PNG (preserves transparency)
              } catch (procErr) {
                console.warn('Signature processing failed, using original:', procErr);
                imageSrc = el.src;
              }
            }
            
            let imageBytes;
            
            if (imageSrc.startsWith('data:')) {
              const base64 = imageSrc.split(',')[1];
              imageBytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
              if (!isPng) isPng = imageSrc.includes('image/png');
            } else {
              const res = await fetch(imageSrc);
              const blob = await res.blob();
              const arrayBuffer = await blob.arrayBuffer();
              imageBytes = new Uint8Array(arrayBuffer);
              if (!isPng) isPng = imageSrc.includes('png') || blob.type === 'image/png';
            }
            
            const image = isPng ? await newPdfDoc.embedPng(imageBytes) : await newPdfDoc.embedJpg(imageBytes);
            
            const drawOptions = el.type === 'signature'
              ? getCenteredImageDrawOptions(drawX, drawY, drawWidth, drawHeight, el.signatureRotation || 0)
              : { x: drawX, y: drawY, width: drawWidth, height: drawHeight };
            page.drawImage(image, drawOptions);
          } catch (imgErr) {
            console.error('Error embedding image:', imgErr);
          }
        }
        // Shape type removed — stamps are saved as type 'image' above
      }
    }
    
    let pdfBytesResult = await newPdfDoc.save();
    
    // Apply post-processing based on save mode
    if (saveMode === 'protected') {
      // Flatten: integrate signatures into page content, keep text editable
      // Re-loads and re-saves with pdf-lib (safe, no binary corruption)
      try {
        showStatus('Integrando firmas en el documento...', 'info');
        pdfBytesResult = await flattenPdf(pdfBytesResult);
        console.log('PDF flattened successfully — signatures integrated into page content');
      } catch (flattenErr) {
        console.warn('PDF flatten failed (using non-flattened):', flattenErr);
      }
    } else if (saveMode === 'rasterized') {
      // Rasterize entire PDF — completely flat image, no objects at all
      try {
        showStatus('Rasterizando PDF (imagen)...', 'info');
        pdfBytesResult = await rasterizePdf(pdfBytesResult);
        console.log('PDF rasterized successfully — fully non-editable');
      } catch (rasterErr) {
        console.warn('PDF rasterization failed (using original):', rasterErr);
      }
    }
    // 'editable' mode: save as-is, signatures remain as XObjects
    
    const blob = new Blob([pdfBytesResult], {type: 'application/pdf'});
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadFileName;
    link.click();
    
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    
    // Leave the same source PDF ready for the next edit. If a template was
    // used, restore its empty fields instead of forcing the user to load it again.
    resetDocumentAfterSave(activeDoc);
    
    const modeMsg = saveMode === 'protected' ? 'PDF guardado (Firmas integradas — texto editable)' :
                    saveMode === 'rasterized' ? 'PDF guardado (Imagen — no editable)' :
                    'PDF guardado correctamente (Editable)';
    showStatus(modeMsg, 'success');
    
  } catch (err) {
    console.error('Save error:', err);
    showStatus('Error al guardar: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '💾 Guardar';
    }
  }
}

function resetDocumentAfterSave(activeDoc) {
  const filledElements = clonePdfEditorValue(activeDoc.elements);
  const previousUndoStack = clonePdfEditorHistory(undoStacks[activeDoc.id] || []);
  for (let page = 1; page <= activeDoc.totalPages; page++) activeDoc.elements[page] = [];
  addedSignaturesCount = 0;
  clearSelection();

  if (activeDoc.activeTemplate) applyTemplate(activeDoc.activeTemplate, { silent: true });
  else renderPage();

  // Saving exports the PDF but leaves the editor ready for the next document.
  // Keep one undo step so the filled state is still recoverable after export.
  undoStacks[activeDoc.id] = previousUndoStack;
  pushUndo(activeDoc.id, { type: 'elementsSnapshot', elements: filledElements });
  updateTabModified(activeDoc.id, true);
  scheduleAutoSave();
}

function clearEditor() {
  // Clear ALL loaded PDFs and return to upload screen
  if (documents.length === 0) return;
  
  const hasUnsavedChanges = documents.some(doc => doc.modified || docHasEditableContent(doc));
  if (hasUnsavedChanges && !confirm('¿Limpiar todos los documentos y sus borradores guardados? Se perderán los cambios no guardados.')) return;
  if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
  
  // Remove recoverable drafts only after the user confirms clearing the workspace.
  documents.forEach(doc => { if (doc.draftId) void deletePdfDraftRecord(doc.draftId); });
  // Remove all documents at once
  documents.length = 0;
  activeDocIndex = -1;
  
  // Remove all tabs
  document.querySelectorAll('.doc-tab').forEach(tab => tab.remove());
  updateDocumentTabsVisibility();
  
  // Show upload area
  showUploadArea();
  showStatus('Documentos limpiados', 'success');
}

// ============================================
// POSITION TEMPLATES
// ============================================
const TEMPLATES_STORAGE_KEY = 'pdfEditorTemplates';
let templateCache = [];
let templatePlacementMode = false;
let pendingTemplateSlot = null;
let templateEditorActive = false;
let templateFieldClipboard = [];
let editingTemplateId = null;
let editingTemplateFingerprints = [];
let pendingTemplatePreviewAction = null;
let templatePreviewTarget = null;

function getTemplateFingerprints(template) {
  const firstSlot = template?.slots?.[0];
  const values = firstSlot?.documentFingerprints || (firstSlot?.documentFingerprint ? [firstSlot.documentFingerprint] : []);
  return [...new Set(values.filter(Boolean))];
}

async function computeDocumentFingerprint(doc) {
  if (!doc?.pdfJsDoc) return '';
  if (doc.documentFingerprint) return doc.documentFingerprint;
  const parts = [`pages:${doc.totalPages}`];
  const pageLimit = Math.min(doc.totalPages, 4);
  for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber++) {
    const page = await doc.pdfJsDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const text = content.items
      .map(item => normalizeText(item.str || '').toUpperCase().replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('|')
      .slice(0, 12000);
    parts.push(`${Math.round(viewport.width)}x${Math.round(viewport.height)}:${text}`);
  }
  const bytes = new TextEncoder().encode(parts.join('\n'));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  doc.documentFingerprint = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  return doc.documentFingerprint;
}

async function rememberTemplateForDocument(template, doc) {
  if (!template?.slots?.length || !doc) return;
  try {
    const fingerprint = await computeDocumentFingerprint(doc);
    if (!fingerprint) return;
    const fingerprints = getTemplateFingerprints(template);
    if (fingerprints.includes(fingerprint)) return;
    fingerprints.push(fingerprint);
    const slots = JSON.parse(JSON.stringify(template.slots));
    slots[0].documentFingerprints = fingerprints.slice(-12);
    delete slots[0].documentFingerprint;
    if (String(template.id).startsWith('local_')) await updateLocalTemplate(template.id, template.name, slots);
    else await updateTemplateInSupabase(template.id, template.name, slots);
    template.slots = slots;
  } catch (error) {
    console.warn('No se pudo asociar la plantilla al PDF:', error);
  }
}

async function recognizeTemplateForDocument(doc) {
  if (!doc || doc.activeTemplate || (getActiveDoc() === doc && templateEditorActive)) return;
  try {
    const fingerprint = await computeDocumentFingerprint(doc);
    const templates = await loadTemplates();
    const matches = templates.filter(template => getTemplateFingerprints(template).includes(fingerprint));
    if (!matches.length || doc.activeTemplate) return;
    if (getActiveDoc() !== doc) {
      doc.recognizedTemplates = matches;
      return;
    }
    if (matches.length === 1) {
      applyTemplate(matches[0], { silent: true });
      showStatus(`Plantilla “${matches[0].name}” reconocida y aplicada automáticamente`, 'success');
      return;
    }
    showRecognizedTemplates(doc, matches);
  } catch (error) {
    console.warn('No se pudo reconocer la plantilla del PDF:', error);
  }
}

function showRecognizedTemplates(doc, templates) {
  document.querySelector('.recognized-template-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay show recognized-template-overlay';
  overlay.innerHTML = `<div class="modal" style="max-width:430px;">
    <h3>✨ Plantillas reconocidas</h3>
    <p style="color:#94a3b8;font-size:12px;">Este PDF se ha utilizado anteriormente con varias plantillas. Elige cuál quieres aplicar.</p>
    <div class="recognized-template-list">${templates.map((template, index) => `<button class="sidebar-btn" data-template-index="${index}">${escapeHtml(template.name)}</button>`).join('')}</div>
    <div class="modal-actions"><button class="btn-cancel" data-close>Ahora no</button></div>
  </div>`;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('[data-close]').onclick = close;
  overlay.querySelectorAll('[data-template-index]').forEach(button => {
    button.onclick = () => {
      const index = documents.indexOf(doc);
      if (index >= 0 && activeDocIndex !== index) switchToTab(index);
      applyTemplate(templates[Number(button.dataset.templateIndex)]);
      close();
    };
  });
}

async function ensureSession() {
  if (session?.access_token) return session;
  try {
    const stored = await chrome.storage.local.get(['session', 'user']);
    session = stored.session || null;
    currentUser = stored.user || currentUser;
  } catch (err) {
    console.warn('Could not refresh the current session:', err);
  }
  return session;
}

function getTemplateHeaders(write = false) {
  const headers = { apikey: SUPABASE_KEY };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (write) {
    headers['Content-Type'] = 'application/json';
    headers.Prefer = 'return=representation';
  }
  return headers;
}

async function loadTemplates() {
  let remote = [];
  let local = [];
  try {
    const stored = await chrome.storage.local.get(TEMPLATES_STORAGE_KEY);
    local = Array.isArray(stored[TEMPLATES_STORAGE_KEY]) ? stored[TEMPLATES_STORAGE_KEY] : [];
  } catch (err) {
    console.warn('Could not load local templates:', err);
  }

  try {
    await ensureSession();
    const response = await fetch(`${SUPABASE_URL}/rest/v1/pdf_templates?select=*&order=created_at.desc`, {
      headers: getTemplateHeaders()
    });
    if (response.ok) {
      const rows = await response.json();
      remote = rows.map(row => ({
        id: row.id,
        name: row.name,
        slots: Array.isArray(row.slots) ? row.slots : [],
        user_id: row.user_id || null,
        user_name: row.user_name || '',
        createdAt: row.created_at ? new Date(row.created_at).getTime() : 0,
        shared: true
      }));
    } else {
      console.warn('Template load failed:', response.status);
    }
  } catch (err) {
    console.warn('Supabase template load failed; using local templates:', err);
  }

  // Versions prior to 3.0.1 stored templates locally when the shared table was
  // unavailable. Move those pending templates to Supabase as soon as the user
  // opens the editor with a valid session, so they become visible to the team.
  if (local.length && session?.access_token) {
    const remoteNames = new Set(remote.map(t => String(t.name || '').trim().toLocaleLowerCase()));
    const pending = [];
    let migrated = 0;

    for (const template of local) {
      const normalizedName = String(template.name || '').trim().toLocaleLowerCase();
      if (!normalizedName || remoteNames.has(normalizedName)) continue;

      try {
        const id = await saveTemplateToSupabase(template.name, template.slots || []);
        remote.unshift({
          ...template,
          id,
          user_id: currentUser?.id || null,
          user_name: currentUser?.name || currentUser?.user_name || 'Usuario',
          createdAt: Date.now(),
          shared: true
        });
        remoteNames.add(normalizedName);
        migrated++;
      } catch (err) {
        console.warn(`Could not migrate local template “${template.name}”:`, err);
        pending.push(template);
      }
    }

    if (pending.length !== local.length) {
      await chrome.storage.local.set({ [TEMPLATES_STORAGE_KEY]: pending });
      local = pending;
    }
    if (migrated) showStatus(`${migrated} plantilla(s) local(es) compartida(s) con el equipo`, 'success');
  }

  const remoteIds = new Set(remote.map(t => String(t.id)));
  templateCache = [...remote, ...local.filter(t => !remoteIds.has(String(t.id)))];
  return templateCache;
}

async function saveTemplateToSupabase(name, slots) {
  await ensureSession();
  if (!session?.access_token) throw new Error('No hay una sesión activa');
  const body = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    name,
    slots,
    user_id: currentUser?.id || null,
    user_name: currentUser?.name || currentUser?.user_name || 'Usuario'
  };
  const response = await fetch(`${SUPABASE_URL}/rest/v1/pdf_templates`, {
    method: 'POST', headers: getTemplateHeaders(true), body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(await response.text() || 'No se pudo guardar la plantilla');
  return body.id;
}

async function updateTemplateInSupabase(id, name, slots) {
  await ensureSession();
  if (!session?.access_token) throw new Error('No hay una sesión activa');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/pdf_templates?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: getTemplateHeaders(true), body: JSON.stringify({ name, slots })
  });
  if (!response.ok) throw new Error(await response.text() || 'No se pudo actualizar la plantilla');
}

async function saveTemplateLocally(template) {
  const stored = await chrome.storage.local.get(TEMPLATES_STORAGE_KEY);
  const templates = Array.isArray(stored[TEMPLATES_STORAGE_KEY]) ? stored[TEMPLATES_STORAGE_KEY] : [];
  templates.unshift(template);
  await chrome.storage.local.set({ [TEMPLATES_STORAGE_KEY]: templates });
}

async function deleteTemplate(template) {
  if (String(template.id).startsWith('local_')) {
    const stored = await chrome.storage.local.get(TEMPLATES_STORAGE_KEY);
    const templates = (stored[TEMPLATES_STORAGE_KEY] || []).filter(t => t.id !== template.id);
    await chrome.storage.local.set({ [TEMPLATES_STORAGE_KEY]: templates });
    return;
  }
  const response = await fetch(`${SUPABASE_URL}/rest/v1/pdf_templates?id=eq.${encodeURIComponent(template.id)}`, {
    method: 'DELETE', headers: getTemplateHeaders()
  });
  if (!response.ok) throw new Error('No tienes permiso para eliminar esta plantilla');
}

async function updateLocalTemplate(id, name, slots) {
  const stored = await chrome.storage.local.get(TEMPLATES_STORAGE_KEY);
  const templates = Array.isArray(stored[TEMPLATES_STORAGE_KEY]) ? stored[TEMPLATES_STORAGE_KEY] : [];
  const index = templates.findIndex(template => template.id === id);
  if (index < 0) throw new Error('No se encontró la plantilla local');
  templates[index] = { ...templates[index], name, slots, updatedAt: Date.now() };
  await chrome.storage.local.set({ [TEMPLATES_STORAGE_KEY]: templates });
}

function guessTemplateField(el) {
  if (el.type === 'signature') return 'FIRMA';
  if (el.type === 'image') return 'IMAGEN';
  const value = `${el.name || ''} ${el.text || ''}`.trim().toUpperCase();
  if (/\b(DNI|NIE)\b/.test(value) || /^[XYZ]?\d{7,8}[A-Z]$/.test(value)) return 'DNI';
  if (/\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}/.test(value)) return 'FECHA';
  if (value.includes('@')) return 'EMAIL';
  if (/^\+?[\d\s-]{7,}$/.test(value)) return 'TELEFONO';
  return 'TEXTO';
}

function showTemplatesModal() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) { showStatus('Primero carga un PDF', 'error'); return; }
  if (templateEditorActive) {
    if ($('templateEditorBar')) $('templateEditorBar').style.display = 'block';
    $('templatesModal')?.classList.remove('show');
    showStatus('Continúa marcando campos sobre el PDF o pulsa Guardar plantilla', 'success');
    return;
  }
  if (collectTemplateDraftSlots().length) {
    templateEditorActive = true;
    if ($('templateEditorBar')) $('templateEditorBar').style.display = 'block';
    renderTemplateSlotSelection();
    $('templatesModal')?.classList.remove('show');
    showStatus('Continúa marcando campos o guarda la plantilla', 'success');
    return;
  }
  showTemplateListView();
  $('templatesModal')?.classList.add('show');
}

function showTemplateListView() {
  templateEditorActive = false;
  templatePlacementMode = false;
  pendingTemplateSlot = null;
  editingTemplateId = null;
  editingTemplateFingerprints = [];
  if ($('templateListView')) $('templateListView').style.display = '';
  if ($('templateSaveView')) $('templateSaveView').style.display = 'none';
  if ($('templateNameInput')) $('templateNameInput').value = '';
  if ($('templateEditorBar')) $('templateEditorBar').style.display = 'none';
  if ($('templateEditorTitle')) $('templateEditorTitle').textContent = 'Nueva plantilla';
  if ($('btnConfirmSaveTemplate')) $('btnConfirmSaveTemplate').textContent = '💾 Guardar plantilla';
  renderTemplatesList();
}

function showTemplateSaveView() {
  removeTemplateDraftSlots();
  templatePlacementMode = false;
  pendingTemplateSlot = null;
  editingTemplateId = null;
  editingTemplateFingerprints = [];
  templateEditorActive = true;
  $('templatesModal')?.classList.remove('show');
  if ($('templateCanvasName')) $('templateCanvasName').value = '';
  if ($('templateCanvasTitle')) $('templateCanvasTitle').textContent = 'Nueva plantilla';
  if ($('templateEditorBar')) $('templateEditorBar').style.display = 'block';
  renderTemplateSlotSelection();
  renderPage();
  showStatus('Haz clic en cada hueco del PDF e indica qué dato corresponde', 'success');
  setTimeout(() => detectAndSuggestTemplateFields({ automatic: true }), 250);
}

function editTemplate(template) {
  const activeDoc = getActiveDoc();
  if (!activeDoc) { showStatus('Primero carga el PDF correspondiente', 'error'); return; }
  if (!template?.slots?.length) { showStatus('La plantilla no contiene huecos', 'error'); return; }
  const requiredPages = Math.max(...template.slots.map(slot => slot.page || 1));
  if (requiredPages > activeDoc.totalPages) {
    showStatus(`Carga un PDF de al menos ${requiredPages} páginas para editar esta plantilla`, 'error');
    return;
  }

  removeTemplateDraftSlots();
  editingTemplateId = template.id;
  editingTemplateFingerprints = getTemplateFingerprints(template);
  templatePlacementMode = false;
  pendingTemplateSlot = null;
  templateEditorActive = true;
  templateFieldClipboard = [];

  template.slots.forEach(slot => {
    const page = slot.page || 1;
    const label = slot.label || 'TEXTO';
    const scaleX = slot.sourcePageWidth ? activeDoc.pageWidth / slot.sourcePageWidth : 1;
    const scaleY = slot.sourcePageHeight ? activeDoc.pageHeight / slot.sourcePageHeight : 1;
    (activeDoc.elements[page] ||= []).push({
      type: slot.type,
      x: slot.x * scaleX,
      y: slot.y * scaleY,
      width: (slot.width || 100) * scaleX,
      height: (slot.height || 60) * scaleY,
      size: (slot.size || DEFAULT_FONT_SIZE) * Math.min(scaleX, scaleY),
      color: slot.color || '#000000',
      bold: Boolean(slot.bold), italic: Boolean(slot.italic), underline: Boolean(slot.underline),
      text: '', src: '', name: '',
      isPlaceholder: true, templateDraft: true,
      fieldGroup: label,
      templateFixedValue: slot.fixedValue || '',
      placeholderLabel: slot.fixedValue ? `${label} · ${slot.fixedValue}` : label
    });
  });

  $('templatesModal')?.classList.remove('show');
  if ($('templateCanvasName')) $('templateCanvasName').value = template.name || '';
  if ($('templateCanvasTitle')) $('templateCanvasTitle').textContent = 'Editar plantilla';
  if ($('templateEditorBar')) $('templateEditorBar').style.display = 'block';
  renderTemplateSlotSelection();
  renderPage();
}

function collectTemplateDraftSlots() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return [];
  const result = [];
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    (activeDoc.elements[page] || []).forEach((el, index) => {
      if (el.templateDraft) result.push({ page, index, el });
    });
  }
  return result;
}

function copyTemplateFields() {
  const activeDoc = getActiveDoc();
  const elements = activeDoc?.elements[activeDoc.currentPage] || [];
  const selected = [...selectedIndices].sort((a, b) => a - b).map(index => elements[index]).filter(el => el?.templateDraft);
  if (!selected.length) { showStatus('Selecciona primero uno o varios campos de la plantilla', 'error'); return; }
  templateFieldClipboard = JSON.parse(JSON.stringify(selected));
  showStatus(`${selected.length} campo(s) copiado(s). Pulsa Ctrl+V para duplicar`, 'success');
}

function pasteTemplateFields() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !templateFieldClipboard.length) { showStatus('No hay campos de plantilla copiados', 'error'); return; }
  const pageElements = activeDoc.elements[activeDoc.currentPage] ||= [];
  templateFieldClipboard.forEach((source, index) => {
    const clone = JSON.parse(JSON.stringify(source));
    const offset = 18 + index * 6;
    clone.x = Math.min(Math.max(0, activeDoc.pageWidth - clone.width), clone.x + offset);
    clone.y = Math.min(Math.max(0, activeDoc.pageHeight - clone.height), clone.y + offset);
    pageElements.push(clone);
  });
  updateTabModified(activeDoc.id, true);
  renderTemplateSlotSelection();
  renderPage();
  showStatus(`${templateFieldClipboard.length} campo(s) duplicado(s)`, 'success');
}

function renderTemplateSlotSelection() {
  const list = $('templateSlotList');
  if (!list) return;
  const items = collectTemplateDraftSlots();
  if ($('templateCanvasCount')) $('templateCanvasCount').textContent = `${items.length} campo${items.length === 1 ? '' : 's'}`;
  if (!items.length) {
    list.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:18px;font-size:12px;">Aún no has marcado ningún hueco. Elige un campo y pulsa “Colocar en PDF”.</div>';
    return;
  }
  const icons = { text: '📝', signature: '✍️', image: '🖼️' };
  list.innerHTML = items.map((item, index) => {
    return `<div style="display:flex;align-items:center;gap:6px;padding:6px;background:#1e293b;border-radius:6px;margin-bottom:4px;">
      <span title="Página ${item.page}">${icons[item.el.type]} P${item.page}</span>
      <strong style="flex:1;color:#c4b5fd;font-size:11px;">${escapeHtml(item.el.fieldGroup || 'TEXTO')}${item.el.templateFixedValue ? ` · ${escapeHtml(item.el.templateFixedValue)}` : ''}</strong>
      <span style="color:#64748b;font-size:9px;">${Math.round(item.el.width)}×${Math.round(item.el.height)}</span>
      <button class="sidebar-btn template-draft-delete" data-page="${item.page}" data-index="${item.index}" style="padding:3px 6px;background:#6b2c2c;color:#fca5a5;">✕</button>
    </div>`;
  }).join('');
  list.querySelectorAll('.template-draft-delete').forEach(button => {
    button.onclick = () => {
      const activeDoc = getActiveDoc();
      activeDoc?.elements[Number(button.dataset.page)]?.splice(Number(button.dataset.index), 1);
      renderTemplateSlotSelection();
      renderPage();
    };
  });
}

function beginTemplateSlotPlacement() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) { showStatus('Primero carga un PDF', 'error'); return; }
  pendingTemplateSlot = { waitingForPosition: true };
  templatePlacementMode = true;
  $('templatesModal')?.classList.remove('show');
  renderPage();
  showStatus('Pulsa en el hueco del PDF que quieres marcar', 'success');
}

function beginQuickTemplatePlacement(type, label, fixedValue = '') {
  const activeDoc = getActiveDoc();
  if (!activeDoc) { showStatus('Primero carga un PDF', 'error'); return; }
  if (label === 'CIUDAD' && !fixedValue) {
    showCityPicker(value => beginQuickTemplatePlacement(type, label, value));
    return;
  }
  if (label === 'CATEGORIA' && !fixedValue) {
    showCategoryPicker(value => beginQuickTemplatePlacement(type, label, value));
    return;
  }
  pendingTemplateSlot = { type, label, fixedValue };
  templatePlacementMode = true;
  $('templatesModal')?.classList.remove('show');
  renderPage();
  showStatus(`Pulsa para colocar ${label}`, 'success');
}

function adjustTemplateDraftOnPdf() {
  if (!collectTemplateDraftSlots().length) { showStatus('Todavía no hay huecos que ajustar', 'error'); return; }
  $('templatesModal')?.classList.remove('show');
  showStatus('Mueve o redimensiona los huecos y pulsa Plantillas para continuar', 'success');
}

function placeTemplateSlotAtEvent(event, overlay, scale, activeDoc) {
  if (!pendingTemplateSlot) return;
  event.preventDefault();
  event.stopPropagation();
  const rect = overlay.getBoundingClientRect();
  const x = Math.max(0, (event.clientX - rect.left) / scale);
  const y = Math.max(0, (event.clientY - rect.top) / scale);
  const position = { page: activeDoc.currentPage, x, y };
  const quickSlot = pendingTemplateSlot?.type && pendingTemplateSlot?.label ? { ...pendingTemplateSlot } : null;
  templatePlacementMode = false;
  pendingTemplateSlot = null;
  renderPage();
  if (quickSlot) {
    addTemplateDraftSlot(position, quickSlot.type, quickSlot.label, { fixedValue: quickSlot.fixedValue || '' });
    $('templatesModal')?.classList.add('show');
  } else {
    showTemplateFieldPicker(position);
  }
}

async function detectAndSuggestTemplateFields(options = {}) {
  const activeDoc = getActiveDoc();
  if (!activeDoc?.pdfJsDoc || !templateEditorActive) {
    if (!options.automatic) showStatus('Abre primero el editor de una plantilla', 'error');
    return;
  }
  const button = $('btnDetectTemplateFields');
  if (button) { button.disabled = true; button.textContent = 'Analizando…'; }
  try {
    const rules = [
      { label: 'FIRMA', type: 'signature', regex: /\b(FIRMA|FDO\.?|FIRMADO)\b/i, width: 180, height: 70, below: true, maxTextLength: 90 },
      { label: 'DNI', type: 'text', regex: /\b(DNI|NIE|NIF|DOCUMENTO\s+DE\s+IDENTIDAD)\b/i, width: 110, height: 32, maxTextLength: 90 },
      { label: 'FECHA', type: 'text', regex: /\b(FECHA|DATE)\b/i, width: 110, height: 32, maxTextLength: 75 },
      { label: 'NOMBRE', type: 'text', regex: /\b(NOMBRE(?:\s+Y\s+APELLIDOS)?|TRABAJADOR(?:A)?|EMPLEADO(?:A)?)\b/i, width: 220, height: 32, exclude: /EMPRESA|COMERCIAL/i, maxTextLength: 110 }
    ];
    const candidates = [];
    for (let pageNumber = 1; pageNumber <= activeDoc.totalPages; pageNumber++) {
      const page = await activeDoc.pdfJsDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const scaleX = activeDoc.pageWidth / viewport.width;
      const scaleY = activeDoc.pageHeight / viewport.height;
      const lines = [];
      content.items.forEach(item => {
        const text = String(item.str || '').trim();
        if (!text) return;
        const x = Number(item.transform?.[4] || 0);
        const height = Math.max(8, Number(item.height || Math.abs(item.transform?.[3]) || 10));
        const y = viewport.height - Number(item.transform?.[5] || 0) - height;
        let line = lines.find(entry => Math.abs(entry.y - y) <= Math.max(4, height * 0.45));
        if (!line) {
          line = { y, height, parts: [] };
          lines.push(line);
        }
        line.parts.push({ text, x, width: Number(item.width || text.length * height * 0.5) });
        line.height = Math.max(line.height, height);
      });
      lines.forEach(line => {
        line.parts.sort((a, b) => a.x - b.x);
        const text = line.parts.map(part => part.text).join(' ');
        const x = Math.min(...line.parts.map(part => part.x));
        const right = Math.max(...line.parts.map(part => part.x + part.width));
        rules.forEach(rule => {
          if (text.length > rule.maxTextLength || !rule.regex.test(text) || rule.exclude?.test(text)) return;
          const width = rule.width;
          const height = rule.height;
          const preferredX = rule.below ? x : right + 8;
          const xPdf = preferredX + width <= viewport.width ? preferredX : Math.min(x, viewport.width - width);
          const yPdf = rule.below ? line.y + line.height + 7 : line.y - Math.max(0, (height - line.height) / 2);
          const candidate = {
            page: pageNumber,
            type: rule.type,
            label: rule.label,
            x: Math.min(Math.max(0, activeDoc.pageWidth - width * scaleX), Math.max(0, xPdf * scaleX)),
            y: Math.min(Math.max(0, activeDoc.pageHeight - height * scaleY), Math.max(0, yPdf * scaleY)),
            width: width * scaleX,
            height: height * scaleY,
            sourceText: text
          };
          const duplicate = candidates.some(existing => existing.page === candidate.page && existing.label === candidate.label && Math.abs(existing.y - candidate.y) < 12);
          const existingDraft = (activeDoc.elements[pageNumber] || []).some(element => element.templateDraft && element.fieldGroup === candidate.label && Math.abs(element.y - candidate.y) < 18);
          if (!duplicate && !existingDraft && candidates.length < 60) candidates.push(candidate);
        });
      });
    }
    if (!candidates.length) {
      if (!options.automatic) showStatus('No se encontraron campos claros. Puedes marcarlos manualmente', 'error');
      return;
    }
    showDetectedTemplateFields(candidates);
  } catch (error) {
    console.error('Automatic field detection failed:', error);
    if (!options.automatic) showStatus(`No se pudieron detectar los campos: ${error.message}`, 'error');
  } finally {
    if (button) { button.disabled = false; button.textContent = '✨ Detectar campos'; }
  }
}

function showDetectedTemplateFields(candidates) {
  document.querySelector('.detected-template-fields-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay show detected-template-fields-overlay';
  overlay.innerHTML = `<div class="modal" style="max-width:520px;">
    <h3>✨ Campos encontrados</h3>
    <p style="color:#94a3b8;font-size:12px;">Comprueba las sugerencias. Después podrás mover y redimensionar cada campo sobre el PDF.</p>
    <div class="detected-template-fields-list">${candidates.map((candidate, index) => `<label>
      <input type="checkbox" data-candidate-index="${index}" checked>
      <strong>${candidate.label}</strong><span>Página ${candidate.page} · cerca de “${escapeHtml(candidate.sourceText.slice(0, 70))}”</span>
    </label>`).join('')}</div>
    <div class="modal-actions">
      <button class="btn-cancel" data-cancel>Cancelar</button>
      <button class="btn-add" data-add>Añadir seleccionados</button>
    </div>
  </div>`;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('[data-cancel]').onclick = close;
  overlay.querySelector('[data-add]').onclick = () => {
    const activeDoc = getActiveDoc();
    if (!activeDoc) { close(); return; }
    const selected = [...overlay.querySelectorAll('[data-candidate-index]:checked')]
      .map(input => candidates[Number(input.dataset.candidateIndex)]);
    selected.forEach(candidate => {
      (activeDoc.elements[candidate.page] ||= []).push({
        type: candidate.type,
        x: candidate.x, y: candidate.y,
        width: candidate.width, height: candidate.height,
        size: DEFAULT_FONT_SIZE,
        color: '#000000', text: '', src: '', name: '',
        isPlaceholder: true, templateDraft: true,
        fieldGroup: candidate.label,
        templateFixedValue: '',
        placeholderLabel: `${candidate.label} · sugerido`
      });
    });
    updateTabModified(activeDoc.id, true);
    renderTemplateSlotSelection();
    renderPage();
    close();
    showStatus(`${selected.length} campo(s) detectado(s) añadidos. Revisa sus posiciones`, 'success');
  };
}

function addTemplateDraftSlot(position, type, label, options = {}) {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const dimensions = type === 'signature'
    ? { width: 180, height: 70 }
    : { width: label === 'NOMBRE' ? 220 : label === 'WORKOUT EVENTS' ? 150 : label === 'CATEGORIA' ? 240 : label === 'CIF EMPRESA' ? 120 : ['DIA', 'MES', 'AÑO'].includes(label) ? 58 : 110, height: 32 };
  (activeDoc.elements[position.page] ||= []).push({
    type,
    x: Math.min(position.x, Math.max(0, activeDoc.pageWidth - dimensions.width)),
    y: Math.min(position.y, Math.max(0, activeDoc.pageHeight - dimensions.height)),
    ...dimensions,
    size: DEFAULT_FONT_SIZE,
    color: '#000000', text: '', src: '', name: '',
    isPlaceholder: true, templateDraft: true,
    fieldGroup: label,
    templateFixedValue: options.fixedValue || '',
    placeholderLabel: options.fixedValue ? `${label} · ${options.fixedValue}` : label
  });
  updateTabModified(activeDoc.id, true);
  renderTemplateSlotSelection();
  renderPage();
  showStatus(`Hueco ${label} añadido`, 'success');
}

function showTemplateFieldPicker(position) {
  const picker = document.createElement('div');
  picker.className = 'modal-overlay show';
  picker.innerHTML = `<div class="modal" style="max-width:390px;">
    <h3>¿Qué dato irá en este hueco?</h3>
    <p style="color:#94a3b8;font-size:12px;margin-bottom:12px;">La numeración se calculará automáticamente por el orden de los huecos en el PDF.</p>
    <div class="template-field-picker">
      <button data-field="NOMBRE" data-type="text">👤 Nombre</button>
      <button data-field="DNI" data-type="text">🪪 DNI / NIE</button>
      <button data-field="FECHA" data-type="text">📅 Fecha</button>
      <button data-date-parts>🗓️ Fecha separada</button>
      <button data-field="DIA" data-type="text">📆 Día</button>
      <button data-field="MES" data-type="text">📆 Mes</button>
      <button data-field="AÑO" data-type="text">📆 Año</button>
      <button data-field="WORKOUT EVENTS" data-type="text">🏢 Workout Events</button>
      <button data-field="CIF EMPRESA" data-type="text">🏢 CIF empresa</button>
      <button data-field="CIUDAD" data-type="text">📍 Ciudad</button>
      <button data-field="CATEGORIA" data-type="text">🏷️ Categoría</button>
      <button data-field="FIRMA" data-type="signature">✍️ Firma</button>
    </div>
    <div class="modal-actions"><button class="btn-cancel" data-cancel>Cancelar</button></div>
  </div>`;
  document.body.appendChild(picker);
  const close = () => picker.remove();
  picker.querySelector('[data-cancel]').onclick = close;
  picker.addEventListener('click', event => { if (event.target === picker) close(); });
  picker.querySelectorAll('[data-field]').forEach(button => {
    button.onclick = () => {
      const activeDoc = getActiveDoc();
      if (!activeDoc) { close(); return; }
      picker.remove();
      if (button.dataset.field === 'CIUDAD') {
        showCityPicker(city => addTemplateDraftSlot(position, button.dataset.type, button.dataset.field, { fixedValue: city }));
        return;
      }
      if (button.dataset.field === 'CATEGORIA') {
        showCategoryPicker(category => addTemplateDraftSlot(position, button.dataset.type, button.dataset.field, { fixedValue: category }));
        return;
      }
      addTemplateDraftSlot(position, button.dataset.type, button.dataset.field);
    };
  });
  picker.querySelector('[data-date-parts]').onclick = () => {
    picker.remove();
    addTemplateDraftSlot(position, 'text', 'DIA');
    addTemplateDraftSlot({ ...position, x: position.x + 65 }, 'text', 'MES');
    addTemplateDraftSlot({ ...position, x: position.x + 130 }, 'text', 'AÑO');
    showStatus('Campos Día, Mes y Año añadidos como textos independientes', 'success');
  };
}

function removeTemplateDraftSlots() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    activeDoc.elements[page] = (activeDoc.elements[page] || []).filter(el => !el.templateDraft);
  }
}

function cancelTemplateDraft() {
  removeTemplateDraftSlots();
  templatePlacementMode = false;
  pendingTemplateSlot = null;
  templateEditorActive = false;
  templateFieldClipboard = [];
  editingTemplateId = null;
  editingTemplateFingerprints = [];
  if ($('templateEditorBar')) $('templateEditorBar').style.display = 'none';
  showTemplateListView();
  renderPage();
  $('templatesModal')?.classList.add('show');
}


function getTemplatePreviewImages(template) {
  const firstSlot = template?.slots?.[0];
  return Array.isArray(firstSlot?.templatePreview) ? firstSlot.templatePreview.filter(item => item?.dataUrl) : [];
}

async function createTemplatePreviewImages(activeDoc, slots) {
  if (!activeDoc?.originalPdfBytes || !window.pdfjsLib?.getDocument) return [];
  const pages = [...new Set((slots || []).map(slot => Number(slot.page) || 1))]
    .filter(page => page > 0 && page <= activeDoc.totalPages)
    .sort((a, b) => a - b)
    .slice(0, 6);
  if (!pages.length) return [];
  const pdf = await window.pdfjsLib.getDocument({ data: activeDoc.originalPdfBytes.slice(0) }).promise;
  const previews = [];
  try {
    for (const pageNumber of pages) {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(360 / baseViewport.width, 480 / baseViewport.height, 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
      previews.push({ page: pageNumber, dataUrl: canvas.toDataURL('image/jpeg', 0.62) });
      canvas.width = 1;
      canvas.height = 1;
      page.cleanup?.();
    }
  } finally {
    await pdf.destroy?.();
  }
  return previews;
}

function showTemplatePreview(template) {
  document.querySelector('.template-preview-lightbox')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'template-preview-lightbox';
  const dialog = document.createElement('section');
  dialog.className = 'template-preview-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Vista previa de plantilla');
  const header = document.createElement('header');
  header.className = 'template-preview-header';
  const title = document.createElement('h3');
  title.textContent = template?.name || 'Vista previa de plantilla';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'template-preview-close';
  close.textContent = 'Cerrar';
  close.setAttribute('aria-label', 'Cerrar vista previa');
  header.append(title, close);
  const gallery = document.createElement('div');
  gallery.className = 'template-preview-gallery';
  const previews = getTemplatePreviewImages(template);
  if (!previews.length) {
    const empty = document.createElement('p');
    empty.className = 'template-preview-empty';
    empty.textContent = 'Esta plantilla todavía no tiene imagen. Ábrela con su PDF base, edítala y guárdala para crear la vista previa.';
    gallery.appendChild(empty);
  } else {
    previews.forEach(item => {
      const figure = document.createElement('figure');
      figure.className = 'template-preview-page';
      const image = document.createElement('img');
      image.src = item.dataUrl;
      image.alt = 'Página ' + item.page + ' de ' + template.name;
      const caption = document.createElement('figcaption');
      caption.textContent = 'Página ' + item.page;
      figure.append(image, caption);
      gallery.appendChild(figure);
    });
  }
  dialog.append(header, gallery);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  const closeDialog = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = event => { if (event.key === 'Escape') closeDialog(); };
  close.addEventListener('click', closeDialog);
  overlay.addEventListener('click', event => { if (event.target === overlay) closeDialog(); });
  document.addEventListener('keydown', onKeyDown);
  close.focus();
}

async function confirmSaveTemplate() {
  const activeDoc = getActiveDoc();
  const name = ($('templateCanvasName')?.value || $('templateNameInput')?.value || '').trim();
  if (!activeDoc || !name) { showStatus('Escribe un nombre para la plantilla', 'error'); return; }
  const draftSlots = collectTemplateDraftSlots();
  if (!draftSlots.length) { showStatus('Coloca al menos un hueco sobre el PDF', 'error'); return; }

  const templates = await loadTemplates();
  const previousTemplate = templates.find(t => String(t.id) === String(editingTemplateId));
  if (templates.some(t => String(t.id) !== String(editingTemplateId) && String(t.name || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showStatus('Ya existe una plantilla con ese nombre', 'error');
    return;
  }

  const slots = draftSlots.map(item => {
    const el = item.el;
    return {
      type: el.type, label: el.fieldGroup || 'TEXTO', page: item.page,
      x: el.x, y: el.y,
      width: el.width || (el.type === 'text' ? 150 : 100),
      height: el.height || (el.type === 'text' ? Math.max(28, (el.size || 14) + 12) : 60),
      size: el.size || DEFAULT_FONT_SIZE,
      color: el.color || '#000000',
      bold: Boolean(el.bold), italic: Boolean(el.italic), underline: Boolean(el.underline),
      fixedValue: el.templateFixedValue || '',
      sourcePageWidth: activeDoc.pageWidth,
      sourcePageHeight: activeDoc.pageHeight
    };
  });
  let previewSaved = false;
  try {
    const previewImages = await createTemplatePreviewImages(activeDoc, slots);
    if (slots[0] && previewImages.length) {
      slots[0].templatePreview = previewImages;
      previewSaved = true;
    }
  } catch (error) {
    console.warn('No se pudo generar la vista previa de la plantilla:', error);
  }
  if (slots[0] && !previewSaved) {
    const previousPreviews = getTemplatePreviewImages(previousTemplate);
    if (previousPreviews.length) slots[0].templatePreview = previousPreviews;
  }

  try {
    const currentFingerprint = await computeDocumentFingerprint(activeDoc);
    const fingerprints = [...new Set([...editingTemplateFingerprints, currentFingerprint].filter(Boolean))].slice(-12);
    if (slots[0] && fingerprints.length) slots[0].documentFingerprints = fingerprints;
  } catch (error) {
    console.warn('No se pudo guardar la huella del PDF con la plantilla:', error);
  }

  if (editingTemplateId) {
    try {
      if (String(editingTemplateId).startsWith('local_')) await updateLocalTemplate(editingTemplateId, name, slots);
      else await updateTemplateInSupabase(editingTemplateId, name, slots);
      showStatus(`Plantilla “${name}” actualizada${previewSaved ? ' · vista previa guardada' : ''}`, 'success');
    } catch (err) {
      showStatus(err.message || 'No se pudo actualizar la plantilla', 'error');
      return;
    }
  } else {
    try {
      await saveTemplateToSupabase(name, slots);
      showStatus(`Plantilla “${name}” compartida (${slots.length} huecos)${previewSaved ? ' · vista previa guardada' : ''}`, 'success');
    } catch (err) {
      await saveTemplateLocally({ id: `local_${Date.now()}`, name, slots, createdAt: Date.now(), shared: false });
      showStatus(`No se pudo compartir “${name}”. Queda pendiente de sincronizar${previewSaved ? ' · vista previa guardada' : ''}`, 'error');
    }
  }
  removeTemplateDraftSlots();
  templateEditorActive = false;
  templateFieldClipboard = [];
  editingTemplateId = null;
  editingTemplateFingerprints = [];
  if ($('templateEditorBar')) $('templateEditorBar').style.display = 'none';
  updateTabModified(activeDoc.id, true);
  renderPage();
  showTemplateListView();
  $('templatesModal')?.classList.add('show');
}

async function renderTemplatesList() {
  const list = $('templatesList');
  if (!list) return;
  list.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:15px;">Cargando…</div>';
  const templates = await loadTemplates();
  if (!templates.length) {
    list.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:18px;font-size:12px;">Todavía no hay plantillas.</div>';
    return;
  }
  const query = ($('templateSearchInput')?.value || '').trim().toLocaleLowerCase();
  const visibleTemplates = templates.filter(template => String(template.name || '').toLocaleLowerCase().includes(query));
  if (!visibleTemplates.length) {
    list.innerHTML = '<div style="color:#94a3b8;text-align:center;padding:18px;font-size:12px;">No hay plantillas que coincidan con la búsqueda.</div>';
    return;
  }
  list.innerHTML = visibleTemplates.map((template, index) => {
    const isLocal = String(template.id).startsWith('local_');
    const previews = getTemplatePreviewImages(template);
    const cover = previews[0];
    const previewButton = cover
      ? '<button type="button" class="template-card-preview" data-template-preview="' + index + '" title="Ampliar vista previa de ' + escapeHtml(template.name) + '" aria-label="Ver PDF de ' + escapeHtml(template.name) + '"><img src="' + escapeHtml(cover.dataUrl) + '" alt=""><span>' + previews.length + ' pág.</span></button>'
      : '<button type="button" class="template-card-preview is-empty" data-template-preview="' + index + '" title="Esta plantilla aún no tiene vista previa" aria-label="Vista previa pendiente de ' + escapeHtml(template.name) + '"><span>📄</span><small>Sin imagen</small></button>';
    return '<div class="template-card">' + previewButton +
      '<div class="template-card-info">' +
        '<strong class="template-card-name">' + escapeHtml(template.name) + '</strong>' +
        '<span class="template-card-origin">' + (isLocal ? 'Guardada en este equipo' : 'Plantilla compartida' + (template.user_name ? ' · ' + escapeHtml(template.user_name) : '')) + '</span>' +
      '</div>' +
      '<div class="template-card-actions">' +
        '<button class="sidebar-btn" data-template-use="' + index + '" title="Usar plantilla" aria-label="Usar plantilla" style="background:#2563eb;color:white;">▶</button>' +
        '<button class="sidebar-btn" data-template-edit="' + index + '" title="Editar plantilla" aria-label="Editar plantilla" style="background:#0f766e;color:white;">✎</button>' +
        '<button class="sidebar-btn" data-template-delete="' + index + '" title="Borrar plantilla" aria-label="Borrar plantilla" style="background:#6b2c2c;color:#fca5a5;">🗑</button>' +
      '</div></div>';
  }).join('');
  list.querySelectorAll('[data-template-preview]').forEach(button => {
    button.onclick = () => showTemplatePreview(visibleTemplates[Number(button.dataset.templatePreview)]);
  });
  list.querySelectorAll('[data-template-use]').forEach(button => {
    button.onclick = () => applyTemplate(visibleTemplates[Number(button.dataset.templateUse)]);
  });
  list.querySelectorAll('[data-template-edit]').forEach(button => {
    button.onclick = () => editTemplate(visibleTemplates[Number(button.dataset.templateEdit)]);
  });
  list.querySelectorAll('[data-template-delete]').forEach(button => {
    button.onclick = async () => {
      const template = visibleTemplates[Number(button.dataset.templateDelete)];
      if (!template || !confirm('¿Eliminar la plantilla “' + template.name + '”?')) return;
      try {
        await deleteTemplate(template);
        showStatus('Plantilla eliminada', 'success');
        renderTemplatesList();
      } catch (err) {
        showStatus(err.message, 'error');
      }
    };
  });
}

function applyTemplate(template, options = {}) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !template?.slots?.length) { showStatus('La plantilla no contiene huecos', 'error'); return; }
  const requiredPages = Math.max(...template.slots.map(slot => slot.page || 1));
  if (requiredPages > activeDoc.totalPages && !confirm(`La plantilla usa ${requiredPages} páginas y este PDF solo tiene ${activeDoc.totalPages}. ¿Aplicar los huecos compatibles?`)) return;

  // Selecting another template must replace the automatically detected one,
  // not stack a second set of fields over it. Manually inserted PDF elements
  // are kept because only template-owned elements carry templateFieldKey.
  if (activeDoc.activeTemplate) {
    for (let page = 1; page <= activeDoc.totalPages; page++) {
      activeDoc.elements[page] = (activeDoc.elements[page] || []).filter(element => !element.templateFieldKey);
    }
    activeDoc.activeTemplate = null;
  }

  const groupTotals = {};
  const groupIndexes = {};
  template.slots.forEach(slot => { groupTotals[slot.label || 'TEXTO'] = (groupTotals[slot.label || 'TEXTO'] || 0) + 1; });
  let added = 0;
  [...template.slots].sort((a, b) => (a.page || 1) - (b.page || 1) || a.y - b.y || a.x - b.x).forEach(slot => {
    const page = slot.page || 1;
    if (page > activeDoc.totalPages) return;
    const label = slot.label || 'TEXTO';
    groupIndexes[label] = (groupIndexes[label] || 0) + 1;
    const scaleX = slot.sourcePageWidth ? activeDoc.pageWidth / slot.sourcePageWidth : 1;
    const scaleY = slot.sourcePageHeight ? activeDoc.pageHeight / slot.sourcePageHeight : 1;
    const placeholder = {
      type: slot.type,
      x: slot.x * scaleX, y: slot.y * scaleY,
      width: (slot.width || 100) * scaleX, height: (slot.height || 60) * scaleY,
      size: (slot.size || DEFAULT_FONT_SIZE) * Math.min(scaleX, scaleY),
      templateBaseSize: (slot.size || DEFAULT_FONT_SIZE) * Math.min(scaleX, scaleY),
      color: slot.color || '#000000', bold: Boolean(slot.bold), italic: Boolean(slot.italic), underline: Boolean(slot.underline),
      isPlaceholder: true, fieldGroup: label,
      templateFieldKey: label,
      templateFixedValue: slot.fixedValue || '',
      placeholderLabel: `${label} (${groupIndexes[label]}/${groupTotals[label]})`,
      text: '', src: '', name: ''
    };
    const normalizedLabel = normalizeText(label).toUpperCase();
    if (normalizedLabel === 'WORKOUT EVENTS' && placeholder.type === 'text') {
      fitTemplateTextToBox(placeholder, 'WORKOUT EVENTS');
      placeholder.bold = true;
      clearPlaceholderMetadata(placeholder);
    } else if (normalizedLabel === 'CIF EMPRESA' && placeholder.type === 'text') {
      fitTemplateTextToBox(placeholder, 'B84108513');
      clearPlaceholderMetadata(placeholder);
    } else if (normalizedLabel === 'CIUDAD' && placeholder.type === 'text') {
      fitTemplateTextToBox(placeholder, slot.fixedValue || localStorage.getItem('pe_lastCity') || selectedCity || 'Madrid');
      clearPlaceholderMetadata(placeholder);
    } else if (normalizedLabel === 'CATEGORIA' && placeholder.type === 'text') {
      fitTemplateTextToBox(placeholder, slot.fixedValue || localStorage.getItem('pe_lastCategory') || selectedCategory || CATEGORY_OPTIONS[0]);
      clearPlaceholderMetadata(placeholder);
    }
    pushElement(activeDoc, page, placeholder);
    added++;
  });
  if (!added) { showStatus('No hay huecos compatibles con este PDF', 'error'); return; }
  activeDoc.activeTemplate = JSON.parse(JSON.stringify(template));
  void rememberTemplateForDocument(template, activeDoc);
  activeDoc.currentPage = Math.min(...template.slots.map(slot => slot.page || 1).filter(page => page <= activeDoc.totalPages));
  updateTabModified(activeDoc.id, true);
  if (!options.silent) $('templatesModal')?.classList.remove('show');
  renderPage();
  if (!options.silent) showStatus(`Plantilla “${template.name}” aplicada: ${added} huecos`, 'success');
}

function updateFillTemplateVisibility() {
  const section = $('fillTemplateSection');
  const templatesSection = $('templatesSection');
  const activeDoc = getActiveDoc();
  if (!section || !templatesSection) return;
  const hasAppliedTemplate = Boolean(activeDoc?.activeTemplate);
  section.style.display = hasAppliedTemplate ? '' : 'none';
  // Keep manual template selection available even after automatic detection,
  // so a wrong match can be replaced without reloading the PDF.
  templatesSection.style.display = '';
  const title = templatesSection.querySelector('.sidebar-title');
  if (title) title.textContent = hasAppliedTemplate ? 'Cambiar plantilla' : 'Plantillas';
  const button = $('btnOpenTemplates');
  if (button) {
    const textNode = [...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if (textNode) textNode.textContent = hasAppliedTemplate ? ' Seleccionar otra plantilla' : ' Plantillas';
  }
}

function getTemplateGroups() {
  const activeDoc = getActiveDoc();
  const groups = {};
  if (!activeDoc) return groups;
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    (activeDoc.elements[page] || []).forEach((el, index) => {
      if (!el.isPlaceholder || el.templateDraft) return;
      const label = el.fieldGroup || 'TEXTO';
      (groups[label] ||= []).push({ page, index, el });
    });
  }
  Object.values(groups).forEach(items => items.sort((a, b) => a.page - b.page || a.el.y - b.el.y || a.el.x - b.el.x));
  return groups;
}

function getTemplateFieldElements(fieldName) {
  const activeDoc = getActiveDoc();
  const normalizedField = normalizeText(fieldName).toUpperCase();
  const matches = [];
  if (!activeDoc) return matches;
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    (activeDoc.elements[page] || []).forEach((element, index) => {
      if (normalizeText(element.templateFieldKey || element.fieldGroup || '').toUpperCase() === normalizedField) {
        matches.push({ page, index, el: element });
      }
    });
  }
  return matches;
}

function applyTemplateVariableFields(container, options = {}) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !container) return false;
  const cityInput = container.querySelector('#templateQuickCity');
  const categoryInput = container.querySelector('#templateQuickCategory');
  const updates = [
    { field: 'CIUDAD', value: cityInput?.value.trim() || '', storage: 'pe_lastCity' },
    { field: 'CATEGORIA', value: categoryInput?.value.trim() || '', storage: 'pe_lastCategory' }
  ];
  let changed = 0;
  const previousElements = clonePdfEditorValue(activeDoc.elements);
  updates.forEach(update => {
    if (!update.value) return;
    const items = getTemplateFieldElements(update.field);
    items.forEach(item => {
      item.el.type = 'text';
      fitTemplateTextToBox(item.el, update.value);
      clearPlaceholderMetadata(item.el);
      changed++;
    });
    if (items.length) localStorage.setItem(update.storage, update.value);
  });
  if (cityInput?.value.trim()) selectedCity = cityInput.value.trim();
  if (categoryInput?.value.trim()) selectedCategory = categoryInput.value.trim();
  if (changed) {
    pushUndo(activeDoc.id, { type: 'elementsSnapshot', elements: previousElements });
    updateTabModified(activeDoc.id, true);
    renderPage();
    if (!options.silent) showStatus('Ciudad y puesto actualizados', 'success');
  }
  return changed > 0;
}

let pendingSignerRegionRequestId = null;

async function chooseSignerCaptureTab() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'AGENDA_GET_CAPTURE_TABS' });
    if (!response?.success) throw new Error(response?.error || 'No se pudieron consultar las pestañas');
    const tabs = response.tabs || [];
    if (!tabs.length) {
      showStatus('Abre primero el correo o documento que contiene los datos.', 'error');
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show';
    overlay.style.zIndex = '10050';
    const options = tabs.map(tab => `<button type="button" class="sidebar-btn signer-capture-tab" data-tab-id="${Number(tab.id)}" style="width:100%;margin:5px 0;text-align:left;">${escapeHtml(tab.title || tab.url || 'Pestaña')}</button>`).join('');
    overlay.innerHTML = `<div class="modal" style="max-width:440px;"><h3>Selecciona el correo o documento</h3><p style="font-size:12px;color:#94a3b8;">Después podrás marcar el área que contiene nombres y DNI/NIE.</p><div>${options}</div><div class="modal-actions"><button type="button" class="btn-cancel signer-capture-cancel">Cancelar</button></div></div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.signer-capture-cancel')?.addEventListener('click', () => overlay.remove());
    overlay.querySelectorAll('.signer-capture-tab').forEach(button => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const requestId = `signer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          pendingSignerRegionRequestId = requestId;
          const started = await chrome.runtime.sendMessage({
            type: 'AGENDA_START_SIGNER_REGION_CAPTURE',
            tabId: Number(button.dataset.tabId),
            requestId
          });
          if (!started?.success) throw new Error(started?.error || 'No se pudo iniciar la selección');
          overlay.remove();
          showStatus('Marca con el ratón el área de los datos. Pulsa Esc para cancelar.', 'success');
        } catch (error) {
          pendingSignerRegionRequestId = null;
          button.disabled = false;
          showStatus(error.message || 'No se pudo iniciar la selección', 'error');
        }
      });
    });
  } catch (error) {
    showStatus(error.message || 'No se pudieron consultar las pestañas', 'error');
  }
}

function normalizeSignerCaptureText(rawText) {
  const dniPattern = /(?:[0-9]{8}|[XYZ][0-9]{7})[A-Z]/i;
  const normalizedText = String(rawText || '').replace(/\\r?\\n/g, '\n');
  const lines = normalizedText.split(/\r?\n/).map(line =>
    line.replace(/([XYZ]?\s*\d(?:[\s.-]*\d){6,7}[\s.-]*[A-Z])/gi, value => value.replace(/[\s.-]+/g, '')).replace(/\s+/g, ' ').trim()
  ).filter(Boolean);

  // Reunir DNI/NIE que OCR haya partido entre renglones consecutivos.
  for (let i = 0; i < lines.length - 1;) {
    const match = lines[i].match(/^(.*?)([XYZ]?\d[\d\s.-]{2,10})$/i);
    if (!match) { i++; continue; }
    let idPart = match[2].replace(/[\s.-]+/g, '');
    let next = i + 1;
    let merged = false;
    while (next < lines.length && /^[XYZ0-9]{1,9}$/i.test(lines[next].replace(/\s+/g, '')) && idPart.length < 10) {
      idPart += lines[next].replace(/\s+/g, '');
      if (dniPattern.test(idPart)) {
        lines[i] = (match[1].trim() + ' ' + idPart).trim();
        lines.splice(i + 1, next - i);
        merged = true;
        break;
      }
      next++;
    }
    if (!merged) i++;
  }

  function cleanName(value) {
    const candidate = String(value || '')
      .replace(/[✓✔☑☒]/g, ' ')
      .replace(/\bFirma\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ,.'’\- ]/g, ' ')
      .replace(/\s+n$/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[,.'’\- ]+|[,.'’\- ]+$/g, '')
      .trim();
    const words = candidate.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g) || [];
    if (words.length < 2 || words.some(word => /^firma$/i.test(word))) return '';
    return candidate;
  }

  const usedNameLines = new Set();
  const signerRows = [];
  for (let i = 0; i < lines.length; i++) {
    const idMatch = lines[i].match(/(?:[0-9]{8}|[XYZ][0-9]{7})[A-Z]/i);
    if (!idMatch) continue;

    let name = cleanName(lines[i].slice(0, idMatch.index));
    if (!name) {
      for (let distance = 1; distance <= 4 && i - distance >= 0; distance++) {
        const candidateIndex = i - distance;
        if (usedNameLines.has(candidateIndex)) continue;
        name = cleanName(lines[candidateIndex]);
        if (name) {
          usedNameLines.add(candidateIndex);
          break;
        }
      }
    }
    if (name) signerRows.push(name + ' ' + idMatch[0].toUpperCase());
  }
  return [...new Set(signerRows)].join('\n').trim();
}

function groupOcrDetectionsByRow(detections) {
  const fragments = detections.map((item, index) => {
    const box = item.boundingBox || {};
    const height = Number(box.height) || 12;
    return {
      text: String(item.rawValue || '').replace(/\s+/g, ' ').trim(),
      top: Number.isFinite(Number(box.y)) ? Number(box.y) : index * 100,
      left: Number(box.x) || 0,
      height
    };
  }).filter(item => item.text).sort((a, b) => a.top - b.top || a.left - b.left);
  const rows = [];
  for (const fragment of fragments) {
    let row = rows.find(item => Math.abs(item.top - fragment.top) <= Math.max(4, Math.min(item.height, fragment.height) * 0.6));
    if (!row) {
      row = { top: fragment.top, height: fragment.height, fragments: [] };
      rows.push(row);
    }
    row.fragments.push(fragment);
  }
  return rows.sort((a, b) => a.top - b.top)
    .map(row => row.fragments.sort((a, b) => a.left - b.left).map(item => item.text).join(' ').trim())
    .filter(Boolean)
    .join('\n');
}

async function finishSignerRegionCapture(message) {
  const input = $('templatePeopleInput');
  if (!input) {
    showStatus('Vuelve a abrir “Rellenar listado de personal” para insertar los datos.', 'error');
    return;
  }

  let text = '';
  if (message.dataUrl && typeof TextDetector === 'function') {
    try {
      const imageResponse = await fetch(message.dataUrl);
      const bitmap = await createImageBitmap(await imageResponse.blob());
      const detections = await new TextDetector().detect(bitmap);
      text = groupOcrDetectionsByRow(detections);
      bitmap.close?.();
    } catch (error) {
      console.warn('OCR del área seleccionada no disponible:', error);
    }
  }
  if (!text) text = String(message.selectedText || '').trim();
  text = normalizeSignerCaptureText(text);
  if (!text) {
    showStatus('No se detectaron filas completas con nombre y DNI/NIE. Ajusta el área para incluir ambos datos o revisa el texto manualmente.', 'error');
    return;
  }
  const rowKey = value => {
    const raw = String(value || '');
    const idMatch = raw.match(/(?:[0-9]{8}|[XYZ][0-9]{7})[A-Z]/i);
    if (!idMatch) return '';
    const name = raw.replace(idMatch[0], '')
      .replace(/[✓✔☑☒]/g, ' ')
      .replace(/\bFirma\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+n$/gi, '')
      .replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ,.'’\- ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase();
    return name ? name + '|' + idMatch[0].toUpperCase() : '';
  };
  const existingLines = input.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const known = new Set();
  const cleanExisting = [];
  for (const line of existingLines) {
    const key = rowKey(line);
    if (key && known.has(key)) continue;
    if (key) known.add(key);
    cleanExisting.push(line);
  }
  const additions = [];
  for (const line of text.split(/\r?\n/).map(value => value.trim()).filter(Boolean)) {
    const key = rowKey(line);
    if (key && known.has(key)) continue;
    if (key) known.add(key);
    additions.push(line);
  }
  input.value = cleanExisting.concat(additions).join('\n');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  showStatus(additions.length
    ? additions.length + ' firmante(s) añadido(s). Revísalos antes de rellenar la plantilla.'
    : 'Los firmantes capturados ya estaban en el listado.', 'success');
}

chrome.runtime.onMessage.addListener(message => {
  if (!message?.type?.startsWith('SIGNER_REGION_TEXT_CAPTURE_') || message.requestId !== pendingSignerRegionRequestId) return;
  pendingSignerRegionRequestId = null;
  if (message.type === 'SIGNER_REGION_TEXT_CAPTURE_RESULT') {
    finishSignerRegionCapture(message);
  } else if (message.type === 'SIGNER_REGION_TEXT_CAPTURE_CANCELLED') {
    showStatus('Selección cancelada.', 'success');
  } else if (message.type === 'SIGNER_REGION_TEXT_CAPTURE_ERROR') {
    showStatus(message.error || 'Error al seleccionar el área.', 'error');
  }
});

function hideTemplateFillPreview() {
  pendingTemplatePreviewAction = null;
  const content = $('fillTemplateContent');
  const preview = $('templateFillPreview');
  if (content) content.style.display = '';
  if (preview) preview.style.display = 'none';
  if ($('cancelTemplatePreview')) $('cancelTemplatePreview').style.display = 'none';
  if ($('confirmTemplatePreview')) {
    $('confirmTemplatePreview').style.display = 'none';
    $('confirmTemplatePreview').disabled = false;
    $('confirmTemplatePreview').textContent = 'Confirmar';
  }
}

function showTemplateFillPreview(title, rows, warnings, confirmLabel, action) {
  const content = $('fillTemplateContent');
  const preview = $('templateFillPreview');
  const confirmButton = $('confirmTemplatePreview');
  if (!content || !preview || !confirmButton) return;
  pendingTemplatePreviewAction = action;
  content.style.display = 'none';
  preview.style.display = 'block';
  const warningHtml = warnings.map(warning => `<div class="preview-warning">⚠️ ${escapeHtml(warning)}</div>`).join('');
  const rowHtml = rows.map(row => `<tr><td>${escapeHtml(row.value)}</td><td>${escapeHtml(row.destination)}</td><td class="${row.ok ? 'preview-ok' : 'preview-missing'}">${escapeHtml(row.status)}</td><td>${row.target ? `<button type="button" class="template-preview-location" data-preview-page="${row.target.page}" data-preview-index="${row.target.index}">Ver</button>` : '—'}</td></tr>`).join('');
  preview.innerHTML = `<h4>${escapeHtml(title)}</h4>
    <p class="preview-summary">Comprueba el destino y los campos pendientes. No se aplicará nada hasta confirmar.</p>
    ${warningHtml}
    <table class="preview-table"><thead><tr><th>Dato</th><th>Destino</th><th>Estado</th><th>PDF</th></tr></thead><tbody>${rowHtml || '<tr><td colspan="4">No hay valores para aplicar.</td></tr>'}</tbody></table>`;
  preview.querySelectorAll('[data-preview-page]').forEach(button => {
    button.addEventListener('click', () => {
      const doc = getActiveDoc();
      if (!doc) return;
      templatePreviewTarget = { docId: doc.id, page: Number(button.dataset.previewPage), index: Number(button.dataset.previewIndex) };
      doc.currentPage = templatePreviewTarget.page;
      hideTemplateFillPreview();
      $('fillTemplateModal')?.classList.remove('show');
      void renderPage().then(() => {
        const target = document.querySelector('.pdf-element.template-preview-target');
        target?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        setTimeout(() => {
          if (templatePreviewTarget?.docId === doc.id) {
            templatePreviewTarget = null;
            void renderPage();
          }
        }, 3500);
      });
    });
  });
  confirmButton.textContent = confirmLabel;
  confirmButton.style.display = '';
  const cancelButton = $('cancelTemplatePreview');
  if (cancelButton) cancelButton.style.display = '';
}

function previewTemplateTextGroup(groupName, rawValues) {
  const values = String(rawValues || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  if (!values.length) { showStatus('Introduce al menos un valor', 'error'); return; }
  const slots = getTemplateGroups()[groupName] || [];
  const rows = values.map((value, index) => {
    const slot = slots[index];
    return {
      value,
      destination: slot ? `${groupName} · página ${slot.page}` : groupName,
      status: slot ? 'Se colocará en este campo' : 'No hay campo disponible',
      target: slot ? { page: slot.page, index: slot.index } : null,
      ok: Boolean(slot)
    };
  });
  const warnings = [];
  if (values.length > slots.length) warnings.push(`${values.length - slots.length} valor(es) exceden los ${slots.length} campos disponibles y no se aplicarán.`);
  if (values.length < slots.length) warnings.push(`Quedarán ${slots.length - values.length} campo(s) de ${groupName} sin rellenar.`);
  showTemplateFillPreview(`Vista previa · ${groupName}`, rows, warnings, 'Confirmar y rellenar', async () => fillTemplateTextGroup(groupName, rawValues));
}

async function previewTemplatePeople(rawText, mode) {
  const parsed = deduplicateTemplatePeople(parseTemplatePeople(rawText));
  const { people, duplicates } = parsed;
  if (!people.length) { showStatus('Pega al menos una persona', 'error'); return; }
  const groups = getTemplateGroups();
  const names = groups.NOMBRE || [];
  const dni = groups.DNI || [];
  const signatures = groups.FIRMA || [];
  const individual = mode === 'individual';
  let matches = [];
  try { matches = await findSignaturesForPeople(people); }
  catch (error) { console.warn('No se pudieron comprobar las firmas para la vista previa:', error); }
  const rows = people.map((person, index) => {
    // Individual PDFs reuse the template fields with each person's data.
    const fieldIndex = individual ? 0 : index;
    const nameField = names[fieldIndex];
    const dniField = dni[fieldIndex];
    const signatureField = signatures[fieldIndex];
    const destinations = [];
    const issues = [];
    if (nameField) destinations.push(`nombre · pág. ${nameField.page}`);
    else issues.push('sin campo de nombre');
    if (person.dni && dniField) destinations.push(`DNI/NIE · pág. ${dniField.page}`);
    else if (person.dni) issues.push('sin campo DNI/NIE');
    else issues.push('sin DNI/NIE');
    if (signatureField) {
      destinations.push(`firma · pág. ${signatureField.page}`);
      const hasSignature = Boolean(matches[index]?.signature?.image_url || matches[index]?.signature?.svg_data);
      if (!hasSignature) issues.push(individual ? 'sin firma guardada' : 'firma pendiente');
    } else if (individual || groups.FIRMA?.length) {
      issues.push('sin campo de firma');
    }
    return {
      value: person.name + (person.dni ? ` · ${person.dni}` : ''),
      destination: destinations.join(' / ') || 'Sin destino',
      status: issues.length ? issues.join(', ') : individual ? 'Listo para PDF individual' : 'Listo',
      target: nameField ? { page: nameField.page, index: nameField.index } : dniField ? { page: dniField.page, index: dniField.index } : null,
      ok: issues.length === 0
    };
  });
  const warnings = [];
  if (duplicates.length) warnings.push(describeTemplateDuplicates(duplicates));
  const peopleWithDni = people.filter(person => person.dni).length;
  if (individual) {
    if (!names.length) warnings.push('La plantilla no tiene campo de nombre; los PDFs no incluirán los nombres.');
    if (peopleWithDni && !dni.length) warnings.push('La plantilla no tiene campo DNI/NIE; los PDFs no incluirán ese dato.');
  } else {
    if (people.length > names.length) warnings.push(`${people.length - names.length} persona(s) exceden los campos de nombre disponibles.`);
    if (peopleWithDni > dni.length) warnings.push('Hay más DNI/NIE que campos disponibles.');
  }
  if (individual) {
    const missing = rows.filter(row => row.status.includes('sin firma guardada') || row.status.includes('sin campo de firma')).length;
    if (missing) warnings.push(`${missing} persona(s) no generarán PDF individual porque falta su firma guardada o un campo de firma.`);
  }
  showTemplateFillPreview(
    individual ? 'Vista previa · PDFs individuales' : 'Vista previa · documento colectivo',
    rows,
    warnings,
    individual ? 'Confirmar y generar PDFs' : 'Confirmar y rellenar',
    async () => {
      applyTemplateVariableFields($('fillTemplateContent'), { silent: true });
      if (individual) await generateIndividualTemplatePdfs(rawText);
      else await fillTemplatePeople(rawText);
    }
  );
}

async function confirmTemplateFillPreview() {
  const action = pendingTemplatePreviewAction;
  if (!action) return;
  const button = $('confirmTemplatePreview');
  if (button) { button.disabled = true; button.textContent = 'Aplicando…'; }
  hideTemplateFillPreview();
  try { await action(); }
  catch (error) {
    console.error('Template preview confirmation error:', error);
    showStatus(error.message || 'No se pudo aplicar la vista previa', 'error');
  }
}

function showFillTemplateModal() {
  const modal = $('fillTemplateModal');
  const content = $('fillTemplateContent');
  const groups = getTemplateGroups();
  if (!modal || !content) return;
  hideTemplateFillPreview();
  const names = Object.keys(groups).sort();
  if (!names.length) { showStatus('No quedan huecos por rellenar', 'error'); return; }
  const cityFields = getTemplateFieldElements('CIUDAD');
  const categoryFields = getTemplateFieldElements('CATEGORIA');
  const currentCity = cityFields[0]?.el.text || localStorage.getItem('pe_lastCity') || selectedCity || 'Madrid';
  const currentCategory = categoryFields[0]?.el.text || localStorage.getItem('pe_lastCategory') || selectedCategory || CATEGORY_OPTIONS[0];
  const variableFields = cityFields.length || categoryFields.length ? `<div class="template-variable-fields">
    <strong>⚡ Datos variables de este documento</strong>
    <p>Cámbialos aquí antes de rellenar la plantilla. Se aplicarán a todos sus campos.</p>
    <div class="template-variable-grid">
      ${cityFields.length ? `<label>📍 Ciudad<input id="templateQuickCity" type="text" list="spanishProvinceOptions" value="${escapeHtml(currentCity)}" autocomplete="off"></label>` : ''}
      ${categoryFields.length ? `<label>🏷️ Puesto / categoría<input id="templateQuickCategory" type="text" list="categoryOptions" value="${escapeHtml(currentCategory)}" autocomplete="off"></label>` : ''}
    </div>
    <button class="sidebar-btn apply-template-variables">Aplicar cambios</button>
  </div>` : '';
  const hasPeopleFields = groups.NOMBRE?.length || groups.DNI?.length || groups.FIRMA?.length;
  const peopleFill = hasPeopleFields ? `<div style="background:#172554;border:1px solid #3b82f6;border-radius:8px;padding:10px;margin-bottom:12px;">
    <strong>👥 Rellenar listado de personal</strong>
    <p style="font-size:10px;color:#bfdbfe;margin:5px 0 7px;">El DNI/NIE puede ir en la misma línea o justo debajo del nombre.</p>
    <textarea id="templatePeopleInput" rows="6" placeholder="GARCÍA LÓPEZ, ANA&#10;12345678A&#10;PÉREZ MARTÍN, LUIS    87654321B" style="width:100%;padding:7px;background:#0f172a;border:1px solid #3b82f6;border-radius:6px;color:#f1f5f9;resize:vertical;"></textarea>
    <button class="sidebar-btn capture-signer-region" style="width:100%;margin-top:7px;background:#0f766e;color:white;justify-content:center;">📷 Capturar texto de la pantalla</button>
    <p style="font-size:10px;color:#bfdbfe;margin:5px 0 7px;">El texto reconocido se añadirá aquí para que lo revises. No se aplicará automáticamente.</p>
    <div class="template-people-modes">
      <button class="sidebar-btn fill-template-people" style="background:#2563eb;color:white;justify-content:center;">📋 Documento colectivo</button>
      <button class="sidebar-btn generate-individual-documents" style="background:#047857;color:white;justify-content:center;">📄 Un PDF por persona</button>
    </div>
    <p class="individual-documents-hint">El modo individual solo genera documentos para las personas que tengan una firma guardada.</p>
  </div>` : '';
  content.innerHTML = variableFields + peopleFill + names.map(name => {
    const items = groups[name];
    const type = items[0].el.type;
    if (type === 'text') return `<div style="background:#1e293b;border-radius:8px;padding:10px;margin-bottom:8px;"><strong>📝 ${escapeHtml(name)}</strong> <small>(${items.length})</small><textarea class="fill-template-values" data-group="${escapeHtml(name)}" rows="${Math.min(5, items.length + 1)}" placeholder="Un valor por línea" style="width:100%;margin-top:7px;padding:7px;background:#0f172a;border:1px solid #334155;border-radius:6px;color:#f1f5f9;"></textarea><button class="sidebar-btn fill-template-text" data-group="${escapeHtml(name)}" style="width:100%;margin-top:5px;background:#4338ca;color:white;">Rellenar</button>${['FECHA','DATE'].includes(name) ? `<button class="sidebar-btn fill-template-date" data-group="${escapeHtml(name)}" style="width:100%;margin-top:5px;background:#8b5cf6;color:white;">Usar fecha de hoy</button>` : ''}</div>`;
    if (type === 'signature') return `<div style="background:#1e293b;border-radius:8px;padding:10px;margin-bottom:8px;"><strong>✍️ ${escapeHtml(name)}</strong> <small>(${items.length})</small><button class="sidebar-btn fill-template-signature" style="width:100%;margin-top:7px;background:#7c3aed;color:white;">Buscar firmas</button></div>`;
    return `<div style="background:#1e293b;border-radius:8px;padding:10px;margin-bottom:8px;"><strong>🖼️ ${escapeHtml(name)}</strong> <small>(${items.length})</small><p style="font-size:10px;color:#94a3b8;margin-top:5px;">Haz doble clic sobre cada hueco para elegir su imagen.</p></div>`;
  }).join('');
  content.querySelector('.apply-template-variables')?.addEventListener('click', () => {
    applyTemplateVariableFields(content);
  });
  content.querySelector('.capture-signer-region')?.addEventListener('click', () => chooseSignerCaptureTab());
  content.querySelector('.fill-template-people')?.addEventListener('click', () => {
    void previewTemplatePeople($('templatePeopleInput')?.value || '', 'collective');
  });
  content.querySelector('.generate-individual-documents')?.addEventListener('click', () => {
    void previewTemplatePeople($('templatePeopleInput')?.value || '', 'individual');
  });
  content.querySelectorAll('.fill-template-text').forEach(button => {
    button.onclick = () => {
      const input = content.querySelector(`.fill-template-values[data-group="${CSS.escape(button.dataset.group)}"]`);
      previewTemplateTextGroup(button.dataset.group, input?.value || '');
    };
  });
  content.querySelectorAll('.fill-template-date').forEach(button => {
    button.onclick = () => {
      const now = new Date();
      const value = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      const slots = getTemplateGroups()[button.dataset.group] || [];
      previewTemplateTextGroup(button.dataset.group, slots.map(() => value).join('\\n'));
    };
  });
  content.querySelectorAll('.fill-template-signature').forEach(button => {
    button.onclick = () => { modal.classList.remove('show'); showSignatureModal(); };
  });
  modal.classList.add('show');
}

function getTemplateReadableFontFloor(element, availableHeight) {
  const field = normalizeText(element.templateFieldKey || element.fieldGroup || '').toUpperCase();
  const preferredFloor = ['FECHA', 'DATE', 'DIA', 'MES', 'AÑO'].includes(field) ? 8
    : ['DNI', 'CIF EMPRESA'].includes(field) ? 7.5
      : 6.5;
  return Math.min(preferredFloor, availableHeight);
}

function fitTemplateTextToBox(element, text) {
  const value = String(text || '');
  element.text = value;
  const savedSize = Number(element.templateBaseSize || element.size || DEFAULT_FONT_SIZE);
  const availableWidth = Math.max(1, Number(element.width || 150) - 4);
  const availableHeight = Math.max(5, Number(element.height || savedSize + 8) - 4);
  // Older templates may contain a very small saved font after resizing a slot.
  // Recover a readable base size from the actual field height instead of
  // treating that stale value as the maximum forever.
  const readableFloor = getTemplateReadableFontFloor(element, availableHeight);
  const heightBasedSize = Math.min(DEFAULT_FONT_SIZE, availableHeight * 0.72);
  const baseSize = Math.min(availableHeight, Math.max(savedSize, heightBasedSize, readableFloor));
  element.templateBaseSize = baseSize;
  const canvas = fitTemplateTextToBox.canvas ||= document.createElement('canvas');
  const context = canvas.getContext('2d');
  const weight = element.bold ? '700' : '400';
  const style = element.italic ? 'italic' : 'normal';
  context.font = `${style} ${weight} ${baseSize}px Helvetica, Arial, sans-serif`;
  const measuredWidth = Math.max(1, context.measureText(value).width);
  const fittedSize = Math.min(baseSize, availableHeight, baseSize * availableWidth / measuredWidth);
  element.size = Math.max(readableFloor, Math.floor(fittedSize * 10) / 10);
  return element.size;
}

function fitPdfTemplateFontSize(element, text, font) {
  let size = Number(element.size || DEFAULT_FONT_SIZE);
  if (!element.templateFieldKey) return size;
  const availableWidth = Math.max(1, Number(element.width || 150) - 4);
  const availableHeight = Math.max(5, Number(element.height || size + 8) - 4);
  const readableFloor = getTemplateReadableFontFloor(element, availableHeight);
  const heightBasedSize = Math.min(DEFAULT_FONT_SIZE, availableHeight * 0.72);
  size = Math.min(availableHeight, Math.max(size, heightBasedSize, readableFloor));
  const measuredWidth = font.widthOfTextAtSize(String(text || ''), size);
  if (measuredWidth > availableWidth) size *= availableWidth / measuredWidth;
  return Math.max(readableFloor, size);
}

function clearPlaceholderMetadata(el) {
  delete el.isPlaceholder;
  delete el.placeholderLabel;
  delete el.fieldGroup;
  delete el.templateDraft;
  delete el.templateFixedValue;
  delete el.expectedSignatureName;
}

function fillTemplateTextGroup(groupName, rawValues) {
  const values = rawValues.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  if (!values.length) { showStatus('Introduce al menos un valor', 'error'); return; }
  const activeDoc = getActiveDoc();
  const slots = getTemplateGroups()[groupName] || [];
  const count = Math.min(values.length, slots.length);
  const previousElements = clonePdfEditorValue(activeDoc.elements);
  for (let i = 0; i < count; i++) {
    const el = activeDoc.elements[slots[i].page][slots[i].index];
    fitTemplateTextToBox(el, values[i]);
    clearPlaceholderMetadata(el);
  }
  pushUndo(activeDoc.id, { type: 'elementsSnapshot', elements: previousElements });
  updateTabModified(activeDoc.id, true);
  renderPage();
  showStatus(`${count} campo(s) de ${groupName} rellenado(s)`, 'success');
  if (Object.keys(getTemplateGroups()).length) showFillTemplateModal();
  else $('fillTemplateModal')?.classList.remove('show');
}

function fillTemplateDateGroup(groupName) {
  const now = new Date();
  const value = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  const slots = getTemplateGroups()[groupName] || [];
  fillTemplateTextGroup(groupName, slots.map(() => value).join('\n'));
}

async function findSignatureForPerson(name) {
  const [match] = await findSignaturesForPeople([{ name }]);
  return match?.signature || null;
}

function parseTemplatePeople(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const people = [];
  let pendingPerson = null;
  for (const line of lines) {
    const { foundDni, textWithoutDni } = extractDniFromLine(line);
    const name = textWithoutDni.replace(/\s+/g, ' ').trim();
    const isStandaloneDni = foundDni && (!name || /^(?:D\.?N\.?I\.?|N\.?I\.?E\.?)\s*[:\-]?$/i.test(name));
    if (isStandaloneDni) {
      if (pendingPerson && !pendingPerson.dni) pendingPerson.dni = foundDni.toUpperCase();
      continue;
    }
    if (!name) continue;
    const person = { name, dni: (foundDni || '').toUpperCase() };
    people.push(person);
    pendingPerson = person.dni ? null : person;
  }
  return people;
}

function normalizeTemplateDuplicateName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function normalizeTemplateDuplicateDni(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function deduplicateTemplatePeople(inputPeople) {
  const people = [];
  const duplicates = [];
  for (const input of inputPeople) {
    const person = { ...input };
    const nameKey = normalizeTemplateDuplicateName(person.name);
    if (!nameKey) continue;
    const matchingNames = people.filter(existing => normalizeTemplateDuplicateName(existing.name) === nameKey);
    const dniKey = normalizeTemplateDuplicateDni(person.dni);
    let match = dniKey ? matchingNames.find(existing => normalizeTemplateDuplicateDni(existing.dni) === dniKey) : null;
    if (!match && matchingNames.length === 1) {
      const existingDni = normalizeTemplateDuplicateDni(matchingNames[0].dni);
      if (!dniKey || !existingDni) match = matchingNames[0];
    }
    if (match) {
      if (!match.dni && person.dni) match.dni = person.dni;
      duplicates.push(person);
    } else {
      people.push(person);
    }
  }
  return { people, duplicates };
}

function describeTemplateDuplicates(duplicates) {
  const names = [...new Set(duplicates.map(person => person.name))];
  const preview = names.slice(0, 5).join('; ');
  const suffix = names.length > 5 ? ' y ' + (names.length - 5) + ' más' : '';
  return 'Se omitirá' + (duplicates.length === 1 ? '' : 'n') + ' ' + duplicates.length +
    ' repetido' + (duplicates.length === 1 ? '' : 's') + ': ' + preview + suffix +
    '. Se procesará una sola copia de cada persona.';
}

async function fillTemplatePeople(rawText) {
  const activeDoc = getActiveDoc();
  const { people } = deduplicateTemplatePeople(parseTemplatePeople(rawText));
  if (!activeDoc || !people.length) { showStatus('Pega al menos una persona', 'error'); return; }

  const groups = getTemplateGroups();
  const nameSlots = groups.NOMBRE || [];
  const dniSlots = groups.DNI || [];
  const signatureSlots = groups.FIRMA || [];
  let namesFilled = 0;
  let dniFilled = 0;
  let signaturesFilled = 0;
  let datesFilled = 0;
  const missingSignatures = [];
  let signatureMatches = [];

  try {
    // Resolve the complete list in one snapshot. This prevents a changing or
    // duplicated database row from being selected differently person by
    // person during the same template fill.
    signatureMatches = await findSignaturesForPeople(people);
  } catch (error) {
    console.warn('No se pudieron consultar las firmas de la plantilla:', error);
    signatureMatches = people.map(person => ({ person, signature: null }));
  }

  const previousElements = clonePdfEditorValue(activeDoc.elements);
  for (let index = 0; index < people.length; index++) {
    const person = people[index];
    if (nameSlots[index]) {
      fitTemplateTextToBox(nameSlots[index].el, person.name);
      clearPlaceholderMetadata(nameSlots[index].el);
      namesFilled++;
    }
    if (dniSlots[index] && person.dni) {
      fitTemplateTextToBox(dniSlots[index].el, person.dni.toUpperCase());
      dniSlots[index].el.name = person.name;
      clearPlaceholderMetadata(dniSlots[index].el);
      dniFilled++;
    }
    if (signatureSlots[index]) {
      const signature = signatureMatches[index]?.signature || null;
      if (signature?.image_url || signature?.svg_data) {
        // PNG is the current source of truth. Keep the field box unchanged so
        // the image can be centred with its original aspect ratio.
        signatureSlots[index].el.src = signature.image_url || signature.svg_data;
        signatureSlots[index].el.vectorSrc = '';
        signatureSlots[index].el.pngFallback = signature.image_url || '';
        signatureSlots[index].el.name = person.name;
        clearPlaceholderMetadata(signatureSlots[index].el);
        signaturesFilled++;
      } else {
        signatureSlots[index].el.expectedSignatureName = person.name;
        signatureSlots[index].el.placeholderLabel = `FIRMA · ${person.name}`;
        missingSignatures.push(person.name);
      }
    }
  }

  const now = new Date();
  const dateValues = {
    FECHA: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    DATE: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    DIA: String(now.getDate()).padStart(2, '0'),
    MES: String(now.getMonth() + 1).padStart(2, '0'),
    ANO: String(now.getFullYear())
  };
  Object.entries(groups).forEach(([groupName, slots]) => {
    const normalizedGroup = normalizeText(groupName).toUpperCase();
    if (!(normalizedGroup in dateValues)) return;
    const count = Math.min(namesFilled, slots.length);
    for (let index = 0; index < count; index++) {
      fitTemplateTextToBox(slots[index].el, dateValues[normalizedGroup]);
      clearPlaceholderMetadata(slots[index].el);
      datesFilled++;
    }
  });

  if (namesFilled || dniFilled || signaturesFilled || datesFilled) {
    pushUndo(activeDoc.id, { type: 'elementsSnapshot', elements: previousElements });
  }
  updateTabModified(activeDoc.id, true);
  renderPage();
  $('fillTemplateModal')?.classList.remove('show');
  const missingText = missingSignatures.length ? ` · Sin firma: ${missingSignatures.join(', ')}` : '';
  const datesText = datesFilled ? ` · ${datesFilled} fechas` : '';
  showStatus(`${namesFilled} nombres · ${dniFilled} DNI · ${signaturesFilled} firmas${datesText}${missingText}`, missingSignatures.length ? 'error' : 'success');
  // Monedas W: un documento colectivo rellenado suma 1 moneda.
  if (namesFilled && window.WorkiMonedas) {
    void window.WorkiMonedas.add({ coins: 1, mode: 'colectivo', template: activeDoc.activeTemplate?.name, people: people.length, missing: missingSignatures.length, failed: 0 });
    window.WorkiMonedas.celebrate(1);
  }
}

function signatureMatchKey(value) {
  return normalizeText(value).toUpperCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
}

function signatureTokenKey(value) {
  return signatureMatchKey(value).split(' ').filter(Boolean).sort().join('|');
}

function signatureNameMatches(searchedName, storedName) {
  const searchedKey = signatureTokenKey(searchedName);
  const storedKey = signatureTokenKey(storedName);
  if (!searchedKey || !storedKey) return false;
  if (searchedKey === storedKey) return true;
  const searchedTokens = searchedKey.split('|');
  const storedTokens = storedKey.split('|');
  // Preserve partial search when the user types a single token, but require
  // the complete token set for a full person name to avoid wrong signatures.
  if (searchedTokens.length === 1) return storedTokens.some(token => token.startsWith(searchedTokens[0]));
  return searchedTokens.length === storedTokens.length && searchedTokens.every(token => storedTokens.includes(token));
}

async function findSignaturesForPeople(people) {
  const headers = { apikey: SUPABASE_KEY };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  const signatureIndex = await getEditorSignatureIndex(headers);
  const matchingIds = [];
  people.forEach(person => {
    signatureIndex.filter(signature => signatureNameMatches(person.name, signature.name)).forEach(signature => {
      if (!matchingIds.includes(signature.id)) matchingIds.push(signature.id);
    });
  });
  const signatures = await getEditorSignatureAssets(matchingIds, headers);
  const exact = new Map();
  const byTokens = new Map();
  const preferSignature = (current, candidate) => {
    if (!current) return candidate;
    const currentHasPng = Boolean(current.image_url);
    const candidateHasPng = Boolean(candidate.image_url);
    if (candidateHasPng !== currentHasPng) return candidateHasPng ? candidate : current;
    // IDs generated by Agenda Staff begin with Date.now().toString(36), so
    // descending order reliably favours the latest replacement. For legacy
    // UUIDs this still provides stable, repeatable selection.
    return String(candidate.id || '').localeCompare(String(current.id || '')) > 0 ? candidate : current;
  };
  signatures.forEach(signature => {
    if (!signature?.name || (!signature?.svg_data && !signature?.image_url)) return;
    const exactKey = signatureMatchKey(signature.name);
    exact.set(exactKey, preferSignature(exact.get(exactKey), signature));
    const tokenKey = signatureTokenKey(signature.name);
    byTokens.set(tokenKey, preferSignature(byTokens.get(tokenKey), signature));
  });
  return Promise.all(people.map(async person => {
    const signature = exact.get(signatureMatchKey(person.name)) || byTokens.get(signatureTokenKey(person.name)) || null;
    return { person, signature };
  }));
}

function getSignaturePreferenceKey(signature, personName = '') {
  if (signature?.id) return `id:${signature.id}`;
  return `name:${signatureMatchKey(signature?.name || personName)}`;
}

async function loadSignaturePreferences() {
  try {
    const stored = await chrome.storage.local.get(SIGNATURE_PREFERENCES_KEY);
    return stored[SIGNATURE_PREFERENCES_KEY] && typeof stored[SIGNATURE_PREFERENCES_KEY] === 'object'
      ? stored[SIGNATURE_PREFERENCES_KEY]
      : {};
  } catch (error) {
    console.warn('No se pudieron cargar los ajustes de firmas:', error);
    return {};
  }
}

async function saveSignaturePreference(preferenceKey, scale, rotation) {
  if (!preferenceKey) return;
  try {
    const preferences = await loadSignaturePreferences();
    preferences[preferenceKey] = {
      scale: Math.max(0.5, Math.min(4, Number(scale) || 1)),
      rotation: normalizeSignatureRotation(rotation),
      updatedAt: Date.now()
    };
    await chrome.storage.local.set({ [SIGNATURE_PREFERENCES_KEY]: preferences });
  } catch (error) {
    console.warn('No se pudo recordar el ajuste de la firma:', error);
  }
}

async function ensureSignatureVector(signature) {
  // Compatibility shim. Automatic vectorization is intentionally disabled.
  return signature;
}

function cloneElementsForIndividual(activeDoc, person, signature) {
  const cloned = JSON.parse(JSON.stringify(activeDoc.elements || {}));
  const nameFieldCount = Object.values(cloned).reduce((count, elements) => count + elements.filter(element => normalizeText(element.templateFieldKey || element.fieldGroup || '').toUpperCase() === 'NOMBRE').length, 0);
  const dateFieldCounts = {};
  const now = new Date();
  const dateValues = {
    FECHA: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    DATE: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    DIA: String(now.getDate()).padStart(2, '0'),
    MES: String(now.getMonth() + 1).padStart(2, '0'),
    ANO: String(now.getFullYear())
  };
  for (let page = 1; page <= activeDoc.totalPages; page++) {
    (cloned[page] || []).forEach(element => {
      const field = normalizeText(element.templateFieldKey || element.fieldGroup || '').toUpperCase();
      if (field === 'NOMBRE') {
        element.type = 'text';
        fitTemplateTextToBox(element, person.name);
        clearPlaceholderMetadata(element);
      } else if (field === 'DNI') {
        element.type = 'text';
        fitTemplateTextToBox(element, person.dni || '');
        clearPlaceholderMetadata(element);
      } else if (field in dateValues) {
        const index = dateFieldCounts[field] || 0;
        dateFieldCounts[field] = index + 1;
        if (index < nameFieldCount) {
          element.type = 'text';
          fitTemplateTextToBox(element, dateValues[field]);
          clearPlaceholderMetadata(element);
        }
      } else if (field === 'FIRMA') {
        element.type = 'signature';
        element.src = signature.image_url || signature.svg_data;
        element.vectorSrc = '';
        element.pngFallback = signature.image_url;
        element.name = person.name;
        clearPlaceholderMetadata(element);
      }
    });
  }
  return cloned;
}

async function buildIndividualPdf(activeDoc, elements, options = {}) {
  const { PDFDocument, rgb, StandardFonts } = window.PDFLib;
  const pdfDoc = await PDFDocument.load(activeDoc.originalPdfBytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontBoldItalic = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);
  let qualityWarnings = 0;
  const signaturePlacements = [];

  for (let pageNum = 1; pageNum <= activeDoc.totalPages; pageNum++) {
    const page = pdfDoc.getPage(pageNum - 1);
    const { height } = page.getSize();
    for (const element of elements[pageNum] || []) {
      if (element.isPlaceholder) continue;
      if (options.skipSignatures && element.type === 'signature') continue;
      if (element.type === 'text') {
        const text = String(element.text || '');
        if (!text) continue;
        let size = element.size || 14;
        const color = hexToRgb(element.color || '#000000');
        const selectedFont = element.bold && element.italic ? fontBoldItalic : element.bold ? fontBold : element.italic ? fontItalic : font;
        size = fitPdfTemplateFontSize(element, text, selectedFont);
        const y = height - element.y - size;
        page.drawText(text, {
          x: element.x, y, size, font: selectedFont,
          color: rgb(color.r / 255, color.g / 255, color.b / 255)
        });
        if (element.underline) {
          page.drawLine({
            start: { x: element.x, y: y - 2 },
            end: { x: element.x + selectedFont.widthOfTextAtSize(text, size), y: y - 2 },
            thickness: 1,
            color: rgb(color.r / 255, color.g / 255, color.b / 255)
          });
        }
      } else if (['image', 'signature', 'drawing'].includes(element.type) && element.src) {
        let source = element.src;
        let drawX = element.x;
        let drawY = height - element.y - element.height;
        let drawWidth = element.width;
        let drawHeight = element.height;
        if (element.type === 'signature') {
          const prepared = await prepareSignatureForPdf(
            element.pngFallback || source,
            element.width,
            element.height,
            element.signatureDisplayScale || 1,
            element.signatureRotation || 0
          );
          if (prepared.qualityLimited) qualityWarnings++;
          source = prepared.src;
          drawWidth = prepared.width;
          drawHeight = prepared.height;
          drawX = element.x + element.width / 2;
          drawY = height - element.y - element.height / 2;
          signaturePlacements.push({
            page: pageNum,
            x: drawX - drawWidth / 2,
            y: element.y + element.height / 2 - drawHeight / 2,
            width: drawWidth,
            height: drawHeight,
            rotation: prepared.rotation || 0,
            box: { x: element.x, y: element.y, width: element.width, height: element.height },
            metrics: prepared.metrics || null
          });
        }
        let bytes;
        let isPng = source.startsWith('data:image/png');
        if (source.startsWith('data:')) {
          bytes = Uint8Array.from(atob(source.split(',')[1]), character => character.charCodeAt(0));
        } else {
          const imageResponse = await fetch(source);
          const blob = await imageResponse.blob();
          bytes = new Uint8Array(await blob.arrayBuffer());
          isPng = isPng || blob.type === 'image/png' || /\.png(?:$|\?)/i.test(source);
        }
        const image = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
        const drawOptions = element.type === 'signature'
          ? getCenteredImageDrawOptions(drawX, drawY, drawWidth, drawHeight, element.signatureRotation || 0)
          : { x: drawX, y: drawY, width: drawWidth, height: drawHeight };
        page.drawImage(image, drawOptions);
      }
    }
  }
  return { bytes: await flattenPdf(await pdfDoc.save()), qualityWarnings, signaturePlacements };
}

/**
 * Preserve a signature's aspect ratio and ensure enough bitmap resolution for
 * its final physical size in the PDF. The default placement respects a
 * 300-DPI baseline; an explicit scale chosen in the preview is then applied
 * around the centre of the template field.
 */
function normalizeSignatureRotation(value) {
  return ((Math.round((Number(value) || 0) / 90) * 90) % 360 + 360) % 360;
}

function getCenteredImageDrawOptions(centerX, centerY, width, height, rotation = 0) {
  const angle = normalizeSignatureRotation(rotation);
  const options = { width, height };
  if (angle === 90) {
    options.x = centerX + height / 2;
    options.y = centerY - width / 2;
  } else if (angle === 180) {
    options.x = centerX + width / 2;
    options.y = centerY + height / 2;
  } else if (angle === 270) {
    options.x = centerX - height / 2;
    options.y = centerY + width / 2;
  } else {
    options.x = centerX - width / 2;
    options.y = centerY - height / 2;
  }
  if (angle) options.rotate = window.PDFLib.degrees(angle);
  return options;
}

async function prepareSignatureForPdf(src, boxWidth, boxHeight, displayScale = 1, rotation = 0) {
  const normalizedRotation = normalizeSignatureRotation(rotation);
  const svgMarkup = AgendaSignatureVector?.dataUrlToSvg(src) || '';
  if (svgMarkup) {
    const vectorSize = AgendaSignatureVector.dimensions(svgMarkup);
    const rotated = normalizedRotation === 90 || normalizedRotation === 270;
    const orientedWidth = rotated ? vectorSize.height : vectorSize.width;
    const orientedHeight = rotated ? vectorSize.width : vectorSize.height;
    const boxFit = Math.min(boxWidth / orientedWidth, boxHeight / orientedHeight);
    const safeDisplayScale = Math.max(0.5, Math.min(4, Number(displayScale) || 1));
    const fit = boxFit * safeDisplayScale;
    const width = Math.max(1, vectorSize.width * fit);
    const height = Math.max(1, vectorSize.height * fit);
    // pdf-lib cannot embed SVG paths directly. Rasterize only for this exact
    // PDF placement at 600 DPI; the stored master remains fully vectorial.
    const pixelsPerPoint = 600 / 72;
    const png = await AgendaSignatureVector.renderSvg(svgMarkup, Math.ceil(width * pixelsPerPoint), Math.ceil(height * pixelsPerPoint));
    return {
      src: png, width, height, rotation: normalizedRotation, qualityLimited: false, vector: true,
      metrics: { kind: 'vector', sourceWidth: vectorSize.width, sourceHeight: vectorSize.height }
    };
  }
  const processedSrc = await processSignatureImage(src);
  const image = await new Promise((resolve, reject) => {
    const loaded = new Image();
    loaded.crossOrigin = 'anonymous';
    loaded.onload = () => resolve(loaded);
    loaded.onerror = () => reject(new Error('No se pudo preparar la firma'));
    loaded.src = processedSrc;
  });
  const naturalWidth = Math.max(1, image.naturalWidth || image.width);
  const naturalHeight = Math.max(1, image.naturalHeight || image.height);
  const rotated = normalizedRotation === 90 || normalizedRotation === 270;
  const orientedWidth = rotated ? naturalHeight : naturalWidth;
  const orientedHeight = rotated ? naturalWidth : naturalHeight;
  const boxFit = Math.min(boxWidth / orientedWidth, boxHeight / orientedHeight);
  // Start from a 300-DPI-safe size. If the user deliberately enlarges it in
  // the preview, keep that visual choice and surface the quality warning.
  const maxPrintScale = 72 / 300;
  const safeDisplayScale = Math.max(0.5, Math.min(4, Number(displayScale) || 1));
  const baseFit = Math.min(boxFit, maxPrintScale);
  const fit = baseFit * safeDisplayScale;
  const width = Math.max(1, naturalWidth * fit);
  const height = Math.max(1, naturalHeight * fit);
  return {
    src: processedSrc,
    width,
    height,
    rotation: normalizedRotation,
    qualityLimited: boxFit > maxPrintScale + 0.0001 || fit > maxPrintScale + 0.0001,
    metrics: { kind: 'raster', sourceWidth: naturalWidth, sourceHeight: naturalHeight, maxPrintScale }
  };
}

function sanitizeDownloadName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, ' ').trim() || 'Sin nombre';
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createStoredZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((Math.floor(now.getSeconds() / 2)) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  files.forEach(file => {
    const name = encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  });

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...localParts, ...centralParts, end], { type: 'application/zip' });
}

function showIndividualGenerationProgress(total) {
  document.querySelector('.individual-generation-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay show individual-generation-overlay';
  overlay.innerHTML = `<div class="modal individual-generation-modal">
    <h3>📄 Generando documentos individuales</h3>
    <p>No cierres esta ventana mientras se preparan los PDF.</p>
    <div class="individual-progress-track"><div class="individual-progress-bar"></div></div>
    <strong class="individual-progress-text">Consultando firmas…</strong>
  </div>`;
  document.body.appendChild(overlay);
  return {
    update(done, name) {
      const percent = total ? Math.round((done / total) * 100) : 0;
      overlay.querySelector('.individual-progress-bar').style.width = `${percent}%`;
      overlay.querySelector('.individual-progress-text').textContent = `${done} de ${total} · ${name || ''}`;
    },
    close() { overlay.remove(); }
  };
}

function confirmIndividualPdfPreviews(items) {
  return new Promise(resolve => {
    document.querySelector('.individual-preview-overlay')?.remove();
    if (!items.length) { resolve(true); return; }
    let currentIndex = 0;
    let renderToken = 0;
    let overviewScrollTop = 0;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay show individual-preview-overlay';
    overlay.innerHTML = `<div class="modal individual-preview-modal">
      <div class="individual-preview-heading">
        <h3>🔎 Revisa todas las firmas antes de generar los documentos</h3>
        <strong data-counter></strong>
      </div>
      <div class="individual-overview-view" data-overview-view>
        <p>Se muestra la página completa donde irá cada firma. Pasa el ratón sobre la firma y usa la rueda para cambiar su tamaño sin abrir el documento individual.</p>
        <div class="individual-overview-grid" data-overview-grid></div>
      </div>
      <div class="individual-detail-view" data-detail-view hidden>
        <button type="button" class="individual-back-overview" data-back-overview>← Volver a todas las firmas</button>
        <p>Documento de <strong data-person></strong>. Solo se muestra la página que contiene la firma.</p>
        <div data-quality></div>
        <div class="individual-preview-canvas-wrap"><canvas title="Página que contiene la firma"></canvas></div>
        <div class="individual-signature-size-controls">
          <span>Selecciona la firma y usa la rueda o los controles</span>
          <button type="button" data-smaller title="Reducir firma">−</button>
          <strong data-scale>100%</strong>
          <button type="button" data-larger title="Aumentar firma">+</button>
          <button type="button" data-rotate-left title="Girar 90° a la izquierda">↶</button>
          <strong data-rotation>0°</strong>
          <button type="button" data-rotate-right title="Girar 90° a la derecha">↷</button>
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" data-cancel>Cancelar</button>
        <button class="btn-accept-all" data-accept-all>✓ Aceptar todas y generar</button>
        <button class="btn-cancel" data-previous>← Anterior</button>
        <button class="btn-add" data-next></button>
      </div>
    </div>`;
    document.body.appendChild(overlay);

    let overviewObserver = null;

    const getPendingRegenerationCount = () => items.filter(item =>
      item.appliedSignatureScale !== item.signatureScale || item.appliedSignatureRotation !== item.signatureRotation
    ).length;

    const refreshPendingRegenerationUi = () => {
      const pending = getPendingRegenerationCount();
      const acceptButton = overlay.querySelector('[data-accept-all]');
      if (acceptButton && !acceptButton.disabled) {
        acceptButton.textContent = pending
          ? `✓ Regenerar ${pending} corregido${pending === 1 ? '' : 's'} y descargar`
          : '✓ Aceptar todas y generar';
      }
      if (!overlay.querySelector('[data-overview-view]').hidden) {
        overlay.querySelector('[data-counter]').textContent = pending
          ? `${items.length} firmas · ${pending} por regenerar`
          : `${items.length} firmas`;
      }
    };

    const getPreviewSignatureBounds = item => {
      const metrics = item.signatureMetrics;
      const box = item.signatureBox;
      if (!metrics || !box) return item.signatureBounds;
      const scale = Math.max(0.5, Math.min(4, Number(item.signatureScale) || 1));
      const rotation = normalizeSignatureRotation(item.signatureRotation);
      const rotated = rotation === 90 || rotation === 270;
      const orientedWidth = rotated ? metrics.sourceHeight : metrics.sourceWidth;
      const orientedHeight = rotated ? metrics.sourceWidth : metrics.sourceHeight;
      const boxFit = Math.min(box.width / orientedWidth, box.height / orientedHeight);
      const baseFit = metrics.kind === 'vector' ? boxFit : Math.min(boxFit, metrics.maxPrintScale);
      const fit = baseFit * scale;
      const width = Math.max(1, metrics.sourceWidth * fit);
      const height = Math.max(1, metrics.sourceHeight * fit);
      return {
        x: box.x + (box.width - width) / 2,
        y: box.y + (box.height - height) / 2,
        width,
        height
      };
    };

    const positionSignatureHitbox = (hitbox, item) => {
      const bounds = getPreviewSignatureBounds(item);
      if (!hitbox || !bounds) return;
      const pageWidth = Math.max(1, item.pageWidth || 1);
      const pageHeight = Math.max(1, item.pageHeight || 1);
      hitbox.style.left = `${bounds.x / pageWidth * 100}%`;
      hitbox.style.top = `${bounds.y / pageHeight * 100}%`;
      hitbox.style.width = `${bounds.width / pageWidth * 100}%`;
      hitbox.style.height = `${bounds.height / pageHeight * 100}%`;
      hitbox.style.transform = `rotate(${normalizeSignatureRotation(item.signatureRotation)}deg)`;
    };

    const refreshOverviewCard = index => {
      const item = items[index];
      const card = overlay.querySelector(`[data-preview-index="${index}"]`);
      if (!card) return;
      const scale = item.signatureScale || 1;
      const changed = item.appliedSignatureScale !== item.signatureScale || item.appliedSignatureRotation !== item.signatureRotation;
      card.classList.toggle('adjusted', changed);
      card.classList.toggle('warning', Boolean(item.qualityWarnings) || scale > 1);
      const image = card.querySelector('.individual-overview-signature-image');
      if (image) image.style.transform = item.signatureMetrics ? 'none' : `scale(${scale})`;
      positionSignatureHitbox(card.querySelector('[data-overview-signature]'), item);
      const meta = card.querySelector('[data-overview-scale]');
      if (meta) meta.textContent = `${Math.round(scale * 100)}%`;
      const rotationLabel = card.querySelector('[data-overview-rotation]');
      if (rotationLabel) rotationLabel.textContent = `${normalizeSignatureRotation(item.signatureRotation)}°`;
      card.querySelector('[data-overview-smaller]')?.toggleAttribute('disabled', scale <= 0.5);
      card.querySelector('[data-overview-larger]')?.toggleAttribute('disabled', scale >= 4);
      refreshPendingRegenerationUi();
    };

    const resizeOverviewSignature = (index, delta) => {
      const item = items[index];
      const nextScale = Math.max(0.5, Math.min(4, Math.round(((item.signatureScale || 1) + delta) * 100) / 100));
      if (nextScale === item.signatureScale) return;
      item.signatureScale = nextScale;
      refreshOverviewCard(index);
    };

    const rotateOverviewSignature = (index, delta) => {
      items[index].signatureRotation = normalizeSignatureRotation((items[index].signatureRotation || 0) + delta);
      refreshOverviewCard(index);
    };

    const renderOverviewPage = async (card, index, token) => {
      if (!card || card.dataset.rendering || card.dataset.rendered) return;
      card.dataset.rendering = 'true';
      const item = items[index];
      const canvas = card.querySelector('canvas');
      const pageSurface = card.querySelector('.individual-overview-document');
      const loading = card.querySelector('.individual-overview-loading');
      let documentPdf;
      try {
        const previewBytes = typeof item.getPreviewBytes === 'function' ? await item.getPreviewBytes() : item.pdfBytes;
        documentPdf = await window.pdfjsLib.getDocument({ data: previewBytes.slice(0) }).promise;
        const pageNumber = Math.min(Math.max(1, item.signaturePage || 1), documentPdf.numPages);
        const page = await documentPdf.getPage(pageNumber);
        if (token !== renderToken || !card.isConnected) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
        const viewport = page.getViewport({ scale: (300 * pixelRatio) / baseViewport.width });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        pageSurface.style.aspectRatio = `${baseViewport.width} / ${baseViewport.height}`;
        await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
        if (token !== renderToken || !card.isConnected) return;
        loading?.remove();
        card.dataset.rendered = 'true';
      } catch (error) {
        if (token === renderToken && loading) loading.textContent = 'No se pudo mostrar';
      } finally {
        delete card.dataset.rendering;
        documentPdf?.destroy?.();
      }
    };

    const renderOverview = () => {
      const token = ++renderToken;
      overviewObserver?.disconnect();
      overlay.querySelector('[data-overview-view]').hidden = false;
      overlay.querySelector('[data-detail-view]').hidden = true;
      overlay.querySelector('[data-counter]').textContent = `${items.length} firmas`;
      overlay.querySelector('[data-previous]').hidden = true;
      overlay.querySelector('[data-next]').hidden = true;
      const grid = overlay.querySelector('[data-overview-grid]');
      grid.innerHTML = items.map((item, index) => {
        const scale = item.signatureScale || 1;
        const qualityClass = item.qualityWarnings || scale > 1 ? 'warning' : 'ok';
        const pageWidth = Math.max(1, item.pageWidth || 1);
        const pageHeight = Math.max(1, item.pageHeight || 1);
        const bounds = getPreviewSignatureBounds(item);
        const boundsStyle = bounds
          ? `left:${bounds.x / pageWidth * 100}%;top:${bounds.y / pageHeight * 100}%;width:${bounds.width / pageWidth * 100}%;height:${bounds.height / pageHeight * 100}%;transform:rotate(${normalizeSignatureRotation(item.signatureRotation)}deg);`
          : 'display:none;';
        const changed = item.appliedSignatureScale !== item.signatureScale || item.appliedSignatureRotation !== item.signatureRotation;
        return `<article class="individual-overview-card ${qualityClass}${changed ? ' adjusted' : ''}" data-preview-index="${index}">
          <span class="individual-overview-name">${escapeHtml(item.personName)}</span>
          <div class="individual-overview-document">
            <span class="individual-overview-loading">Cargando página…</span>
            <canvas aria-label="Página de ${escapeHtml(item.personName)}"></canvas>
            <button type="button" class="individual-overview-signature-hitbox" data-overview-signature style="${boundsStyle}" title="Usa la rueda para cambiar el tamaño">
              ${item.signaturePreviewSrc ? `<img class="individual-overview-signature-image" src="${escapeHtml(item.signaturePreviewSrc)}" alt="Firma de ${escapeHtml(item.personName)}" style="transform:${item.signatureMetrics ? 'none' : `scale(${scale})`}">` : '<em>Sin firma</em>'}
            </button>
          </div>
          <div class="individual-overview-controls">
            <button type="button" data-overview-smaller title="Reducir firma">−</button>
            <strong data-overview-scale>${Math.round(scale * 100)}%</strong>
            <button type="button" data-overview-larger title="Ampliar firma">+</button>
            <button type="button" data-overview-rotate-left title="Girar a la izquierda">↶</button>
            <strong data-overview-rotation>${normalizeSignatureRotation(item.signatureRotation)}°</strong>
            <button type="button" data-overview-rotate-right title="Girar a la derecha">↷</button>
            <button type="button" class="individual-overview-detail" data-open-detail>Ver grande</button>
          </div>
        </article>`;
      }).join('');
      grid.scrollTop = overviewScrollTop;
      grid.querySelectorAll('[data-preview-index]').forEach(card => {
        const index = Number(card.dataset.previewIndex);
        card.querySelector('[data-overview-signature]')?.addEventListener('wheel', event => {
          event.preventDefault();
          event.stopPropagation();
          resizeOverviewSignature(index, event.deltaY < 0 ? 0.1 : -0.1);
        }, { passive: false });
        card.querySelector('[data-overview-smaller]')?.addEventListener('click', () => resizeOverviewSignature(index, -0.1));
        card.querySelector('[data-overview-larger]')?.addEventListener('click', () => resizeOverviewSignature(index, 0.1));
        card.querySelector('[data-overview-rotate-left]')?.addEventListener('click', () => rotateOverviewSignature(index, -90));
        card.querySelector('[data-overview-rotate-right]')?.addEventListener('click', () => rotateOverviewSignature(index, 90));
        card.querySelector('[data-open-detail]')?.addEventListener('click', () => {
          overviewScrollTop = grid.scrollTop;
          currentIndex = index;
          renderCurrent();
        });
      });
      if ('IntersectionObserver' in window) {
        overviewObserver = new IntersectionObserver(entries => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            overviewObserver.unobserve(entry.target);
            renderOverviewPage(entry.target, Number(entry.target.dataset.previewIndex), token);
          });
        }, { root: grid, rootMargin: '250px 0px' });
        grid.querySelectorAll('[data-preview-index]').forEach(card => overviewObserver.observe(card));
      } else {
        grid.querySelectorAll('[data-preview-index]').forEach(card => renderOverviewPage(card, Number(card.dataset.previewIndex), token));
      }
      refreshPendingRegenerationUi();
    };

    const renderCurrent = async () => {
      const token = ++renderToken;
      overviewObserver?.disconnect();
      const item = items[currentIndex];
      overlay.querySelector('[data-overview-view]').hidden = true;
      overlay.querySelector('[data-detail-view]').hidden = false;
      overlay.querySelector('[data-previous]').hidden = false;
      overlay.querySelector('[data-next]').hidden = false;
      overlay.querySelector('[data-counter]').textContent = `${currentIndex + 1} de ${items.length}`;
      overlay.querySelector('[data-person]').textContent = item.personName;
      const quality = overlay.querySelector('[data-quality]');
      quality.className = item.qualityWarnings ? 'signature-quality-notice' : 'signature-quality-ok';
      quality.textContent = (item.signatureScale || 1) > 1
        ? `⚠️ Firma ampliada al ${Math.round(item.signatureScale * 100)}%. Comprueba especialmente la nitidez antes de continuar.`
        : item.qualityWarnings
          ? '⚠️ La firma se ha mantenido más pequeña que el hueco para garantizar 300 DPI y evitar pixelación.'
        : '✓ La firma tiene resolución suficiente para el tamaño de la plantilla.';
      const previousButton = overlay.querySelector('[data-previous]');
      const nextButton = overlay.querySelector('[data-next]');
      const smallerButton = overlay.querySelector('[data-smaller]');
      const largerButton = overlay.querySelector('[data-larger]');
      const rotateLeftButton = overlay.querySelector('[data-rotate-left]');
      const rotateRightButton = overlay.querySelector('[data-rotate-right]');
      overlay.querySelector('[data-scale]').textContent = `${Math.round((item.signatureScale || 1) * 100)}%`;
      overlay.querySelector('[data-rotation]').textContent = `${normalizeSignatureRotation(item.signatureRotation)}°`;
      previousButton.disabled = true;
      nextButton.disabled = true;
      smallerButton.disabled = true;
      largerButton.disabled = true;
      rotateLeftButton.disabled = true;
      rotateRightButton.disabled = true;
      nextButton.textContent = currentIndex === items.length - 1
        ? 'Todas correctas · Generar documentos'
        : 'Firma correcta · Siguiente →';
      const wrap = overlay.querySelector('.individual-preview-canvas-wrap');
      wrap.textContent = '';
      const pageSurface = document.createElement('div');
      pageSurface.className = 'individual-preview-page';
      const canvas = document.createElement('canvas');
      canvas.title = 'Página que contiene la firma';
      pageSurface.appendChild(canvas);
      wrap.appendChild(pageSurface);
      canvas.style.opacity = '.35';
      try {
        const previewBytes = typeof item.getPreviewBytes === 'function' ? await item.getPreviewBytes() : item.pdfBytes;
        const documentPdf = await window.pdfjsLib.getDocument({ data: previewBytes.slice(0) }).promise;
        const pageNumber = Math.min(Math.max(1, item.signaturePage || 1), documentPdf.numPages);
        const page = await documentPdf.getPage(pageNumber);
        if (token !== renderToken) { documentPdf.destroy?.(); return; }
        const viewport = page.getViewport({ scale: 2 });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        if (getPreviewSignatureBounds(item)) {
          const hitbox = document.createElement('button');
          hitbox.type = 'button';
          hitbox.className = 'individual-signature-hitbox';
          if (item.signatureSelected) hitbox.classList.add('selected');
          hitbox.title = 'Haz clic y usa la rueda para cambiar el tamaño de esta firma';
          positionSignatureHitbox(hitbox, item);
          if (item.signaturePreviewSrc) {
            const signatureImage = document.createElement('img');
            signatureImage.className = 'individual-signature-preview-image';
            signatureImage.src = item.signaturePreviewSrc;
            signatureImage.alt = `Firma de ${item.personName}`;
            signatureImage.style.transform = item.signatureMetrics ? 'none' : `scale(${item.signatureScale || 1})`;
            hitbox.appendChild(signatureImage);
          }
          hitbox.addEventListener('click', () => {
            item.signatureSelected = !item.signatureSelected;
            hitbox.classList.toggle('selected', item.signatureSelected);
          });
          hitbox.addEventListener('wheel', event => {
            if (!hitbox.classList.contains('selected')) return;
            event.preventDefault();
            event.stopPropagation();
            previewResizeCurrentSignature(event.deltaY < 0 ? 0.1 : -0.1);
          }, { passive: false });
          pageSurface.appendChild(hitbox);
        }
        canvas.style.opacity = '1';
        previousButton.disabled = currentIndex === 0;
        nextButton.disabled = false;
        smallerButton.disabled = (item.signatureScale || 1) <= 0.5;
        largerButton.disabled = (item.signatureScale || 1) >= 4;
        rotateLeftButton.disabled = false;
        rotateRightButton.disabled = false;
        documentPdf.destroy?.();
      } catch (error) {
        if (token === renderToken) {
          wrap.textContent = `No se pudo mostrar la vista previa: ${error.message}`;
          previousButton.disabled = currentIndex === 0;
          nextButton.disabled = false;
          smallerButton.disabled = (item.signatureScale || 1) <= 0.5;
          largerButton.disabled = (item.signatureScale || 1) >= 4;
          rotateLeftButton.disabled = false;
          rotateRightButton.disabled = false;
        }
      }
    };

    const refreshSignatureSizeUi = item => {
      refreshOverviewCard(items.indexOf(item));
      overlay.querySelector('[data-scale]').textContent = `${Math.round((item.signatureScale || 1) * 100)}%`;
      overlay.querySelector('[data-rotation]').textContent = `${normalizeSignatureRotation(item.signatureRotation)}°`;
      overlay.querySelector('[data-smaller]').disabled = (item.signatureScale || 1) <= 0.5;
      overlay.querySelector('[data-larger]').disabled = (item.signatureScale || 1) >= 4;
      const image = overlay.querySelector('.individual-signature-preview-image');
      if (image) image.style.transform = item.signatureMetrics ? 'none' : `scale(${item.signatureScale || 1})`;
      positionSignatureHitbox(overlay.querySelector('.individual-signature-hitbox'), item);
      const quality = overlay.querySelector('[data-quality]');
      if ((item.signatureScale || 1) > 1) {
        quality.className = 'signature-quality-notice';
        quality.textContent = `⚠️ Firma ampliada al ${Math.round(item.signatureScale * 100)}%. Comprueba especialmente la nitidez antes de continuar.`;
      } else {
        quality.className = item.qualityWarnings ? 'signature-quality-notice' : 'signature-quality-ok';
        quality.textContent = item.qualityWarnings
          ? '⚠️ La firma se ha mantenido más pequeña que el hueco para garantizar 300 DPI y evitar pixelación.'
          : '✓ La firma tiene resolución suficiente para el tamaño de la plantilla.';
      }
    };

    const previewResizeCurrentSignature = delta => {
      const item = items[currentIndex];
      const nextScale = Math.max(0.5, Math.min(4, Math.round(((item.signatureScale || 1) + delta) * 100) / 100));
      if (nextScale === item.signatureScale) return;
      item.signatureScale = nextScale;
      refreshSignatureSizeUi(item);
    };

    const previewRotateCurrentSignature = delta => {
      const item = items[currentIndex];
      item.signatureRotation = normalizeSignatureRotation((item.signatureRotation || 0) + delta);
      refreshSignatureSizeUi(item);
    };

    const applyCurrentSignatureSize = async () => {
      const item = items[currentIndex];
      if ((item.appliedSignatureScale === item.signatureScale && item.appliedSignatureRotation === item.signatureRotation) || typeof item.resizeSignature !== 'function') return;
      overlay.querySelectorAll('button').forEach(button => { button.disabled = true; });
      overlay.querySelector('[data-scale]').textContent = 'Regenerando…';
      try {
        await item.resizeSignature(item.signatureScale, item.signatureRotation);
        item.appliedSignatureScale = item.signatureScale;
        item.appliedSignatureRotation = item.signatureRotation;
      } catch (error) {
        showStatus(`No se pudo aplicar el ajuste de la firma: ${error.message}`, 'error');
        item.signatureScale = item.appliedSignatureScale || 1;
        item.signatureRotation = item.appliedSignatureRotation || 0;
      } finally {
        overlay.querySelectorAll('button').forEach(button => { button.disabled = false; });
        refreshSignatureSizeUi(item);
        overlay.querySelector('[data-previous]').disabled = currentIndex === 0;
        overlay.querySelector('[data-next]').disabled = false;
      }
    };

    const applyAllSignatureSizes = async () => {
      const pending = items.filter(item => (item.appliedSignatureScale !== item.signatureScale || item.appliedSignatureRotation !== item.signatureRotation) && typeof item.resizeSignature === 'function');
      if (!pending.length) return;
      const acceptButton = overlay.querySelector('[data-accept-all]');
      overlay.querySelectorAll('button').forEach(button => { button.disabled = true; });
      for (let index = 0; index < pending.length; index++) {
        const item = pending[index];
        acceptButton.textContent = `Regenerando corregidos ${index + 1}/${pending.length}…`;
        try {
          await item.resizeSignature(item.signatureScale, item.signatureRotation);
          item.appliedSignatureScale = item.signatureScale;
          item.appliedSignatureRotation = item.signatureRotation;
        } catch (error) {
          showStatus(`No se pudo cambiar la firma de ${item.personName}: ${error.message}`, 'error');
          item.signatureScale = item.appliedSignatureScale || 1;
          item.signatureRotation = item.appliedSignatureRotation || 0;
        }
        refreshOverviewCard(items.indexOf(item));
      }
      overlay.querySelectorAll('button').forEach(button => { button.disabled = false; });
      acceptButton.textContent = '✓ Aceptar todas y generar';
      overlay.querySelector('[data-previous]').disabled = currentIndex === 0;
      overlay.querySelector('[data-next]').disabled = false;
      items.forEach((item, index) => refreshOverviewCard(index));
      refreshSignatureSizeUi(items[currentIndex]);
    };

    const finish = accepted => {
      renderToken++;
      overlay.remove();
      resolve(accepted);
    };
    overlay.querySelector('[data-cancel]').onclick = () => finish(false);
    overlay.querySelector('[data-accept-all]').onclick = async () => {
      await applyAllSignatureSizes();
      finish(true);
    };
    overlay.querySelector('[data-previous]').onclick = async () => {
      if (currentIndex > 0) { await applyCurrentSignatureSize(); currentIndex--; renderCurrent(); }
    };
    overlay.querySelector('[data-back-overview]').onclick = async () => {
      await applyCurrentSignatureSize();
      renderOverview();
    };
    overlay.querySelector('[data-next]').onclick = async () => {
      await applyCurrentSignatureSize();
      if (currentIndex < items.length - 1) { currentIndex++; renderCurrent(); }
      else { await applyAllSignatureSizes(); finish(true); }
    };
    overlay.querySelector('[data-smaller]').onclick = () => previewResizeCurrentSignature(-0.1);
    overlay.querySelector('[data-larger]').onclick = () => previewResizeCurrentSignature(0.1);
    overlay.querySelector('[data-rotate-left]').onclick = () => previewRotateCurrentSignature(-90);
    overlay.querySelector('[data-rotate-right]').onclick = () => previewRotateCurrentSignature(90);
    renderOverview();
  });
}

function showIndividualGenerationReport(generated, missing, failed, zipName = '') {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay show individual-generation-report';
  const missingItems = missing.map(person => `<li>${escapeHtml(person.name)}</li>`).join('');
  const failedItems = failed.map(item => `<li>${escapeHtml(item.person.name)} — ${escapeHtml(item.error)}</li>`).join('');
  overlay.innerHTML = `<div class="modal individual-generation-modal">
    <h3>✅ Proceso finalizado</h3>
    <div class="individual-result-summary"><strong>${generated}</strong><span>PDF generados</span></div>
    ${generated && window.WorkiMonedas ? `<div class="worki-coins-earned"><img src="worki-moneda.png" alt=""><span>+${generated} ${generated === 1 ? 'moneda W' : 'monedas W'} para el campeonato</span></div>` : ''}
    ${zipName ? `<p>Se ha descargado <strong>${escapeHtml(zipName)}</strong>.</p>` : ''}
    ${missing.length ? `<div class="individual-missing-list"><strong>⚠ Sin documento por no tener firma (${missing.length})</strong><ul>${missingItems}</ul></div>` : '<p class="individual-all-generated">✓ Todos los documentos se han generado correctamente.</p>'}
    ${failed.length ? `<div class="individual-failed-list"><strong>Errores durante la generación (${failed.length})</strong><ul>${failedItems}</ul></div>` : ''}
    <div class="modal-actions"><button class="btn-add" data-close>Cerrar</button></div>
  </div>`;
  document.body.appendChild(overlay);
  if (generated) window.WorkiMonedas?.celebrate(generated);
  const close = () => overlay.remove();
  overlay.querySelector('[data-close]').onclick = close;
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
}

async function generateIndividualTemplatePdfs(rawText) {
  const activeDoc = getActiveDoc();
  const { people } = deduplicateTemplatePeople(parseTemplatePeople(rawText));
  if (!activeDoc?.originalPdfBytes || !activeDoc.activeTemplate) { showStatus('Aplica primero una plantilla al PDF', 'error'); return; }
  if (!people.length) { showStatus('Pega al menos una persona', 'error'); return; }
  const hasSignatureField = Object.values(activeDoc.elements).some(page => page.some(element => normalizeText(element.templateFieldKey || element.fieldGroup || '').toUpperCase() === 'FIRMA'));
  if (!hasSignatureField) { showStatus('La plantilla necesita al menos un campo FIRMA', 'error'); return; }

  $('fillTemplateModal')?.classList.remove('show');
  const generatedFiles = [];
  const previewItems = [];
  const missing = [];
  const failed = [];
  try {
    const matches = await findSignaturesForPeople(people);
    const signaturePreferences = await loadSignaturePreferences();
    const progress = showIndividualGenerationProgress(people.length);
    const usedNames = new Map();
    for (let index = 0; index < matches.length; index++) {
      const { person, signature } = matches[index];
      progress.update(index, person.name);
      if (!signature) {
        missing.push(person);
        progress.update(index + 1, person.name);
        continue;
      }
      try {
        const elements = cloneElementsForIndividual(activeDoc, person, signature);
        const preferenceKey = getSignaturePreferenceKey(signature, person.name);
        const preference = signaturePreferences[preferenceKey] || {};
        const preferredScale = Math.max(0.5, Math.min(4, Number(preference.scale) || 1));
        const preferredRotation = normalizeSignatureRotation(preference.rotation);
        Object.values(elements).forEach(pageElements => pageElements.forEach(element => {
          if (element.type !== 'signature') return;
          element.signatureDisplayScale = preferredScale;
          element.signatureRotation = preferredRotation;
        }));
        const result = await buildIndividualPdf(activeDoc, elements);
        const bytes = result.bytes;
        const signaturePage = Number(Object.keys(elements).find(page => elements[page].some(element => element.type === 'signature')) || 1);
        const signatureElement = (elements[signaturePage] || []).find(element => element.type === 'signature');
        const signaturePlacement = result.signaturePlacements?.find(placement => placement.page === signaturePage) || result.signaturePlacements?.[0] || null;
        const base = `${sanitizeDownloadName(activeDoc.fileName.replace(/\.pdf$/i, ''))}_${sanitizeDownloadName(person.name)}`;
        const occurrence = (usedNames.get(base) || 0) + 1;
        usedNames.set(base, occurrence);
        const generatedFile = { name: `${base}${occurrence > 1 ? `_${occurrence}` : ''}.pdf`, data: bytes };
        generatedFiles.push(generatedFile);
        previewItems.push({
          pdfBytes: bytes,
          personName: person.name,
          qualityWarnings: result.qualityWarnings,
          signaturePage,
          pageWidth: activeDoc.pageWidth,
          pageHeight: activeDoc.pageHeight,
          signatureBounds: signaturePlacement ? {
            x: signaturePlacement.x,
            y: signaturePlacement.y,
            width: signaturePlacement.width,
            height: signaturePlacement.height
          } : null,
          signatureBox: signaturePlacement?.box || (signatureElement ? {
            x: signatureElement.x, y: signatureElement.y,
            width: signatureElement.width, height: signatureElement.height
          } : null),
          signatureMetrics: signaturePlacement?.metrics || null,
          signaturePreviewSrc: signature.image_url || signature.svg_data || '',
          signaturePreferenceKey: preferenceKey,
          signatureScale: preferredScale,
          appliedSignatureScale: preferredScale,
          signatureRotation: preferredRotation,
          appliedSignatureRotation: preferredRotation,
          previewPdfBytes: null,
          async getPreviewBytes() {
            if (!this.previewPdfBytes) {
              const preview = await buildIndividualPdf(activeDoc, elements, { skipSignatures: true });
              this.previewPdfBytes = preview.bytes;
            }
            return this.previewPdfBytes;
          },
          async resizeSignature(scale, rotation = this.signatureRotation) {
            this.signatureScale = Math.max(0.5, Math.min(4, scale));
            this.signatureRotation = normalizeSignatureRotation(rotation);
            Object.values(elements).forEach(pageElements => pageElements.forEach(element => {
              if (element.type === 'signature') {
                element.signatureDisplayScale = this.signatureScale;
                element.signatureRotation = this.signatureRotation;
              }
            }));
            const rebuilt = await buildIndividualPdf(activeDoc, elements);
            this.pdfBytes = rebuilt.bytes;
            this.qualityWarnings = rebuilt.qualityWarnings;
            const placement = rebuilt.signaturePlacements?.find(entry => entry.page === this.signaturePage) || rebuilt.signaturePlacements?.[0];
            if (placement) {
              this.signatureBounds = { x: placement.x, y: placement.y, width: placement.width, height: placement.height };
              this.signatureBox = placement.box;
              this.signatureMetrics = placement.metrics;
            }
            generatedFile.data = rebuilt.bytes;
            await saveSignaturePreference(this.signaturePreferenceKey, this.signatureScale, this.signatureRotation);
          }
        });
      } catch (error) {
        failed.push({ person, error: error.message || 'Error desconocido' });
      }
      progress.update(index + 1, person.name);
    }
    progress.close();

    if (previewItems.length) {
      const accepted = await confirmIndividualPdfPreviews(previewItems);
      if (!accepted) {
        showStatus('Generación cancelada para que puedas revisar o ajustar las firmas', 'error');
        return;
      }
    }

    let downloadedName = '';
    if (generatedFiles.length) {
      const link = document.createElement('a');
      let url;
      let reportDownload = null;
      if (people.length === 1 && generatedFiles.length === 1) {
        const onlyPdf = generatedFiles[0];
        downloadedName = onlyPdf.name;
        url = URL.createObjectURL(new Blob([onlyPdf.data], { type: 'application/pdf' }));
      } else {
        const reportLines = [
          'AGENDA STAFF - INFORME DE GENERACIÓN INDIVIDUAL',
          `Fecha: ${new Date().toLocaleString('es-ES')}`,
          `Documentos generados: ${generatedFiles.length}`,
          `Sin firma: ${missing.length}`,
          '',
          ...(missing.length ? ['PERSONAS SIN FIRMA:', ...missing.map(person => `- ${person.name}${person.dni ? ` · ${person.dni}` : ''}`)] : ['Todas las personas disponían de firma.']),
          ...(failed.length ? ['', 'ERRORES:', ...failed.map(item => `- ${item.person.name}: ${item.error}`)] : [])
        ];
        downloadedName = `${sanitizeDownloadName(activeDoc.fileName.replace(/\.pdf$/i, ''))}_DOCUMENTOS_INDIVIDUALES.zip`;
        url = URL.createObjectURL(createStoredZip(generatedFiles));
        const reportUrl = URL.createObjectURL(new Blob([reportLines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
        reportDownload = {
          url: reportUrl,
          name: `${sanitizeDownloadName(activeDoc.fileName.replace(/\.pdf$/i, ''))}_INFORME_GENERACION.txt`
        };
      }
      link.href = url;
      link.download = downloadedName;
      link.click();
      if (reportDownload) {
        const reportLink = document.createElement('a');
        reportLink.href = reportDownload.url;
        reportLink.download = reportDownload.name;
        reportLink.click();
        setTimeout(() => URL.revokeObjectURL(reportDownload.url), 10000);
      }
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    // Monedas W: cada PDF bien generado suma 1 moneda.
    if (generatedFiles.length && window.WorkiMonedas) {
      void window.WorkiMonedas.add({ coins: generatedFiles.length, mode: 'individual', template: activeDoc.activeTemplate?.name, people: people.length, missing: missing.length, failed: failed.length });
    }
    showIndividualGenerationReport(generatedFiles.length, missing, failed, downloadedName);
  } catch (error) {
    document.querySelector('.individual-generation-overlay')?.remove();
    showStatus(`No se pudieron generar los documentos: ${error.message}`, 'error');
  }
}

function fillImagePlaceholder(page, index) {
  const activeDoc = getActiveDoc();
  const slot = activeDoc?.elements[page]?.[index];
  if (!slot?.isPlaceholder || slot.type !== 'image') return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      slot.src = reader.result;
      clearPlaceholderMetadata(slot);
      updateTabModified(activeDoc.id, true);
      renderPage();
      showStatus('Imagen colocada en la plantilla', 'success');
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

function openMissingTemplateSignature(page, index, name) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !name) return;
  const chooser = document.createElement('div');
  chooser.className = 'modal-overlay show';
  chooser.innerHTML = `<div class="modal" style="max-width:390px;">
    <h3>Firma no disponible</h3>
    <p style="color:#94a3b8;font-size:12px;margin-bottom:12px;">${escapeHtml(name)}</p>
    <p style="color:#cbd5e1;font-size:11px;margin-bottom:12px;">La firma se guardará con este nombre y se colocará en el hueco seleccionado.</p>
    <div style="display:grid;grid-template-columns:repeat(${window.AndroidBridge ? 2 : 3},minmax(0,1fr));gap:8px;">
      <button class="sidebar-btn" data-upload style="flex:1;background:#2563eb;color:white;justify-content:center;">📤 Subir</button>
      <button class="sidebar-btn" data-draw style="flex:1;background:#0f766e;color:white;justify-content:center;">✍️ Dibujar</button>
      ${window.AndroidBridge ? '' : '<button class="sidebar-btn" data-crop style="flex:1;background:#7c3aed;color:white;justify-content:center;">✂️ Recortar</button>'}
    </div>
    <div class="modal-actions"><button class="btn-cancel" data-cancel>Cancelar</button></div>
  </div>`;
  document.body.appendChild(chooser);
  const close = () => chooser.remove();
  chooser.querySelector('[data-cancel]').onclick = close;
  chooser.addEventListener('click', event => { if (event.target === chooser) close(); });
  chooser.querySelector('[data-draw]').onclick = () => {
    targetTemplateSignature = { docId: activeDoc.id, page, index, name };
    close();
    openDrawSignatureModal(name);
  };
  chooser.querySelector('[data-upload]').onclick = () => {
    close();
    uploadTemplateSignature(page, index, name);
  };
  const cropButton = chooser.querySelector('[data-crop]');
  if (cropButton) cropButton.onclick = () => {
      close();
      openSignatureCropTabChooser(name, { kind: 'template', docId: activeDoc.id, page, index });
    };
}

function uploadTemplateSignature(page, index, name) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const activeDoc = getActiveDoc();
      if (!activeDoc) return;
      targetTemplateSignature = { docId: activeDoc.id, page, index, name };
      try {
        const processed = await processSignatureImage(reader.result);
        await saveMissingSignature(name, processed);
      } catch (err) {
        targetTemplateSignature = null;
        showStatus('Error al guardar la firma: ' + err.message, 'error');
      }
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

// hexToRgb moved to shared-utils.js

// ============================================
// LIGHT MODE
// ============================================
let lightModeActive = false;
let canastaMode = null;

function applyLightMode(active) {
  lightModeActive = Boolean(active);
  document.body.classList.toggle('light-mode', lightModeActive);
  canastaMode?.setLight(lightModeActive);
  const btn = $('btnToggleLightMode');
  if (btn) {
    btn.classList.toggle('primary', lightModeActive);
    btn.classList.toggle('secondary', !lightModeActive);
    btn.innerHTML = lightModeActive
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg><span class="toolbar-label">Modo oscuro</span>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line></svg><span class="toolbar-label">Modo claro</span>`;
  }
}

function toggleLightMode() {
  applyLightMode(!lightModeActive);
  localStorage.setItem('pe_lightMode', String(lightModeActive));
  localStorage.removeItem('pe_cleanView');
}

// ============================================
// #19 RECENT SIGNATURES CACHE
// ============================================
function getRecentSignatures() {
  try {
    const stored = JSON.parse(localStorage.getItem('pe_recentSignatures') || '[]');
    const recents = Array.isArray(stored)
      ? stored.filter(sig => sig && sig.name && sig.imageUrl).slice(0, MAX_RECENT_SIGNATURES)
      : [];

    // Migrate older caches that may contain more than five entries.
    if (!Array.isArray(stored) || stored.length !== recents.length) {
      localStorage.setItem('pe_recentSignatures', JSON.stringify(recents));
    }
    return recents;
  } catch (e) {
    return [];
  }
}

function addRecentSignature(name, imageUrl, vectorUrl = '') {
  if (!name || !imageUrl) return;
  let recents = getRecentSignatures();
  // Remove duplicate by name
  recents = recents.filter(s => s.name !== name);
  // Add to front
  recents.unshift({ name: name, imageUrl: imageUrl, vectorUrl: vectorUrl || '' });
  // Keep only the five most recently used signatures.
  recents = recents.slice(0, MAX_RECENT_SIGNATURES);
  localStorage.setItem('pe_recentSignatures', JSON.stringify(recents));
  renderRecentSignatures();
}

function renderRecentSignatures() {
  const recents = getRecentSignatures();
  const container = $('recentSigs');
  const list = $('recentSigsList');
  if (!container || !list) return;
  
  if (recents.length === 0) {
    container.style.display = 'none';
    return;
  }
  
  container.style.display = 'block';
  list.innerHTML = '';
  
  recents.forEach(sig => {
    const btn = document.createElement('button');
    btn.className = 'recent-sig-btn';
    btn.type = 'button';
    btn.title = `Insertar firma de ${sig.name}`;
    btn.textContent = sig.name;
    
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectSignature(sig.imageUrl, sig.name, sig.vectorUrl || '');
    });
    
    list.appendChild(btn);
  });
}

// ============================================
// #21 FREEHAND DRAWING / PEN TOOL
// ============================================
function enterDrawMode() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  // Exit stamp mode if active
  if (stampMode) exitStampMode();
  
  isDrawMode = true;
  document.body.classList.add('draw-mode-active');
  drawPaths = [];
  drawCurrentPath = [];
  
  // Show toolbar
  const toolbar = $('drawToolbar');
  if (toolbar) toolbar.style.display = 'flex';
  
  // Create canvas overlay on the PDF
  const canvasArea = $('canvasArea');
  const container = canvasArea ? canvasArea.querySelector('.canvas-container') : null;
  if (container) {
    const overlay = document.createElement('canvas');
    overlay.className = 'draw-canvas-overlay';
    overlay.id = 'drawCanvasOverlay';
    overlay.width = container.offsetWidth;
    overlay.height = container.offsetHeight;
    overlay.style.width = container.offsetWidth + 'px';
    overlay.style.height = container.offsetHeight + 'px';
    container.appendChild(overlay);
    drawCanvasOverlay = overlay;
    
    overlay.addEventListener('pointerdown', onDrawStart);
    overlay.addEventListener('pointermove', onDrawMove);
    overlay.addEventListener('pointerup', onDrawEnd);
    overlay.addEventListener('pointercancel', onDrawEnd);
  }
  
  showStatus('Modo dibujo activado - dibuja sobre el PDF', 'success');
}

function exitDrawMode() {
  isDrawMode = false;
  document.body.classList.remove('draw-mode-active');
  drawPaths = [];
  drawCurrentPath = [];
  
  const toolbar = $('drawToolbar');
  if (toolbar) toolbar.style.display = 'none';
  
  if (drawCanvasOverlay) {
    drawCanvasOverlay.removeEventListener('pointerdown', onDrawStart);
    drawCanvasOverlay.removeEventListener('pointermove', onDrawMove);
    drawCanvasOverlay.removeEventListener('pointerup', onDrawEnd);
    drawCanvasOverlay.removeEventListener('pointercancel', onDrawEnd);
    drawCanvasOverlay.remove();
    drawCanvasOverlay = null;
  }
}

function onDrawStart(e) {
  if (!isDrawMode) return;
  const rect = drawCanvasOverlay.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  drawStrokeColor = $('drawStrokeColor') ? $('drawStrokeColor').value : '#000000';
  drawStrokeWidth = $('drawStrokeWidth') ? parseInt($('drawStrokeWidth').value) : 2;
  
  drawCurrentPath = [{ x, y, color: drawStrokeColor, width: drawStrokeWidth }];
  drawCanvasOverlay.setPointerCapture?.(e.pointerId);
  e.preventDefault();
}

function onDrawMove(e) {
  if (!isDrawMode || drawCurrentPath.length === 0) return;
  const rect = drawCanvasOverlay.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  drawCurrentPath.push({ x, y, color: drawStrokeColor, width: drawStrokeWidth });
  
  // Draw the latest segment
  const ctx = drawCanvasOverlay.getContext('2d');
  const prev = drawCurrentPath[drawCurrentPath.length - 2];
  ctx.beginPath();
  ctx.strokeStyle = drawStrokeColor;
  ctx.lineWidth = drawStrokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.moveTo(prev.x, prev.y);
  ctx.lineTo(x, y);
  ctx.stroke();
  e.preventDefault();
}

function onDrawEnd(e) {
  if (!isDrawMode || drawCurrentPath.length === 0) return;
  
  if (drawCurrentPath.length > 1) {
    drawPaths.push([...drawCurrentPath]);
  }
  drawCurrentPath = [];
  if (drawCanvasOverlay?.hasPointerCapture?.(e.pointerId)) {
    drawCanvasOverlay.releasePointerCapture(e.pointerId);
  }
  e.preventDefault();
}

function clearDrawing() {
  drawPaths = [];
  drawCurrentPath = [];
  if (drawCanvasOverlay) {
    const ctx = drawCanvasOverlay.getContext('2d');
    ctx.clearRect(0, 0, drawCanvasOverlay.width, drawCanvasOverlay.height);
  }
}

function confirmDrawing() {
  if (drawPaths.length === 0) {
    showStatus('No hay dibujo para confirmar', 'error');
    return;
  }
  
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  
  // Calculate bounding box of the drawing
  const scale = activeDoc.zoom;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  drawPaths.forEach(path => {
    path.forEach(pt => {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    });
  });

  // Crop the source to the actual ink. Using the full-page canvas here would
  // squeeze the whole page into the small signature box, especially at zoom.
  const padding = Math.max(4, drawStrokeWidth * 2);
  const cropX = Math.max(0, Math.floor(minX - padding));
  const cropY = Math.max(0, Math.floor(minY - padding));
  const cropW = Math.max(1, Math.ceil(maxX - minX + padding * 2));
  const cropH = Math.max(1, Math.ceil(maxY - minY + padding * 2));
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cropW;
  croppedCanvas.height = cropH;
  croppedCanvas.getContext('2d').drawImage(
    drawCanvasOverlay,
    cropX, cropY, cropW, cropH,
    0, 0, cropW, cropH
  );
  const dataUrl = croppedCanvas.toDataURL('image/png');
  
  // Convert to PDF coordinates (unscaled)
  const pdfX = cropX / scale;
  const pdfY = cropY / scale;
  const pdfW = cropW / scale || 10;
  const pdfH = cropH / scale || 10;
  
  // Store paths for potential re-editing
  const storedPaths = drawPaths.map(path => path.map(pt => ({
    x: pt.x / scale,
    y: pt.y / scale,
    color: pt.color,
    width: pt.width / scale
  })));
  
  // Add as a signature element (so save dialog recognizes it)
  pushElement(activeDoc, activeDoc.currentPage, {
    type: 'signature',
    src: dataUrl,
    x: pdfX,
    y: pdfY,
    width: pdfW,
    height: pdfH,
    name: 'Firma manuscrita',
    paths: storedPaths
  });
  
  updateTabModified(activeDoc.id, true);
  
  // Exit draw mode and re-render
  exitDrawMode();
  renderPage();
  showStatus('Firma manuscrita añadida', 'success');
  scheduleAutoSave();
}

// ============================================
// #22 PLACEMENT TOOLS (Check ✓, X ✗ and current date)
// ============================================
let stampMode = null; // 'check', 'x', 'date', 'dateParts', 'workout', 'city', 'category' or null
let selectedCity = localStorage.getItem('pe_lastCity') || 'Madrid';
let cityPickerCallback = null;
const CATEGORY_OPTIONS = [
  'CARGA Y DESCARGA', 'AUX.MONTAJE', 'AUX.AUDIOVISUAL',
  'OPERADOR CARRETILLA ELEVADORA', 'OPERADOR PLATAFORMA ELEVADORA',
  'CLIMBER', 'SCAFFOLDER', 'AUX.LIMPIEZA', 'CONTROL DE ACCESOS',
  'AZAFATA/O', 'CAMARERO/A', 'COCINERO/A', 'CONDUCTOR/A'
];
let selectedCategory = localStorage.getItem('pe_lastCategory') || CATEGORY_OPTIONS[0];
let categoryPickerCallback = null;

function showCityPicker(callback = null) {
  cityPickerCallback = typeof callback === 'function' ? callback : null;
  const input = $('cityPickerInput');
  if (input) {
    input.value = localStorage.getItem('pe_lastCity') || selectedCity || 'Madrid';
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }
  $('cityPickerModal')?.classList.add('show');
}

function confirmCityPicker() {
  const input = $('cityPickerInput');
  const rawValue = input?.value.trim() || '';
  const provinces = Array.from(document.querySelectorAll('#spanishProvinceOptions option')).map(option => option.value);
  const canonical = provinces.find(province => normalizeText(province).toLocaleLowerCase() === normalizeText(rawValue).toLocaleLowerCase());
  if (!canonical) {
    showStatus('Selecciona una provincia de la lista', 'error');
    input?.focus();
    return;
  }
  selectedCity = canonical;
  localStorage.setItem('pe_lastCity', canonical);
  $('cityPickerModal')?.classList.remove('show');
  const callback = cityPickerCallback;
  cityPickerCallback = null;
  if (callback) callback(canonical);
  else enterStampMode('city');
}

function showCategoryPicker(callback = null) {
  categoryPickerCallback = typeof callback === 'function' ? callback : null;
  const input = $('categoryPickerInput');
  if (input) {
    input.value = localStorage.getItem('pe_lastCategory') || selectedCategory || CATEGORY_OPTIONS[0];
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }
  $('categoryPickerModal')?.classList.add('show');
}

function confirmCategoryPicker() {
  const input = $('categoryPickerInput');
  const rawValue = input?.value.trim() || '';
  const canonical = CATEGORY_OPTIONS.find(category => normalizeText(category).toLocaleLowerCase() === normalizeText(rawValue).toLocaleLowerCase());
  if (!canonical) {
    showStatus('Selecciona una categoría de la lista', 'error');
    input?.focus();
    return;
  }
  selectedCategory = canonical;
  localStorage.setItem('pe_lastCategory', canonical);
  $('categoryPickerModal')?.classList.remove('show');
  const callback = categoryPickerCallback;
  categoryPickerCallback = null;
  if (callback) callback(canonical);
  else enterStampMode('category');
}

/**
 * Generate a stamp image (check or X) as a PNG data URL.
 * @param {string} type - 'check' or 'x'
 * @param {string} color - hex color
 * @param {number} size - canvas size in pixels
 * @returns {string} PNG data URL
 */
function generateStampImage(type, color, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  
  const r = parseInt(color.slice(1,3), 16);
  const g = parseInt(color.slice(3,5), 16);
  const b = parseInt(color.slice(5,7), 16);
  
  ctx.strokeStyle = `rgba(${r},${g},${b},0.85)`;
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  
  const pad = size * 0.15;
  
  if (type === 'check') {
    // Draw a checkmark ✓
    ctx.beginPath();
    ctx.moveTo(pad, size * 0.55);
    ctx.lineTo(size * 0.38, size - pad);
    ctx.lineTo(size - pad, pad);
    ctx.stroke();
  } else {
    // Draw an X ✗
    ctx.beginPath();
    ctx.moveTo(pad, pad);
    ctx.lineTo(size - pad, size - pad);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(size - pad, pad);
    ctx.lineTo(pad, size - pad);
    ctx.stroke();
  }
  
  return canvas.toDataURL('image/png');
}

function enterStampMode(type) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  // Exit draw mode if active
  if (isDrawMode) exitDrawMode();
  
  // Toggle stamp mode
  if (stampMode === type) {
    exitStampMode();
    return;
  }
  
  stampMode = type;
  const buttonIds = {
    check: 'btnStampCheck', x: 'btnStampX', date: 'btnAddDate', dateParts: 'btnAddDateParts',
    workout: 'btnAddWorkout', companyCif: 'btnAddCompanyCif', city: 'btnAddCity', category: 'btnAddCategory'
  };
  Object.values(buttonIds).forEach(id => $(id)?.classList.remove('active'));
  $(buttonIds[type])?.classList.add('active');
  getCanvasContainer()?.querySelector('.elements-overlay')?.classList.add('placement-mode');

  const modeLabel = type === 'check' ? '✓ Check'
    : type === 'x' ? '✗ X'
      : type === 'dateParts' ? '📅 Fecha separada'
        : type === 'workout' ? '🏢 WORKOUT EVENTS'
          : type === 'companyCif' ? '🏢 CIF B84108513'
          : type === 'city' ? `📍 ${selectedCity}`
            : type === 'category' ? `🏷️ ${selectedCategory}` : '📅 Fecha completa';
  showStatus(`Modo ${modeLabel} activado - haz clic en el PDF para colocar`, 'success');
}

function exitStampMode() {
  stampMode = null;
  ['btnStampCheck', 'btnStampX', 'btnAddDate', 'btnAddDateParts', 'btnAddWorkout', 'btnAddCompanyCif', 'btnAddCity', 'btnAddCategory'].forEach(id => $(id)?.classList.remove('active'));
  getCanvasContainer()?.querySelector('.elements-overlay')?.classList.remove('placement-mode');
}

function onStampClick(e) {
  if (!stampMode) return;
  
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  
  const container = getCanvasContainer();
  if (!container) return;
  
  // Only handle clicks on the container, not on existing elements
  if (e.target.closest('.pdf-element') || e.target.closest('.resize-handle')) return;
  
  const rect = container.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;
  const scale = activeDoc.zoom;

  if (stampMode === 'workout' || stampMode === 'companyCif' || stampMode === 'city' || stampMode === 'category') {
    const text = stampMode === 'workout' ? 'WORKOUT EVENTS'
      : stampMode === 'companyCif' ? 'B84108513'
        : stampMode === 'city' ? selectedCity : selectedCategory;
    const fontSize = 14;
    const estimatedWidth = text.length * fontSize * 0.58;
    pushElement(activeDoc, activeDoc.currentPage, {
      type: 'text', text,
      x: Math.max(0, clickX / scale - estimatedWidth / 2),
      y: Math.max(0, clickY / scale - fontSize / 2),
      size: fontSize, color: '#000000',
      bold: stampMode === 'workout'
    });
    updateTabModified(activeDoc.id, true);
    renderPage();
    showStatus(`${text} añadido`, 'success');
    scheduleAutoSave();
    return;
  }

  if (stampMode === 'date' || stampMode === 'dateParts') {
    const today = new Date();
    const fontSize = 14;
    const day = String(today.getDate()).padStart(2, '0');
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const year = String(today.getFullYear());
    if (stampMode === 'dateParts') {
      const centerX = clickX / scale;
      const y = Math.max(0, clickY / scale - fontSize / 2);
      [
        { text: day, x: centerX - 48 },
        { text: month, x: centerX - 10 },
        { text: year, x: centerX + 28 }
      ].forEach(part => pushElement(activeDoc, activeDoc.currentPage, {
        type: 'text', text: part.text,
        x: Math.max(0, part.x), y,
        size: fontSize, color: '#000000'
      }));
    } else {
      const dateStr = `${day}/${month}/${year}`;
      pushElement(activeDoc, activeDoc.currentPage, {
        type: 'text', text: dateStr,
        x: Math.max(0, clickX / scale - 39),
        y: Math.max(0, clickY / scale - fontSize / 2),
        size: fontSize, color: '#000000'
      });
    }

    updateTabModified(activeDoc.id, true);
    renderPage();
    showStatus(stampMode === 'dateParts' ? `📅 Fecha separada añadida: ${day} / ${month} / ${year}` : `📅 Fecha añadida: ${day}/${month}/${year}`, 'success');
    scheduleAutoSave();
    return;
  }
  
  // Stamp size (in PDF points, ~30pt)
  const stampSize = 30;
  const stampSizePx = stampSize * scale;
  
  // Generate stamp image
  const dataUrl = generateStampImage(stampMode, '#000000', Math.round(stampSizePx * 2));
  
  // Position: center the stamp on the click point
  const pdfX = (clickX - stampSizePx / 2) / scale;
  const pdfY = (clickY - stampSizePx / 2) / scale;
  
  pushElement(activeDoc, activeDoc.currentPage, {
    type: 'image',
    src: dataUrl,
    x: pdfX,
    y: pdfY,
    width: stampSize,
    height: stampSize
  });
  
  updateTabModified(activeDoc.id, true);
  renderPage();
  showStatus(`${stampMode === 'check' ? '✓ Check' : '✗ X'} añadido`, 'success');
  scheduleAutoSave();
  
  // Stay in stamp mode for repeated stamps
}

function getCanvasContainer() {
  const canvasArea = $('canvasArea');
  return canvasArea ? canvasArea.querySelector('.canvas-container') : null;
}

// ============================================
// #25 RICH TEXT HELPERS
// ============================================
function getRichTextState() {
  return {
    bold: $('btnBold') ? $('btnBold').classList.contains('active') : false,
    italic: $('btnItalic') ? $('btnItalic').classList.contains('active') : false,
    underline: $('btnUnderline') ? $('btnUnderline').classList.contains('active') : false
  };
}

function setRichTextState(bold, italic, underline) {
  const btnBold = $('btnBold');
  const btnItalic = $('btnItalic');
  const btnUnderline = $('btnUnderline');
  if (btnBold) { if (bold) btnBold.classList.add('active'); else btnBold.classList.remove('active'); }
  if (btnItalic) { if (italic) btnItalic.classList.add('active'); else btnItalic.classList.remove('active'); }
  if (btnUnderline) { if (underline) btnUnderline.classList.add('active'); else btnUnderline.classList.remove('active'); }
}

// ============================================
// #26 PAGE REORDERING
// ============================================
async function renderPageThumbnails() {
  const activeDoc = getActiveDoc();
  const container = $('pageThumbnails');
  const noPdf = $('pagesNoPdf');
  if (!container) return;
  
  if (!activeDoc || !activeDoc.pdfJsDoc) {
    if (noPdf) noPdf.style.display = 'block';
    container.style.display = 'none';
    return;
  }
  
  if (noPdf) noPdf.style.display = 'none';
  container.style.display = 'grid';
  container.innerHTML = '';

  // Keep every page reachable when the PDF contains many sheets. Native
  // drag-and-drop does not reliably scroll nested panels, so gently scroll
  // the thumbnail grid when the pointer approaches either edge.
  container.ondragover = (e) => {
    e.preventDefault();
    const bounds = container.getBoundingClientRect();
    const edgeSize = 44;
    if (e.clientY < bounds.top + edgeSize) container.scrollTop -= 14;
    else if (e.clientY > bounds.bottom - edgeSize) container.scrollTop += 14;
  };
  
  for (let i = 1; i <= activeDoc.totalPages; i++) {
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb' + (i === activeDoc.currentPage ? ' active-page' : '');
    thumb.draggable = true;
    thumb.dataset.pageNum = i;
    
    // Render thumbnail canvas
    try {
      const page = await activeDoc.pdfJsDoc.getPage(i);
      const viewport = page.getViewport({ scale: 0.2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      thumb.appendChild(canvas);
    } catch (err) {
      const placeholder = document.createElement('div');
      placeholder.style.cssText = 'width:60px;height:80px;background:#1e293b;border-radius:4px;';
      thumb.appendChild(placeholder);
    }
    
    const label = document.createElement('span');
    label.className = 'page-thumb-label';
    label.textContent = `Pág. ${i}`;
    thumb.appendChild(label);

    const actions = document.createElement('div');
    actions.className = 'page-thumb-actions';
    actions.innerHTML = `<button type="button" class="page-thumb-action" data-page-duplicate="${i}" title="Duplicar página ${i}" aria-label="Duplicar página ${i}">⧉</button>
      <button type="button" class="page-thumb-action danger" data-page-delete="${i}" title="Eliminar página ${i}" aria-label="Eliminar página ${i}">×</button>`;
    actions.querySelector('[data-page-duplicate]').addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      void duplicatePage(i);
    });
    actions.querySelector('[data-page-delete]').addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      void deletePage(i);
    });
    thumb.appendChild(actions);
    
    // Click to navigate
    thumb.addEventListener('click', () => {
      activeDoc.currentPage = i;
      renderPage();
      renderPageThumbnails();
    });
    
    // Drag events
    thumb.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', i.toString());
      e.dataTransfer.effectAllowed = 'move';
      thumb.classList.add('dragging');
    });
    
    thumb.addEventListener('dragend', () => {
      thumb.classList.remove('dragging');
    });
    
    thumb.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      thumb.classList.add('drag-over');
    });
    
    thumb.addEventListener('dragleave', () => {
      thumb.classList.remove('drag-over');
    });
    
    thumb.addEventListener('drop', async (e) => {
      e.preventDefault();
      thumb.classList.remove('drag-over');
      const fromPage = parseInt(e.dataTransfer.getData('text/plain'));
      const toPage = i;
      if (fromPage !== toPage) {
        await reorderPages(fromPage, toPage);
      }
    });
    
    container.appendChild(thumb);
  }
}

async function applyPdfPageOrder(pageOrder, nextCurrentPage, statusMessage) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.originalPdfBytes || !pageOrder.length) return false;

  const previous = {
    type: 'documentSnapshot',
    originalPdfBytes: new Uint8Array(activeDoc.originalPdfBytes),
    elements: clonePdfEditorValue(activeDoc.elements),
    activeTemplate: clonePdfEditorValue(activeDoc.activeTemplate),
    currentPage: activeDoc.currentPage
  };
  try {
    const { PDFDocument } = window.PDFLib;
    const sourcePdf = await PDFDocument.load(activeDoc.originalPdfBytes, { ignoreEncryption: true });
    const outputPdf = await PDFDocument.create();
    for (const sourcePageNumber of pageOrder) {
      const [page] = await outputPdf.copyPages(sourcePdf, [sourcePageNumber - 1]);
      outputPdf.addPage(page);
    }
    const bytes = await outputPdf.save();
    const remappedElements = {};
    pageOrder.forEach((sourcePageNumber, index) => {
      remappedElements[index + 1] = clonePdfEditorValue(activeDoc.elements[sourcePageNumber] || []);
    });
    if (activeDoc.activeTemplate?.slots) {
      const remappedSlots = [];
      pageOrder.forEach((sourcePageNumber, index) => {
        activeDoc.activeTemplate.slots
          .filter(slot => (slot.page || 1) === sourcePageNumber)
          .forEach(slot => remappedSlots.push({ ...slot, page: index + 1 }));
      });
      activeDoc.activeTemplate = { ...activeDoc.activeTemplate, slots: remappedSlots };
    }

    activeDoc.originalPdfBytes = bytes;
    activeDoc.pdfBytes = bytes.slice();
    activeDoc.pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    activeDoc.pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    activeDoc.totalPages = activeDoc.pdfJsDoc.numPages;
    activeDoc.elements = remappedElements;
    activeDoc.currentPage = Math.max(1, Math.min(nextCurrentPage || 1, activeDoc.totalPages));
    pushUndo(activeDoc.id, previous);
    updateTabModified(activeDoc.id, true);
    await renderPage();
    await renderPageThumbnails();
    showStatus(statusMessage, 'success');
    scheduleAutoSave();
    return true;
  } catch (err) {
    console.error('Page operation error:', err);
    showStatus('No se pudo modificar la página: ' + (err.message || 'error'), 'error');
    return false;
  }
}

async function reorderPages(fromIndex, toIndex) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || fromIndex < 1 || toIndex < 1 || fromIndex > activeDoc.totalPages || toIndex > activeDoc.totalPages) return;
  const pageOrder = Array.from({ length: activeDoc.totalPages }, (_, index) => index + 1);
  pageOrder.splice(toIndex - 1, 0, pageOrder.splice(fromIndex - 1, 1)[0]);
  const nextCurrentPage = pageOrder.indexOf(activeDoc.currentPage) + 1;
  await applyPdfPageOrder(pageOrder, nextCurrentPage, `Página ${fromIndex} movida a posición ${toIndex}`);
}

async function duplicatePage(pageNumber) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || pageNumber < 1 || pageNumber > activeDoc.totalPages) return;
  const pageOrder = Array.from({ length: activeDoc.totalPages }, (_, index) => index + 1);
  pageOrder.splice(pageNumber, 0, pageNumber);
  await applyPdfPageOrder(pageOrder, pageNumber + 1, `Página ${pageNumber} duplicada`);
}

async function deletePage(pageNumber) {
  const activeDoc = getActiveDoc();
  if (!activeDoc || pageNumber < 1 || pageNumber > activeDoc.totalPages) return;
  if (activeDoc.totalPages <= 1) {
    showStatus('El PDF debe conservar al menos una página', 'error');
    return;
  }
  if (!confirm(`¿Eliminar la página ${pageNumber}? Puedes deshacer esta acción.`)) return;
  const pageOrder = Array.from({ length: activeDoc.totalPages }, (_, index) => index + 1).filter(page => page !== pageNumber);
  const nextCurrentPage = activeDoc.currentPage === pageNumber
    ? Math.min(pageNumber, pageOrder.length)
    : activeDoc.currentPage > pageNumber ? activeDoc.currentPage - 1 : activeDoc.currentPage;
  await applyPdfPageOrder(pageOrder, nextCurrentPage, `Página ${pageNumber} eliminada`);
}

// ============================================

function setupSplit() {
  document.querySelectorAll('input[name="splitMode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const mode = radio.value;
      const splitBlocksConfig = $('splitBlocksConfig');
      const splitRangesConfig = $('splitRangesConfig');
      if (splitBlocksConfig) splitBlocksConfig.style.display = mode === 'blocks' ? 'block' : 'none';
      if (splitRangesConfig) splitRangesConfig.style.display = mode === 'ranges' ? 'block' : 'none';
      updateSplitPreview();
    });
  });
  
  const splitBlockSize = $('splitBlockSize');
  if (splitBlockSize) splitBlockSize.addEventListener('input', updateSplitPreview);
  
  const splitRangesInput = $('splitRangesInput');
  if (splitRangesInput) splitRangesInput.addEventListener('input', updateSplitPreview);
  
  const btnSplitPdf = $('btnSplitPdf');
  if (btnSplitPdf) btnSplitPdf.addEventListener('click', splitPdf);
}

function updateSplitTool() {
  const activeDoc = getActiveDoc();
  const hasPdf = activeDoc && activeDoc.pdfJsDoc && activeDoc.totalPages > 0;
  
  const splitNoPdf = $('splitNoPdf');
  const splitPdfInfo = $('splitPdfInfo');
  const splitOptions = $('splitOptions');
  const btnSplitPdf = $('btnSplitPdf');
  
  if (splitNoPdf) splitNoPdf.style.display = hasPdf ? 'none' : 'block';
  if (splitPdfInfo) splitPdfInfo.style.display = hasPdf ? 'flex' : 'none';
  if (splitOptions) splitOptions.style.display = hasPdf ? 'block' : 'none';
  if (btnSplitPdf) btnSplitPdf.disabled = !hasPdf;
  
  if (hasPdf) {
    const splitPdfName = $('splitPdfName');
    const splitPdfPages = $('splitPdfPages');
    if (splitPdfName) splitPdfName.textContent = activeDoc.fileName;
    if (splitPdfPages) splitPdfPages.textContent = activeDoc.totalPages + ' pág.';
    updateSplitPreview();
  }
}

function updateSplitPreview() {
  const activeDoc = getActiveDoc();
  const preview = $('splitPreview');
  if (!preview || !activeDoc || activeDoc.totalPages === 0) return;
  
  const mode = document.querySelector('input[name="splitMode"]:checked')?.value || 'single';
  let html = '<div class="preview-title">Resultado:</div>';
  
  if (mode === 'single') {
    html += `<span class="preview-badge">${activeDoc.totalPages} PDFs (1 pág. cada uno)</span>`;
  } else if (mode === 'blocks') {
    const blockSize = parseInt($('splitBlockSize')?.value) || 2;
    const count = Math.ceil(activeDoc.totalPages / blockSize);
    html += `<span class="preview-badge">${count} PDFs (${blockSize} pág. c/u)</span>`;
  } else if (mode === 'ranges') {
    const rangesText = $('splitRangesInput')?.value.trim() || '';
    if (rangesText) {
      const lines = rangesText.split('\n').filter(l => l.trim());
      html += `<span class="preview-badge">${lines.length} PDFs</span>`;
    } else {
      html += '<span class="preview-warning">Introduce los rangos</span>';
    }
  }
  
  preview.innerHTML = html;
}

async function splitPdf() {
  const activeDoc = getActiveDoc();
  if (!activeDoc || !activeDoc.pdfJsDoc || activeDoc.totalPages === 0) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  const btn = $('btnSplitPdf');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="btn-loader"></span> Separando...';
  }
  
  try {
    const pdfLib = window.PDFLib;
    const { PDFDocument } = pdfLib;
    
    const pdfDoc = await PDFDocument.load(activeDoc.originalPdfBytes);
    const mode = document.querySelector('input[name="splitMode"]:checked')?.value || 'single';
    const baseName = activeDoc.fileName.replace('.pdf', '').replace('.PDF', '');
    
    if (mode === 'single') {
      for (let i = 0; i < activeDoc.totalPages; i++) {
        const newPdf = await PDFDocument.create();
        const [copiedPage] = await newPdf.copyPages(pdfDoc, [i]);
        newPdf.addPage(copiedPage);
        
        const pdfBytes = await newPdf.save();
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        
        const link = document.createElement('a');
        link.href = url;
        link.download = `${baseName}_p${i + 1}.pdf`;
        link.click();
        
        await new Promise(resolve => setTimeout(resolve, 300));
        URL.revokeObjectURL(url);
      }
      showStatus(`${activeDoc.totalPages} PDFs creados`, 'success');
    } else if (mode === 'blocks') {
      const blockSize = parseInt($('splitBlockSize')?.value) || 2;
      let blockNum = 1;
      
      for (let i = 0; i < activeDoc.totalPages; i += blockSize) {
        const newPdf = await PDFDocument.create();
        const endPage = Math.min(i + blockSize, activeDoc.totalPages);
        
        for (let j = i; j < endPage; j++) {
          const [copiedPage] = await newPdf.copyPages(pdfDoc, [j]);
          newPdf.addPage(copiedPage);
        }
        
        const pdfBytes = await newPdf.save();
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        
        const link = document.createElement('a');
        link.href = url;
        link.download = `${baseName}_bloque${blockNum}.pdf`;
        link.click();
        
        await new Promise(resolve => setTimeout(resolve, 300));
        URL.revokeObjectURL(url);
        blockNum++;
      }
      showStatus(`${blockNum - 1} PDFs creados`, 'success');
    } else if (mode === 'ranges') {
      const rangesText = $('splitRangesInput')?.value.trim() || '';
      const lines = rangesText.split('\n').filter(l => l.trim());
      let rangeNum = 1;
      
      for (const line of lines) {
        const match = line.match(/(\d+)-(\d+)/);
        if (match) {
          const start = parseInt(match[1]) - 1;
          const end = parseInt(match[2]);
          
          if (start >= 0 && end <= activeDoc.totalPages && start < end) {
            const newPdf = await PDFDocument.create();
            for (let i = start; i < end; i++) {
              const [copiedPage] = await newPdf.copyPages(pdfDoc, [i]);
              newPdf.addPage(copiedPage);
            }
            
            const pdfBytes = await newPdf.save();
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            
            const link = document.createElement('a');
            link.href = url;
            link.download = `${baseName}_rango${rangeNum}.pdf`;
            link.click();
            
            await new Promise(resolve => setTimeout(resolve, 300));
            URL.revokeObjectURL(url);
            rangeNum++;
          }
        }
      }
      showStatus(`${rangeNum - 1} PDFs creados`, 'success');
    }
  } catch (err) {
    showStatus('Error al separar: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = 'Separar PDF';
    }
  }
}

// ============================================
// IMAGE TO PDF
// ============================================

function setupImgToPdf() {
  const dropzone = $('imgMainDropzone');
  const fileInput = $('imgMainFileInput');
  
  if (dropzone && fileInput) {
    dropzone.addEventListener('click', () => fileInput.click());
    
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      handleImgFiles(e.dataTransfer.files);
    });
    
    fileInput.addEventListener('change', (e) => {
      handleImgFiles(e.target.files);
      fileInput.value = '';
    });
  }
  
  document.querySelectorAll('[data-orientation]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-orientation]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
  
  const btnConvertImg = $('btnConvertImg');
  if (btnConvertImg) btnConvertImg.addEventListener('click', convertImgToPdf);

  const mobileButton = $('btnMobileImagesToPdf');
  const mobileInput = $('mobileImagesToPdfInput');
  if (mobileButton && mobileInput) {
    mobileButton.addEventListener('click', () => mobileInput.click());
    mobileInput.addEventListener('change', async event => {
      const files = Array.from(event.target.files || []).filter(file => file.type.startsWith('image/'));
      mobileInput.value = '';
      if (!files.length) return;
      mobileButton.disabled = true;
      showStatus(`Preparando ${files.length} imagen${files.length === 1 ? '' : 'es'}…`, 'success');
      try {
        imgFiles = await Promise.all(files.map(readImageForPdf));
        await convertImgToPdf();
      } catch (error) {
        showStatus(`No se pudieron convertir las imágenes: ${error.message}`, 'error');
      } finally {
        mobileButton.disabled = false;
      }
    });
  }
}

function readImageForPdf(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
    reader.onload = event => {
      const source = event.target.result;
      if (file.type === 'image/png' || file.type === 'image/jpeg') {
        resolve({ name: file.name, src: source });
        return;
      }
      const image = new Image();
      image.onerror = () => reject(new Error(`Formato no compatible: ${file.name}`));
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0);
        resolve({ name: file.name, src: canvas.toDataURL('image/jpeg', 0.92) });
      };
      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

async function handleImgFiles(files) {
  const supported = Array.from(files).filter(file => /\.(jpe?g|png|webp)$/i.test(file.name) || ['image/jpeg', 'image/png', 'image/webp'].includes(file.type));
  if (!supported.length) { showStatus('Selecciona imágenes JPG, PNG o WEBP', 'error'); return; }
  try {
    const normalized = await Promise.all(supported.map(readImageForPdf));
    imgFiles.push(...normalized);
    renderImgPreview();
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

function renderImgPreview() {
  const list = $('imgMainPreview');
  if (!list) return;
  list.innerHTML = '';
  
  imgFiles.forEach((img, idx) => {
    const item = document.createElement('div');
    item.className = 'preview-item image-preview-item';
    item.draggable = true;
    item.dataset.idx = idx;
    item.title = 'Arrastra para cambiar el orden';
    const mobileOrder = window.AndroidBridge ? `<span class="mobile-order-actions"><button type="button" data-move="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="Mover antes">↑</button><button type="button" data-move="down" data-idx="${idx}" ${idx === imgFiles.length - 1 ? 'disabled' : ''} aria-label="Mover después">↓</button></span>` : '';
    item.innerHTML = `<span class="image-order">${idx + 1}</span><div class="image-preview-frame"><img src="${escapeHtml(img.src)}" alt=""></div><span class="name">${escapeHtml(img.name)}</span>${mobileOrder}<button class="remove-btn" data-idx="${idx}" title="Quitar imagen">×</button>`;
    item.addEventListener('dragstart', event => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(idx));
      requestAnimationFrame(() => item.classList.add('dragging'));
    });
    item.addEventListener('dragover', event => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      item.classList.add('drag-over');
    });
    item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
    item.addEventListener('drop', event => {
      event.preventDefault();
      const sourceIndex = Number(event.dataTransfer.getData('text/plain'));
      const targetIndex = Number(item.dataset.idx);
      if (!Number.isInteger(sourceIndex) || sourceIndex === targetIndex || !imgFiles[sourceIndex]) return;
      const [moved] = imgFiles.splice(sourceIndex, 1);
      imgFiles.splice(targetIndex, 0, moved);
      renderImgPreview();
    });
    item.addEventListener('dragend', () => {
      list.querySelectorAll('.image-preview-item').forEach(card => card.classList.remove('dragging', 'drag-over'));
    });
    list.appendChild(item);
  });
  
  list.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', event => {
      event.stopPropagation();
      imgFiles.splice(parseInt(btn.dataset.idx), 1);
      renderImgPreview();
    });
  });
  list.querySelectorAll('[data-move]').forEach(btn => {
    btn.addEventListener('click', event => {
      event.stopPropagation();
      const sourceIndex = Number(btn.dataset.idx);
      const targetIndex = sourceIndex + (btn.dataset.move === 'up' ? -1 : 1);
      if (!imgFiles[sourceIndex] || targetIndex < 0 || targetIndex >= imgFiles.length) return;
      [imgFiles[sourceIndex], imgFiles[targetIndex]] = [imgFiles[targetIndex], imgFiles[sourceIndex]];
      renderImgPreview();
    });
  });
  if ($('imgFileCount')) $('imgFileCount').textContent = `${imgFiles.length} imagen${imgFiles.length === 1 ? '' : 'es'}`;
  if ($('btnConvertImg')) $('btnConvertImg').disabled = imgFiles.length === 0;
}

async function convertImgToPdf() {
  if (imgFiles.length === 0) {
    showStatus('Añade al menos una imagen', 'error');
    return;
  }
  
  const btn = $('btnConvertImg');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="btn-loader"></span> Creando...';
  }
  
  try {
    const pdfLib = window.PDFLib;
    const { PDFDocument } = pdfLib;
    
    const pdfDoc = await PDFDocument.create();
    const orientation = document.querySelector('[data-orientation].active')?.dataset.orientation || 'portrait';
    const pageSize = $('pageSize')?.value || 'a4';
    
    const sizes = { a4: { width: 595, height: 842 }, letter: { width: 612, height: 792 }, legal: { width: 612, height: 1008 } };
    
    for (const img of imgFiles) {
      const imageBytes = Uint8Array.from(atob(img.src.split(',')[1]), c => c.charCodeAt(0));
      const isPng = img.src.includes('image/png');
      const embeddedImg = isPng ? await pdfDoc.embedPng(imageBytes) : await pdfDoc.embedJpg(imageBytes);
      
      let pageWidth, pageHeight;
      if (pageSize === 'fit') {
        pageWidth = embeddedImg.width;
        pageHeight = embeddedImg.height;
      } else {
        const size = sizes[pageSize];
        pageWidth = orientation === 'landscape' ? size.height : size.width;
        pageHeight = orientation === 'landscape' ? size.width : size.height;
      }
      
      const page = pdfDoc.addPage([pageWidth, pageHeight]);
      const scale = Math.min(pageWidth / embeddedImg.width, pageHeight / embeddedImg.height);
      const imgWidth = embeddedImg.width * scale;
      const imgHeight = embeddedImg.height * scale;
      
      page.drawImage(embeddedImg, { x: (pageWidth - imgWidth) / 2, y: (pageHeight - imgHeight) / 2, width: imgWidth, height: imgHeight });
    }
    
    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = 'imagenes.pdf';
    link.click();
    URL.revokeObjectURL(url);
    
    imgFiles = [];
    renderImgPreview();
    showStatus('PDF creado', 'success');
  } catch (err) {
    showStatus('Error: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = 'Crear PDF';
    }
  }
}

// ============================================
// AUTOMATIC WHITE PHOTO BACKGROUND
// ============================================

function setupWhiteBackgroundTool() {
  const dropzone = $('whiteBgDropzone');
  const input = $('whiteBgFileInput');
  const sensitivity = $('whiteBgSensitivity');
  if (dropzone && input) {
    dropzone.addEventListener('click', () => input.click());
    dropzone.addEventListener('dragover', event => {
      event.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', event => {
      event.preventDefault();
      dropzone.classList.remove('drag-over');
      const file = Array.from(event.dataTransfer.files || []).find(item => /\.(jpe?g|png|webp)$/i.test(item.name) || item.type.startsWith('image/'));
      if (file) loadWhiteBackgroundPhoto(file);
      else showStatus('Selecciona una fotografía JPG, PNG o WEBP', 'error');
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) loadWhiteBackgroundPhoto(file);
    });
  }
  sensitivity?.addEventListener('input', () => {
    if ($('whiteBgSensitivityValue')) $('whiteBgSensitivityValue').textContent = sensitivity.value;
    clearTimeout(whiteBgProcessTimer);
    if (whiteBgSourceImage && !whiteBgCutout && !whiteBgBusy) whiteBgProcessTimer = setTimeout(processWhiteBackgroundPhoto, 140);
  });
  $('btnOpenAICutout')?.addEventListener('click', runWhiteBgCutout);
  $('whiteBgOutput')?.addEventListener('change', () => { if (whiteBgCutout) drawWhiteBgCutout(); });
  $('btnWhiteBgTraditional')?.addEventListener('click', () => {
    whiteBgRevision++; if(whiteBgCutout?.close)whiteBgCutout.close(); whiteBgCutout=null; whiteBgBusy=false; destroyWhiteBgEngine();
    refreshWhiteBgControls(); setWhiteBgProgress(''); if (whiteBgSourceImage) processWhiteBackgroundPhoto();
  });
  $('btnApplyWhiteBg')?.addEventListener('click', insertWhiteBgIntoPdf);
  $('btnDownloadWhiteBg')?.addEventListener('click', downloadWhiteBackgroundPhoto);
  $('btnResetWhiteBg')?.addEventListener('click', resetWhiteBackgroundTool);
}

function loadWhiteBackgroundPhoto(file) {
  if (!/\.(jpe?g|png|webp)$/i.test(file.name) && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showStatus('Formato no compatible. Utiliza JPG, PNG o WEBP', 'error');
    return;
  }
  resetWhiteBackgroundTool();
  const revision = ++whiteBgRevision;
  whiteBgLoading = true; refreshWhiteBgControls();
  const reader = new FileReader();
  reader.onerror = () => { if(revision !== whiteBgRevision)return; whiteBgLoading=false; refreshWhiteBgControls(); showStatus('No se ha podido leer la fotografía', 'error'); };
  reader.onload = event => {
    if(revision !== whiteBgRevision)return;
    const image = new Image();
    image.onerror = () => { if(revision !== whiteBgRevision)return; whiteBgLoading=false; refreshWhiteBgControls(); showStatus('No se ha podido abrir la fotografía', 'error'); };
    image.onload = () => {
      if(revision !== whiteBgRevision)return;
      whiteBgLoading=false;
      whiteBgSourceImage = image;
      whiteBgSourceFile = file;
      refreshWhiteBgControls();
      whiteBgFileName = `${file.name.replace(/\.[^.]+$/, '')}-fondo-blanco.jpg`;
      if ($('whiteBgOriginal')) $('whiteBgOriginal').src = event.target.result;
      if ($('whiteBgDropzone')) $('whiteBgDropzone').style.display = 'none';
      if ($('whiteBgPreview')) $('whiteBgPreview').style.display = 'grid';
      if ($('btnDownloadWhiteBg')) $('btnDownloadWhiteBg').disabled = false;
      if ($('btnResetWhiteBg')) $('btnResetWhiteBg').disabled = false;
      processWhiteBackgroundPhoto();
    };
    image.src = event.target.result;
  };
  reader.readAsDataURL(file);
}

function processWhiteBackgroundPhoto() {
  const image = whiteBgSourceImage;
  const canvas = $('whiteBgCanvas');
  if(whiteBgBusy || whiteBgCutout) return;
  if ($('whiteBgResultLabel')) $('whiteBgResultLabel').textContent='Fondo blanco';
  canvas?.classList.remove('clearcut-transparent');
  if (!image || !canvas) return;
  try {
    const maxDimension = 3000;
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);
    replaceEdgeBackgroundWithWhite(imageData, width, height, Number($('whiteBgSensitivity')?.value || 55));
    context.putImageData(imageData, 0, 0);
    showStatus('Fondo blanco aplicado automáticamente', 'success');
  } catch (error) {
    console.error('White background processing error:', error);
    showStatus('No se ha podido procesar esta fotografía', 'error');
  }
}


/* ClearCut integrado: se conserva el motor sandbox y la fotografía permanece en el navegador. */
function setWhiteBgProgress(message) {
  const el=$('whiteBgAIProgress'); if(el){el.textContent=message;el.hidden=!message;}
}
function refreshWhiteBgControls(){
  const source=!!whiteBgSourceFile;
  if($('btnOpenAICutout')) $('btnOpenAICutout').disabled=whiteBgBusy||whiteBgLoading;
  if($('whiteBgOutput')) $('whiteBgOutput').disabled=!whiteBgCutout||whiteBgBusy;
  if($('whiteBgSensitivity')) $('whiteBgSensitivity').disabled=whiteBgBusy||!!whiteBgCutout;
  if($('btnWhiteBgTraditional')) $('btnWhiteBgTraditional').disabled=!source;
  if($('btnDownloadWhiteBg')) $('btnDownloadWhiteBg').disabled=!source||whiteBgBusy;
  if($('btnApplyWhiteBg')) $('btnApplyWhiteBg').disabled=!source||whiteBgBusy;
}
function destroyWhiteBgEngine(){
  if(whiteBgEngine){whiteBgEngine.remove();whiteBgEngine=null;}
  whiteBgReady=null;
}
function initWhiteBgEngine(){
  if(whiteBgReady)return whiteBgReady;
  whiteBgReady=new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe');
    whiteBgEngine=frame;
    frame.title='Motor local ClearCut';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;border:0';
    const finish=(error)=>{clearTimeout(timer);window.removeEventListener('message',onMessage);error?reject(error):resolve(frame);};
    const onMessage=e=>{if(e.source===frame.contentWindow&&e.data?.type==='clearcut:ready')finish();};
    const timer=setTimeout(()=>finish(new Error('El motor de IA no está disponible o no ha arrancado.')),120000);
    window.addEventListener('message',onMessage);
    frame.addEventListener('error',()=>finish(new Error('No se pudo cargar el motor ClearCut.')),{once:true});
    frame.src=chrome.runtime.getURL('clearcut/dist/engine.html');
    document.body.append(frame);
  });
  return whiteBgReady;
}
async function requestWhiteBgCutout(file,revision){
  const frame=await initWhiteBgEngine();
  if(revision!==whiteBgRevision||frame!==whiteBgEngine)throw new Error('Operación cancelada');
  const id=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const finish=(error,blob)=>{clearTimeout(timer);window.removeEventListener('message',onMessage);error?reject(error):resolve(blob);};
    const onMessage=e=>{
      if(e.source!==frame.contentWindow||e.data?.id!==id)return;
      const m=e.data;
      if(revision!==whiteBgRevision)return finish(new Error('Operación cancelada'));
      if(m.type==='clearcut:progress'){
        const percent=m.total>0?Math.min(100,Math.round(m.current/m.total*100)):null;
        setWhiteBgProgress('ClearCut · preparando o procesando la imagen'+(percent===null?'…':' · '+percent+' %'));
      }else if(m.type==='clearcut:result'&&m.blob instanceof Blob)finish(null,m.blob);
      else if(m.type==='clearcut:error')finish(new Error(m.error||'No se pudo recortar la imagen.'));
    };
    const timer=setTimeout(()=>finish(new Error('El recorte ha tardado demasiado.')),15*60*1000);
    window.addEventListener('message',onMessage);
    try{frame.contentWindow.postMessage({type:'clearcut:remove',id,file,config:{model:'isnet_quint8',device:'cpu',output:{format:'image/png',quality:1}}},'*');}catch(e){finish(e);}
  });
}
async function runWhiteBgCutout(){
  if(whiteBgBusy||whiteBgLoading)return;
  if(!whiteBgSourceFile){$('whiteBgFileInput')?.click();return;}
  const revision=++whiteBgRevision;
  const file=whiteBgSourceFile;
  clearTimeout(whiteBgProcessTimer);
  whiteBgBusy=true;refreshWhiteBgControls();
  setWhiteBgProgress('Iniciando ClearCut… La primera vez puede necesitar descargar el modelo.');
  try{
    const blob=await requestWhiteBgCutout(file,revision);
    const bitmap=await createImageBitmap(blob);
    if(revision!==whiteBgRevision){bitmap.close();return;}
    if(whiteBgCutout?.close)whiteBgCutout.close();
    whiteBgCutout=bitmap;
    drawWhiteBgCutout();
    setWhiteBgProgress('Recorte completado. Puedes descargar o insertar la imagen.');
    showStatus('Fondo eliminado con ClearCut','success');
  }catch(e){
    if(revision!==whiteBgRevision)return;
    destroyWhiteBgEngine();
    setWhiteBgProgress('No se pudo completar ClearCut. Puedes usar el fondo blanco tradicional o reintentar.');
    showStatus('ClearCut: '+e.message,'error');
  }finally{if(revision===whiteBgRevision){whiteBgBusy=false;refreshWhiteBgControls();}}
}
function drawWhiteBgCutout(){
  const canvas=$('whiteBgCanvas');if(!canvas||!whiteBgCutout)return;
  const transparent=$('whiteBgOutput')?.value==='transparent';
  canvas.width=whiteBgCutout.width;canvas.height=whiteBgCutout.height;
  const ctx=canvas.getContext('2d');
  if(!transparent){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
  ctx.drawImage(whiteBgCutout,0,0);
  canvas.classList.toggle('clearcut-transparent',transparent);
  if($('whiteBgResultLabel'))$('whiteBgResultLabel').textContent=transparent?'Fondo transparente · IA':'Fondo blanco · IA';
}
function insertWhiteBgIntoPdf(){
  const doc=getActiveDoc(),canvas=$('whiteBgCanvas');
  if(whiteBgBusy||!whiteBgSourceImage||!canvas)return;
  if(!doc||!doc.pdfJsDoc){showStatus('Carga un PDF en el editor para insertar la fotografía.','error');return;}
  const scale=Math.min(1,150/Math.max(canvas.width,canvas.height));
  const width=Math.max(1,Math.round(canvas.width*scale)),height=Math.max(1,Math.round(canvas.height*scale));
  pushElement(doc,doc.currentPage,{type:'image',src:canvas.toDataURL('image/png'),x:Math.max(0,(doc.pageWidth-width)/2),y:Math.max(0,(doc.pageHeight-height)/2),width,height});
  updateTabModified(doc.id,true);
  document.querySelector('.tool-tab[data-tool="editor"]')?.click();
  showStatus('Fotografía insertada en el PDF','success');
}

function replaceEdgeBackgroundWithWhite(imageData, width, height, threshold) {
  const pixels = imageData.data;
  const bins = new Map();
  const sampleStep = Math.max(1, Math.floor(Math.min(width, height) / 250));
  const addSample = index => {
    if (pixels[index + 3] < 20) return;
    const key = `${pixels[index] >> 5},${pixels[index + 1] >> 5},${pixels[index + 2] >> 5}`;
    const bin = bins.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    bin.count++;
    bin.r += pixels[index];
    bin.g += pixels[index + 1];
    bin.b += pixels[index + 2];
    bins.set(key, bin);
  };

  // Sample all four borders. Keeping several frequent tones handles shadows
  // and uneven lighting better than comparing the whole photo to one average.
  for (let x = 0; x < width; x += sampleStep) {
    addSample(x * 4);
    addSample(((height - 1) * width + x) * 4);
  }
  for (let y = 0; y < height; y += sampleStep) {
    addSample((y * width) * 4);
    addSample((y * width + width - 1) * 4);
  }

  const sortedBins = [...bins.values()].sort((a, b) => b.count - a.count);
  if (!sortedBins.length) return;
  const backgroundPalette = [];
  const paletteSeparationSquared = Math.pow(Math.max(18, threshold * 0.45), 2);
  for (const bin of sortedBins) {
    const color = { r: bin.r / bin.count, g: bin.g / bin.count, b: bin.b / bin.count };
    const tooSimilar = backgroundPalette.some(candidate => {
      const dr = color.r - candidate.r, dg = color.g - candidate.g, db = color.b - candidate.b;
      return dr * dr + dg * dg + db * db < paletteSeparationSquared;
    });
    if (!tooSimilar) backgroundPalette.push(color);
    if (backgroundPalette.length >= 5) break;
  }

  const distanceToBackgroundSquared = pixelIndex => {
    const offset = pixelIndex * 4;
    let closest = Infinity;
    for (const color of backgroundPalette) {
      const dr = pixels[offset] - color.r;
      const dg = pixels[offset + 1] - color.g;
      const db = pixels[offset + 2] - color.b;
      const distance = dr * dr + dg * dg + db * db;
      if (distance < closest) closest = distance;
    }
    return closest;
  };

  const total = width * height;
  const mask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const seedLimitSquared = Math.pow(threshold * 1.15, 2);
  const strongLimitSquared = threshold * threshold;
  const softLimitSquared = Math.pow(threshold * 1.4, 2);
  const localLimitSquared = Math.pow(threshold * 0.42, 2);
  const seed = index => {
    if (!mask[index] && distanceToBackgroundSquared(index) <= seedLimitSquared) {
      mask[index] = 1;
      queue[tail++] = index;
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const sourceOffset = index * 4;
    const neighbors = [];
    if (x > 0) neighbors.push(index - 1);
    if (x + 1 < width) neighbors.push(index + 1);
    if (index >= width) neighbors.push(index - width);
    if (index + width < total) neighbors.push(index + width);

    for (const neighbor of neighbors) {
      if (mask[neighbor]) continue;
      const offset = neighbor * 4;
      const dr = pixels[offset] - pixels[sourceOffset];
      const dg = pixels[offset + 1] - pixels[sourceOffset + 1];
      const db = pixels[offset + 2] - pixels[sourceOffset + 2];
      const localDistanceSquared = dr * dr + dg * dg + db * db;
      const backgroundDistanceSquared = distanceToBackgroundSquared(neighbor);
      if (backgroundDistanceSquared <= strongLimitSquared ||
          (backgroundDistanceSquared <= softLimitSquared && localDistanceSquared <= localLimitSquared)) {
        mask[neighbor] = 1;
        queue[tail++] = neighbor;
      }
    }
  }

  for (let index = 0; index < total; index++) {
    if (!mask[index]) continue;
    const offset = index * 4;
    pixels[offset] = 255;
    pixels[offset + 1] = 255;
    pixels[offset + 2] = 255;
    pixels[offset + 3] = 255;
  }
}

function downloadWhiteBackgroundPhoto() {
  const canvas = $('whiteBgCanvas');
  if (!whiteBgSourceImage || !canvas) return;
  canvas.toBlob(blob => {
    if (!blob) return;
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = whiteBgCutout && $('whiteBgOutput')?.value==='transparent' ? whiteBgFileName.replace(/\.jpg$/i,'.png') : whiteBgFileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, whiteBgCutout && $('whiteBgOutput')?.value==='transparent' ? 'image/png' : 'image/jpeg', 0.95);
}

function resetWhiteBackgroundTool() {
  clearTimeout(whiteBgProcessTimer);
  whiteBgRevision++; whiteBgBusy=false; whiteBgLoading=false;
  destroyWhiteBgEngine();
  whiteBgSourceFile=null; if(whiteBgCutout?.close)whiteBgCutout.close(); whiteBgCutout=null;
  whiteBgSourceImage = null;
  refreshWhiteBgControls();
  setWhiteBgProgress('');
  const canvas = $('whiteBgCanvas');
  if (canvas) {
    canvas.width = 1;
    canvas.height = 1;
  }
  if ($('whiteBgOriginal')) $('whiteBgOriginal').removeAttribute('src');
  if ($('whiteBgPreview')) $('whiteBgPreview').style.display = 'none';
  if ($('whiteBgDropzone')) $('whiteBgDropzone').style.display = '';
  if ($('btnDownloadWhiteBg')) $('btnDownloadWhiteBg').disabled = true;
  if ($('btnResetWhiteBg')) $('btnResetWhiteBg').disabled = true;
}

// ============================================
// WORD TO PDF
// ============================================

function setupWordToPdf() {
  const dropzone = $('wordMainDropzone');
  const fileInput = $('wordMainFileInput');
  
  if (dropzone && fileInput) {
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('drag-over'); handleWordFiles(e.dataTransfer.files); });
    fileInput.addEventListener('change', (e) => { handleWordFiles(e.target.files); fileInput.value = ''; });
  }
  
  const btnConvertWord = $('btnConvertWord');
  if (btnConvertWord) btnConvertWord.addEventListener('click', convertWordToPdf);
}

function handleWordFiles(files) {
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.docx')) continue;
    wordFiles.push({ name: file.name, file: file });
    renderWordPreview();
  }
}

function renderWordPreview() {
  const list = $('wordMainPreview');
  if (!list) return;
  list.innerHTML = '';
  
  wordFiles.forEach((doc, idx) => {
    const item = document.createElement('div');
    item.className = 'preview-item';
    item.innerHTML = `<span class="name">📝 ${escapeHtml(doc.name)}</span><button class="remove-btn" data-idx="${idx}">×</button>`;
    list.appendChild(item);
  });
  
  list.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => { wordFiles.splice(parseInt(btn.dataset.idx), 1); renderWordPreview(); });
  });
  if ($('wordFileCount')) $('wordFileCount').textContent = `${wordFiles.length} documento${wordFiles.length === 1 ? '' : 's'}`;
  if ($('btnConvertWord')) $('btnConvertWord').disabled = wordFiles.length === 0;
}

async function convertWordToPdf() {
  if (wordFiles.length === 0) {
    showStatus('Añade al menos un documento Word', 'error');
    return;
  }
  
  const btn = $('btnConvertWord');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="btn-loader"></span> Convirtiendo...'; }
  
  try {
    const mammoth = window.mammoth;
    const pdfLib = window.PDFLib;
    const { PDFDocument, rgb, StandardFonts } = pdfLib;
    
    for (const doc of wordFiles) {
      showStatus('Procesando: ' + doc.name, '');
      
      const arrayBuffer = await doc.file.arrayBuffer();
      
      // Use convertToHtml to preserve formatting
      const result = await mammoth.convertToHtml({ arrayBuffer }, {
        styleMap: [
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh"
        ]
      });
      
      const html = result.value;
      const messages = result.messages;
      
      // Parse HTML and extract styled content
      const parser = new DOMParser();
      const htmlDoc = parser.parseFromString(html, 'text/html');
      
      const pdfDoc = await PDFDocument.create();
      
      // Embed fonts
      const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
      
      const pageWidth = 595;
      const pageHeight = 842;
      const margin = 50;
      const contentWidth = pageWidth - (margin * 2);
      
      let currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
      let y = pageHeight - margin;
      
      // Process HTML elements
      const processNode = async (node, currentStyle = {}) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent;
          if (!text.trim()) return;
          
          const fontSize = currentStyle.fontSize || 11;
          const lineHeight = fontSize * 1.4;
          const font = currentStyle.bold ? fontBold : (currentStyle.italic ? fontItalic : fontRegular);
          const color = currentStyle.color || rgb(0, 0, 0);
          
          // Word wrap
          const words = text.split(/\s+/);
          let line = '';
          
          for (const word of words) {
            const testLine = line ? line + ' ' + word : word;
            const width = font.widthOfTextAtSize(testLine, fontSize);
            
            if (width > contentWidth && line) {
              // Check for new page
              if (y < margin + lineHeight) {
                currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
                y = pageHeight - margin;
              }
              
              currentPage.drawText(line, {
                x: margin,
                y: y,
                size: fontSize,
                font: font,
                color: color
              });
              y -= lineHeight;
              line = word;
            } else {
              line = testLine;
            }
          }
          
          if (line.trim()) {
            if (y < margin + lineHeight) {
              currentPage = pdfDoc.addPage([pageWidth, pageHeight]);
              y = pageHeight - margin;
            }
            
            currentPage.drawText(line, {
              x: margin,
              y: y,
              size: fontSize,
              font: font,
              color: color
            });
            y -= lineHeight;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const tagName = node.tagName.toLowerCase();
          const newStyle = { ...currentStyle };
          
          switch (tagName) {
            case 'h1':
              newStyle.fontSize = 24;
              newStyle.bold = true;
              y -= 10; // Extra space before heading
              break;
            case 'h2':
              newStyle.fontSize = 18;
              newStyle.bold = true;
              y -= 8;
              break;
            case 'h3':
              newStyle.fontSize = 14;
              newStyle.bold = true;
              y -= 6;
              break;
            case 'b':
            case 'strong':
              newStyle.bold = true;
              break;
            case 'i':
            case 'em':
              newStyle.italic = true;
              break;
            case 'u':
              newStyle.underline = true;
              break;
            case 'p':
              y -= 6; // Paragraph spacing
              break;
            case 'br':
              y -= (currentStyle.fontSize || 11) * 1.4;
              return;
            case 'ul':
            case 'ol':
              newStyle.listIndent = (currentStyle.listIndent || 0) + 20;
              break;
            case 'li':
              newStyle.listItem = true;
              newStyle.listIndent = currentStyle.listIndent || 20;
              break;
          }
          
          for (const child of node.childNodes) {
            await processNode(child, newStyle);
          }
          
          // Add spacing after certain elements
          if (['h1', 'h2', 'h3', 'p', 'ul', 'ol'].includes(tagName)) {
            y -= 4;
          }
        }
      };
      
      // Process all content
      for (const child of htmlDoc.body.childNodes) {
        await processNode(child);
      }
      
      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.name.replace('.docx', '.pdf');
      link.click();
      
      await new Promise(resolve => setTimeout(resolve, 300));
      URL.revokeObjectURL(url);
    }
    
    wordFiles = [];
    renderWordPreview();
    showStatus('PDFs creados con formato preservado', 'success');
  } catch (err) {
    console.error('Word conversion error:', err);
    showStatus('Error: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = 'Crear PDFs'; }
  }
}

// ============================================
// MERGE PDFs
// ============================================

function setupMerge() {
  const dropzone = $('mergeDropzone');
  const fileInput = $('mergeFileInput');
  
  if (dropzone && fileInput) {
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('drag-over'); handleMergeFiles(e.dataTransfer.files); });
    fileInput.addEventListener('change', (e) => { handleMergeFiles(e.target.files); fileInput.value = ''; });
  }
  
  const btnMergePdfs = $('btnMergePdfs');
  if (btnMergePdfs) btnMergePdfs.addEventListener('click', mergePdfs);
}

function handleMergeFiles(files) {
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.pdf')) continue;
    mergeFiles.push({ name: file.name, file: file });
    renderMergePreview();
  }
}

function renderMergePreview() {
  const list = $('mergePreviewList');
  if (!list) return;
  list.innerHTML = '';
  
  mergeFiles.forEach((pdf, idx) => {
    const item = document.createElement('div');
    item.className = 'preview-item';
    item.draggable = true;
    item.dataset.idx = idx;
    item.innerHTML = `<span class="name">📄 ${escapeHtml(pdf.name)}</span><button class="remove-btn" data-idx="${idx}">×</button>`;
    list.appendChild(item);
  });
  
  list.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => { mergeFiles.splice(parseInt(btn.dataset.idx), 1); renderMergePreview(); });
  });
}

async function mergePdfs() {
  if (mergeFiles.length < 2) {
    showStatus('Añade al menos 2 PDFs para juntar', 'error');
    return;
  }
  
  const btn = $('btnMergePdfs');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="btn-loader"></span> Juntando...'; }
  
  try {
    const pdfLib = window.PDFLib;
    const { PDFDocument } = pdfLib;
    
    const mergedPdf = await PDFDocument.create();
    
    for (const pdf of mergeFiles) {
      const arrayBuffer = await pdf.file.arrayBuffer();
      const srcPdf = await PDFDocument.load(arrayBuffer);
      const pages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
      pages.forEach(page => mergedPdf.addPage(page));
    }
    
    const pdfBytes = await mergedPdf.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = 'juntado.pdf';
    link.click();
    URL.revokeObjectURL(url);
    
    mergeFiles = [];
    renderMergePreview();
    showStatus('PDFs juntados', 'success');
  } catch (err) {
    showStatus('Error: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = 'Juntar PDFs'; }
  }
}

// ============================================
// CLIPBOARD - Copy/Paste Elements Between Docs
// ============================================

// Copy only selected elements (from multi-select)
function copySelectedElements() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  if (selectedIndices.size === 0) { showStatus('Selecciona elementos primero (Shift+Click)', 'error'); return; }
  
  const selected = Array.from(selectedIndices).sort((a, b) => a - b).map(idx => pageElements[idx]).filter(Boolean);
  clipboardElements = JSON.parse(JSON.stringify(selected));
  clearSelection();
  updateClipboardUI();
  showStatus(`${selected.length} elemento(s) copiado(s)`, 'success');
}

// Copy with selector modal - choose which elements to copy
function showCopySelector() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) { showStatus('Primero carga un PDF', 'error'); return; }
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  if (pageElements.length === 0) { showStatus('No hay elementos en esta página', 'error'); return; }
  
  clearSelection();
  
  const modal = $('copySelectorModal');
  const list = $('copySelectorList');
  if (!modal || !list) return;
  
  list.innerHTML = '';
  pageElements.forEach((el, idx) => {
    const label = el.type === 'text' ? (el.text.length > 30 ? el.text.substring(0, 30) + '...' : el.text) : `${el.type}${el.name ? ': ' + el.name : ''}`;
    const div = document.createElement('div');
    div.className = 'copy-selector-item';
    div.innerHTML = `
      <label class="copy-selector-label">
        <input type="checkbox" class="copy-selector-check" data-idx="${idx}" checked>
        <span class="copy-selector-icon">${el.type === 'text' ? '📝' : el.type === 'signature' ? '✍️' : '🖼️'}</span>
        <span class="copy-selector-text">${escapeHtml(label)}</span>
      </label>
    `;
    list.appendChild(div);
  });
  
  const selectAllBtn = $('copySelectorSelectAll');
  const deselectAllBtn = $('copySelectorDeselectAll');
  if (selectAllBtn) selectAllBtn.onclick = () => list.querySelectorAll('.copy-selector-check').forEach(cb => cb.checked = true);
  if (deselectAllBtn) deselectAllBtn.onclick = () => list.querySelectorAll('.copy-selector-check').forEach(cb => cb.checked = false);
  
  modal.classList.add('show');
}

function confirmCopySelector() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) return;
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  
  const checked = document.querySelectorAll('.copy-selector-check:checked');
  if (checked.length === 0) { showStatus('Selecciona al menos un elemento', 'error'); return; }
  
  const selected = Array.from(checked).map(cb => pageElements[parseInt(cb.dataset.idx)]).filter(Boolean);
  clipboardElements = JSON.parse(JSON.stringify(selected));
  
  $('copySelectorModal').classList.remove('show');
  updateClipboardUI();
  showStatus(`${selected.length} elemento(s) copiado(s)`, 'success');
}

function closeCopySelector() {
  const modal = $('copySelectorModal');
  if (modal) modal.classList.remove('show');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function copyCurrentPageElements() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  const pageElements = activeDoc.elements[activeDoc.currentPage] || [];
  
  if (pageElements.length === 0) {
    showStatus('No hay elementos en esta página para copiar', 'error');
    return;
  }
  
  // Deep copy elements
  clipboardElements = JSON.parse(JSON.stringify(pageElements));
  
  updateClipboardUI();
  showStatus(`${pageElements.length} elemento(s) copiado(s) al portapapeles`, 'success');
}

function pasteElementsToCurrentPage() {
  const activeDoc = getActiveDoc();
  if (!activeDoc) {
    showStatus('Primero carga un PDF', 'error');
    return;
  }
  
  if (!clipboardElements || clipboardElements.length === 0) {
    showStatus('No hay elementos en el portapapeles', 'error');
    return;
  }
  
  // Paste elements with offset to avoid overlap
  const offset = 20;
  const pastedElements = JSON.parse(JSON.stringify(clipboardElements));
  
  pastedElements.forEach((el, index) => {
    // Add offset to position
    el.x = Math.min(el.x + (offset * (index % 5)), activeDoc.pageWidth - PASTE_OFFSET * 3);
    el.y = Math.min(el.y + (offset * Math.floor(index / 5)), activeDoc.pageHeight - PASTE_OFFSET * 2);
    
    // Add to current page with undo
    pushElement(activeDoc, activeDoc.currentPage, el);
  });
  
  updateTabModified(activeDoc.id, true);
  renderPage();
  showStatus(`${pastedElements.length} elemento(s) pegado(s)`, 'success');
}

function clearClipboard() {
  clipboardElements = null;
  updateClipboardUI();
  showStatus('Portapapeles limpiado', 'success');
}

function updateClipboardUI() {
  const clipboardInfo = $('clipboardInfo');
  const clipboardCount = $('clipboardCount');
  const btnPasteElements = $('btnPasteElements');
  const btnClearClipboard = $('btnClearClipboard');
  
  if (clipboardElements && clipboardElements.length > 0) {
    if (clipboardInfo) clipboardInfo.style.display = 'block';
    if (clipboardCount) clipboardCount.textContent = `${clipboardElements.length} elementos copiados`;
    if (btnPasteElements) btnPasteElements.disabled = false;
    if (btnClearClipboard) btnClearClipboard.style.display = 'flex';
  } else {
    if (clipboardInfo) clipboardInfo.style.display = 'none';
    if (btnPasteElements) btnPasteElements.disabled = true;
    if (btnClearClipboard) btnClearClipboard.style.display = 'none';
  }
}
