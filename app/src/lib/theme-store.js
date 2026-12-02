const THEME_KEY = 'neon-form-coach-theme';

export function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme) {
  const selected = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = selected;
  try {
    localStorage.setItem(THEME_KEY, selected);
  } catch {
    // The current page still uses the selected theme when storage is unavailable.
  }
  return selected;
}
