// Compares the preview with the wiki, in Chrome: `pnpm build` in the root and here, then `pnpm parity`.
// 1. The worker converts every post; its HTML has to be that of dist/, letter by letter.
// 2. The examples are shown in both; size, place, colour and font of every element have to be the same.
import fs from 'node:fs';
import path from 'node:path';
import { loadPosts, openRepo } from '../../../../scripts/authoring/repo.ts';
import { serve } from '../../../../scripts/serve.ts';
import { LIVE_SITE_URL, parseSiteUrl } from '../../../../site.config.ts';
import { postPath } from '../../../../src/lib/urls.ts';
import { openFile } from '../../src/post/post-file.ts';
import { EXAMPLES } from '../../src/wiki-data.ts';
import { openExample, previewOf, start, wait } from './browser.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const { base, origin } = parseSiteUrl(process.env['SITE_URL']);
const editor = await start();
let failed = 0;
const report = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, detail);
};

// ---- HTML ----
const posts = loadPosts(openRepo()).filter((post) => !post.post.draft);
const ARTICLE = /<article class="md" id="_content"[^>]*>([\s\S]*?)<\/article>/;
const inputs = posts.map(({ lang, path: name, source }) => ({ lang, name, markdown: openFile(source, `${name}.md`, []).body }));
const built = inputs.map(({ lang, name }) => ARTICLE.exec(fs.readFileSync(path.join(root, 'dist', `${decodeURIComponent(postPath(lang, name))}.html`), 'utf8'))?.[1]);
const { page } = await editor.open();
const worker = fs.readdirSync(path.join(root, 'apps/admin/dist/assets')).find((name) => /^worker-.*\.js$/.test(name));
const results: string[] = [];
const from = performance.now();
for (let i = 0; i < inputs.length; i += 40) {
  const part = await page.evaluate(
    async (url, setup, all, isFirst) => {
      const shared = window as unknown as { converter?: Worker };
      if (isFirst) {
        const { sizes } = (await (await fetch('wiki.json')).json()) as { sizes: object };
        shared.converter = new Worker(url, { type: 'module' });
        shared.converter.postMessage({ type: 'setup', ...setup, lines: false, sizes });
      }
      const answers: string[] = [];
      for (const [id, { lang, markdown }] of all.entries()) {
        const answer = new Promise<{ html?: string; error?: string }>((done) => shared.converter!.addEventListener('message', ({ data }) => done(data), { once: true }));
        shared.converter!.postMessage({ type: 'render', id, lang, markdown });
        const { html, error } = await answer;
        answers.push(html ?? `error: ${error}`);
      }
      return answers;
    },
    `assets/${worker}`,
    { origin, base },
    inputs.slice(i, i + 40),
    i === 0,
  );
  results.push(...part);
}
const different = inputs.filter((_, i) => built[i] === undefined || results[i]!.trim() !== built[i]!.trim());
report(`HTML of ${inputs.length} posts`, !different.length, `${different.length} differ, ${Math.round(performance.now() - from)}ms`);
for (const { lang, name } of different.slice(0, 5)) {
  const i = inputs.findIndex((input) => input.lang === lang && input.name === name);
  const [a, b] = [results[i]!.trim(), built[i]?.trim() ?? ''];
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  console.log(`  ${lang}/${name} at ${at}\n    preview ${JSON.stringify(a.slice(at - 40, at + 80))}\n    wiki    ${JSON.stringify(b.slice(at - 40, at + 80))}`);
}

// ---- Looks ----
/** One line for each element of the article that is seen. A diagram counts as one. */
function looks(): string[] {
  const article = document.querySelector('#_content')!;
  const box = article.getBoundingClientRect();
  const round = (n: number): number => Math.round(n * 2) / 2;
  return [...article.querySelectorAll('*')].filter((e) => e.getClientRects().length && !e.matches('.mermaid-fig svg *,math *')).map((e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    const place = [r.left - box.left, r.top - box.top, r.width, r.height].map(round).join(',');
    return [e.tagName, e.getAttribute('class'), place, s.color, s.backgroundColor, s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.borderTopColor, s.borderTopWidth, s.borderRadius].join(' | ');
  });
}
const server = await serve(path.join(root, 'dist'), base);
for (const theme of ['light', 'dark'] as const) {
  await Promise.all(
    EXAMPLES.map(async (example) => {
      const { page: mine } = await editor.open({ theme, width: 1440 });
      await openExample(mine, example.title);
      // As wide as the column of the wiki: the whole window for the preview
      await mine.addStyleTag({ content: '.split{display:block!important}.pane.edit,.border{visibility:hidden;position:absolute}.pane.preview{height:100%}' });
      const wiki = await mine.browserContext().newPage();
      await wiki.setViewport({ width: 1440, height: 900 });
      await wiki.evaluateOnNewDocument((t) => localStorage.setItem('dev-wiki-theme', t), theme);
      await wiki.goto(`${server.url}${postPath(example.lang, example.path)}`, { waitUntil: 'networkidle0' });
      const width = await wiki.$eval('#_content', (e) => e.getBoundingClientRect().width);
      const frame = await previewOf(mine);
      await frame.addStyleTag({ content: `#_content{width:${width}px!important;max-width:none!important}` });
      await mine.bringToFront();
      for (const target of [wiki, frame]) {
        await target.evaluate(() => document.querySelectorAll('img').forEach((image) => (image.loading = 'eager')));
        if (await target.$('.mermaid-fig')) await target.waitForFunction(() => document.querySelectorAll('.mermaid-fig').length === document.querySelectorAll('.mermaid-fig svg').length, { polling: 100 });
      }
      await wait(1200);
      const [a, b] = [await frame.evaluate(looks), await wiki.evaluate(looks)];
      const bad = a.flatMap((line, i) => (line === b[i] ? [] : [[line, b[i]]]));
      report(`looks of ${example.id}, ${theme}`, a.length === b.length && !bad.length, `${a.length} elements, ${bad.length} differ`);
      for (const [x, y] of bad.slice(0, 3)) console.log(`    preview ${x}\n    wiki    ${y}`);
      await mine.browserContext().close();
    }),
  );
}
console.log(`live address of the wiki: ${LIVE_SITE_URL}`);
await editor.close();
server.close();
process.exit(failed ? 1 : 0);
