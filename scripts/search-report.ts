// What readers find in a finished build: `pnpm build`, then `pnpm search:report 코루틴을 nginx`.
// Types each query into the dialog and compares it with Pagefind alone and with a plain text search.
// `--lang=en` asks on the page of another language. Without queries it shows only the cost of a search.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';
import { parseSiteUrl } from '../site.config.ts';
import type { PostHit } from '../src/scripts/search-engine.ts';
import { serve } from './serve.ts';

const args = process.argv.slice(2);
const lang = args.find((arg) => arg.startsWith('--lang='))?.slice('--lang='.length) ?? 'ko';
const queries = args.filter((arg) => !arg.startsWith('--'));
const executablePath = process.env.CHROME_PATH;
if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');

const { base } = parseSiteUrl(process.env.SITE_URL);
const build = process.env.OUT_DIR || 'dist';
const server = await serve(build, base);
const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto(server.url + (lang === 'ko' ? '/' : `/${lang}`), { waitUntil: 'networkidle0' });

// ---- Cost of the first search ----
// The index files are compressed already, the server compresses the scripts.
const files: string[] = [];
page.on('request', (request) => {
  if (request.url().includes('/pagefind/')) files.push(decodeURIComponent(new URL(request.url()).pathname.slice(base.length)));
});
const cost = (): string => {
  const sizes = files.map((file) => {
    const content = fs.readFileSync(path.join(build, file));
    return /\.js(on)?$/.test(file) ? gzipSync(content).length : content.length;
  });
  return `${files.length} requests, ${Math.round(sizes.reduce((a, b) => a + b, 0) / 1024)} KB`;
};
/** Types a query and waits for its answer. */
async function ask(query: string): Promise<string> {
  await page.$eval('#_search .s-status', (e) => (e.textContent = ''));
  await page.$eval('#_search input', (e, q) => {
    (e as HTMLInputElement).value = q;
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, query);
  await page.waitForFunction(() => /\S/.test(document.querySelector('#_search .s-status')?.textContent ?? ''), { polling: 20 });
  return page.$eval('#_search .s-status', (e) => e.textContent ?? '');
}
await page.click('.s-field');
await page.waitForNetworkIdle();
console.log(`dialog opened: ${cost()}`);
const start = performance.now();
await ask(queries[0] ?? 'kotlin');
const time = Math.round(performance.now() - start);
await page.waitForNetworkIdle();
console.log(`with the first answer: ${cost()}, ${time}ms after typing`);

// ---- Answers ----
const plain = await page.evaluate(
  async (words, folder) => {
    const pagefind = await import(folder);
    const load = (results: { data: () => Promise<PostHit> }[]) => Promise.all(results.map((r) => r.data()));
    const texts = (await load((await pagefind.search(null)).results)).map((d) =>
      [d.content, d.meta.title, d.meta.subtitle, d.meta.tags, d.meta.topic].join(' ').toLowerCase(),
    );
    const out = [];
    for (const query of words) {
      const parts = query.toLowerCase().split(/\s+/);
      out.push({
        contain: texts.filter((text) => parts.every((part) => text.includes(part))).length,
        pagefind: (await pagefind.search(query)).results.length as number,
      });
    }
    return out;
  },
  queries,
  `${base}/pagefind/${lang}/pagefind.js`,
);
for (const [i, query] of queries.entries()) {
  const status = await ask(query);
  const first = await page.$$eval('#_search .s-hit .s-title', (e) => e[0]?.textContent?.slice(0, 45) ?? '-');
  const maybe = await page.$eval('#_search .s-maybe', (e) => ((e as HTMLElement).hidden ? '' : (e.textContent ?? '').replace(/\s+/g, ' ')));
  console.log(`${query} | text ${plain[i]?.contain}, Pagefind ${plain[i]?.pagefind} | ${status} ${maybe} | ${first}`);
}
await browser.close();
server.close();
