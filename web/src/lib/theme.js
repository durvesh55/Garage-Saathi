import { useEffect, useState } from 'preact/hooks';

const KEY = 'gs-theme';
const root = document.documentElement;
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

/** Uses the saved choice, or else whatever the phone or computer is set to. */
export function applyTheme() {
  root.dataset.theme = localStorage.getItem(KEY) ?? (systemDark() ? 'dark' : 'light');
}

const CHANGED = 'gs-theme';

export function useTheme() {
  const [theme, setTheme] = useState(root.dataset.theme);
  // Every part of the page that shows the theme hears about a change made elsewhere.
  useEffect(() => {
    const update = () => setTheme(root.dataset.theme);
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  const toggle = () => {
    localStorage.setItem(KEY, theme === 'dark' ? 'light' : 'dark');
    applyTheme();
    window.dispatchEvent(new Event(CHANGED));
  };
  return [theme, toggle];
}
