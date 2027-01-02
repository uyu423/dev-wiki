import path from 'node:path';
import { defineConfig } from 'vite';

// The server as two scripts with everything in them but sharp, whose library is made for one kind of machine.
// So the container needs neither the packages of the wiki nor those for building.
export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  // In one file with the server, a script that starts itself when it is the main one would start as well.
  define: { 'import.meta.main': 'false' },
  ssr: { noExternal: true, external: ['sharp'] },
  build: {
    ssr: true,
    outDir: 'dist-server',
    target: 'node24',
    chunkSizeWarningLimit: 20_000,
    rollupOptions: {
      input: { main: path.join(import.meta.dirname, 'server/main.ts'), 'check-worker': path.join(import.meta.dirname, 'server/check-worker.ts') },
      output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
    },
  },
});
