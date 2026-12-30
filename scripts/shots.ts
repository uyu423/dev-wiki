// Screenshots of a finished build for a look with human eyes: `pnpm build`, then `pnpm shots`.
// Arguments: `--from=<build>` and `--to=<folder>`, and `name=/path` to replace the default pages.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { parseSiteUrl } from '../site.config.ts';
import { serve } from './serve.ts';

const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = option('to') ?? 'tmp/shots';
/** `--search=<query>` shows the search dialog with this query, `--search=` the empty dialog. */
const query = option('search');
const chosen = args.filter((arg) => !arg.startsWith('--'));
const pages = chosen.length
  ? chosen.map((arg) => arg.split('=') as [string, string])
  : [
      ['home', '/'],
      ['category', '/ko/dev/MongoDB'],
      ['post', '/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips'],
    ];

const executablePath = process.env.CHROME_PATH;
if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');
fs.mkdirSync(out, { recursive: true });
const { base } = parseSiteUrl(process.env.SITE_URL);
const server = await serve(option('from') ?? 'dist', base);
const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox'] });

await Promise.all(
  ['light', 'dark'].flatMap((theme) =>
    [1440, 390].map(async (width) => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.evaluateOnNewDocument((t) => localStorage.setItem('dev-wiki-theme', t), theme);
      await page.setViewport({ width, height: width > 500 ? 900 : 844, isMobile: width < 500, hasTouch: width < 500 });
      for (const [name = '', address = '/'] of pages) {
        await page.goto(server.url + address, { waitUntil: 'networkidle0' });
        if (await page.$('.mermaid-fig')) await page.waitForSelector('.mermaid-fig svg', { timeout: 10_000 });
        const file = path.join(out, `${name}-${width}-${theme}`);
        if (query !== undefined) {
          await page.keyboard.press('/');
          await page.type('#_search input', query);
          await page.waitForNetworkIdle();
          if (query) await page.waitForSelector('#_search .s-status:not(:empty)');
          await page.screenshot({ path: `${file}.png` as `${string}.png` });
          continue;
        }
        await page.screenshot({ path: `${file}.png` as `${string}.png` });
        await page.screenshot({ path: `${file}-full.png` as `${string}.png`, fullPage: true });
      }
      await context.close();
    }),
  ),
);
await browser.close();
server.close();
console.log(`${pages.length * (query === undefined ? 8 : 4)} screenshots in ${out}`);
