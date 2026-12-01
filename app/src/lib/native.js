let nextId = 0;
const pending = new Map();

if (typeof window !== 'undefined') {
  window.addEventListener('neon:native-response', (event) => {
    const response = event.detail;
    const callbacks = pending.get(response.id);
    if (!callbacks) return;
    if (response.progress) {
      callbacks.progress?.(response.progress);
      return;
    }
    pending.delete(response.id);
    if (response.error) callbacks.reject(new Error(response.error));
    else callbacks.resolve(response.value);
  });
}

export function nativeCall(method, payload = {}, onProgress) {
  if (!window.NeonNative?.call) {
    return Promise.reject(new Error('The Android local service is not available.'));
  }

  const id = String(++nextId);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, progress: onProgress });
    try {
      window.NeonNative.call(id, method, JSON.stringify(payload));
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}
