/* Agenda Staff móvil · Editor de PDF
   Abrir un PDF del móvil, aplicar una plantilla del equipo (o reconocerla sola),
   rellenar el personal con sus firmas, añadir texto/fecha/firma a mano y
   generar el PDF para compartirlo. Usa las mismas plantillas (pdf_templates)
   y firmas (signatures) de Supabase que la extensión, solo en lectura. */
(function () {
  'use strict';
  const DEFAULT_FONT_SIZE = 14;
  const CIF_EMPRESA = 'B84108513';
  const CATEGORY_OPTIONS = ['CARGA Y DESCARGA', 'AUX.MONTAJE', 'AUX.AUDIOVISUAL', 'OPERADOR CARRETILLA ELEVADORA', 'OPERADOR PLATAFORMA ELEVADORA', 'CLIMBER', 'SCAFFOLDER', 'AUX.LIMPIEZA', 'CONTROL DE ACCESOS'];
  const DNI_PATTERNS = [/\b\d{8}[A-Za-z]\b/, /\b[XYZ]\d{7}[A-Za-z]\b/, /\b\d{8}-[A-Za-z]\b/, /\b[XYZ]\d{7}-[A-Za-z]\b/];
  const DATE_FIELDS = ['FECHA', 'DATE', 'DIA', 'MES', 'ANO'];
  const PEOPLE_FIELDS = ['NOMBRE', 'DNI', 'FIRMA'];
  const FIXED_FIELDS = ['WORKOUT EVENTS', 'CIF EMPRESA', 'CIUDAD', 'CATEGORIA'];

  const doc = { name: '', bytes: null, pdfjs: null, pages: 0, width: 0, height: 0, elements: [], template: null };
  let root, libsReady = null, templates = null, placing = null, selected = null, scale = 1;

  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const key = t => norm(t).toUpperCase().trim();
  const pad = n => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function loadScript(src) {
    return new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('No se pudo cargar ' + src)); document.head.append(s); });
  }
  function libs() {
    libsReady ||= Promise.all([loadScript('lib/pdf.min.js'), loadScript('lib/pdf-lib.min.js')]).then(() => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    });
    return libsReady;
  }

  /* ---------- texto dentro de un hueco (igual que la extensión) ---------- */
  function readableFloor(el, availableHeight) {
    const f = key(el.field);
    const pref = ['FECHA', 'DATE', 'DIA', 'MES', 'AÑO', 'ANO'].includes(f) ? 8 : ['DNI', 'CIF EMPRESA'].includes(f) ? 7.5 : 6.5;
    return Math.min(pref, availableHeight);
  }
  function fitText(el, text) {
    const value = String(text || '');
    el.text = value; el.placeholder = false;
    if (!el.field) return;
    const saved = Number(el.baseSize || el.size || DEFAULT_FONT_SIZE);
    const aw = Math.max(1, Number(el.width || 150) - 4), ah = Math.max(5, Number(el.height || saved + 8) - 4);
    const floor = readableFloor(el, ah);
    const base = Math.min(ah, Math.max(saved, Math.min(DEFAULT_FONT_SIZE, ah * 0.72), floor));
    el.baseSize = base;
    const ctx = (fitText.c ||= document.createElement('canvas')).getContext('2d');
    ctx.font = `${el.italic ? 'italic' : 'normal'} ${el.bold ? 700 : 400} ${base}px Helvetica, Arial, sans-serif`;
    const w = Math.max(1, ctx.measureText(value).width);
    el.size = Math.max(floor, Math.floor(Math.min(base, ah, base * aw / w) * 10) / 10);
  }
  function fitPdfSize(el, text, font) {
    let size = Number(el.size || DEFAULT_FONT_SIZE);
    if (!el.field) return size;
    const aw = Math.max(1, Number(el.width || 150) - 4), ah = Math.max(5, Number(el.height || size + 8) - 4);
    const floor = readableFloor(el, ah);
    size = Math.min(ah, Math.max(size, Math.min(DEFAULT_FONT_SIZE, ah * 0.72), floor));
    const mw = font.widthOfTextAtSize(String(text || ''), size);
    if (mw > aw) size *= aw / mw;
    return Math.max(floor, size);
  }

  /* ---------- plantillas ---------- */
  async function loadTemplates() {
    if (templates) return templates;
    const r = await api('pdf_templates?select=id,name,slots,created_at&order=created_at.desc');
    if (!r.ok) throw new Error('No se pudieron cargar las plantillas');
    templates = (await r.json()).map(t => ({ id: t.id, name: t.name, slots: Array.isArray(t.slots) ? t.slots : [] })).filter(t => t.slots.length);
    return templates;
  }
  function fingerprintsOf(t) { const s = t.slots[0]; return s?.documentFingerprints || (s?.documentFingerprint ? [s.documentFingerprint] : []); }
  async function fingerprint() {
    const parts = [`pages:${doc.pages}`];
    for (let n = 1; n <= Math.min(doc.pages, 4); n++) {
      const page = await doc.pdfjs.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const text = content.items.map(i => norm(i.str || '').toUpperCase().replace(/\s+/g, ' ').trim()).filter(Boolean).join('|').slice(0, 12000);
      parts.push(`${Math.round(vp.width)}x${Math.round(vp.height)}:${text}`);
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\n')));
    return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function applyTemplate(t) {
    doc.elements = doc.elements.filter(e => !e.fromTemplate);
    doc.template = t;
    const totals = {}, idx = {};
    t.slots.forEach(s => { totals[s.label || 'TEXTO'] = (totals[s.label || 'TEXTO'] || 0) + 1; });
    let added = 0;
    [...t.slots].sort((a, b) => (a.page || 1) - (b.page || 1) || a.y - b.y || a.x - b.x).forEach(s => {
      const page = s.page || 1; if (page > doc.pages) return;
      const label = s.label || 'TEXTO'; idx[label] = (idx[label] || 0) + 1;
      const sx = s.sourcePageWidth ? doc.width / s.sourcePageWidth : 1, sy = s.sourcePageHeight ? doc.height / s.sourcePageHeight : 1;
      const el = { page, type: s.type === 'signature' ? 'signature' : s.type === 'image' ? 'image' : 'text', x: s.x * sx, y: s.y * sy,
        width: (s.width || 100) * sx, height: (s.height || 60) * sy, size: (s.size || DEFAULT_FONT_SIZE) * Math.min(sx, sy),
        baseSize: (s.size || DEFAULT_FONT_SIZE) * Math.min(sx, sy), color: s.color || '#000000', bold: !!s.bold, italic: !!s.italic, underline: !!s.underline,
        field: label, fromTemplate: true, placeholder: true, label: `${label} (${idx[label]}/${totals[label]})`, fixedValue: s.fixedValue || '', text: '', src: '' };
      const f = key(label);
      if (el.type === 'text') {
        if (f === 'WORKOUT EVENTS') { fitText(el, 'WORKOUT EVENTS'); el.bold = true; }
        else if (f === 'CIF EMPRESA') fitText(el, CIF_EMPRESA);
        else if (f === 'CIUDAD') fitText(el, s.fixedValue || localStorage.getItem('pwa_lastCity') || 'Madrid');
        else if (f === 'CATEGORIA') fitText(el, s.fixedValue || localStorage.getItem('pwa_lastCategory') || CATEGORY_OPTIONS[0]);
      }
      doc.elements.push(el); added++;
    });
    return added;
  }
  const groups = () => {
    const g = {};
    doc.elements.filter(e => e.fromTemplate && e.placeholder).forEach(e => (g[e.field] ||= []).push(e));
    Object.values(g).forEach(list => list.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x));
    return g;
  };
  const fieldElements = name => doc.elements.filter(e => e.fromTemplate && key(e.field) === key(name)).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

  /* ---------- personal y firmas ---------- */
  function extractDni(line) {
    for (const p of DNI_PATTERNS) { const m = line.match(p); if (m) return { dni: m[0].replace('-', '').toUpperCase(), rest: line.replace(p, '').replace(/\s+/g, ' ').trim() }; }
    return { dni: '', rest: line };
  }
  function parsePeople(raw) {
    const people = []; let pending = null;
    for (const line of String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      const { dni, rest } = extractDni(line);
      const name = rest.replace(/\s+/g, ' ').trim();
      if (dni && (!name || /^(?:D\.?N\.?I\.?|N\.?I\.?E\.?)\s*[:\-]?$/i.test(name))) { if (pending && !pending.dni) pending.dni = dni; continue; }
      if (!name) continue;
      const p = { name, dni }; people.push(p); pending = p.dni ? null : p;
    }
    const out = [], seen = new Set();
    for (const p of people) { const k = key(p.name).replace(/[^A-Z0-9]+/g, ' ').trim() + '|' + p.dni; if (seen.has(k)) continue; seen.add(k); out.push(p); }
    return out;
  }
  const matchKey = v => key(v).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const tokenKey = v => matchKey(v).split(' ').filter(Boolean).sort().join('|');
  function nameMatches(searched, stored) {
    const a = tokenKey(searched), b = tokenKey(stored); if (!a || !b) return false; if (a === b) return true;
    const at = a.split('|'), bt = b.split('|');
    if (at.length === 1) return bt.some(t => t.startsWith(at[0]));
    return at.length === bt.length && at.every(t => bt.includes(t));
  }
  async function findSignatures(people) {
    const r = await api('signatures?select=id,name&order=name.asc&limit=5000');
    if (!r.ok) throw new Error('No se pudo consultar la base de firmas');
    const index = await r.json();
    const ids = [...new Set(people.flatMap(p => index.filter(s => nameMatches(p.name, s.name)).map(s => s.id)))];
    const assets = [];
    for (let i = 0; i < ids.length; i += 40) {
      const rr = await api(`signatures?select=id,name,image_url&id=in.(${ids.slice(i, i + 40).map(encodeURIComponent).join(',')})`);
      if (rr.ok) assets.push(...await rr.json());
    }
    const prefer = (cur, c) => !cur ? c : (!!c.image_url !== !!cur.image_url ? (c.image_url ? c : cur) : (String(c.id).localeCompare(String(cur.id)) > 0 ? c : cur));
    const exact = new Map(), byTok = new Map();
    assets.filter(s => s.name && s.image_url).forEach(s => { exact.set(matchKey(s.name), prefer(exact.get(matchKey(s.name)), s)); byTok.set(tokenKey(s.name), prefer(byTok.get(tokenKey(s.name)), s)); });
    return people.map(p => exact.get(matchKey(p.name)) || byTok.get(tokenKey(p.name)) || null);
  }
  async function fillPeople(raw) {
    const people = parsePeople(raw);
    if (!people.length) throw new Error('Escribe al menos una persona (nombre y, si quieres, DNI)');
    const g = groups(), names = g.NOMBRE || [], dnis = g.DNI || [], firmas = g.FIRMA || [];
    let sigs = [];
    try { sigs = await findSignatures(people); } catch { sigs = people.map(() => null); }
    let n = 0, d = 0, f = 0; const missing = [];
    people.forEach((p, i) => {
      if (names[i]) { fitText(names[i], p.name); n++; }
      if (dnis[i] && p.dni) { fitText(dnis[i], p.dni); d++; }
      if (firmas[i]) {
        if (sigs[i]?.image_url) { firmas[i].src = sigs[i].image_url; firmas[i].placeholder = false; firmas[i].signer = p.name; f++; }
        else { firmas[i].label = 'FIRMA · ' + p.name; missing.push(p.name); }
      }
    });
    const now = new Date(), dv = { FECHA: today(), DATE: today(), DIA: pad(now.getDate()), MES: pad(now.getMonth() + 1), ANO: String(now.getFullYear()) };
    Object.entries(g).forEach(([name, list]) => { const k = key(name).replace('Ñ', 'N'); if (k in dv) list.slice(0, n).forEach(el => fitText(el, dv[k])); });
    return { people: people.length, n, d, f, missing, extra: Math.max(0, people.length - Math.max(names.length, firmas.length)) };
  }

  /* ---------- generar PDF ---------- */
  async function imageBytes(src) {
    if (src.startsWith('data:')) return { bytes: Uint8Array.from(atob(src.split(',')[1]), c => c.charCodeAt(0)), png: src.startsWith('data:image/png') };
    const b = await (await fetch(src)).blob();
    return { bytes: new Uint8Array(await b.arrayBuffer()), png: b.type === 'image/png' || /\.png(\?|$)/i.test(src) };
  }
  function naturalSize(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth || 1, h: i.naturalHeight || 1 }); i.onerror = rej; i.src = src; }); }
  async function buildPdf() {
    const { PDFDocument, rgb, StandardFonts } = window.PDFLib;
    const pdf = await PDFDocument.load(doc.bytes, { ignoreEncryption: true });
    const fonts = { n: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold), i: await pdf.embedFont(StandardFonts.HelveticaOblique), bi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique) };
    for (const el of doc.elements) {
      if (el.placeholder) continue;
      const page = pdf.getPage(el.page - 1), { height } = page.getSize();
      if (el.type === 'text') {
        const text = String(el.text || ''); if (!text) continue;
        const font = el.bold && el.italic ? fonts.bi : el.bold ? fonts.b : el.italic ? fonts.i : fonts.n;
        const size = fitPdfSize(el, text, font);
        const c = /^#([0-9a-f]{6})$/i.test(el.color || '') ? el.color : '#000000';
        const col = rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
        const y = height - el.y - size;
        page.drawText(text, { x: el.x, y, size, font, color: col });
        if (el.underline) page.drawLine({ start: { x: el.x, y: y - 2 }, end: { x: el.x + font.widthOfTextAtSize(text, size), y: y - 2 }, thickness: 1, color: col });
      } else if (el.type === 'signature' && el.src) {
        const { w, h } = await naturalSize(el.src);
        const boxFit = Math.min(el.width / w, el.height / h);
        const fit = el.manual ? boxFit : Math.min(boxFit, 72 / 300);
        const dw = w * fit, dh = h * fit;
        const { bytes, png } = await imageBytes(el.src);
        const img = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        page.drawImage(img, { x: el.x + el.width / 2 - dw / 2, y: height - el.y - el.height / 2 - dh / 2, width: dw, height: dh });
      }
    }
    // Igual que la extensión: dos pasadas de guardado para integrar las firmas en la página.
    let out = await pdf.save();
    try { out = await (await PDFDocument.load(out, { ignoreEncryption: true })).save(); out = await (await PDFDocument.load(out, { ignoreEncryption: true })).save(); } catch {}
    return out;
  }

  /* ---------- interfaz ---------- */
  function sheet(title, build) {
    const bg = h('div', 'sheet-bg'), box = h('div', 'sheet');
    box.append(h('h2', null, title)); bg.append(box);
    const close = () => bg.remove();
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    build(box, close); document.body.append(bg);
    return close;
  }
  function renderStart() {
    root.replaceChildren();
    const t = h('div', 'section-title'); t.append(h('h2', null, 'Editor de PDF')); root.append(t);
    const box = h('div', 'ed-start');
    const label = h('label', 'btn btn-red ed-open'); label.append('📂 Abrir PDF del móvil');
    const input = h('input'); input.type = 'file'; input.accept = 'application/pdf,.pdf'; input.hidden = true; input.id = 'edFile';
    input.onchange = () => input.files[0] && openFile(input.files[0]);
    label.append(input);
    box.append(label, h('p', 'hint', 'Abre el documento (por ejemplo, el que te llegó por WhatsApp o correo). Si es una plantilla del equipo, se reconocerá sola y podrás rellenar el personal con sus firmas.'), h('p', 'hint', window.AndroidBridge ? '💡 Más rápido: en el correo o WhatsApp, abre el PDF con «Abrir con… → Agenda Staff».' : '💡 Más rápido: en WhatsApp o en el correo, pulsa Compartir sobre el PDF y elige «Agenda Staff».'));
    root.append(box);
  }
  async function openFile(file) {
    root.replaceChildren(h('p', 'feedback', 'Abriendo el PDF…'));
    try {
      await libs();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdfjs = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const vp = (await pdfjs.getPage(1)).getViewport({ scale: 1 });
      Object.assign(doc, { name: file.name.replace(/\.pdf$/i, ''), bytes, pdfjs, pages: pdfjs.numPages, width: vp.width, height: vp.height, elements: [], template: null });
      selected = null; placing = null;
      await renderDoc();
      try {
        const [fp, list] = await Promise.all([fingerprint(), loadTemplates()]);
        const matches = list.filter(t => fingerprintsOf(t).includes(fp));
        if (matches.length === 1) { applyTemplate(matches[0]); toast(`Plantilla “${matches[0].name}” reconocida`); await renderDoc(); }
        else if (matches.length > 1) chooseTemplate(matches);
      } catch { /* sin conexión o sin plantillas: se puede editar igualmente */ }
    } catch (e) {
      renderStart(); toast('No se pudo abrir el PDF. ¿Es un PDF válido?');
    }
  }
  function chooseTemplate(list) {
    sheet('Elegir plantilla', (box, close) => {
      const search = h('input', 'input'); search.placeholder = 'Buscar plantilla…'; search.type = 'search';
      const listBox = h('div', 'chips ed-tpl-list');
      const draw = () => {
        listBox.replaceChildren();
        const q = key(search.value);
        (list || templates || []).filter(t => !q || key(t.name).includes(q)).slice(0, 80).forEach(t => {
          const b = h('button', 'chip', t.name); b.type = 'button';
          b.onclick = async () => { const n = applyTemplate(t); close(); toast(n ? `Plantilla aplicada: ${n} huecos` : 'Esta plantilla no encaja con el PDF'); await renderDoc(); };
          listBox.append(b);
        });
        if (!listBox.children.length) listBox.append(h('p', 'empty', 'No hay plantillas con ese nombre.'));
      };
      search.oninput = draw; draw();
      box.append(search, listBox);
      if (doc.template) { const q = h('button', 'btn btn-ghost', 'Quitar plantilla'); q.onclick = async () => { doc.elements = doc.elements.filter(e => !e.fromTemplate); doc.template = null; close(); await renderDoc(); }; box.append(q); }
    });
  }
  function fillPanel() {
    const g = groups(), panel = h('div', 'ed-fill');
    const head = h('div', 'ed-tpl'); head.append(h('strong', null, '🧩 ' + doc.template.name));
    const change = h('button', 'link', 'Cambiar'); change.onclick = async () => { await loadTemplates().catch(() => {}); chooseTemplate(); }; head.append(change);
    panel.append(head);
    const city = fieldElements('CIUDAD'), cat = fieldElements('CATEGORIA');
    if (city.length || cat.length) {
      const row = h('div', 'row');
      const mk = (lbl, els, store, opts) => {
        const f = h('div', 'field'); f.append(h('label', null, lbl));
        const i = h('input', 'input'); i.value = els[0].text || ''; if (opts) { i.setAttribute('list', 'edCats'); }
        i.onchange = () => { els.forEach(e => fitText(e, i.value.trim())); localStorage.setItem(store, i.value.trim()); drawOverlays(); };
        f.append(i); row.append(f);
      };
      if (city.length) mk('📍 Ciudad', city, 'pwa_lastCity');
      if (cat.length) mk('🏷️ Puesto', cat, 'pwa_lastCategory', true);
      const dl = h('datalist'); dl.id = 'edCats'; CATEGORY_OPTIONS.forEach(c => dl.append(new Option(c))); row.append(dl);
      panel.append(row);
    }
    const peopleSlots = (g.NOMBRE?.length || 0) + (g.DNI?.length || 0);
    if (!peopleSlots && g.FIRMA?.length) panel.append(h('p', 'hint', `✍️ Faltan ${g.FIRMA.length} firma(s): toca el hueco naranja de FIRMA en el documento para elegirla.`));
    if (peopleSlots) {
      const max = Math.max(g.NOMBRE?.length || 0, g.FIRMA?.length || 0);
      panel.append(h('label', 'ed-lbl', `👥 Personal (hasta ${max}) · un nombre por línea, con su DNI/NIE al lado o debajo`));
      const ta = h('textarea', 'input ed-ta'); ta.rows = 5; ta.placeholder = 'GARCÍA LÓPEZ, ANA  12345678A\nPÉREZ MARTÍN, LUIS\n87654321B';
      const go = h('button', 'btn', 'Rellenar personal y firmas');
      go.onclick = async () => {
        go.disabled = true; go.textContent = 'Buscando firmas…';
        try {
          const r = await fillPeople(ta.value);
          toast(`${r.n} nombres · ${r.d} DNI · ${r.f} firmas` + (r.missing.length ? ` · sin firma: ${r.missing.length}` : ''));
          await renderDoc();
          if (r.missing.length) sheet('Faltan firmas', (b, close) => { b.append(h('p', 'hint', 'No hay firma guardada para:'), h('p', null, r.missing.join(', ')), h('p', 'hint', 'Puedes poner su firma a mano con «＋ Firma» o dejar el hueco vacío.')); const ok = h('button', 'btn', 'Entendido'); ok.onclick = close; b.append(ok); });
        } catch (e) { toast(e.message); go.disabled = false; go.textContent = 'Rellenar personal y firmas'; }
      };
      panel.append(ta, go);
    }
    Object.entries(g).filter(([name, list]) => list[0].type === 'text' && !PEOPLE_FIELDS.includes(key(name)) && !FIXED_FIELDS.includes(key(name))).forEach(([name, list]) => {
      const isDate = DATE_FIELDS.includes(key(name).replace('Ñ', 'N'));
      panel.append(h('label', 'ed-lbl', `📝 ${name} (${list.length})` + (list.length > 1 ? ' · un valor por línea' : '')));
      const ta = h(list.length > 1 ? 'textarea' : 'input', 'input'); if (list.length > 1) ta.rows = Math.min(4, list.length);
      if (isDate) ta.value = list.map(() => today()).join('\n');
      const ok = h('button', 'btn btn-ghost', 'Aplicar ' + name);
      ok.onclick = async () => { const vals = String(ta.value).split(/\r?\n/).map(v => v.trim()).filter(Boolean); if (!vals.length) return toast('Escribe un valor'); list.slice(0, vals.length).forEach((el, i) => fitText(el, vals[i])); await renderDoc(); };
      panel.append(ta, ok);
    });
    if (!Object.keys(g).length) panel.append(h('p', 'hint', '✓ Todos los huecos de la plantilla están rellenos.'));
    return panel;
  }
  async function renderDoc() {
    root.replaceChildren();
    const top = h('div', 'ed-top');
    top.append(h('strong', 'ed-name', '📄 ' + doc.name));
    const other = h('button', 'link', 'Abrir otro'); other.onclick = () => { if (!doc.elements.some(e => !e.placeholder && !e.fixedAuto) || confirm('¿Abrir otro PDF? Se perderán los cambios de este.')) renderStart(); };
    top.append(other); root.append(top);
    if (doc.template) root.append(fillPanel());
    else { const tb = h('button', 'btn btn-ghost ed-usetpl', '🧩 Usar una plantilla del equipo'); tb.onclick = async () => { try { await loadTemplates(); chooseTemplate(); } catch (e) { toast(e.message); } }; root.append(tb); }

    const tools = h('div', 'ed-tools');
    [['text', '＋ Texto'], ['date', '＋ Fecha'], ['signature', '＋ Firma']].forEach(([type, label]) => {
      const b = h('button', 'ed-tool', label); b.type = 'button'; b.dataset.type = type;
      b.onclick = () => startPlacing(type); tools.append(b);
    });
    root.append(tools);
    root.append(h('p', 'hint ed-hint', 'Toca un elemento para moverlo, cambiar su tamaño o borrarlo. Arrástralo con el dedo para colocarlo.'));

    const pages = h('div', 'ed-pages'); root.append(pages);
    const width = Math.min(root.clientWidth || 360, 560);
    scale = width / doc.width;
    for (let n = 1; n <= doc.pages; n++) {
      const wrap = h('div', 'ed-page'); wrap.dataset.page = n;
      const page = await doc.pdfjs.getPage(n);
      const vp = page.getViewport({ scale: scale * Math.min(2.5, window.devicePixelRatio || 1) });
      const canvas = h('canvas'); canvas.width = vp.width; canvas.height = vp.height;
      const pvp = page.getViewport({ scale });
      canvas.style.width = pvp.width + 'px'; canvas.style.height = pvp.height + 'px';
      wrap.style.width = pvp.width + 'px'; wrap.style.height = pvp.height + 'px';
      const layer = h('div', 'ed-layer');
      layer.addEventListener('click', e => onPageTap(e, n, layer));
      wrap.append(canvas, layer); pages.append(wrap);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    }
    if (doc.pages > 1) pages.prepend(h('p', 'hint', `${doc.pages} páginas`));
    drawOverlays();

    const gen = h('button', 'btn btn-red ed-generate', '✅ Generar PDF'); gen.onclick = generate;
    root.append(gen);
  }
  function drawOverlays() {
    root.querySelectorAll('.ed-layer').forEach(l => l.replaceChildren());
    doc.elements.forEach((el, i) => {
      const layer = root.querySelector(`.ed-page[data-page="${el.page}"] .ed-layer`); if (!layer) return;
      const d = h('div', 'ed-el' + (el.placeholder ? ' ph' : '') + (selected === el ? ' sel' : ''));
      Object.assign(d.style, { left: el.x * scale + 'px', top: el.y * scale + 'px', width: el.width * scale + 'px', height: el.height * scale + 'px' });
      if (el.placeholder) { d.textContent = el.label; }
      else if (el.type === 'text') { const s = h('span', null, el.text); s.style.fontSize = el.size * scale + 'px'; s.style.fontWeight = el.bold ? '700' : '400'; s.style.color = el.color || '#000'; d.append(s); }
      else if (el.src) { const img = new Image(); img.src = el.src; img.alt = ''; d.append(img); }
      if (!el.fromTemplate || !el.placeholder) attachDrag(d, el);
      if (el.placeholder && el.type === 'signature') d.onclick = ev => { ev.stopPropagation(); pickSignature(async sig => { el.src = sig.image_url; el.placeholder = false; el.signer = sig.name; const y = window.scrollY; await renderDoc(); window.scrollTo(0, y); }); };
      layer.append(d);
    });
  }
  function attachDrag(d, el) {
    let sx, sy, ox, oy, moved = false;
    d.addEventListener('pointerdown', e => { e.stopPropagation(); d.setPointerCapture(e.pointerId); sx = e.clientX; sy = e.clientY; ox = el.x; oy = el.y; moved = false; });
    d.addEventListener('pointermove', e => {
      if (sx == null) return;
      const dx = (e.clientX - sx) / scale, dy = (e.clientY - sy) / scale;
      if (!moved && Math.hypot(dx * scale, dy * scale) < 6) return;
      moved = true;
      el.x = Math.max(0, Math.min(doc.width - el.width, ox + dx)); el.y = Math.max(0, Math.min(doc.height - el.height, oy + dy));
      d.style.left = el.x * scale + 'px'; d.style.top = el.y * scale + 'px';
    });
    d.addEventListener('pointerup', e => { const wasMoved = moved; sx = null; if (!wasMoved) { selected = el; drawOverlays(); elementMenu(el); } });
    d.addEventListener('click', e => e.stopPropagation());
  }
  function elementMenu(el) {
    sheet(el.type === 'signature' ? 'Firma' + (el.signer ? ' · ' + el.signer : '') : 'Texto', (box, close) => {
      const done = () => { selected = null; close(); drawOverlays(); };
      if (el.type === 'text') {
        const i = h('input', 'input'); i.value = el.text; box.append(i);
        const save = h('button', 'btn', 'Guardar texto'); save.onclick = () => { const v = i.value.trim(); if (!v) return; if (el.field) fitText(el, v); else { el.text = v; resizeText(el); } done(); }; box.append(save);
      }
      const row = h('div', 'row');
      const bigger = h('button', 'btn btn-ghost', 'A+ Más grande'), smaller = h('button', 'btn btn-ghost', 'A− Más pequeño');
      const zoom = f => { if (el.type === 'text') { el.size = Math.max(6, Math.min(72, el.size * f)); el.field = el.field && null; resizeText(el); } else { const cx = el.x + el.width / 2, cy = el.y + el.height / 2; el.width *= f; el.height *= f; el.x = cx - el.width / 2; el.y = cy - el.height / 2; el.manual = true; } drawOverlays(); };
      bigger.onclick = () => zoom(1.15); smaller.onclick = () => zoom(1 / 1.15);
      bigger.style.flex = smaller.style.flex = '1'; row.append(smaller, bigger); box.append(row);
      const del = h('button', 'btn btn-ghost', el.fromTemplate ? 'Vaciar hueco' : '🗑 Borrar');
      del.style.color = '#fca5a5';
      del.onclick = () => { if (el.fromTemplate) { el.placeholder = true; el.text = ''; el.src = ''; } else doc.elements.splice(doc.elements.indexOf(el), 1); done(); };
      const ok = h('button', 'btn', 'Listo'); ok.onclick = done;
      box.append(del, ok);
    });
  }
  function resizeText(el) {
    const ctx = (fitText.c ||= document.createElement('canvas')).getContext('2d');
    ctx.font = `${el.bold ? 700 : 400} ${el.size}px Helvetica, Arial, sans-serif`;
    el.width = Math.max(20, ctx.measureText(el.text).width + 6); el.height = el.size + 8;
  }
  function startPlacing(type) {
    placing = type;
    root.querySelectorAll('.ed-tool').forEach(b => b.classList.toggle('on', b.dataset.type === type));
    toast('Toca en el documento donde quieres ponerlo');
  }
  function onPageTap(e, page, layer) {
    if (!placing) return;
    const r = layer.getBoundingClientRect(), x = (e.clientX - r.left) / scale, y = (e.clientY - r.top) / scale, type = placing;
    placing = null; root.querySelectorAll('.ed-tool').forEach(b => b.classList.remove('on'));
    const addText = text => { const el = { page, type: 'text', x, y, size: 12, color: '#000000', text }; resizeText(el); el.x = Math.min(el.x, doc.width - el.width); el.y = Math.max(0, el.y - el.height / 2); doc.elements.push(el); drawOverlays(); };
    if (type === 'date') addText(today());
    else if (type === 'text') sheet('Añadir texto', (box, close) => { const i = h('input', 'input'); i.placeholder = 'Escribe el texto…'; const ok = h('button', 'btn', 'Añadir'); ok.onclick = () => { if (i.value.trim()) addText(i.value.trim()); close(); }; box.append(i, ok); setTimeout(() => i.focus(), 50); });
    else pickSignature(sig => { const w = 130, hgt = 52; doc.elements.push({ page, type: 'signature', x: Math.max(0, Math.min(doc.width - w, x - w / 2)), y: Math.max(0, y - hgt / 2), width: w, height: hgt, src: sig.image_url, signer: sig.name, manual: false }); drawOverlays(); });
  }
  function pickSignature(onPick) {
    sheet('Elegir firma', (box, close) => {
      const i = h('input', 'input'); i.type = 'search'; i.placeholder = 'Nombre o apellido…';
      const res = h('div', 'sig-grid'), fb = h('p', 'feedback', 'Escribe al menos 2 letras.');
      let t;
      i.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
        const token = i.value.trim().split(/\s+/).sort((a, b) => b.length - a.length)[0] || '';
        if (token.length < 2) { res.replaceChildren(); fb.textContent = 'Escribe al menos 2 letras.'; return; }
        fb.textContent = 'Buscando…';
        const r = await api(`signatures?select=id,name,image_url&name=ilike.${encodeURIComponent('*' + token + '*')}&order=name.asc&limit=24`);
        const words = key(i.value).split(/\s+/).filter(Boolean);
        const rows = r.ok ? (await r.json()).filter(s => s.image_url && words.every(w => key(s.name).includes(w))) : [];
        res.replaceChildren(); fb.textContent = rows.length ? 'Toca la firma:' : 'No hay firmas con ese nombre.';
        rows.forEach(s => { const b = h('button', 'sig'); b.type = 'button'; const im = new Image(); im.src = s.image_url; im.alt = ''; b.append(im, h('span', null, s.name)); b.onclick = () => { close(); onPick(s); }; res.append(b); });
      }, 300); };
      box.append(i, fb, res); setTimeout(() => i.focus(), 50);
    });
  }
  async function generate() {
    const empty = doc.elements.filter(e => e.placeholder).length;
    if (empty && !confirm(`Quedan ${empty} hueco(s) sin rellenar. Se dejarán en blanco. ¿Generar el PDF igualmente?`)) return;
    const btn = root.querySelector('.ed-generate'); btn.disabled = true; btn.textContent = 'Generando…';
    try {
      const bytes = await buildPdf();
      const name = (doc.name || 'documento') + '-firmado.pdf';
      const file = new File([bytes], name, { type: 'application/pdf' });
      sheet('PDF listo ✅', (box, close) => {
        box.append(h('p', 'hint', name));
        const bridge = window.AndroidBridge;
        if (bridge || navigator.canShare?.({ files: [file] })) { const s = h('button', 'btn', '📤 Compartir (WhatsApp, correo…)'); s.onclick = async () => { try { if (bridge) bridge.shareBase64File(name, 'application/pdf', await blobBase64(file)); else await navigator.share({ files: [file], title: name }); } catch (e) { if (e?.name !== 'AbortError') toast('No se pudo compartir'); } }; box.append(s); }
        const d = h('button', 'btn btn-ghost', '⬇ Descargar'); d.onclick = async () => { if (bridge) { bridge.saveBase64File(name, 'application/pdf', await blobBase64(file)); return; } const url = URL.createObjectURL(file); const a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); };
        const c = h('button', 'btn btn-ghost', 'Seguir editando'); c.onclick = close;
        box.append(d, c);
      });
    } catch (e) { toast('No se pudo generar el PDF'); console.error(e); }
    finally { btn.disabled = false; btn.textContent = '✅ Generar PDF'; }
  }

  // PDF recibido desde el menú "Compartir" de Android (lo guarda el service worker).
  async function takeShared() {
    if (window.__agendaStaffPdf) { const f = window.__agendaStaffPdf; window.__agendaStaffPdf = null; await openFile(f); return true; }
    if (!('caches' in window)) return false;
    try {
      const cache = await caches.open('agenda-staff-compartido');
      const res = await cache.match('./compartido.pdf');
      if (!res) return false;
      const name = decodeURIComponent(res.headers.get('X-File-Name') || 'documento.pdf');
      const blob = await res.blob();
      await cache.delete('./compartido.pdf');
      await openFile(new File([blob], name, { type: 'application/pdf' }));
      return true;
    } catch { return false; }
  }

  // PDF recibido desde la app Android ("Abrir con…" o "Compartir").
  window.AgendaStaffOpenPdf = (b64, name) => {
    try {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      window.__agendaStaffPdf = new File([bytes], name || 'documento.pdf', { type: 'application/pdf' });
      if (typeof session !== 'undefined' && session && typeof setTab === 'function') setTab('editor');
    } catch { toast('No se pudo abrir el PDF'); }
  };

  window.MobileEditor = {
    async show() {
      root = document.getElementById('tab-editor');
      if (await takeShared()) { history.replaceState(null, '', location.pathname + '#editor'); return; }
      if (!root.childElementCount) renderStart();
    },
    _doc: doc, _parsePeople: parsePeople, _fingerprint: fingerprint
  };
})();
