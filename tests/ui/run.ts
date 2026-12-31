// Checks the built site in Chrome, served with the rules of GitHub Pages below /dev-wiki.
// `CHROME_PATH` must point to Chrome. A name as argument runs only the tests that contain it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { parseSiteUrl } from '../../site.config.ts';
import { checkDist } from '../../scripts/check-dist.ts';
import { resolveFile, serve, TYPES } from '../../scripts/serve.ts';
import { audit } from './audit.ts';
import { build, htmlFiles, preparePosts } from './build.ts';
import { readingTests } from './reading.ts';
import { searchTests } from './search.ts';

const POST = '/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips';
const ODD = '/ko/dev/Java/java-1.8-람다';
const PAGES = [
  '/', '/en', '/ja', '/zh', '/es', '/ko/page/2',
  '/ko/dev', '/ko/dev/Kotlin/Coroutine', '/en/dev/MongoDB', '/ko/study/kotlin-in-action', '/ko/tags/mongodb',
  ...['ko', 'en', 'ja', 'zh', 'es'].map((l) => POST.replace('ko', l)),
  '/ko/dev/Prometheus', '/ko/study/kotlin-in-action/chapter-1', ODD, '/ko/no/such/page',
  '/ko/dev/github-actions', '/ko/dev/github-actions/changelog', '/ko/notes/wide-and-narrow',
];
const WIDTHS = [360, 390, 900, 1440];
const only = process.argv[2] ?? '';

preparePosts();
const [preview, production] = await Promise.all([
  build('preview', 'https://uyu423.github.io/dev-wiki'),
  build('production', 'https://wiki.yowu.dev'),
]);
const server = await serve(preview, '/dev-wiki');
console.log(`built in ${Math.round(performance.now())}ms`);

type Open = (path: string, options?: { width?: number; theme?: string; touch?: boolean }) => Promise<Page>;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tests: Record<string, (open: Open) => Promise<void>> = {};

for (const theme of ['light', 'dark']) {
  for (const address of PAGES) {
    tests[`audit ${theme} ${address}`] = async (open) => {
      const page = await open(address, { theme });
      if (await page.$('.mermaid-fig')) await page.waitForSelector('.mermaid-fig svg');
      const problems: string[] = [];
      for (const width of WIDTHS) {
        await page.setViewport({ width, height: 900 });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        problems.push(...(await page.evaluate(audit)).map((p) => `${width}px: ${p}`));
      }
      assert.deepEqual(problems, []);
    };
  }
}

const isDark = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

