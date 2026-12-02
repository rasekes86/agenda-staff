import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.7.0';
const CDN_BASE = `https://staticimgly.com/@imgly/background-removal-data/${VERSION}/dist/`;
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = resolve(projectRoot, 'dist/assets');
const runtimeDir = join(outputDir, 'onnxruntime-web');
const resourcesResponse = await fetch(new URL('resources.json', CDN_BASE));
if (!resourcesResponse.ok) {
  throw new Error(`No se pudo descargar el manifiesto de recursos de IMG.LY (${resourcesResponse.status})`);
}
const resources = await resourcesResponse.json();
let runtimeFiles = 0;
let modelResources = 0;

await mkdir(runtimeDir, { recursive: true });
for (const [resourceKey, entry] of Object.entries(resources)) {
  if (resourceKey.startsWith('/onnxruntime-web/')) {
    for (const chunk of entry.chunks || []) {
      const sourceUrl = new URL(chunk.name, CDN_BASE);
      const fileName = basename(sourceUrl.pathname);
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error(`No se pudo descargar el runtime local ${sourceUrl} (${response.status})`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const expectedSize = chunk.offsets?.[1] - chunk.offsets?.[0];
      if (expectedSize > 0 && bytes.byteLength !== expectedSize) {
        throw new Error(`Tamaño inesperado en ${fileName}: ${bytes.byteLength} bytes, se esperaban ${expectedSize}`);
      }
      await writeFile(join(runtimeDir, fileName), bytes);
      chunk.name = `onnxruntime-web/${fileName}`;
      runtimeFiles++;
    }
  } else if (resourceKey.startsWith('/models/')) {
    for (const chunk of entry.chunks || []) {
      chunk.name = new URL(chunk.name, CDN_BASE).href;
    }
    modelResources++;
  } else {
    throw new Error(`Recurso de ClearCut no reconocido: ${resourceKey}`);
  }
}
if (!runtimeFiles || !modelResources) throw new Error('No se encontraron recursos locales de ONNX Runtime o modelos ISNet');
await writeFile(join(outputDir, 'resources.json'), JSON.stringify(resources));
console.log(`Recursos de ClearCut preparados: ${runtimeFiles} archivos de runtime local y ${modelResources} modelos remotos`);
