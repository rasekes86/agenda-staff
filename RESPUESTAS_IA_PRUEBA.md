# Prueba: respuestas sugeridas en WhatsApp Web, Gmail y Chatwoot (gratis)

Rama de prueba. **No está en `main` ni en Chrome Web Store.** Sirve para probar la idea con el equipo antes de decidir.

Todo es **gratuito**: no hay claves de pago, no hay servidor de IA y las conversaciones **no salen del ordenador**.

## Qué hace

- Con **WhatsApp Web**, **Gmail** o **Chatwoot** (`chatwoot.workout-events.net`) en la pestaña abierta, el panel de Agenda Staff muestra arriba el desplegable **«Respuestas sugeridas»**. Está dentro del panel lateral, así que no tapa la página ni el cuadro de escritura. En otras webs no aparece.
- Al pulsar **«Proponer respuestas»**, Agenda Staff lee **solo la conversación que tienes abierta** y propone tres respuestas.
  - Si seleccionas un texto antes de pulsar, usa ese texto (sirve si la web cambia y no encuentra los mensajes).
- **«Usar esta»** deja el texto en el cuadro de respuesta. **Nunca envía nada**: lo revisas, lo retocas y lo envías tú.
- **Datos detectados**: ciudad, talla, días o meses de disponibilidad, si tiene coche, si dice que ya mandó el DNI. Se guardan en la ficha solo si pulsas «Guardar en la ficha».
- **Ficha del candidato** («Lo que sabéis de…»): notas del equipo y datos guardados. Se identifica por teléfono, si no por correo y si no por nombre.

## Cómo se escriben las propuestas

1. **Respuestas tipo (todos los ordenadores).** Detectan de qué va el mensaje (candidato interesado, documentos, cambio de disponibilidad, baja, cierre o consulta general) y montan tres respuestas con el nombre del candidato y tu estilo.
2. **IA de Chrome (ordenadores compatibles).** Chrome trae una IA propia (Gemini Nano, API Prompt) que funciona dentro del ordenador, entiende español y es gratuita. Si el ordenador la tiene, ella redacta las propuestas siguiendo tu forma de hablar y lo que sabéis del candidato. El panel muestra su estado y, la primera vez, un botón **«Activar»** que descarga el modelo (una sola vez).
   - Requisitos: Chrome de escritorio (Windows 10/11, macOS 13+, Linux o Chromebook Plus), 16 GB de RAM y 4 núcleos, o tarjeta gráfica con más de 4 GB; unos 22 GB libres en disco.
   - Si no se cumplen, se usan las respuestas tipo sin que nadie tenga que hacer nada.

## Autocandidaturas por correo

En Gmail, si alguien escribe para ofrecerse (manda su CV, «me gustaría trabajar con vosotros»…), la primera propuesta es la respuesta habitual del equipo: saludo según la hora con su nombre, Portal de Empleo y App Oficial con sus enlaces, y «Un saludo y gracias,». Al usarla se escribe en el correo con negritas, viñetas y enlaces. También hay una versión solo con el portal y otra más corta. Esta respuesta no pasa por la IA.

## Frases del equipo (vuestro tono, sin IA)

- Al proponer, la extensión mira la conversación abierta y guarda cada respuesta que el equipo dio al candidato, agrupada por tipo de mensaje (baja, cambio, documentos, interesado, cierre, general).
- Lo que envías tú también se guarda como frase.
- Las propuestas salen primero con esas frases («Con vuestras frases»); las respuestas tipo solo rellenan huecos.
- Se guardan sin datos personales: el nombre del candidato pasa a `{nombre}` y se descartan frases con DNI, teléfono, cuenta, correo o enlaces.
- En «Frases del equipo» se pueden pegar las respuestas habituales del equipo: una por bloque, separadas por una línea en blanco. Un título como «Baja:» o «Documentos:» indica para qué son.
- Si el ordenador tiene la IA de Chrome, recibe esas frases como ejemplo del tono.

## Carpetas de respuestas

