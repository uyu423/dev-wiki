import path from 'node:path';
import { defineConfig } from 'astro/config';
import { devHomeAddress } from './scripts/dev-home.ts';
import { siteConfig } from './site.config.ts';
import imageSizes from './src/data/image-sizes.json' with { type: 'json' };
import { nodeFiles } from './src/markdown/node-files.ts';
import { wikiMarkdown } from './src/markdown/processor.ts';

const root = import.meta.dirname;

export default defineConfig({
  site: siteConfig.origin,
  base: siteConfig.base || '/',
  outDir: process.env.OUT_DIR || './dist',
  cacheDir: process.env.CACHE_DIR || './node_modules/.astro',
  // GitHub Pages serves x.html at /x. The old wiki addresses have no trailing slash.
  trailingSlash: 'never',
  build: { format: 'file' },
  prerenderConflictBehavior: 'error',
  markdown: {
    // Code is highlighted in rehype-wiki, together with its caption and buttons.
    syntaxHighlight: false,
    processor: wikiMarkdown({
      origin: siteConfig.origin,
      base: siteConfig.base,
      files: nodeFiles({
        postsDir: path.resolve(root, process.env.POSTS_DIR || './src/content/posts'),
        publicDir: path.join(root, 'public'),
      }),
      imageSizes,
    }),
  },
  vite: {
    plugins: [devHomeAddress(siteConfig.base)],
    build: {
      // Keep the CSS as written: prefixes such as -webkit-mask and -webkit-box are still needed.
      cssTarget: 'esnext',
      // A font slice inlined into the CSS would be downloaded by every page.
      assetsInlineLimit: 0,
    },
  },
});