Object.assign(tests, {
  async 'theme follows the system until the reader chooses, and is kept'(open) {
    const page = await open('/');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.click('[data-theme-toggle]');
    assert.equal(await isDark(page), 'dark');
    await page.click('.langs summary');
    await Promise.all([page.waitForNavigation(), page.click('.langs a[lang=ja]')]);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
    assert.equal(await isDark(page), 'dark');
    assert.equal(await page.$eval('[data-theme-toggle]', (b) => (b as HTMLElement).innerText.trim()), 'ライトテーマに切り替え');
  },
  async 'lists are newest first and pages are links'(open) {
    const page = await open('/');
    const seen: string[] = [];
    for (let n = 1; ; n++) {
      const dates = await page.$$eval('.list > .row time', (t) => t.map((x) => x.dateTime));
      seen.push(...dates);
      const next = await page.$('.pager a[rel=next]');
      assert.equal(await page.$eval('.pager [aria-current]', (a) => a.textContent.trim()), String(n));
      if (!next) break;
      assert.equal(dates.length, 30);
      await Promise.all([page.waitForNavigation(), next.click()]);
    }
    const posts = htmlFiles(path.join(preview, 'ko')).filter((f) => fs.readFileSync(f, 'utf8').includes('og:type" content="article"'));
    assert.equal(seen.length, posts.length);
    assert.deepEqual(seen, [...seen].sort().reverse());
  },
  async 'other languages keep the Korean posts folded and link to Korean'(open) {
    const page = await open('/en');
    assert.equal(await page.$eval('.rest', (d) => (d as HTMLDetailsElement).open), false);
    await page.click('.rest summary');
    const links = await page.$$eval('.rest h2 a', (a) => a.map((x) => [new URL(x.href).pathname.split('/')[2], x.hreflang]));
    assert.equal(links.length, 30);
    assert.ok(links.every(([folder, lang]) => folder === 'ko' && lang === 'ko'));
  },
  async 'language choice shows only existing translations'(open) {
    const langs = (page: Page) => page.$$eval('.langs a', (a) => a.map((x) => x.lang));
    assert.deepEqual(await langs(await open(POST)), ['ko', 'en', 'ja', 'zh', 'es']);
    assert.deepEqual(await langs(await open('/ko/dev/Prometheus/histogram-quantile')), ['ko', 'ja']);
    assert.deepEqual(await langs(await open('/ko/tips/USB-specification-and-speed')), []);
    const page = await open(POST);
    await page.click('.langs summary');
    await Promise.all([page.waitForNavigation(), page.click('.langs a[lang=es]')]);
    assert.ok(page.url().endsWith(POST.replace('/ko/', '/es/')));
  },
  async 'language menu closes with Escape, a click elsewhere and Tab'(open) {
    for (const width of [1440, 360]) {
      const page = await open(POST);
      await page.setViewport({ width, height: 800 });
      await page.reload({ waitUntil: 'load' }); // no transition of the contents panel
      const isOpen = () => page.$eval('.langs', (d) => (d as HTMLDetailsElement).open);
      assert.equal(await isOpen(), false);
      await page.focus('.langs summary');
      await page.keyboard.press('Enter');
      assert.equal(await isOpen(), true);
      const box = await page.$eval('.langs ul', (u) => u.getBoundingClientRect().toJSON());
      assert.ok(box.left >= 0 && box.right <= width, `menu from ${box.left} to ${box.right} at ${width}px`);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      assert.equal(await isOpen(), false);
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
      await page.click('.langs summary');
      await page.mouse.click(4, 600); // the menu may cover the title on a phone
      assert.equal(await isOpen(), false);
      await page.click('.langs summary');
      await page.focus('[data-theme-toggle]');
      assert.equal(await isOpen(), false);
    }
  },
  async 'a row of a list of links leads to its page, wherever it is clicked'(open) {
    const page = await open(POST);
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 900 });
      await page.goto(page.url().split('#')[0]!, { waitUntil: 'load' }); // no transition of the contents panel
      const row = await page.$('.md .links li:not(.out)');
      assert.ok(row, 'the test post has a list of links to other posts');
      await row.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const box = await row.boundingBox();
      assert.ok(box && box.height >= 44, `row of ${box?.height}px`);
      const target = await row.$eval('a', (a) => a.href);
      await Promise.all([page.waitForNavigation(), page.mouse.click(box.x + box.width - 8, box.y + box.height / 2)]);
      assert.equal(page.url(), target);
      await page.goBack({ waitUntil: 'load' });
    }
  },
  async 'a post shows its place in one quiet line, and the text has a good width'(open) {
    const page = await open(POST);
    await page.setViewport({ width: 1440, height: 900 });
    assert.deepEqual(await page.$$eval('.path a', (a) => a.map((x) => x.textContent.trim())), ['Dev', 'MongoDB']);
    const box = (selector: string) => page.$eval(selector, (e) => e.getBoundingClientRect().toJSON() as DOMRect);
    const [path, title, text, side] = [await box('.path'), await box('h1'), await box('article.md > p'), await box('.side')];
    assert.ok(path.height <= 44 && path.bottom <= title.top + 1, 'the path is one line above the title');
    assert.equal(Math.round(title.left), Math.round(text.left));
    assert.ok(text.width >= 560 && text.width <= 700, `text ${text.width}px`);
    assert.ok(side.width <= text.width * 0.42, `contents ${side.width}px beside ${text.width}px`);
    assert.ok(side.right <= text.left - 24, 'the contents are on the left');
    assert.equal(await page.$eval('.toc a', (a) => getComputedStyle(a).textAlign), 'right');
    await page.goto(`${server.url}/`, { waitUntil: 'load' });
    assert.equal(await page.$eval('.list .row h2', (h) => Math.round(h.getBoundingClientRect().left)), Math.round(text.left), 'posts and the home list start at the same place');
    await page.goBack({ waitUntil: 'load' });
    await Promise.all([page.waitForNavigation(), page.click('.path li:first-child a')]);
    assert.ok(page.url().endsWith('/ko/dev'));
  },
  async 'a post that is a folder shows the posts below it'(open) {
    const page = await open('/ko/dev/Prometheus');
    assert.equal(await page.$eval('h1', (h) => h.textContent), 'Prometheus 정리');
    assert.equal(await page.$$eval('.below .row', (r) => r.length), 1);
    // created 2022-12-24T16:30Z, which is the 25th in Korea
    assert.deepEqual(await page.$$eval('.facts time', (t) => t.map((x) => x.textContent)), ['2022년 12월 25일', '2023년 3월 2일']);
  },
  async 'contents follow the section being read'(open) {
    const page = await open(POST);
    await page.waitForSelector('.mermaid-fig svg'); // drawing it changes the height
    await wait(150);
    const wrong = await page.evaluate(async () => {
      const bad: string[] = [];
      for (const h of document.querySelectorAll('.md h2:not(.fn-title), .md h3')) {
        h.scrollIntoView({ behavior: 'instant' });
        const isMarked = () => {
          const link = document.querySelector<HTMLAnchorElement>('[data-toc] [aria-current]');
          return decodeURIComponent(link?.hash ?? '') === `#${h.id}` && link?.checkVisibility() === true;
        };
        // A busy machine draws the next frame late
        for (let i = 0; i < 40 && !isMarked(); i++) await new Promise((done) => setTimeout(done, 50));
        if (!isMarked()) bad.push(h.id);
      }
      return bad;
    });
    assert.deepEqual(wrong, []);
  },
  async 'contents panel on a phone opens, closes with Escape and gives the focus back'(open) {
    const page = await open(POST, { width: 390, touch: true });
    await page.tap('.side-btn');
    await wait(250);
    assert.ok(await page.$eval('#_side a', (a) => a.checkVisibility({ visibilityProperty: true })));
    await page.keyboard.press('Escape');
    assert.deepEqual(
      await page.evaluate(() => [document.querySelector('#_side')?.classList.contains('open'), document.activeElement?.matches('.side-btn')]),
      [false, true],
    );
    await page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
    await page.waitForSelector('.side-btn.away');
    await page.evaluate(() => scrollTo({ top: 700, behavior: 'instant' }));
    await page.waitForSelector('.side-btn:not(.away)');
  },
  async 'the foot of the page holds the feed and nothing else'(open) {
    const page = await open(POST);
    assert.equal(await page.$eval('.foot', (f) => f.textContent.trim()), 'RSS');
  },
  async 'the logo leads to yowu.dev, the name beside it to the home page'(open) {
    for (const width of [1440, 390]) {
      const page = await open(POST, { width });
      const at = (selector: string) =>
        page.$eval(selector, (e) => {
          const box = e.getBoundingClientRect();
          const link = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('a');
          return [link?.href, link?.target, box.width >= 44 && box.height >= 44];
        });
      assert.deepEqual(await at('.logo'), ['https://yowu.dev/', '_blank', true]);
      assert.deepEqual(await at('.brand'), [`${server.url}/`, '', true]);
      await page.close();
    }
  },
  async 'links of the author are once on a page, beside the name of the site'(open) {
    for (const address of ['/', POST]) {
      for (const width of [1440, 1000, 900, 390, 360]) {
        const page = await open(address, { width });
        const seen = () => page.$$eval('a[href="https://github.com/uyu423"]', (a) => a.filter((x) => x.checkVisibility()).length);
        assert.equal(await page.$eval('.top', (t) => t.getBoundingClientRect().height) <= 80, true, `top bar in one line at ${width}px`);
        if (width <= 900) {
          assert.equal(await seen(), 0);
          await page.click('.profile-menu summary');
          const box = await page.$eval('.profile-menu ul', (u) => u.getBoundingClientRect().toJSON() as DOMRect);
          assert.ok(box.left >= 0 && box.right <= width, `menu from ${box.left} to ${box.right} at ${width}px`);
        }
        assert.equal(await seen(), 1, `${address} at ${width}px`);
        await page.close();
      }
    }
  },
  async 'the letter after a link to another host is visible'(open) {
    const page = await open(POST);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const widths = await page.$$eval('.md p a[target=_blank]', (links) =>
      links.flatMap((a) => {
        const next = a.nextSibling;
        if (next?.nodeType !== Node.TEXT_NODE || !/^[가-힣]/.test(next.textContent ?? '')) return [];
        const letter = document.createRange();
        letter.setStart(next, 0);
        letter.setEnd(next, 1);
        return [letter.getBoundingClientRect().width];
      }),
    );
    assert.ok(widths.length > 0, 'the test post has a link with a Korean particle behind it');
    assert.ok(widths.every((w) => w > 9), `widths ${widths.join(', ')}`);
  },
  async 'links to other hosts open a new window and say so'(open) {
    for (const address of ['/', POST]) {
      const page = await open(address);
      const wrong = await page.$$eval('a[href]', (all) =>
        all
          .map((a) => a as HTMLAnchorElement)
          .filter((a) => a.protocol.startsWith('http') && (a.host !== location.host && a.host !== 'wiki.yowu.dev') !== (a.target === '_blank'))
          .map((a) => a.href),
      );
      assert.deepEqual(wrong, []);
    }
    const page = await open(POST);
    const tree = JSON.stringify(await page.accessibility.snapshot({ interestingOnly: false }));
    const names = [...tree.matchAll(/"name":"([^"]*)",(?:"description":"[^"]*",)?"url":"https?:\/\/(?!127)/g)].map((m) => m[1] ?? '');
    assert.ok(names.length > 5);
    assert.deepEqual(names.filter((n) => !n.endsWith('(새 창)')), []);
  },
  async 'a post leads to its markdown file on GitHub'(open) {
    const root = 'https://github.com/uyu423/dev-wiki/blob/main/';
    for (const address of [POST, POST.replace('/ko/', '/es/'), '/ko/dev/Prometheus']) {
      const page = await open(address);
      const href = await page.$eval('.share a', (a) => (a as HTMLAnchorElement).href);
      assert.equal(href, `${root}src/content/posts${address}.md`);
    }
  },
  async 'sharing: a copied link is confirmed, a failure stays, the sheet of the system is used where there is one'(open) {
    const page = await open(POST);
    const width = () => page.$eval('[data-share=copy]', (b) => b.getBoundingClientRect().width);
    const label = () => page.$eval('[data-share=copy]', (b) => (b as HTMLElement).innerText.trim());
    const status = () => page.$eval('.share [role=status]', (s) => [s.textContent, s.classList.contains('sr')]);
    await page.evaluate(() => void (navigator.clipboard.writeText = async () => undefined));
    const before = await width();
    assert.equal(await label(), '링크 복사');
    await page.click('[data-share=copy]');
    assert.equal(await label(), '복사됨');
    assert.equal(await width(), before);
    assert.deepEqual(await status(), ['링크를 복사했습니다', true]);
    await wait(3200);
    assert.equal(await label(), '링크 복사');
    await page.evaluate(() => void (navigator.clipboard.writeText = async () => Promise.reject(new Error('no'))));
    await page.click('[data-share=copy]');
    await wait(3200);
    assert.deepEqual((await status())[1], false);
    const shown = (p: Page) => p.$$eval('[data-share]', (b) => b.filter((x) => x.checkVisibility()).map((x) => (x as HTMLElement).dataset.share));
    assert.deepEqual(await shown(page), ['copy'], 'no share sheet in this browser');
    for (const options of [{ width: 390, touch: true }, { width: 1440 }]) {
      const other = await open('/', options);
      await other.evaluateOnNewDocument(() => {
        navigator.clipboard.writeText = async (text) => void (document.body.dataset.copied = text);
        navigator.share = async (data) => {
          document.body.dataset.shared = data?.url ?? '';
          const failure = document.body.dataset.failure;
          if (failure) throw new DOMException('no', failure);
        };
      });
      await other.goto(`${server.url}${POST}?utm_source=x`, { waitUntil: 'load' });
      const data = (name: string) => other.evaluate((n) => document.body.dataset[n], name);
      assert.deepEqual(await shown(other), ['copy', 'native']);
      await other.evaluate(() => void (document.body.dataset.failure = 'AbortError'));
      await other.click('[data-share=native]');
      await wait(100);
      assert.deepEqual([await data('shared'), await data('copied')], [server.url + POST, undefined], 'closing the sheet does nothing');
      await other.evaluate(() => void (document.body.dataset.failure = 'NotAllowedError'));
      await other.click('[data-share=native]');
      await wait(100);
      assert.equal(await data('copied'), server.url + POST, 'a sheet that fails leaves the link in the clipboard');
      await other.close();
    }
  },
  async 'code, wrap and link buttons'(open) {
    const page = await open(POST, { width: 390 });
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (document.body.dataset.copied = text);
    });
    const copied = () => page.evaluate(() => document.body.dataset.copied ?? '');
    await page.click('.md .copy');
    assert.equal((await copied()).split('\n').length, 4);
    assert.match(await copied(), /^\/\/ Targeting of ordered/);
    await page.click('[data-share=copy]');
    assert.equal(await copied(), page.url());
    await page.click('.wrap-btn');
    assert.equal(await page.$eval('.md .code pre', (e) => e.scrollWidth - e.clientWidth), 0);
  },
  async 'only code that is too wide gets a wrap button'(open) {
    const page = await open(POST);
    await wait(200);
    const wrong = await page.$$eval('.md .code', (figures) =>
      figures.filter((f) => {
        const pre = f.querySelector('pre');
        const button = f.querySelector('.wrap-btn');
        const isShown = button !== null && button.checkVisibility();
        return !pre || pre.scrollWidth - pre.clientWidth > 1 !== isShown;
      }).length,
    );
    assert.equal(wrong, 0);
  },
  async 'old addresses lead to the new ones'(open) {
    const cases = [
      [POST.replace('/ko/', '/'), POST],
      ['/t/mongodb', '/ko/tags/mongodb'],
      [POST.toLowerCase(), POST],
      ['/home', '/'],
      ['/ko', '/'],
      ['/ko/home', '/'],
      ['/ko/projects', '/'],
      ['/en/book', '/en'],
    ];
    for (const [from = '', to = ''] of cases) {
      const page = await open(from);
      for (let i = 0; i < 60 && page.url() !== server.url + to; i++) await wait(50);
      assert.equal(page.url(), server.url + to);
      await page.close();
    }
  },
  async 'unknown addresses speak the language of the address'(open) {
    const page = await open('/en/no/such/page');
    await page.waitForFunction(() => document.querySelector('main p')?.textContent?.startsWith('The address changed'));
    assert.equal(await page.$eval('main a', (a) => new URL((a as HTMLAnchorElement).href).pathname), '/dev-wiki/en');
  },
  async 'keyboard: skip link first, focus always visible'(open) {
    const page = await open('/');
    await page.keyboard.press('Tab');
    await wait(50);
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'skip');
    assert.ok((await page.$eval('.skip', (e) => e.getBoundingClientRect().top)) >= 0);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.list')));
    const bad: string[] = [];
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const problem = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        const style = getComputedStyle(e);
        return style.outlineStyle === 'none' || parseFloat(style.outlineWidth) < 2 ? e.outerHTML.slice(0, 80) : '';
      });
      if (problem) bad.push(problem);
    }
    assert.deepEqual(bad, []);
  },
  async 'large text and wide spacing do not cut anything'(open) {
    const styles = [
      'html{font-size:200%!important}',
      '.md *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}.md p{margin-bottom:2em!important}',
    ];
    const bad: string[] = [];
    for (const lang of ['ko', 'ja', 'es']) {
      const page = await open(POST.replace('ko', lang));
      for (const content of styles) {
        const tag = await page.addStyleTag({ content });
        for (const width of [390, 1440]) {
          await page.setViewport({ width, height: 800 });
          const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (over > 0) bad.push(`${lang} ${width}px +${over}: ${content.slice(0, 30)}`);
        }
        await tag.evaluate((e) => (e as Element).remove());
      }
    }
    assert.deepEqual(bad, []);
  },
  async 'only a page with a diagram loads mermaid, and fonts belong to the language'(open) {
    const requests = async (address: string) => {
      const page = await open('/ko/no/such/page');
      const urls: string[] = [];
      page.on('request', (r) => urls.push(r.url()));
      await page.goto(server.url + address, { waitUntil: 'networkidle0' });
      return urls;
    };
    const plain = await requests('/ko/tips/USB-specification-and-speed');
    assert.ok(!plain.some((u) => /mermaid/i.test(u)), 'mermaid on a plain page');
    assert.ok(plain.some((u) => u.includes('wiki-sans')));
    const english = await requests(POST.replace('ko', 'en'));
    assert.ok(english.some((u) => /mermaid/i.test(u)));
    assert.ok(!english.some((u) => /wiki-sans|noto-sans-sc|zen-kaku/.test(u)), 'fonts of another language');
    const foreign = [...plain, ...english].filter((u) => !u.startsWith(server.url) && !u.startsWith('data:'));
    assert.deepEqual(foreign, []);
  },
} satisfies typeof tests, readingTests, searchTests);