- En «Carpetas de respuestas» cada persona crea las carpetas que quiera (por ejemplo «Nóminas», «Bienvenida», «Eventos Madrid») y guarda dentro todas sus respuestas base, sin límite.
- Cada respuesta lleva un título y el texto. Se respetan los saltos de línea y las negritas (botón «Negrita»). El nombre se pone solo después de «Hola» o «Buenos días», o donde se escriba `{nombre}`. Los contactos guardados como «APELLIDOS, NOMBRE» se saludan por el nombre.
- En «Más opciones de la carpeta»: compartir, renombrar, borrar y «Pegar varias», que mete de golpe muchas respuestas, por ejemplo las del documento del equipo (títulos en MAYÚSCULAS o terminados en «:»).
- Las respuestas de las carpetas salen en las propuestas cuando tienen que ver con lo que ha escrito la otra persona, en WhatsApp, Gmail y Chatwoot. El buscador busca carpetas por su nombre.
- **Compartir**: se escribe el correo de los compañeros o se marca «todo el equipo». Ellos la ven y la usan; cambiarla solo puede quien la creó.
- Para compartir hace falta crear una vez la tabla del archivo `supabase/respuestas_carpetas.sql` en el Supabase de Agenda Staff. Hasta entonces las carpetas funcionan, pero solo en el navegador de cada persona.
- El documento de Google de Chatwoot ya no se usa: su contenido se puede pegar en una carpeta.

## Aprende cómo respondes a cada uno

- De los mensajes que escribes tú en WhatsApp y Gmail, la extensión aprende cómo hablas a compañeros, trabajadores y candidatos (largo de los mensajes, emojis y algunos ejemplos sin datos personales).
- Lo que envías queda marcado según a quién se lo enviaste: lo que dices a compañeros no se propone a candidatos, ni al revés, y lo tuyo sale antes.
- Se ve en Ajustes › Cómo hablo.

## «Cómo hablo» (estilo de cada persona)

Cada persona configura su estilo en su Chrome, dentro del panel:

- **Saludo** (por ejemplo `¡Buenas, {nombre}!`), **despedida**, **emojis** y **muy breve**: se aplican a todas las propuestas.
- **Instrucciones de cómo hablo** (por ejemplo «Tuteo siempre, cercana, frases cortas. Nunca digo estimado»): las usa la IA de Chrome.
- **Aprende de tus retoques**: si cambias el saludo o la despedida, quitas emojis o acortas antes de enviar, lo guarda y las siguientes propuestas ya lo usan. «Olvidar lo aprendido» lo borra.

## Dónde se guardan los datos en esta prueba

- Ficha y estilo: **solo en el navegador de cada persona** (`chrome.storage.local`). No se comparten con el equipo ni se suben a Supabase.
- Es provisional: el siguiente paso es decidir cómo guardar una ficha compartida de candidatos (también los que solo tienen teléfono).
- Si en WhatsApp el contacto está guardado con nombre, su ficha va por nombre; en Chatwoot va por teléfono. Con la ficha compartida se unirán por teléfono.

## Probarla

1. Descomprimir `agenda-staff-prueba-respuestas.zip` (o descargar esta rama) en una carpeta que no se vaya a borrar.
2. En Chrome, ir a `chrome://extensions` y **desactivar** la Agenda Staff de Chrome Web Store, para no tener dos a la vez.
3. Activar **Modo desarrollador** (arriba a la derecha) → **Cargar descomprimida** → elegir la carpeta descomprimida (la que contiene `manifest.json`).
4. Iniciar sesión en Agenda Staff como siempre (el resto de la extensión funciona igual).
5. Abrir WhatsApp Web, Gmail (un correo) o Chatwoot (una conversación) y abrir el panel de Agenda Staff con el icono de la extensión (o **Alt+R**).
6. Desplegar **«Respuestas sugeridas»**: las propuestas salen solas y, al cambiar de conversación, se actualizan.

Para volver a la versión normal: quitar la de prueba en `chrome://extensions` y activar de nuevo la de Chrome Web Store.

## Limitaciones conocidas

- WhatsApp Web y Chatwoot cambian su página a menudo. La lectura de mensajes está probada con copias simplificadas de cada web, **no con las webs reales**: puede que haya que ajustar algún selector la primera vez. Seleccionar el texto y pulsar «Proponer respuestas» funciona siempre.
- La IA de Chrome está probada con una IA simulada (en el servidor de pruebas no hay modelo descargado). Hay que comprobarla en un ordenador compatible.
- En Gmail hay que tener abierto el cuadro de respuesta (pulsar «Responder») para que «Usar esta» escriba en él; si no, copia el texto.
- Condiciones de WhatsApp: la herramienta solo lee lo que tienes en pantalla cuando lo pides y no envía nada.

## Pruebas

```bash
node tests/respuestas-ia-test.js
```
Carga la extensión en Chromium sobre copias de WhatsApp Web, Gmail y Chatwoot, sin IA y con una IA de Chrome simulada, y comprueba: tres propuestas, que no envía nada sola, que aprende la despedida retocada, que guarda notas en la ficha y que detecta los datos y el tipo de mensaje.
