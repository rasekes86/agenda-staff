import { removeBackground } from '@imgly/background-removal';

let activeRequestId = null;
let progressSink = () => {};

const fixedProgress = (key, current, total) => progressSink(key, current, total);
const localAssetRoot = new URL('./assets/', document.baseURI).href;

function send(message) {
  parent.postMessage(message, '*');
}

send({ type: 'clearcut:ready' });

window.addEventListener('message', async event => {
  if (event.source !== parent || event.data?.type !== 'clearcut:remove') return;
  const { id, file, config = {} } = event.data;
  if (!id || !(file instanceof Blob)) {
    send({ type: 'clearcut:error', id, error: 'El archivo de imagen no es válido' });
    return;
  }
  if (activeRequestId) {
    send({ type: 'clearcut:error', id, error: 'Ya hay una imagen procesándose' });
    return;
  }

  activeRequestId = id;
  progressSink = (key, current, total) => send({
    type: 'clearcut:progress',
    id,
    key,
    current,
    total,
  });

  try {
    const blob = await removeBackground(file, {
      ...config,
      publicPath: localAssetRoot,
      progress: fixedProgress,
    });
    send({ type: 'clearcut:result', id, blob });
  } catch (error) {
    console.error('[ClearCut] No se pudo quitar el fondo:', error);
    send({
      type: 'clearcut:error',
      id,
      error: error?.message || 'No se pudo quitar el fondo',
    });
  } finally {
    activeRequestId = null;
    progressSink = () => {};
  }
});