/** Every internal link, image, script and font of a build must exist, and stay inside its base. */
function checkFiles(dir: string, base: string, origin: string, isProduction: boolean): string[] {
  const bad = new Set<string>();
  for (const file of htmlFiles(dir)) {
    const html = fs.readFileSync(file, 'utf8');
    const name = path.relative(dir, file);
    for (const [, raw = ''] of html.matchAll(/<(?:a|link|img|script)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) {
      const value = raw.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
      const url = new URL(value, `${origin}${base}/`);
      if (value.startsWith('#') || url.origin !== origin) continue;
      if (base && !url.pathname.startsWith(`${base}/`)) bad.add(`${name}: outside the base: ${value}`);
      else if (!resolveFile(dir, url.pathname.slice(base.length))) bad.add(`${name}: missing: ${value}`);
    }
    // The repository on GitHub has the same name as the base
    if (!base && html.replaceAll('github.com/uyu423/dev-wiki/', '').includes('/dev-wiki/')) bad.add(`${name}: hardcoded base`);
    if (html.includes('content="noindex"') !== (!isProduction || name === '404.html')) bad.add(`${name}: noindex`);
    if ((html.match(/<h1[\s>]/g)?.length ?? 0) > 1) bad.add(`${name}: several h1`);
  }
  return [...bad];
}
const GOOGLE = /google|gstatic|doubleclick/;

tests['no request goes to Google from the preview or from localhost'] = async (open) => {
  const local = await serve(production, '');
  try {
    for (const origin of [server.url, local.url]) {
      const page = await open('/ko/no/such/page');
      const urls: string[] = [];
      page.on('request', (r) => urls.push(r.url()));
      for (const address of ['/', POST]) await page.goto(origin + address, { waitUntil: 'networkidle0' });
      assert.deepEqual(urls.filter((u) => GOOGLE.test(new URL(u).hostname)), [], origin);
      await page.close();
    }
  } finally {
    local.close();
  }
};

tests['analytics loads on the real host'] = async (open) => {
  const page = await open('/');
  const google: string[] = [];
  // The production build under its real name, without any request leaving the machine.
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname === 'www.googletagmanager.com') {
      google.push(url.href);
      void request.respond({ contentType: 'text/javascript', body: '' });
      return;
    }
    const file = url.hostname === 'wiki.yowu.dev' ? resolveFile(production, url.pathname) : undefined;
    if (!file) void request.abort('aborted');
    else void request.respond({ contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await page.goto(`https://wiki.yowu.dev${POST}`, { waitUntil: 'networkidle0' });
  assert.deepEqual(google, ['https://www.googletagmanager.com/gtag/js?id=G-E44ZG1HNM0']);
  const events = await page.evaluate(() => (window.dataLayer as ArrayLike<unknown>[]).map((args) => String(args[0])));
  assert.deepEqual(events, ['js', 'config']);
};

tests['files of the preview build'] = async () => {
  assert.deepEqual(checkDist(preview, parseSiteUrl('https://uyu423.github.io/dev-wiki')), []);
  assert.deepEqual(checkFiles(preview, '/dev-wiki', 'https://uyu423.github.io', false), []);
  const markdown = fs.readFileSync(path.join(preview, `${POST}.md`), 'utf8');
  assert.ok(markdown.includes(`- Canonical: https://uyu423.github.io/dev-wiki${POST}\n`));
  const html = fs.readFileSync(path.join(preview, `${POST}.html`), 'utf8');
  assert.match(html, new RegExp(`<link rel="canonical" href="https://uyu423\\.github\\.io/dev-wiki${POST}"`));
  assert.equal(html.match(/rel="alternate" hreflang=/g)?.length, 6);
  assert.match(html, new RegExp(`hreflang="x-default" href="https://uyu423\\.github\\.io/dev-wiki${POST}"`));
  assert.ok(!htmlFiles(preview).some((f) => f.includes('draft')));
  const odd = fs.readFileSync(path.join(preview, `${ODD}.html`), 'utf8');
  assert.match(odd, /<meta name="description" content="설명이 없는 글의 첫 문단이다/);
  assert.match(odd, /<title>Java 1\.8 (&lt;|<)람다/);
};
tests['files of the production build'] = async () => {
  assert.deepEqual(checkDist(production, parseSiteUrl('https://wiki.yowu.dev')), []);
  assert.deepEqual(checkFiles(production, '', 'https://wiki.yowu.dev', true), []);
  const css = fs.readdirSync(path.join(production, '_astro')).filter((f) => f.endsWith('.css'));
  for (const f of css) assert.ok(!fs.readFileSync(path.join(production, '_astro', f), 'utf8').includes('/dev-wiki'));
  // The fixtures have one post with the tag `java` and more with `mongodb`.
  const tag = (name: string) => fs.readFileSync(path.join(production, `ko/tags/${name}.html`), 'utf8');
  const thin = fs.readdirSync(path.join(production, 'ko/tags')).filter((f) => tag(f.slice(0, -5)).includes('content="noindex, follow"'));
  assert.ok(thin.length > 0, 'no thin tag page in the fixtures');
};

const queue = Object.entries(tests).filter(([name]) => name.includes(only));
const total = queue.length;
let failed = 0;
const worker = async (): Promise<void> => {
  let browser: Browser | undefined;
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    const executablePath = process.env.CHROME_PATH;
    if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');
    browser ??= await puppeteer.launch({ executablePath, args: ['--no-sandbox'] });
    const context = await browser.createBrowserContext();
    const errors: string[] = [];
    const open: Open = async (address, { width = 1440, theme, touch = false } = {}) => {
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`script error: ${String(error)}`));
      page.on('requestfailed', (request) => {
        if (request.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`request failed: ${request.url()}`);
      });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
      if (theme) await page.evaluateOnNewDocument((t) => localStorage.setItem('dev-wiki-theme', t), theme);
      await page.setViewport({ width, height: 900, isMobile: touch, hasTouch: touch });
      await page.goto(server.url + address, { waitUntil: 'load' });
      // A forwarding page may already be on its way to the next address.
      await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => false);
      return page;
    };
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('took longer than 45 seconds')), 45_000);
    });
    const start = performance.now();
    try {
      await Promise.race([run(open), limit]);
      assert.deepEqual(errors, []);
      console.log('ok  ', name, `${Math.round(performance.now() - start)}ms`);
    } catch (error) {
      failed++;
      console.log('FAIL', name, '\n', error instanceof Error ? error.message : error);
    }
    clearTimeout(timer);
    await context.close();
  }
  await browser?.close();
};
const workers = Math.min(8, Math.max(2, os.availableParallelism() - 1));
await Promise.all(Array.from({ length: workers }, worker));
server.close();
console.log(failed ? `${failed} of ${total} failed` : `all ${total} passed`);
process.exit(failed ? 1 : 0);
