import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './styles.css';
import './site.css';
import { render } from 'preact';
import { App } from './app.jsx';
import { applyLanguage } from './lib/i18n.js';
import { applyTheme } from './lib/theme.js';

applyTheme();
applyLanguage();
render(<App />, document.getElementById('app'));

// Browsers offer "Install app" only over https or on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`/sw.js?v=${__BUILD__}`).catch(() => {});
}
