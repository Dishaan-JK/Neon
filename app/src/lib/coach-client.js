import { assetPath } from './asset-path.js';

let worker;
let requestId = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./coach.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      pending.get(data.id)?.onProgress?.(data.label);
      return;
    }
    const request = pending.get(data.id);
    if (!request) return;
    if (data.type === 'loaded' || data.type === 'answer' || data.type === 'unloaded') {
      pending.delete(data.id);
      request.resolve(data.value);
    } else if (data.type === 'error') {
      pending.delete(data.id);
      request.reject(new Error(data.message));
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'The local coach worker stopped unexpectedly.');
    error.workerStopped = true;
    pending.forEach((request) => request.reject(error));
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

function send(type, payload = {}, onProgress) {
  const id = String(++requestId);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, type, ...payload });
  });
}

export function loadCoachModel(file, onProgress) {
  return send('load', { file, wasmUrl: assetPath('wllama/wasm/wllama.wasm') }, onProgress);
}

export function askCoach({ context, messages }) {
  return send('ask', { context, messages });
}

export async function unloadCoachModel() {
  if (!worker) return;
  await send('unload');
  worker.terminate();
  worker = undefined;
}
