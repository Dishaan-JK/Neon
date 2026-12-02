/**
 * IndexedDB boundary for browser-local profile, workout, and GGUF model data.
 * workout-store.js and the Svelte app use these helpers so requests and
 * transaction completion share one error-handling convention.
 */
const DATABASE_NAME = 'neon-form-coach';
const DATABASE_VERSION = 1;
let databasePromise;

export function openLocalDatabase() {
  /** Open one shared versioned database and create stores during first upgrade. */
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser does not support local storage for the app.'));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        // Stores are added only when absent, keeping this upgrade safe on a fresh profile.
        if (!database.objectStoreNames.contains('profile')) database.createObjectStore('profile');
        if (!database.objectStoreNames.contains('workouts')) database.createObjectStore('workouts', { keyPath: 'id', autoIncrement: true });
        if (!database.objectStoreNames.contains('models')) database.createObjectStore('models');
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error ?? new Error('Local storage could not be opened.'));
      request.onblocked = () => reject(new Error('Close other Neon tabs and try again.'));
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

export function requestResult(request) {
  /** Convert an individual IndexedDB request event pair into a Promise. */
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The local storage request failed.'));
  });
}

export function transactionDone(transaction) {
  /** Resolve only when the whole transaction commits, not merely a request. */
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('The local storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('The local storage transaction was cancelled.'));
  });
}

export function storageMessage(error, fallback = 'Could not save data on this device.') {
  /** Translate quota failures into an actionable local-storage message. */
  if (error?.name === 'QuotaExceededError') return 'Browser storage is full. Remove the saved model or clear space, then try again.';
  return error?.message || fallback;
}
