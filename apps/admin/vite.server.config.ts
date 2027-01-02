import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { GUIDE_FILES, GUIDES_DIR, WRITING } from './server/ai/guides.ts';

/** What server/ai/guides.ts reads while the server runs */
const guides: Plugin = {
  name: 'guides-for-writing',
  generateBundle() {
    const files = [['WRITING.md', WRITING] as const, ...Object.values(GUIDE_FILES).map((name) => [`guides/${name}`, path.join(GUIDES_DIR, name)] as const)];
    for (const [fileName, from] of files) this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(from) });
  },
};

// The server as two scripts with everything in them but sharp, whose library is made for one kind of machine.
// So the container needs neither the packages of the wiki nor those for building.
export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  plugins: [guides],
  // In one file with the server, a script that starts itself when it is the main one would start as well.
  define: { 'import.meta.main': 'false' },
  ssr: { noExternal: true, external: ['sharp'] },
  build: {
    ssr: true,
    ssrEmitAssets: true,
    outDir: 'dist-server',
    target: 'node24',
    chunkSizeWarningLimit: 20_000,
    rollupOptions: {
      input: { main: path.join(import.meta.dirname, 'server/main.ts'), 'check-worker': path.join(import.meta.dirname, 'server/check-worker.ts') },
      output: { entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
    },
  },
});
