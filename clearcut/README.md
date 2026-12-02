# ClearCut integrado en Agenda Staff

ClearCut se integra como una herramienta de recorte con IA abierta desde el editor PDF. La aplicación conserva su interfaz de lote y procesa las fotografías en el navegador; nunca sube las imágenes.

El motor de JavaScript y los archivos ejecutables ONNX Runtime se empaquetan localmente dentro de la extensión. El modelo ISNet ligero (aprox. 44 MB) se descarga de IMG.LY solo cuando se procesa la primera imagen. Los modelos más grandes se pueden elegir en la interfaz.

## Licencias

- El código fuente de ClearCut se mantiene bajo MIT.
- La dependencia `@imgly/background-removal` se distribuye bajo AGPL-3.0; se incluye `AGPL-3.0.txt`.
- El modelo ISNet se identifica en el proyecto upstream como Apache-2.0.
- ONNX Runtime Web y JSZip conservan sus licencias originales.

Fuente y créditos: https://github.com/unfantasmaenelsistema/ClearCut
