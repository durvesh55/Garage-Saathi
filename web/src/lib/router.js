import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.js';

// Hash routes (#/bills/12) work without any server rewrite rules.
const read = () => {
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(query) };
};

let guard = null;
let currentHash = location.hash;

/** While set, leaving the page asks first. Pass null to clear. */
export const setLeaveGuard = (message) => { guard = message; };

window.addEventListener('beforeunload', (event) => {
  if (guard) event.preventDefault();
});

export function navigate(path, { force = false, replace = false } = {}) {
  if (force) guard = null;
  if (replace) location.replace(`#${path}`);
  else location.hash = path;
}

export function useRoute() {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onChange = () => {
      if (location.hash === currentHash) return;
      if (guard && !window.confirm(t(guard))) {
        history.pushState(null, '', currentHash || '#/');
        return;
      }
      guard = null;
      currentHash = location.hash;
      window.scrollTo(0, 0);
      setRoute(read());
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
