import { defineConfig } from 'vite';
import { LOGO } from './src/components/logo-paths.js';

// Puts the logo into the opening screen in index.html, so it shows before any script has loaded.
const splashMark = {
  name: 'splash-mark',
  transformIndexHtml: (html) => html.replace('<!-- splash-mark -->', [
    `<svg class="sp-mark" viewBox="0 0 ${LOGO.width} ${LOGO.height}" aria-hidden="true">`,
    `<path class="sp-house" fill="#fe7201" fill-rule="evenodd" d="${LOGO.orange}"/>`,
    `<path class="sp-base" fill="#0074fd" fill-rule="evenodd" d="${LOGO.blue}"/>`,
    `<path class="sp-car" fill="#fff" fill-rule="evenodd" d="${LOGO.car}"/>`,
    '</svg>',
  ].join('')),
};

export default defineConfig({
  plugins: [splashMark],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) }, // names the offline cache
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    // keep the browser's Host, so the API's same-origin check accepts the dev server's Origin
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
    fs: { allow: ['..'] }, // for ../shared
  },
});
