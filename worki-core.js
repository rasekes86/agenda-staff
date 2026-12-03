/* Workí — núcleo compartido (panel lateral y editor de PDF).
 * Dibujo y poses, lecciones con su paso a paso, buscador, progreso y logros.
 * Sin dependencias ni código en línea (válido para Manifest V3).
 */
(function () {
  'use strict';
  if (window.Worki) return;

  const RED = '#E42320';
  const INK = '#1B1F3B';
  const STORAGE_KEY = 'workiProgreso';

  /* ================= DIBUJO ================= */
  const BODY = `<polyline points="50,40 100,210 150,90 200,210 250,40" fill="none" stroke="${RED}" stroke-width="70" stroke-linejoin="round" stroke-linecap="round"/>`;
  const SHOES = `<ellipse cx="98" cy="252" rx="32" ry="14" fill="${INK}"/><ellipse cx="202" cy="252" rx="32" ry="14" fill="${INK}"/>` +
    `<path d="M70,258 L126,258 M174,258 L230,258" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
  const CAP = `<g class="wk-cap"><rect x="128" y="40" width="44" height="18" rx="3" fill="${INK}"/>` +
    `<polygon points="96,38 150,18 204,38 150,58" fill="${INK}"/>` +
    `<g class="wk-tassel"><path d="M150,38 L194,46 L196,72" fill="none" stroke="#F5B700" stroke-width="4" stroke-linecap="round"/><circle cx="196" cy="76" r="6" fill="#F5B700"/></g></g>`;
  const eyes = (dx, dy) => `<g class="wk-eyes"><ellipse cx="127" cy="128" rx="15" ry="18" fill="#fff"/><ellipse cx="173" cy="128" rx="15" ry="18" fill="#fff"/>` +
    `<circle cx="${130 + dx}" cy="${131 + dy}" r="8" fill="${INK}"/><circle cx="${176 + dx}" cy="${131 + dy}" r="8" fill="${INK}"/>` +
    `<circle cx="${132 + dx}" cy="${128 + dy}" r="3" fill="#fff"/><circle cx="${178 + dx}" cy="${128 + dy}" r="3" fill="#fff"/></g>`;
  const HAPPY_EYES = `<path d="M113,132 Q127,114 141,132 M159,132 Q173,114 187,132" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  const GLASSES = `<g fill="none" stroke="${INK}" stroke-width="5"><circle cx="127" cy="128" r="22"/><circle cx="173" cy="128" r="22"/><path d="M149,126 Q150,121 151,126"/></g>`;
  const CHEEKS = `<ellipse cx="104" cy="160" rx="8" ry="5" fill="#FF8A80"/><ellipse cx="196" cy="160" rx="8" ry="5" fill="#FF8A80"/>`;
  const SMILE = `<path d="M137,164 Q150,180 163,164" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  const OPEN_SMILE = `<path d="M133,160 Q150,188 167,160 Z" fill="${INK}"/>`;
  const HMM = `<path d="M140,168 Q150,162 162,168" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
  const hand = (x, y) => `<circle cx="${x}" cy="${y}" r="13" fill="#fff" stroke="${INK}" stroke-width="3"/>`;
  const arm = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${RED}" stroke-width="17" stroke-linecap="round"/>`;
  const POINTER_ARM = `<g class="wk-arm-r">${arm(255, 120, 292, 88)}<line x1="294" y1="86" x2="336" y2="14" stroke="#8B5A2B" stroke-width="6" stroke-linecap="round"/><circle cx="337" cy="12" r="5" fill="#F5B700"/>${hand(294, 86)}</g>`;
  const CONFETTI = `<g class="wk-confetti"><circle cx="20" cy="10" r="6" fill="#FF6B00"/><circle cx="300" cy="4" r="6" fill="#2E6BFF"/>` +
    `<rect x="60" y="-2" width="10" height="10" fill="#FF8A80" transform="rotate(20 65 3)"/><circle cx="250" cy="0" r="5" fill="#22A06B"/>` +
    `<rect x="230" y="30" width="9" height="9" fill="#F5B700" transform="rotate(-15 234 34)"/><circle cx="70" cy="40" r="4" fill="#2E6BFF"/></g>`;

  const frame = inner => `<svg class="wk-svg" viewBox="-12 -6 362 284" aria-hidden="true" focusable="false">${inner}</svg>`;
  const POSES = {
    explica: () => frame(`<g class="wk-arm-l">${arm(45, 135, 18, 185)}${hand(16, 189)}</g>` + BODY + POINTER_ARM + SHOES + CAP + eyes(0, 0) + GLASSES + CHEEKS + SMILE),
    piensa: () => frame(`<g class="wk-arm-l">${arm(45, 135, 18, 185)}${hand(16, 189)}</g>` + BODY + `<g class="wk-arm-r">${arm(255, 140, 228, 182)}${hand(224, 178)}</g>` + SHOES + CAP + eyes(4, -8) + GLASSES + HMM +
      `<circle cx="290" cy="50" r="7" fill="${INK}" opacity=".25"/><circle cx="312" cy="24" r="11" fill="${INK}" opacity=".25"/>`),
    // Icono pequeño para la barra: sin brazos para que se lea bien a pocos píxeles.
    mini: () => `<svg class="wk-svg wk-mini" viewBox="14 4 272 266" aria-hidden="true" focusable="false">${BODY}${SHOES}${CAP}${eyes(0, 0)}${GLASSES}</svg>`,
    feliz: () => frame(CONFETTI + `<g class="wk-arm-l">${arm(45, 110, 10, 58)}${hand(8, 54)}</g>` + `<g class="wk-arm-r">${arm(255, 110, 290, 58)}${hand(292, 54)}</g>` + BODY + SHOES + CAP + HAPPY_EYES + GLASSES + CHEEKS + OPEN_SMILE)
  };

  /* ================= LECCIONES =================
   * where: 'panel' (panel lateral) o 'editor' (editor de PDF); tool: pestaña del editor.
   * Cada paso: t (texto, **negrita**), sel (botón que se resalta en la guía en pantalla,
   * se usa el primero visible) y ui (réplica visual de lo que hay que pulsar).
   * Tipos de ui: pri (azul), ok (verde), red, purple, dark, key (tecla), field (campo de texto).
   */
  const LESSONS = [
    {
      id: 'agenda', icon: '📅', title: 'Añadir un evento a la agenda', sub: 'Citas, servicios y entrevistas', where: 'panel',
      keywords: 'agenda evento cita calendario entrevista servicio recordatorio añadir crear dia fecha hora color publico',
      intro: 'Empecemos por lo básico: organizar la agenda.',
      steps: [
        { t: 'Pulsa **+ Añadir** en la barra de arriba.', sel: '#btnAddEvent', ui: [['pri', '+ Añadir']] },
        { t: 'Escribe el **Título** del evento.', sel: '#inputTitle', ui: [['field', 'Nombre del evento']] },
        { t: 'Elige la **Fecha**. La hora y la descripción son opcionales.', sel: '#inputDate', ui: [['field', 'dd/mm/aaaa']] },
        { t: 'Marca **Visible para todos** si el equipo también tiene que verlo.', sel: '#inputPublic', ui: [['dark', '☑ Visible para todos']] },
        { t: 'Elige un **color**: azul es pendiente, rojo servicios y naranja entrevista.', sel: '#colorPicker', ui: [['pri', '●'], ['red', '●'], ['orange', '●']] },
        { t: 'Pulsa **Guardar**. El calendario de la barra de arriba muestra u oculta el mes completo.', sel: '#eventForm .btn-pri', ui: [['pri', 'Guardar']] }
      ],
      tip: 'Los eventos visibles para todos llevan el aviso 🌍 Público: úsalo solo para lo que el equipo deba ver.',
      action: { label: 'Añadir un evento', type: 'click', target: 'btnAddEvent' }
    },
    {
      id: 'firmas', icon: '✍️', title: 'Usar el gestor de firmas', sub: 'Buscar, subir y descargar firmas', where: 'panel',
      keywords: 'firma firmas gestor buscar subir descargar zip carga masiva baja resolucion calidad nueva png svg',
      intro: 'Hoy aprendemos a manejar las firmas del equipo. ¡Lápiz en mano!',
      steps: [
        { t: 'Abre el gestor con el icono del **lápiz** de la barra de arriba.', sel: '#btnSignatures', ui: [['dark', '✎ Gestor de firmas']] },
        { t: 'Escribe uno o varios nombres, **uno por línea** (APELLIDOS, NOMBRE).', sel: '#signatureSearchInput', ui: [['field', 'GARCÍA LÓPEZ, ANA']] },
        { t: 'Pulsa la **lupa** para buscar.', sel: '#btnSearchSignature', ui: [['pri', '🔍']] },
        { t: 'El botón de **lista** muestra todas, el de **imagen** las previsualiza y el del **triángulo** busca las de baja resolución para renovarlas.', sel: '.signatures-search-btns', ui: [['dark', '☰'], ['dark', '🖼'], ['dark', '⚠']] },
        { t: 'Si una firma no aparece, el gestor te ofrece **subir una nueva**: arrastra la imagen o haz clic.', sel: '#signaturesUploadSection, #signaturesResults', ui: [['dark', '📝 Arrastra una imagen']] },
        { t: 'Para subir muchas a la vez usa **Carga masiva**: el nombre de cada archivo será el nombre de la firma.', sel: '#signaturesBulkSection', ui: [['dark', '📦 Carga Masiva']] },
        { t: 'Con **Descargar todas las firmas (.ZIP)** tienes una copia de todas con su nombre.', sel: '#btnDownloadAllSignatures', ui: [['ok', '⬇ Descargar todas las firmas (.ZIP)']] }
      ],
      tip: 'Pon el nombre del archivo igual que en el listado de personal (APELLIDOS, NOMBRE). Así las plantillas encuentran la firma solas.',
      action: { label: 'Abrir el gestor de firmas', type: 'click', target: 'btnSignatures' }
    },
    {
      id: 'captura', icon: '✂️', title: 'Capturar firmas con la tijera', sub: 'Capturar área de pantalla y guardarla como firma', where: 'panel',
      keywords: 'tijera tijeras captura capturar area pantalla recorte recortar screenshot imagen firma guardar png copiar correo transparente',
      intro: '¿La firma está en un correo, un PDF o una web? Con la tijera la recortamos y la guardamos sin descargar nada.',
      steps: [
        { t: 'Abre la página donde está la firma y pulsa la **tijera ✂** (Capturar área de pantalla) de la barra de arriba.', sel: '#btnScreenshot', ui: [['dark', '✂ Capturar área de pantalla']] },
        { t: 'En la página verás "Arrastra para seleccionar el área". **Arrastra** un recuadro sobre la firma. Con **Esc** cancelas.', sel: null, ui: [['dark', '⬚ Arrastra sobre la firma'], ['key', 'Esc']] },
        { t: 'En **Confirma el recorte** verás la firma ya sin el fondo blanco. Si no quedó bien, pulsa **Repetir**.', sel: '.sidepanel-crop-preview-checker', ui: [['dark', 'Repetir'], ['dark', 'Cancelar']] },
        { t: 'Pulsa **Guardar en firmas**.', sel: '[data-action="save-signature"]', ui: [['pri', 'Guardar en firmas']] },
        { t: 'Escribe el nombre completo, como **APELLIDO 1 APELLIDO 2, NOMBRE**, y pulsa **Guardar firma**. Ya podrás buscarla en el gestor de firmas.', sel: 'input[placeholder="APELLIDO 1 APELLIDO 2, NOMBRE"]', ui: [['field', 'GARCÍA LÓPEZ, ANA'], ['pri', 'Guardar firma']] },
        { t: '¿Solo necesitas la imagen? En el paso del recorte pulsa **Descargar PNG**: se descarga con fondo transparente y se copia al portapapeles.', sel: null, ui: [['dark', 'Descargar PNG']] }
      ],
      tip: 'Amplía la página antes de recortar: cuanto más grande se vea la firma en pantalla, mejor calidad tendrá la captura.',
      action: { label: 'Empezar una captura con la tijera', type: 'click', target: 'btnScreenshot' }
    },
    {
      id: 'editar', icon: '📝', title: 'Editar un PDF', sub: 'Texto, firmas, fechas y más', where: 'editor', tool: 'editor',
      keywords: 'editar pdf texto imagen firma fecha check x workout ciudad categoria cif mover tamaño guardar deshacer doble clic',
      intro: 'Vamos a editar un PDF como profesionales. Atención a los trucos del final.',
      steps: [
        { t: 'Abre el editor con el icono del **documento** y pulsa **Cargar PDF**. Cada PDF abre su pestaña.', sel: '#btnUpload', ui: [['pri', '⬆ Cargar PDF']] },
        { t: 'En **Añadir elementos** tienes texto, imagen, firma, fechas, ✓ y ✗, la **W** (WORKOUT EVENTS), ciudad, categoría y CIF.', sel: '.sidebar-section:has(#btnAddText), #btnAddText', ui: [['dark', 'T Añadir texto'], ['ok', '✎ Añadir firma'], ['purple', '📅 Fecha completa'], ['red', 'W']] },
        { t: '**Doble clic** en una zona vacía añade un texto; doble clic sobre un texto lo edita.', sel: '#canvasArea', ui: [['key', 'Doble clic']] },
        { t: 'Arrastra para mover y usa las **esquinas azules** para el tamaño. **Shift + clic** selecciona varios y **Supr** los borra.', sel: '#canvasArea', ui: [['key', 'Shift'], ['key', 'Supr']] },
        { t: '**Ctrl+Z** deshace y **Ctrl+Y** rehace. El editor guarda un borrador automático.', sel: '#btnUndo', ui: [['key', 'Ctrl'], ['key', 'Z'], ['key', 'Y']] },
        { t: 'Cuando esté listo, pulsa **Guardar** para descargar el PDF.', sel: '#btnSave', ui: [['ok', '💾 Guardar']] }
      ],
      tip: 'Arrastra sobre el PDF para seleccionar todo lo que hay en una zona de una sola vez.',
      action: { label: 'Abrir el editor de PDF', type: 'editor' }
    },
    {
      id: 'crear-plantilla', icon: '📐', title: 'Crear una plantilla', sub: 'Crearla y rellenarla para todo el equipo', where: 'editor', tool: 'editor',
      keywords: 'plantilla crear nueva hueco huecos campos detectar nombre dni fecha firma posicion guardar modelo rellenar listado personal nie colectivo colectiva individual trabajador pdf por persona zip vista previa confirmar capturar texto',
      intro: 'Una plantilla recuerda dónde va cada dato. Primero la creamos y después la rellenamos para todo el equipo en un momento.',
      steps: [
        { t: 'Usa un PDF base **sin datos personales** (la miniatura se comparte con el equipo) y cárgalo con **Cargar PDF**.', sel: '#btnUpload', ui: [['pri', '⬆ Cargar PDF']] },
        { t: 'Pulsa **Plantillas**.', sel: '#btnOpenTemplates', ui: [['purple', '📐 Plantillas']] },
        { t: 'Pulsa **+ Nueva plantilla**.', sel: '#btnShowSaveView', ui: [['purple', '+ Nueva plantilla']] },
        { t: 'Escribe el **nombre** de la plantilla.', sel: '#templateNameInput', ui: [['field', 'Ficha empleado']] },
        { t: 'Pulsa **＋ Marcar hueco en el PDF**, marca la zona y elige qué es: Nombre, DNI, Fecha, Firma, Ciudad…', sel: '#btnPlaceTemplateSlot', ui: [['purple', '＋ Marcar hueco en el PDF'], ['dark', '👤 Nombre'], ['dark', '🪪 DNI']] },
        { t: 'En la barra de plantilla, **✨ Detectar campos** propone solo Nombre, DNI, Fecha y Firma. Revisa lo que propone.', sel: '#btnDetectTemplateFields', ui: [['dark', '✨ Detectar campos']] },
        { t: 'Con **↔ Ajustar huecos sobre el PDF** mueves o cambias el tamaño de cada hueco.', sel: '#btnAdjustTemplateSlots', ui: [['dark', '↔ Ajustar huecos']] },
        { t: 'Pulsa **Guardar plantilla**. Solo guarda posiciones y tamaños, nunca los datos.', sel: '#btnSaveTemplateCanvas, #btnConfirmSaveTemplate', ui: [['pri', '💾 Guardar plantilla']] },
        { t: 'Ahora, a rellenarla: con la plantilla aplicada pulsa **Rellenar plantilla**. (Otro día, primero elígela en **Plantillas**.)', sel: '#btnFillTemplate', ui: [['ok', '✎ Rellenar plantilla']] },
        { t: 'Pega el listado: **una persona por línea**, con el DNI/NIE en la misma línea o justo debajo. También puedes **Capturar texto de la pantalla**.', sel: '#templatePeopleInput', ui: [['field', 'GARCÍA LÓPEZ, ANA 12345678A']] },
        { t: 'Elige **Documento colectivo** (todos en un PDF) o **Un PDF por persona** (solo quienes tengan firma guardada).', sel: '.fill-template-people, .generate-individual-documents', ui: [['pri', 'Documento colectivo'], ['ok', 'Un PDF por persona']] },
        { t: 'Revisa la **Vista previa**: avisa de firmas o campos que faltan. Nada se aplica hasta **Confirmar**.', sel: '#confirmTemplatePreview', ui: [['pri', 'Confirmar y generar PDFs']] },
        { t: 'Con "Un PDF por persona" revisas las firmas y se descarga un **ZIP** con los PDF y un informe.', sel: null, ui: [['dark', '🗜 ZIP + informe']] }
      ],
      tip: '"Detectar campos" es una sugerencia: revisa los huecos. Y si alguien sale "sin firma guardada", súbela antes en el gestor de firmas con su nombre exacto.',
      action: { label: 'Abrir el editor de PDF', type: 'editor' }
    },
    {
      id: 'modificar', icon: '🧩', title: 'Modificar PDFs', sub: 'Juntar, separar u ordenar páginas', where: 'editor', tool: 'merge',
      parts: ['juntar', 'separar', 'paginas'],
      keywords: 'modificar juntar unir combinar fusionar merge separar dividir partir split cortar extraer rangos bloques ordenar reordenar paginas mover duplicar borrar eliminar pagina orden pdfs varios',
      intro: '¿Qué quieres hacer con tus PDF? Elige una opción y te lo enseño.',
      steps: [],
      tip: 'Para cambiar de sitio una página suelta no hace falta separar y volver a juntar: usa la pestaña Páginas.'
    },
    {
      id: 'juntar', parent: 'modificar', icon: '🧩', title: 'Juntar PDFs', sub: 'Varios archivos en uno', where: 'editor', tool: 'merge',
      keywords: 'juntar unir combinar fusionar merge pdfs varios uno solo archivo',
      intro: 'Juntar PDFs es facilísimo. Te lo explico en un minuto.',
      steps: [
        { t: 'En el editor, pulsa la pestaña **Juntar**.', sel: '.tool-tab[data-tool="merge"]', ui: [['dark', '⧉ Juntar']] },
        { t: 'Arrastra los PDF a la zona de carga o haz clic para elegirlos.', sel: '#mergeMainDropzone', ui: [['dark', '📄 Arrastra PDFs para juntar']] },
        { t: '**Arrástralos** en la lista para ponerlos en el orden que quieras.', sel: '#mergeMainPreview, #mergeMainDropzone', ui: [['key', '↕ Arrastrar']] },
        { t: 'Pulsa **Juntar PDFs** y se descargará un único documento.', sel: '#btnMergePdfs', ui: [['pri', 'Juntar PDFs']] }
      ],
      tip: 'Si luego necesitas cambiar una página suelta de sitio, usa la pestaña Páginas.',
      action: { label: 'Abrir Juntar PDFs', type: 'editor' }
    },
    {
      id: 'separar', parent: 'modificar', icon: '✂️', title: 'Separar un PDF', sub: 'Sacar páginas o rangos', where: 'editor', tool: 'split',
      keywords: 'separar dividir partir split cortar extraer paginas rangos bloques',
      intro: 'A veces solo necesitas unas páginas. Así se separan.',
      steps: [
        { t: 'Carga el PDF con **Cargar PDF**.', sel: '#btnUpload', ui: [['pri', '⬆ Cargar PDF']] },
        { t: 'Pulsa la pestaña **Separar**.', sel: '.tool-tab[data-tool="split"]', ui: [['dark', '✂ Separar']] },
        { t: 'Elige **Páginas individuales**, **Bloques de páginas** (cuántas por bloque) o **Rangos personalizados** (uno por línea).', sel: '#splitOptions', ui: [['dark', '◉ Páginas individuales'], ['dark', '○ Bloques'], ['dark', '○ Rangos']] },
        { t: 'Pulsa **Separar PDF** para descargar los archivos.', sel: '#btnSplitPdf', ui: [['pri', 'Separar PDF']] }
      ],
      tip: 'Los bloques son útiles cuando cada persona ocupa siempre el mismo número de páginas.',
      action: { label: 'Abrir Separar PDF', type: 'editor' }
    },
    {
      id: 'paginas', parent: 'modificar', icon: '🗂️', title: 'Ordenar páginas', sub: 'Mover, duplicar o borrar páginas', where: 'editor', tool: 'pages',
      keywords: 'ordenar reordenar paginas mover duplicar borrar eliminar pagina orden',
      intro: 'Pongamos cada página en su sitio.',
      steps: [
        { t: 'Carga el PDF y pulsa la pestaña **Páginas**.', sel: '.tool-tab[data-tool="pages"]', ui: [['dark', '▦ Páginas']] },
        { t: '**Arrastra** las miniaturas para cambiar el orden.', sel: '#pageThumbnails, #pagesNoPdf', ui: [['key', '↕ Arrastrar']] },
        { t: 'Usa **⧉** para duplicar una página y **×** para eliminarla.', sel: '#pageThumbnails, #pagesNoPdf', ui: [['dark', '⧉'], ['red', '×']] },
        { t: 'Pulsa **Guardar** para descargar el PDF.', sel: '#btnSave', ui: [['ok', '💾 Guardar']] }
      ],
      tip: 'Haz clic en una miniatura para ir directamente a esa página.',
      action: { label: 'Abrir Páginas', type: 'editor' }
    },
    {
      id: 'imagenes', icon: '🖼️', title: 'Pasar imágenes a PDF', sub: 'Fotos y capturas en un PDF', where: 'editor', tool: 'imgToPdf',
      keywords: 'imagen imagenes foto fotos jpg png webp captura convertir pdf escanear',
      intro: '¿Tienes fotos de documentos? Las convertimos en un PDF.',
      steps: [
        { t: 'En el editor, pulsa la pestaña **Img→PDF**.', sel: '.tool-tab[data-tool="imgToPdf"]', ui: [['dark', '🖼 Img→PDF']] },
        { t: 'Arrastra las imágenes (PNG, JPG o WEBP) y **ordénalas** arrastrándolas.', sel: '#imgMainDropzone', ui: [['dark', '🖼 Arrastra imágenes aquí']] },
        { t: 'Elige la **orientación** y el **tamaño** (A4, Carta, Legal o Ajustar a imagen).', sel: '#toolImgToPdf', ui: [['dark', 'Vertical'], ['dark', 'A4']] },
        { t: 'Pulsa **Crear PDF**.', sel: '#btnConvertImg', ui: [['pri', 'Crear PDF']] }
      ],
      tip: 'Si la foto tiene un fondo feo, pásala antes por Fondo blanco.',
      action: { label: 'Abrir Img→PDF', type: 'editor' }
    },
    {
      id: 'word', icon: '📄', title: 'Pasar Word a PDF', sub: 'Convertir documentos .docx', where: 'editor', tool: 'wordToPdf',
      keywords: 'word docx documento convertir pdf doc',
      intro: 'De Word a PDF en dos pasos.',
      steps: [
        { t: 'En el editor, pulsa la pestaña **Word→PDF**.', sel: '.tool-tab[data-tool="wordToPdf"]', ui: [['dark', '📄 Word→PDF']] },
        { t: 'Arrastra uno o varios documentos **.docx**.', sel: '#wordMainDropzone', ui: [['dark', '📄 Arrastra documentos Word']] },
        { t: 'Pulsa **Crear PDFs**.', sel: '#btnConvertWord', ui: [['pri', 'Crear PDFs']] }
      ],
      tip: 'Revisa el resultado: los diseños muy complejos de Word pueden cambiar un poco.',
      action: { label: 'Abrir Word→PDF', type: 'editor' }
    },
    {
      id: 'fondo', icon: '📷', title: 'Modificar Fotos', sub: 'Fondo blanco automático o quitar el fondo con IA', where: 'editor', tool: 'whiteBackground',
      parts: ['fondo-blanco', 'fondo-ia'],
      keywords: 'modificar fotos foto fotografia fondo blanco limpiar dni documento sensibilidad clearcut ia inteligencia artificial recortar quitar fondo transparente insertar pdf',
      intro: '¿Qué quieres hacer con la foto? Elige una opción y te lo enseño.',
      steps: [],
      tip: 'Si el fondo blanco automático se come parte de la foto, prueba con la IA: recorta a la persona o el objeto aunque el fondo sea complicado.'
    },
    {
      id: 'fondo-blanco', parent: 'fondo', icon: '🖼️', title: 'Fondo blanco automático', sub: 'Rápido, para fotos con fondo liso', where: 'editor', tool: 'whiteBackground',
      keywords: 'fondo blanco automatico tradicional sensibilidad foto dni documento limpiar',
      intro: 'El fondo blanco automático es lo más rápido para fotos de DNI o documentos con fondo liso.',
      steps: [
        { t: 'En el editor, pulsa la pestaña **Fondo blanco**.', sel: '.tool-tab[data-tool="whiteBackground"]', ui: [['dark', '🖼 Fondo blanco']] },
        { t: 'Pulsa en **Selecciona una fotografía** y elige la foto (JPG, PNG o WEBP). Se procesa en tu equipo, no se sube a ningún sitio.', sel: '#whiteBgDropzone', ui: [['dark', '🖼 Selecciona una fotografía']] },
        { t: 'Verás el **Original** y el **Fondo blanco** lado a lado. Mueve la **Sensibilidad** hasta que el fondo quede blanco sin borrar el contenido.', sel: '#whiteBgSensitivity', ui: [['dark', 'Sensibilidad ━━●━━']] },
        { t: 'Pulsa **Descargar fotografía** para guardarla, o **Insertar en el PDF** para ponerla en la página que tienes abierta en el editor.', sel: '#btnDownloadWhiteBg, #btnApplyWhiteBg', ui: [['pri', 'Descargar fotografía'], ['pri', 'Insertar en el PDF']] },
        { t: 'Para otra foto, pulsa **Elegir otra foto**.', sel: '#btnResetWhiteBg', ui: [['dark', 'Elegir otra foto']] }
      ],
      tip: 'Las fotos con buena luz y el documento centrado salen mucho mejor.',
      action: { label: 'Abrir Fondo blanco', type: 'editor' }
    },
    {
      id: 'fondo-ia', parent: 'fondo', icon: '✨', title: 'Quitar fondo con IA', sub: 'ClearCut recorta a la persona o el objeto', where: 'editor', tool: 'whiteBackground',
      keywords: 'clearcut ia inteligencia artificial quitar fondo recortar persona objeto transparente blanco insertar pdf modelo',
      intro: 'Con ClearCut, la IA recorta a la persona o el objeto aunque el fondo sea complicado. Todo ocurre en tu navegador: la foto no sale de tu equipo.',
      steps: [
        { t: 'En el editor, pulsa la pestaña **Fondo blanco**.', sel: '.tool-tab[data-tool="whiteBackground"]', ui: [['dark', '🖼 Fondo blanco']] },
        { t: 'Pulsa **Quitar fondo con IA · ClearCut**. Si aún no has elegido foto, se abre la ventana para seleccionarla.', sel: '#btnOpenAICutout', ui: [['pri', 'Quitar fondo con IA · ClearCut']] },
        { t: 'Espera a que termine: debajo verás el avance. **La primera vez tarda más** porque descarga el modelo de IA; las siguientes van más rápido.', sel: '#whiteBgAIProgress, #btnOpenAICutout', ui: [['dark', 'ClearCut · procesando la imagen · 60 %']] },
        { t: 'En **Fondo del resultado IA** elige **Blanco** o **Transparente** (para ponerla encima de otro fondo).', sel: '#whiteBgOutput', ui: [['dark', 'Blanco ▾'], ['dark', 'Transparente']] },
        { t: 'Pulsa **Descargar fotografía** (si es transparente, se guarda en PNG) o **Insertar en el PDF**: aparece en el centro de la página abierta y la puedes mover y cambiar de tamaño.', sel: '#btnDownloadWhiteBg, #btnApplyWhiteBg', ui: [['pri', 'Descargar fotografía'], ['pri', 'Insertar en el PDF']] },
        { t: '¿No te convence el recorte? Pulsa **Usar fondo blanco tradicional** para volver al fondo blanco automático.', sel: '#btnWhiteBgTraditional', ui: [['dark', 'Usar fondo blanco tradicional']] }
      ],
      tip: 'Para insertar la foto en un PDF, ten el PDF cargado en el editor antes de pulsar "Insertar en el PDF".',
      action: { label: 'Abrir Fondo blanco', type: 'editor' }
    },
    {
      id: 'copiar', icon: '📎', title: 'Copiar elementos entre PDFs', sub: 'Reutilizar textos y firmas', where: 'editor', tool: 'editor',
      keywords: 'copiar pegar elementos reutilizar duplicar entre documentos paginas portapapeles',
      intro: 'Si ya lo colocaste una vez, ¿para qué repetirlo?',
      steps: [
        { t: 'Selecciona los elementos (Shift + clic o arrastrando sobre una zona).', sel: '#canvasArea', ui: [['key', 'Shift'], ['key', 'Clic']] },
        { t: 'Pulsa **Copiar selección**, **Copiar todo** o **Elegir elementos...**', sel: '#btnCopySelected, #btnCopyElements', ui: [['dark', 'Copiar todo'], ['dark', 'Elegir elementos...']] },
        { t: 'Ve a otra página o a otro PDF abierto en pestaña.', sel: '#btnNextPage', ui: [['dark', '▶']] },
        { t: 'Pulsa **Pegar**: los elementos aparecen en la misma posición.', sel: '#btnPasteElements', ui: [['pri', 'Pegar']] }
      ],
      tip: 'Con "Tamaño texto" y "Aplicar" cambias el tamaño de todos los textos seleccionados a la vez.',
      action: { label: 'Abrir el editor de PDF', type: 'editor' }
    },
    {
      id: 'borradores', icon: '♻️', title: 'Recuperar un borrador', sub: 'No pierdas tu trabajo', where: 'editor', tool: 'editor',
      keywords: 'borrador borradores recuperar perdido cerrado guardado automatico autoguardado',
      intro: '¿Se cerró la pestaña sin guardar? Tranquilidad, que lo recuperamos.',
      steps: [
        { t: 'Mientras editas, el editor guarda un **borrador automático** cada pocos segundos.', sel: '#canvasArea', ui: [['dark', '✓ Borrador guardado']] },
        { t: 'Al volver a abrir el editor, pulsa **Borradores** (el número indica cuántos hay).', sel: '#btnRecoverDrafts', ui: [['dark', '⟲ Borradores ①']] },
        { t: 'Elige el borrador para **reabrirlo** o elimina los que ya no necesites.', sel: '#draftRecoveryModal, #btnRecoverDrafts', ui: [['pri', 'Reabrir']] }
      ],
      tip: 'Los borradores se guardan solo en este navegador: en otro ordenador no aparecerán.',
      action: { label: 'Abrir el editor de PDF', type: 'editor' }
    },
    {
      id: 'candidatos', icon: '👥', title: 'Buscar y exportar candidatos', sub: 'Filtrar la base de datos a Excel', where: 'panel',
      keywords: 'candidatos buscar exportar excel base datos telefono email provincia experiencia puesto cv curriculum',
      intro: 'Encontremos a las personas que necesitas para el próximo evento.',
      steps: [
        { t: 'Pulsa el icono de **personas** de la barra de arriba: se abre el buscador en otra pestaña.', sel: '.btn-candidates', ui: [['dark', '👥']] },
        { t: 'Filtra por **nombre, teléfono o email**, **experiencia / puesto** y **provincia**, y pulsa **Buscar**.', sel: null, ui: [['field', 'Experiencia / puesto'], ['pri', 'Buscar']] },
        { t: 'Marca **Solo no exportados** para no repetir personas que ya enviaste.', sel: null, ui: [['dark', '☑ Solo no exportados']] },
        { t: 'Pulsa **Exportar Excel**, rellena los datos comunes y la cantidad máxima, y **Descargar Excel**.', sel: null, ui: [['ok', 'Exportar Excel'], ['pri', 'Descargar Excel']] }
      ],
      tip: 'Desde la columna CV puedes ver el currículum sin salir de la lista.',
      action: { label: 'Abrir el buscador de candidatos', type: 'click', target: null, selector: '.btn-candidates' }
    },
    {
      id: 'vacaciones', icon: '🌴', svg: '<svg class="wk-svg-icon" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10c-.6 4.2-.6 8 .4 11"/><path d="M8 21h8"/><path d="M12 10C10.2 6.6 6.8 5.7 3.5 7.2"/><path d="M12 10C13.8 6.6 17.2 5.7 20.5 7.2"/><path d="M12 10c-1-3.4.4-6 3.3-7"/><path d="M12 10c-3.6-.6-6.4 1.2-7.4 4.4"/><path d="M12 10c3.6-.6 6.4 1.2 7.4 4.4"/></svg>', title: 'Consultar vacaciones', sub: 'Ver las solicitudes de una persona', where: 'panel',
      keywords: 'vacaciones dias libres ausencia solicitudes maletin palmera persona consultar',
      intro: '¿Quién está de vacaciones? Lo consultamos.',
      steps: [
        { t: 'Pulsa el icono del **maletín** de la barra de arriba (Consultar vacaciones).', sel: '#btnVacations', ui: [['dark', '💼 Consultar vacaciones']] },
        { t: 'La primera vez, pulsa **Conectar con Google** con una cuenta con acceso a la hoja.', sel: '#btnVacationConnect', ui: [['pri', 'Conectar con Google']] },
        { t: 'Escribe al menos **3 letras** del nombre o apellido.', sel: '#vacationSearch', ui: [['field', 'Escribe un nombre']] },
        { t: 'Elige a la persona para ver sus solicitudes vigentes.', sel: '#vacationSearchResults, #vacationSearch', ui: [['dark', '👤 Persona']] }
      ],
      tip: 'Desde la misma ventana puedes abrir las hojas de solicitudes 2026 y 2027.',
      action: { label: 'Abrir vacaciones', type: 'click', target: 'btnVacations' }
    }
  ];

  /* ===== VÍDEOS TUTORIALES =====
   * Pega aquí el enlace de cada vídeo (YouTube, Google Drive, Vimeo…) o la ruta de un archivo
   * guardado dentro de la extensión, por ejemplo 'tutoriales/videos/2-crear-plantilla.mp4'.
   * Los vídeos (.mp4/.webm) de la extensión se ven dentro de Workí; los PDF (kind: 'doc') se abren en otra pestaña.
   * Una lección puede tener varios vídeos y documentos: cada uno sale como un botón con su título.
   * Mientras no haya ninguno, el botón "Ver el vídeo" aparece como "Próximamente".
   * Para añadir vídeos a otra lección, añade su id aquí (p. ej. 'firmas': []).
   */
  const T = 'tutoriales/';
  const TUTORIAL = {
    manual: { label: '1. ¿Cómo rellenar un documento a mano?', src: T + 'videos/1-documento-a-mano.mp4' },
    crear: { label: '2. ¿Cómo hacer una plantilla?', src: T + 'videos/2-crear-plantilla.mp4' },
    individual: { label: '3. ¿Cómo rellenar una plantilla individual?', src: T + 'videos/3-plantilla-individual.mp4' },
    colectiva: { label: '4. ¿Cómo rellenar una plantilla colectiva?', src: T + 'videos/4-plantilla-colectiva.mp4' },
    fondo: { label: '5. ¿Cómo poner fondo blanco a una imagen?', src: T + 'videos/5-fondo-blanco-ia.mp4' },
    manualPdf: { label: 'Guía PDF 1: rellenar un documento a mano', src: T + 'pdf/1-documento-a-mano.pdf', kind: 'doc' },
    crearPdf: { label: 'Guía PDF 2: crear una plantilla', src: T + 'pdf/2-crear-plantilla.pdf', kind: 'doc' },
    individualPdf: { label: 'Guía PDF 3: plantilla individual', src: T + 'pdf/3-plantilla-individual.pdf', kind: 'doc' },
    colectivaPdf: { label: 'Guía PDF 4: plantilla colectiva', src: T + 'pdf/4-plantilla-colectiva.pdf', kind: 'doc' },
    fondoPdf: { label: 'Guía PDF 5: fondo blanco a una imagen', src: T + 'pdf/5-fondo-blanco-ia.pdf', kind: 'doc' },
    completo: { label: 'Tutorial completo del editor PDF (los 5 tutoriales)', src: T + 'pdf/tutorial-completo-editor-pdf.pdf', kind: 'doc' },
    infografia: { label: 'Infografía rápida', src: 'https://drive.google.com/file/d/1sYMyx4ZIbtkRUOJOkZJuYXgy6MCInBD5/view', kind: 'doc' }
  };
  const VIDEOS = {
    'crear-plantilla': [
      TUTORIAL.crear, TUTORIAL.manual, TUTORIAL.individual, TUTORIAL.colectiva,
      TUTORIAL.crearPdf, TUTORIAL.individualPdf, TUTORIAL.colectivaPdf, TUTORIAL.completo, TUTORIAL.infografia
    ],
    'editar': [TUTORIAL.manual, TUTORIAL.manualPdf, TUTORIAL.completo, TUTORIAL.infografia],
    'fondo': [TUTORIAL.fondo, TUTORIAL.fondoPdf, TUTORIAL.completo],
    'fondo-blanco': [TUTORIAL.fondo, TUTORIAL.fondoPdf],
    'fondo-ia': [TUTORIAL.fondo, TUTORIAL.fondoPdf]
  };
  Object.entries(VIDEOS).forEach(([id, list]) => {
    const l = LESSONS.find(x => x.id === id);
    if (l) l.videos = (Array.isArray(list) ? list : [{ label: '', src: list }]).map(v => ({ label: String(v.label || ''), src: String(v.src || '').trim(), kind: v.kind === 'doc' ? 'doc' : 'video' })).filter(v => v.src);
  });

  /* Orden de prioridad y secciones de la lista de lecciones. */
  const GROUPS = [
    ['Plantillas', ['crear-plantilla']],
    ['Firmas', ['firmas', 'captura']],
    ['Candidatos', ['candidatos']],
    ['Vacaciones', ['vacaciones']],
    ['Agenda', ['agenda']],
    ['PDF', ['editar', 'modificar', 'copiar', 'imagenes', 'word', 'fondo', 'borradores']]
  ];
  const ORDER = GROUPS.flatMap(([, ids]) => ids);
  GROUPS.forEach(([name, ids]) => ids.forEach(id => { const l = LESSONS.find(x => x.id === id); if (l) l.group = name; }));
  LESSONS.sort((a, b) => (ORDER.indexOf(a.id) + 1 || 999) - (ORDER.indexOf(b.id) + 1 || 999));
  // Las partes de una lección (p. ej. Juntar dentro de Modificar PDFs) no salen en la lista principal.
  const SUBLESSONS = LESSONS.filter(l => l.parent);
  for (let i = LESSONS.length - 1; i >= 0; i--) if (LESSONS[i].parent) LESSONS.splice(i, 1);
  SUBLESSONS.forEach(l => { const par = LESSONS.find(x => x.id === l.parent); if (par) { l.group = par.group; l.icon = l.icon || par.icon; } });

  /* Cómo avanza cada paso en la guía en pantalla:
   * click (pulsar lo resaltado), dblclick, input (escribir), change (elegir una opción)
   * o none (solo informa: se avanza con Siguiente). */
  const ON = {
    agenda: ['click', 'input', 'change', 'none', 'change', 'click'],
    firmas: ['click', 'input', 'click', 'click', 'none', 'click', 'none'],
    captura: ['click', 'none', 'none', 'click', 'input', 'none'],
    editar: ['click', 'click', 'dblclick', 'none', 'none', 'click'],
    'crear-plantilla': ['click', 'click', 'click', 'input', 'click', 'click', 'click', 'click', 'click', 'input', 'click', 'click', 'none'],
    juntar: ['click', 'click', 'none', 'click'],
    separar: ['click', 'click', 'change', 'click'],
    paginas: ['click', 'none', 'none', 'click'],
    imagenes: ['click', 'click', 'none', 'click'],
    word: ['click', 'click', 'click'],
    'fondo-blanco': ['click', 'click', 'input', 'click', 'none'],
    'fondo-ia': ['click', 'click', 'none', 'change', 'click', 'none'],
    copiar: ['none', 'click', 'click', 'click'],
    borradores: ['none', 'click', 'none'],
    candidatos: ['click', 'none', 'none', 'none'],
    vacaciones: ['click', 'click', 'input', 'click']
  };
  [...LESSONS, ...SUBLESSONS].forEach(l => l.steps.forEach((st, i) => { st.on = st.sel ? (ON[l.id]?.[i] || 'click') : 'none'; }));

  /* ================= LOGROS ================= */
  const ACHIEVEMENTS = [
    { id: 'primer-paso', icon: '🥉', title: 'Primer paso', desc: 'Completa tu primera lección', test: p => p.done.length >= 1 },
    { id: 'guiada', icon: '🧭', title: 'Con Workí al lado', desc: 'Termina una guía en pantalla', test: p => p.guided.length >= 1 },
    { id: 'curiosidad', icon: '💬', title: 'Pregunta sin miedo', desc: 'Pregúntale algo a Workí', test: p => p.asked >= 1 },
    { id: 'primera-moneda', icon: '🪙', title: 'Primera moneda W', desc: 'Genera tu primer PDF con plantilla', test: p => (p.coins || 0) >= 1 },
    { id: 'hucha', icon: '💰', title: 'Hucha llena', desc: 'Consigue 100 monedas W', test: p => (p.coins || 0) >= 100 },
    { id: 'mitad', icon: '🥈', title: 'Mitad del camino', desc: `Completa ${Math.ceil(LESSONS.length / 2)} lecciones`, test: p => p.done.length >= Math.ceil(LESSONS.length / 2) },
    { id: 'graduacion', icon: '🎓', title: 'Graduación', desc: 'Completa todas las lecciones', test: p => LESSONS.every(l => p.done.includes(l.id)) }
  ];

  /* ================= PROGRESO ================= */
  const empty = () => ({ done: [], guided: [], asked: 0, coins: 0, badges: [], graduatedAt: null });
  const store = {
    load() {
      return new Promise(resolve => {
        const fix = v => Object.assign(empty(), v && typeof v === 'object' ? v : {});
        try {
          if (window.chrome?.storage?.local) { chrome.storage.local.get(STORAGE_KEY, r => resolve(fix(r?.[STORAGE_KEY]))); return; }
        } catch (e) { /* sin chrome.storage */ }
        try { resolve(fix(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'))); } catch (e) { resolve(empty()); }
      });
    },
    save(p) {
      try { if (window.chrome?.storage?.local) { chrome.storage.local.set({ [STORAGE_KEY]: p }); return; } } catch (e) { /* sin chrome.storage */ }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch (e) { /* sin almacenamiento */ }
    },
    /* Aplica un cambio y devuelve los logros nuevos que se han desbloqueado. */
    async update(change) {
      const p = await store.load();
      change(p);
      const fresh = ACHIEVEMENTS.filter(a => !p.badges.includes(a.id) && a.test(p));
      fresh.forEach(a => p.badges.push(a.id));
      if (!p.graduatedAt && p.badges.includes('graduacion')) p.graduatedAt = new Date().toISOString();
      store.save(p);
      return { progress: p, unlocked: fresh };
    }
  };

  /* Marca una lección (o una parte) como hecha; la lección con partes se completa al terminarlas todas. */
  function markDone(p, id) {
    if (!p.done.includes(id)) p.done.push(id);
    LESSONS.filter(l => l.parts && l.parts.every(x => p.done.includes(x))).forEach(l => { if (!p.done.includes(l.id)) p.done.push(l.id); });
  }

  /* ================= BUSCADOR ================= */
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ');
  const STOP = new Set('como hago para que el la los las un una de del en con por y o a al mi me se puedo quiero hacer donde esta es lo le su sus'.split(' '));
  function search(query) {
    const words = norm(query).split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
    if (!words.length) return [];
    return [...LESSONS, ...SUBLESSONS].map(l => {
      const title = norm(l.title + ' ' + l.sub);
      const keys = norm(l.keywords);
      const body = norm(l.steps.map(s => s.t).join(' '));
      let score = 0;
      words.forEach(w => {
        const stem = w.length > 4 ? w.slice(0, w.length - 1) : w;
        if (title.includes(stem)) score += 3;
        if (keys.includes(stem)) score += 2;
        else if (body.includes(stem)) score += 0.5;
      });
      return { lesson: l, score };
    }).filter(r => r.score >= 2).sort((a, b) => b.score - a.score).slice(0, 3).map(r => r.lesson);
  }

  /* ================= UTILIDADES ================= */
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rich = s => escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const chips = ui => (ui || []).map(([kind, label]) => `<span class="wk-chip wk-chip-${escapeHtml(kind)}">${escapeHtml(label)}</span>`).join('');
  const editorUrl = (lesson, tour) => {
    const q = new URLSearchParams();
    if (lesson?.tool && lesson.tool !== 'editor') q.set('tool', lesson.tool);
    if (tour && lesson) q.set('tour', lesson.id);
    const qs = q.toString();
    return 'pdf-editor-full.html' + (qs ? `?${qs}` : '');
  };
  const openEditor = (lesson, tour) => {
    const url = editorUrl(lesson, tour);
    try { chrome.tabs.create({ url: chrome.runtime.getURL(url) }); } catch (e) { window.open(url, '_blank', 'noopener'); }
  };

  function iconHtml(l) { return l && l.svg ? l.svg : escapeHtml((l && l.icon) || ''); }
  window.Worki = { iconHtml, POSES, LESSONS, SUBLESSONS, ACHIEVEMENTS, store, search, norm, rich, escapeHtml, chips, openEditor, markDone,
    lesson: id => LESSONS.find(l => l.id === id) || SUBLESSONS.find(l => l.id === id) };
})();
