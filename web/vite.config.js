import { defineConfig } from 'vite';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) }, // names the offline cache
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    // keep the browser's Host, so the API's same-origin check accepts the dev server's Origin
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
    fs: { allow: ['..'] }, // for ../shared
  },
});
