import { openLocalDatabase, requestResult, storageMessage, transactionDone } from './local-db.js';

const MODEL_KEY = 'active';
const MINIMUM_FREE_SPACE = 24 * 1024 * 1024;

export async function getModelStatus() {
  const database = await openLocalDatabase();
  const model = await requestResult(database.transaction('models', 'readonly').objectStore('models').get(MODEL_KEY));
  return model
    ? { installed: true, loaded: false, fileName: model.fileName, sizeBytes: model.sizeBytes }
    : { installed: false, loaded: false, fileName: '', sizeBytes: 0 };
}

export async function importModel(file, onProgress = () => {}) {
  if (!file || !file.name.toLowerCase().endsWith('.gguf')) throw new Error('Choose a GGUF model file ending in .gguf.');
  if (file.size < 8) throw new Error('This model file is too small to be a GGUF model.');
  onProgress({ percent: 8, label: 'Checking GGUF file' });
  const signature = new TextDecoder().decode(await file.slice(0, 4).arrayBuffer());
  if (signature !== 'GGUF') throw new Error('This file does not have a valid GGUF header.');

  const estimate = await navigator.storage?.estimate?.();
  const free = Number.isFinite(estimate?.quota) ? estimate.quota - (estimate.usage || 0) : Number.POSITIVE_INFINITY;
  if (free < file.size + MINIMUM_FREE_SPACE) {
    throw new Error(`Not enough browser storage. This model needs ${(file.size / 1024 / 1024).toFixed(0)} MB plus working space.`);
  }
  try { await navigator.storage?.persist?.(); } catch { /* persistence is best-effort */ }

  onProgress({ percent: 28, label: 'Saving model in this browser' });
  const database = await openLocalDatabase();
  const transaction = database.transaction('models', 'readwrite');
  transaction.objectStore('models').put({
    fileName: file.name,
    sizeBytes: file.size,
    importedAt: Date.now(),
    file,
  }, MODEL_KEY);
  try {
    await transactionDone(transaction);
  } catch (error) {
    throw new Error(storageMessage(error, 'The model could not be stored in this browser.'));
  }
  onProgress({ percent: 100, label: 'Model saved locally' });
  return getModelStatus();
}

export async function getModelFile() {
  const database = await openLocalDatabase();
  const model = await requestResult(database.transaction('models', 'readonly').objectStore('models').get(MODEL_KEY));
  if (!model?.file) throw new Error('Import a GGUF model before loading the coach.');
  return model.file;
}

export async function removeModel() {
  const database = await openLocalDatabase();
  const transaction = database.transaction('models', 'readwrite');
  transaction.objectStore('models').delete(MODEL_KEY);
  await transactionDone(transaction);
}
