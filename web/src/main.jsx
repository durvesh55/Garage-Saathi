import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import { render } from 'preact';
import { App } from './app.jsx';
import { applyTheme } from './lib/theme.js';

applyTheme();
render(<App />, document.getElementById('app'));

// Browsers offer "Install app" only over https or on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`/sw.js?v=${__BUILD__}`).catch(() => {});
}
