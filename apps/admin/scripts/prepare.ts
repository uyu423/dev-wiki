// Writes what the editor takes from the wiki into .generated/, which Vite copies as it is.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { loadPosts, openRepo } from '../../../scripts/authoring/repo.ts';
import { tagCounts } from '../../../scripts/authoring/text-rules.ts';
import { LANGS } from '../../../src/i18n/langs.ts';
import { fontCss, fontFiles } from '../../../src/lib/fonts.ts';
import { nodeFiles } from '../../../src/markdown/node-files.ts';
import { EXAMPLES, type WikiData } from '../src/wiki-data.ts';

const admin = path.resolve(import.meta.dirname, '..');
const root = path.resolve(admin, '../..');
const out = path.join(admin, '.generated');
// src/lib/fonts.ts finds its files from the root of the repository
process.chdir(root);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts/files'), { recursive: true });
fs.mkdirSync(path.join(out, 'examples'), { recursive: true });

// ---- Fonts ----
for (const lang of LANGS) fs.writeFileSync(path.join(out, `fonts/${lang}.css`), await fontCss(lang, 'files'));
for (const [name, file] of await fontFiles()) fs.copyFileSync(file, path.join(out, 'fonts/files', name));
const mono = 'src/assets/fonts/wikimono';
for (const name of fs.readdirSync(mono)) fs.copyFileSync(path.join(mono, name), path.join(out, 'fonts/files', `wikimono-${name}`));
const codeCss = fs.readFileSync('src/styles/code-font.css', 'utf8').replaceAll('../assets/fonts/wikimono/', 'files/wikimono-');
fs.writeFileSync(path.join(out, 'fonts/code.css'), codeCss);

// ---- Images of the wiki, with their sizes ----
const files = nodeFiles({ postsDir: path.resolve('src/content/posts'), publicDir: path.resolve('public') });
const sizes: WikiData['sizes'] = {};
const images = fs.readdirSync('public/files').filter((name) => /\.(?:png|jpe?g|gif|webp|avif|svg)$/i.test(name));
for (const address of ['/logo-mark.svg', ...images.map((name) => `/files/${name}`)]) {
  const size = await files.imageSize(address, 'the editor');
  if (size) sizes[address] = size;
  const target = path.join(out, 'wiki', address);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join('public', address), target);
}

// ---- Posts ----
const posts = loadPosts(openRepo()).filter((post) => !post.post.draft);
const data: WikiData = {
  posts: posts.map(({ lang, path: postName, post }) => ({ lang, path: postName, title: post.title })),
  tags: Object.fromEntries([...tagCounts(posts.map((post) => post.post))].sort((a, b) => b[1] - a[1])),
  sizes,
};
fs.writeFileSync(path.join(out, 'wiki.json'), JSON.stringify(data));
for (const { id, lang, path: postName } of EXAMPLES) {
  const example = posts.find((post) => post.lang === lang && post.path === postName);
  if (!example) throw new Error(`The example ${lang}/${postName} is not a post any more. Choose another one in src/wiki-data.ts`);
  fs.writeFileSync(path.join(out, 'examples', `${id}.md`), example.source);
}

// ---- Scripts of the preview ----
// Its frame has no origin, and a module is only loaded with CORS headers. A classic script needs none.
for (const name of ['frame', 'mermaid']) {
  await build({
    configFile: false,
    root: admin,
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      lib: { entry: path.join(admin, `src/preview/frame/${name}.ts`), formats: ['iife'], name: `preview_${name}`, fileName: () => `preview-${name}.js` },
      outDir: out,
      emptyOutDir: false,
      chunkSizeWarningLimit: 10_000,
    },
  });
}
console.log(`${posts.length} posts, ${images.length} images, ${EXAMPLES.length} examples in .generated/`);
