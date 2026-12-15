import { useState } from 'preact/hooks';

const KEY = 'gs-theme';
const root = document.documentElement;
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

/** Uses the saved choice, or else whatever the phone or computer is set to. */
export function applyTheme() {
  root.dataset.theme = localStorage.getItem(KEY) ?? (systemDark() ? 'dark' : 'light');
}

export function useTheme() {
  const [theme, setTheme] = useState(root.dataset.theme);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(KEY, next);
    applyTheme();
    setTheme(next);
  };
  return [theme, toggle];
}
