// Reading a post: diagrams, focus, text size, paper and fonts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Page } from 'puppeteer-core';

type Open = (path: string, options?: { width?: number; theme?: string; touch?: boolean }) => Promise<Page>;
const POST = '/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips';
const WIDE = '/ko/notes/wide-and-narrow';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const drawn = (page: Page) => page.waitForFunction(() => [...document.querySelectorAll('.mermaid-fig')].every((f) => f.querySelector('svg')));

export const readingTests: Record<string, (open: Open) => Promise<void>> = {
  async 'diagrams are never enlarged nor too small to read, and a wide one scrolls with the keyboard'(open) {
    for (const width of [1440, 390]) {
      const page = await open(WIDE, { width });
      await drawn(page);
      await wait(100);
      const figures = await page.$$eval('.mermaid-fig', (all) =>
        all.map((figure) => {
          const svg = figure.querySelector('svg')!;
          return { scale: svg.getBoundingClientRect().width / svg.viewBox.baseVal.width, wide: figure.scrollWidth - figure.clientWidth > 1, more: figure.classList.contains('more'), tab: (figure as HTMLElement).tabIndex };
        }),
      );
      for (const { scale } of figures) assert.ok(scale >= 0.79 && scale <= 1.01, `scale ${scale} at ${width}px`);
      assert.deepEqual(figures.map(({ wide, more, tab }) => [wide, more, tab]), [[false, false, -1], [true, true, 0]]);
      await page.focus('.mermaid-fig.more');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelectorAll('.mermaid-fig')[1]!.scrollLeft > 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
  },
  async 'the open contents panel keeps the focus inside'(open) {
    for (const width of [390, 768]) {
      const page = await open(POST, { width });
      await page.click('.side-btn');
      await wait(250);
      const items = await page.$$eval('#_side a', (a) => a.length);
      const seen: string[] = [];
      for (let i = 0; i <= items; i++) {
        await page.keyboard.press('Tab');
        seen.push(await page.evaluate(() => (document.activeElement?.closest('#_side') ? 'panel' : (document.activeElement?.className ?? ''))));
      }
      assert.deepEqual(seen.slice(0, items), Array(items).fill('panel'), `${width}px`);
      assert.ok(!seen.some((s) => /tool(?! side-btn)|logo|brand/.test(s)), seen.join());
      await page.click('.side-btn');
      assert.equal(await page.evaluate(() => document.activeElement?.matches('.side-btn')), true);
      assert.equal(await page.$$eval('[inert]', (e) => e.length), 0);
      // The search opens with a key, also above the panel.
      await page.click('.side-btn');
      await page.keyboard.press('/');
      await page.waitForSelector('#_search[open] input:focus');
      await page.keyboard.press('Escape');
      await page.click('#_side a');
      assert.equal(await page.$$eval('[inert]', (e) => e.length), 0);
    }
  },
  async 'categories: names are not cut, and are large enough to touch on a phone'(open) {
    const page = await open('/ko/dev/Kotlin/Coroutine');
    for (const width of [901, 1024, 1120, 1121, 1440]) {
      await page.setViewport({ width, height: 900 });
      const cut = await page.$$eval('.c1 a,.c2 a', (links) => links.filter((a) => a.scrollWidth > a.clientWidth).map((a) => a.textContent.trim()));
      assert.deepEqual(cut, [], `${width}px`);
    }
    for (const width of [390, 768, 900]) {
      await page.setViewport({ width, height: 900 });
      const small = await page.$$eval('.c1 a,.c2 a', (links) => links.filter((a) => a.getBoundingClientRect().height < 44).map((a) => a.textContent.trim()));
      assert.deepEqual(small, [], `${width}px`);
      assert.ok(await page.$('.c2 .third'), 'the page has a third level');
      const gap = await page.evaluate(() => document.querySelector('.c2 ul')!.getBoundingClientRect().top - document.querySelector('.c1 ul')!.getBoundingClientRect().bottom);
      assert.ok(gap >= 8, `${gap}px between the rows at ${width}px`);
    }
  },
  async 'focus rings beside the text are not cut off'(open) {
    for (const [address, box] of [[POST, '.side'], ['/ko/dev', '.home .nav']] as const) {
      const page = await open(address);
      await page.keyboard.press('Tab');
      const bad = await page.$$eval(`${box} a`, (links, selector) => {
        return links.flatMap((a) => {
          if (!a.checkVisibility()) return []; // an h3 of a section that is not being read
          (a as HTMLElement).focus();
          const edge = document.querySelector(selector)!.getBoundingClientRect();
          const style = getComputedStyle(a);
          const room = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
          const r = a.getBoundingClientRect();
          return style.outlineStyle !== 'none' && r.left - room >= edge.left && r.right + room <= edge.right && r.top - room >= edge.top - 0.5 ? [] : [a.textContent.trim()];
        });
      }, box);
      assert.deepEqual(bad, [], address);
    }
  },
  async 'all text of a post follows the text size of the browser'(open) {
    const page = await open(WIDE);
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 900 });
      const sizes = () => page.evaluate(() => ['.sub', '.facts', '.md h2', '.md table', '.md .markdown-alert', '.md .code pre', '.md .code figcaption', '.toc a'].map((s) => [s, parseFloat(getComputedStyle(document.querySelector(s)!).fontSize)] as const));
      const before = await sizes();
      const tag = await page.addStyleTag({ content: 'html{font-size:200%!important}' });
      const after = await sizes();
      await tag.evaluate((e) => (e as Element).remove());
      const wrong = after.filter(([, size], i) => Math.abs(size - before[i]![1] * 2) > 0.1).map(([s]) => s);
      assert.deepEqual(wrong, [], `${width}px`);
    }
  },
  async 'paper: light colours in the dark theme, no controls, nothing cut'(open) {
    for (const address of [WIDE, '/']) {
      const page = await open(address, { theme: 'dark' });
      await drawn(page);
      await wait(100);
      await page.emulateMediaType('print');
      await page.setViewport({ width: 718, height: 1000 });
      const shown = await page.$$eval('.top,.side-btn,.side,.share,.nav,.find,.pager,.foot,.copy,.wrap-btn,.anchor', (all) => all.filter((e) => e.checkVisibility()).map((e) => e.className));
      assert.deepEqual(shown, [], address);
      const problems = await page.evaluate(() => {
        const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const light = (color: string): number => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
          return (r + g + b) / 3;
        };
        const bad: string[] = [];
        for (const e of document.querySelectorAll('h1,.row p,.md p,.md td,.md .line span,.md .nodeLabel')) {
          const color = getComputedStyle(e).color;
          if (light(color) > 130) bad.push(`${e.className || e.tagName} is ${color}`);
        }
        for (const e of document.querySelectorAll('.md .node rect')) if (light(getComputedStyle(e).fill) < 200) bad.push('dark box in a diagram');
        for (const e of document.querySelectorAll('.md .node text')) if (light(getComputedStyle(e).fill) > 130) bad.push('light text in a diagram');
        for (const e of document.querySelectorAll('.md pre,.md .table-wrap,.md .mermaid-fig')) {
          if (e.scrollWidth - e.clientWidth > 1) bad.push(`${e.className || e.tagName}: ${e.scrollWidth} in ${e.clientWidth}`);
          if (getComputedStyle(e).maskImage !== 'none') bad.push(`${e.className} fades out`);
        }
        return [...new Set(bad)];
      });
      assert.deepEqual(problems, [], address);
    }
  },
  async 'the end of a post is as wide as its text'(open) {
    const page = await open('/ko/tips/USB-specification-and-speed');
    const [text = 0, ...links] = await page.evaluate(() => [document.querySelector('.md')!.getBoundingClientRect().right, ...[...document.querySelectorAll('.end a')].map((a) => a.getBoundingClientRect().right)]);
    assert.ok(links.length > 0, 'the test post has related posts');
    for (const right of links) assert.ok(right <= text + 0.5, `${right} beyond ${text}`);
  },
  async 'copying code is announced, also a second time and when it fails'(open) {
    const page = await open(POST);
    const status = () => page.$eval('#_copied[role=status]', (s) => s.textContent);
    await page.evaluate(() => void (navigator.clipboard.writeText = async () => undefined));
    for (let i = 0; i < 2; i++) {
      assert.equal(await status(), '');
      await page.click('.md .copy');
      assert.equal(await status(), '복사됨');
      await wait(1750);
    }
    await page.evaluate(() => void (navigator.clipboard.writeText = async () => Promise.reject(new Error('no'))));
    await page.click('.md .copy');
    assert.equal(await status(), '복사 실패');
  },
  async 'text does not jump when the web font arrives, and every preloaded font is used'(open) {
    for (const lang of ['ko', 'en', 'es']) {
      const page = await open('/ko/no/such/page');
      await page.setCacheEnabled(false);
      await page.evaluateOnNewDocument(() => {
        const w = window as unknown as { shift: number };
        w.shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.shift += (entry as unknown as { value: number }).value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      // Late enough for a first paint without any web font
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        const isFont = request.url().endsWith('.woff2');
        setTimeout(() => void request.continue().catch(() => undefined), isFont ? 700 : 0);
      });
      await page.goto(new URL(`/dev-wiki${POST.replace('/ko/', `/${lang}/`)}`, page.url()).href, { waitUntil: 'networkidle0' });
      const [shift, unused] = await page.evaluate(() => {
        const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.unicodeRange + f.weight));
        const preloads = document.querySelectorAll('link[rel=preload][as=font]').length;
        return [(window as unknown as { shift: number }).shift, preloads === 0 || loaded.size < preloads] as const;
      });
      assert.equal(unused, false, `${lang}: preloaded fonts are in use`);
      assert.ok(shift < 0.1, `${lang}: layout shift ${shift}`);
      await page.close();
    }
  },
  async 'Chinese uses the font of the system, and the web font only without one'(open) {
    const requests = async (withSystemFont: boolean): Promise<number> => {
      const page = await open('/ko/no/such/page');
      let count = 0;
      page.on('request', (r) => void (count += /noto-sans-sc/.test(r.url()) ? 1 : 0));
      if (withSystemFont) {
        // Stands for the font of the system: the same family name with all characters, the Latin ones too
        for (const [subset, unicodeRange] of [['chinese-simplified', 'U+2000-10FFFF'], ['latin', 'U+0-1FFF']] as const) {
          const data = fs.readFileSync(`node_modules/@fontsource/noto-sans-sc/files/noto-sans-sc-${subset}-400-normal.woff2`).toString('base64');
          await page.evaluateOnNewDocument(
            (d, range) => {
              const face = new FontFace('PingFang SC', Uint8Array.from(atob(d), (c) => c.charCodeAt(0)).buffer, { unicodeRange: range });
              document.fonts.add(face);
              void face.load();
            },
            data,
            unicodeRange,
          );
        }
        // A real one is there at once. This one needs a moment, so the first paint waits for the stylesheet.
        await page.setRequestInterception(true);
        page.on('request', (r) => void setTimeout(() => void r.continue().catch(() => undefined), r.url().endsWith('/zh.css') ? 1000 : 0));
      }
      await page.goto(new URL(`/dev-wiki${POST.replace('/ko/', '/zh/')}`, page.url()).href, { waitUntil: 'networkidle0' });
      if (!withSystemFont) {
        // The machine that runs the tests may have a Chinese font
        await page.evaluate(() => {
          const root = document.documentElement;
          const names = getComputedStyle(root).getPropertyValue('--font').split(',');
          root.style.setProperty('--font', names.filter((name) => !/PingFang|YaHei|CJK SC/.test(name)).join(','));
        });
        await page.waitForNetworkIdle();
      }
      await page.close();
      return count;
    };
    assert.equal(await requests(true), 0);
    assert.ok((await requests(false)) > 0);
  },
};
