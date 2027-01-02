import { defaultClientConditions, defineConfig } from 'vite';

// React needs no plugin: Vite compiles JSX itself. The plugin would only add hot reloading of components.
export default defineConfig({
  root: import.meta.dirname,
  // Opened below any path, like /wiki-editor/
  base: './',
  // Fonts, examples, the list of posts and the script of the preview, see scripts/prepare.ts
  publicDir: '.generated',
  define: { 'process.env.ASTRO_PERFORMANCE_BENCHMARK': 'undefined' },
  // The markdown conversion runs in a worker, where the browser versions of two packages miss `document`.
  resolve: { conditions: ['worker', ...defaultClientConditions] },
  worker: { format: 'es' },
  build: {
    // As in astro.config.ts: the CSS of the wiki stays as written.
    cssTarget: 'esnext',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
  },
});
