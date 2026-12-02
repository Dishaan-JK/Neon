import { openLocalDatabase, requestResult, transactionDone } from './local-db.js';

const PROFILE_KEY = 'active';
const PIN_ITERATIONS = 210_000;

export async function getProfileState() {
  const database = await openLocalDatabase();
  const profile = await requestResult(database.transaction('profile', 'readonly').objectStore('profile').get(PROFILE_KEY));
  return { hasAccount: Boolean(profile), authenticated: Boolean(profile?.authenticated), displayName: profile?.displayName ?? '' };
}

export async function createProfile(name, pin) {
  const displayName = String(name ?? '').trim();
  validatePin(pin);
  if (!displayName || displayName.length > 32) throw new Error('Enter a name up to 32 characters long.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const verifier = await derivePin(pin, salt);
  const profile = { displayName, salt: toBase64(salt), verifier, authenticated: true, createdAt: Date.now() };
  await putProfile(profile);
  return { displayName, authenticated: true, hasAccount: true };
}

export async function signIn(pin) {
  validatePin(pin);
  const database = await openLocalDatabase();
  const profile = await requestResult(database.transaction('profile', 'readonly').objectStore('profile').get(PROFILE_KEY));
  if (!profile) throw new Error('No local profile exists yet. Create one to continue.');
  const candidate = await derivePin(pin, fromBase64(profile.salt));
  if (!constantTimeEqual(candidate, profile.verifier)) throw new Error('That PIN did not match. Try again.');
  profile.authenticated = true;
  await putProfile(profile);
  return { displayName: profile.displayName, authenticated: true, hasAccount: true };
}

export async function signOut() {
  const database = await openLocalDatabase();
  const transaction = database.transaction('profile', 'readwrite');
  const store = transaction.objectStore('profile');
  const request = store.get(PROFILE_KEY);
  request.onsuccess = () => {
    if (request.result) store.put({ ...request.result, authenticated: false }, PROFILE_KEY);
  };
  await transactionDone(transaction);
}

function putProfile(profile) {
  return openLocalDatabase().then((database) => {
    const transaction = database.transaction('profile', 'readwrite');
    transaction.objectStore('profile').put(profile, PROFILE_KEY);
    return transactionDone(transaction);
  });
}

function validatePin(pin) {
  if (!/^[0-9]{4,12}$/.test(String(pin ?? ''))) throw new Error('Use a PIN with 4 to 12 digits.');
}

async function derivePin(pin, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PIN_ITERATIONS }, material, 256);
  return [...new Uint8Array(bits)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
