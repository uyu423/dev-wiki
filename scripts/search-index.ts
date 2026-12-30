// Last step of `pnpm build`: reads the finished posts and writes the search index to <build>/pagefind.
// Each language is a complete index in a folder of its own, because a page in another language also
// searches the Korean posts. Pagefind takes the language of the page when an index has several, and
// two instances of one script overwrite each other's memory (1.6.0).
import fs from 'node:fs/promises';
import path from 'node:path';
import { close, createIndex } from 'pagefind';
import { LANGS, type Lang } from '../src/i18n/langs.ts';
import { postPath } from '../src/lib/urls.ts';

const build = path.resolve(process.env.OUT_DIR || 'dist');
const out = path.join(build, 'pagefind');

const check = (errors: string[]): void => {
  if (errors.length) throw new Error(`Search index: ${errors.join('; ')}`);
};

/** `dev/MongoDB/x` -> HTML, for the posts of one language. Lists have no `data-pagefind-body`. */
async function readPosts(lang: Lang): Promise<Map<string, string>> {
  const posts = new Map<string, string>();
  for await (const file of fs.glob('**/*.html', { cwd: path.join(build, lang) })) {
    const html = await fs.readFile(path.join(build, lang, file), 'utf8');
    if (html.includes('data-pagefind-body')) posts.set(file.replace(/\.html$/, '').split(path.sep).join('/'), html);
  }
  return posts;
}

const posts = new Map<Lang, Map<string, string>>();
for (const lang of LANGS) posts.set(lang, await readPosts(lang));

async function indexLanguage(lang: Lang): Promise<number> {
  const { index, errors } = await createIndex({
    forceLanguage: lang,
    includeCharacters: '#', // C#
    excludeSelectors: [
      '.anchor', // the `#` behind a heading
      '.code figcaption', // language and copy button
      '.mermaid-fig', // diagram source
      '[data-footnotes]',
      '[data-footnote-ref]',
      'annotation', // a formula once more, as LaTeX
    ],
  });
  check(errors);
  if (!index) throw new Error('Search index: Pagefind did not start');

  const mine = posts.get(lang) ?? new Map<string, string>();
  for (const [file, html] of mine) {
    // Lets the search in another language ask for the posts that it has no translation of.
    const missing = LANGS.filter((l) => !posts.get(l)?.has(file)).map((l) => `<i data-pagefind-filter="missing:${l}"></i>`);
    const content = html
      // Pagefind would keep the first image as metadata, and then its file name is searched.
      .replace(/<img\b[^>]*>/g, (img) => `<span> ${/\salt="([^"]*)"/.exec(img)?.[1] ?? ''} </span>`)
      .replace('</body>', () => `${missing.join('')}</body>`);
    // The address of the page, not of the file. The browser adds the base.
    check((await index.addHTMLFile({ url: postPath(lang, file), content })).errors);
  }

  const { files, errors: writing } = await index.getFiles();
  check(writing);
  for (const file of files) {
    // The interface of the site is its own, so leave out the one that Pagefind brings along.
    if (/-ui\.|-highlight\./.test(file.path)) continue;
    const target = path.join(out, lang, file.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content);
  }
  await index.deleteIndex();
  return mine.size;
}

await fs.rm(out, { recursive: true, force: true });
const counts: string[] = [];
for (const lang of LANGS) counts.push(`${lang} ${await indexLanguage(lang)}`);
await close();
console.log(`Search index: ${counts.join(', ')} posts in ${Math.round(performance.now())}ms`);
