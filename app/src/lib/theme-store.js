/** Theme preference adapter used by App.svelte; storage failure remains non-fatal. */
const THEME_KEY = 'neon-form-coach-theme';

export function readTheme() {
  /** Load a supported persisted theme, defaulting safely to the dark theme. */
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme) {
  /** Apply the root data attribute and persist the normalized selection. */
  const selected = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = selected;
  try {
    localStorage.setItem(THEME_KEY, selected);
  } catch {
    // The current page still uses the selected theme when storage is unavailable.
  }
  return selected;
}
