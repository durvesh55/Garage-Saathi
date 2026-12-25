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

// Lists the files the app needs to open without internet, for public/sw.js to save. The front
// page's pictures and the fonts for other alphabets are left out to save the phone's data.
const offlineFiles = {
  name: 'offline-files',
  generateBundle(options, bundle) {
    const needed = Object.keys(bundle).filter((name) => /\.(js|css)$/.test(name) || /-latin-wght-.*\.woff2$/.test(name));
    this.emitFile({ type: 'asset', fileName: 'offline-files.json', source: JSON.stringify(needed.map((name) => `/${name}`)) });
  },
};

export default defineConfig({
  plugins: [splashMark, offlineFiles],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) }, // names the offline cache
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    // keep the browser's Host, so the API's same-origin check accepts the dev server's Origin
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
    fs: { allow: ['..'] }, // for ../shared
  },
});
