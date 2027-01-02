// The search dialog and the lists at the end of a post, with the posts of the fixtures.
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { audit } from './audit.ts';

type Open = (path: string, options?: { width?: number; theme?: string; touch?: boolean }) => Promise<Page>;

const POST = '/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isOpen = (page: Page) => page.$eval('#_search', (d) => (d as HTMLDialogElement).open);
const hits = (page: Page) => page.$$eval('.s-hit', (a) => a.map((x) => decodeURI(new URL((x as HTMLAnchorElement).href).pathname)));
const status = (page: Page) => page.$eval('.s-status', (e) => e.textContent ?? '');
const inField = (page: Page) => page.evaluate(() => document.activeElement?.matches('#_search input'));

/**
 * Enters a query and waits for its answer. The query arrives in one piece, so only one search runs
 * and no answer for its first letters can be taken for it. An earlier search must have ended or be held.
 */
async function ask(page: Page, text: string): Promise<void> {
  await page.$eval(
    '#_search input',
    (e, value) => {
      const status = document.querySelector('.s-status');
      if (status) status.textContent = '';
      (e as HTMLInputElement).value = value;
      e.dispatchEvent(new Event('input', { bubbles: true }));
    },
    text,
  );
  // A slow search says that it is loading first. That is not the answer yet.
  await page.waitForFunction(() => {
    const { texts } = JSON.parse(document.querySelector<HTMLElement>('#_search')?.dataset.search ?? '');
    const status = document.querySelector('.s-status')?.textContent ?? '';
    return status !== '' && status !== texts.loading;
  });
}
async function openSearch(page: Page): Promise<void> {
  await page.keyboard.press('/');
  await page.waitForSelector('#_search[open]');
}
/** Answers a file of the index by hand. */
async function replace(page: Page, file: string, answer: { status: number; body: string }): Promise<void> {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (request.url().includes(file)) void request.respond({ ...answer, contentType: 'text/javascript' });
    else void request.continue();
  });
}

export const searchTests: Record<string, (open: Open) => Promise<void>> = {
  async 'search opens with every key and button, and gives the focus back'(open) {
    const page = await open(POST);
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    const combine = async (modifier: 'Control' | 'Meta') => {
      await page.keyboard.down(modifier);
      await page.keyboard.press('k');
      await page.keyboard.up(modifier);
    };
    assert.ok(!requests.some((u) => u.includes('/pagefind/')));
    for (const press of [() => page.keyboard.press('/'), () => combine('Control'), () => combine('Meta'), () => page.click('.top [data-search-open]')]) {
      await press();
      assert.deepEqual([await isOpen(page), await inField(page)], [true, true]);
      await page.keyboard.press('Escape');
      assert.equal(await isOpen(page), false);
    }
    assert.ok(await page.evaluate(() => document.activeElement?.matches('.top [data-search-open]')));
    assert.ok(requests.some((u) => u.includes('/pagefind/')));

    const home = await open('/');
    assert.equal(await home.$eval('.top [data-search-open]', (e) => e.checkVisibility()), false);
    await home.click('.s-field');
    await home.type('#_search input', 'a/b');
    assert.equal(await home.$eval('#_search input', (e) => (e as HTMLInputElement).value), 'a/b');
    await home.keyboard.press('Escape');
    assert.ok(await home.evaluate(() => document.activeElement?.matches('.s-field')));
  },
  async 'a page without a visit to the search loads nothing of it'(open) {
    const page = await open('/');
    const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
    assert.ok(!loaded.some((u) => u.includes('/pagefind/')));
  },
  async 'search starts with recent posts and tags, and comes back to them'(open) {
    const page = await open('/');
    await openSearch(page);
    assert.equal(await page.$$eval('.s-recent a', (a) => a.length), 5);
    assert.ok((await page.$$eval('.s-tags a', (a) => a.map((x) => x.textContent))).includes('#mongodb'));
    await ask(page, 'retryWhen');
    assert.equal(await page.$eval('.s-start', (e) => e.checkVisibility()), false);
    await page.$eval('#_search input', (e) => (e as HTMLInputElement).select());
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => !document.querySelector<HTMLElement>('.s-start')?.hidden);
    assert.equal(await page.$eval('.s-start', (e) => e.checkVisibility()), true);
    assert.deepEqual(await hits(page), []);
  },
  async 'search finds Korean with and without particles, code and tags'(open) {
    const page = await open('/');
    await openSearch(page);
    const flow = '/dev-wiki/ko/dev/Kotlin/Coroutine/flow-retrywhen-bounded-retry';
    await ask(page, '샤드키');
    const shard = (await hits(page)).sort();
    assert.ok(shard.includes(`/dev-wiki${POST}`));
    for (const query of ['샤드키를', '샤드 키', '샤드키에서는']) {
      await ask(page, query);
      assert.deepEqual((await hits(page)).sort(), shard, query);
    }
    for (const query of ['IOException', 'coroutine', '재시도']) {
      await ask(page, query);
      assert.ok((await hits(page)).includes(flow), query);
    }
    // Neither the date of a post nor lists are searched.
    await ask(page, '2018');
    assert.deepEqual(await hits(page), []);
  },
  async 'search says so when nothing or only something similar is found'(open) {
    const page = await open('/');
    await openSearch(page);
    await ask(page, 'zzqx');
    assert.match(await status(page), /zzqx.*찾지 못했습니다/);
    assert.deepEqual(await hits(page), []);
    await ask(page, 'promethues');
    assert.equal(await page.$eval('.s-maybe button', (b) => b.textContent), 'prometheus');
    await page.click('.s-maybe button');
    await page.waitForSelector('.s-hit');
    assert.equal(await inField(page), true);
    await ask(page, '샤드킹');
    assert.match(await status(page), /‘샤드’/);
  },
  async 'search: arrows, Enter and a link to a section'(open) {
    const page = await open('/');
    await openSearch(page);
    await ask(page, '샤드키');
    assert.ok((await page.$$eval('.s-results li', (li) => li.map((l) => l.querySelectorAll('.s-sub').length))).every((n) => n <= 3));
    await page.keyboard.press('ArrowDown');
    assert.ok(await page.evaluate(() => document.activeElement?.matches('.s-hit')));
    await page.keyboard.press('ArrowUp');
    assert.equal(await inField(page), true);
    const target = await page.$eval('.s-sub', (a) => (a as HTMLAnchorElement).href);
    assert.match(target, /#/);
    while (!(await page.evaluate(() => document.activeElement?.matches('.s-sub')))) await page.keyboard.press('ArrowDown');
    await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
    assert.equal(page.url(), target);
    assert.ok(await page.evaluate(() => !!document.getElementById(decodeURIComponent(location.hash.slice(1)))));
  },
  async 'search: Enter right after typing waits for the answer, a section of this page closes the dialog'(open) {
    const page = await open('/');
    await openSearch(page);
    await page.type('#_search input', 'retryWhen');
    await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
    assert.match(page.url(), /flow-retrywhen-bounded-retry$/);

    const post = await open(POST);
    await openSearch(post);
    await ask(post, '샤드키');
    await post.click(`.s-sub[href*="ordered-bulk"]`);
    assert.equal(await isOpen(post), false);
    assert.notEqual(await post.evaluate(() => location.hash), '');
  },
  async 'search leaves the keys to the input method while it composes'(open) {
    const page = await open('/');
    await openSearch(page);
    await ask(page, '샤드키');
    const before = page.url();
    for (const key of ['Enter', 'ArrowDown', 'Escape']) {
      // The dialog cancels every key that it acts on, before the event returns.
      const isLeft = await page.$eval(
        '#_search input',
        (e, k) => e.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, isComposing: true })),
        key,
      );
      assert.equal(isLeft, true, key);
    }
    assert.deepEqual([page.url(), await isOpen(page), await inField(page)], [before, true, true]);
  },
  async 'search filters by category and shows long lists in parts'(open) {
    const page = await open('/');
    await openSearch(page);
    await ask(page, 'kotlin');
    const all = await hits(page);
    await page.click('[data-pick=study]');
    await page.waitForSelector('[data-pick=study][aria-pressed=true]');
    const some = await hits(page);
    assert.ok(some.length > 0 && some.length < all.length && some.every((u) => u.includes('/ko/study/')));
    assert.ok(await page.evaluate(() => document.activeElement?.matches('[data-pick=study]')));
    await ask(page, '채움'); // only in notes: the filter must not hide it
    assert.match(await status(page), /65/);
    assert.equal((await hits(page)).length, 10);
    await page.click('.s-more');
    await page.waitForFunction(() => document.querySelectorAll('.s-hit').length === 20);
    assert.ok(await page.evaluate(() => document.activeElement?.closest('li') === document.querySelectorAll('.s-results li')[10]));
  },
  async 'search in another language adds Korean-only posts, but no translated one twice'(open) {
    const page = await open('/en');
    await openSearch(page);
    await ask(page, 'mongodb');
    const found = await hits(page);
    const paths = found.map((u) => u.replace(/^\/dev-wiki\/\w\w\//, ''));
    assert.equal(new Set(paths).size, paths.length);
    assert.ok(found.some((u) => u.startsWith('/dev-wiki/en/')) && found.some((u) => u.startsWith('/dev-wiki/ko/')));
    assert.equal(await page.$eval('.s-results h2', (h) => h.textContent), 'In Korean');
    const langs = await page.$$eval('a.s-hit', (a) => a.map((x) => [new URL(x.href).pathname.split('/')[2], x.lang || 'en']));
    assert.ok(langs.every(([folder, lang]) => folder === lang));
  },
  async 'search: a late answer does not replace a newer one'(open) {
    const page = await open('/');
    const body = `
      const hit = (q) => ({ data: async () => ({ url: '/' + q, content: q, excerpt: q, meta: { title: q }, filters: {}, sub_results: [] }) });
      export const options = async () => {}, preload = async () => {}, filters = async () => ({});
      export const search = async (q) => {
        if (q === 'slow') await new Promise((done) => (window.answerSlow = done));
        return { results: [hit(q)], filters: {} };
      };`;
    await replace(page, '/pagefind/ko/pagefind.js', { status: 200, body });
    await openSearch(page);
    await page.type('#_search input', 'slow');
    await page.waitForFunction(() => 'answerSlow' in window); // the search has started and is held
    await ask(page, 'fast');
    assert.deepEqual(await hits(page), ['/fast']);
    // Everything that follows the old answer runs before the next task.
    await page.evaluate(() => {
      (window as unknown as { answerSlow: () => void }).answerSlow();
      return new Promise((done) => setTimeout(done));
    });
    assert.deepEqual(await hits(page), ['/fast']);
  },
  async 'search says that the index is missing'(open) {
    const page = await open('/');
    await replace(page, '/pagefind/', { status: 404, body: '' });
    await openSearch(page);
    await page.waitForFunction(() => document.querySelector('.s-status')?.textContent?.includes('불러오지 못했습니다'));
    await ask(page, 'kotlin');
    assert.match(await status(page), /불러오지 못했습니다/);
    assert.equal(await page.$eval('.s-start', (e) => e.checkVisibility()), true);
  },
  async 'search fills the screen of a phone'(open) {
    const page = await open(POST, { width: 390, touch: true });
    await page.tap('.top [data-search-open]');
    await ask(page, '샤드키');
    const box = await page.$eval('#_search', (d) => {
      const { x, y, width, height } = d.getBoundingClientRect();
      return [x, y, width, height];
    });
    assert.deepEqual(box, [0, 0, 390, 900]);
    await page.tap('.s-close');
    assert.equal(await isOpen(page), false);
  },
  async 'a post ends with the posts that link to it'(open) {
    const page = await open('/ko/tips/USB-specification-and-speed');
    // A link in raw HTML counts like one in markdown.
    assert.deepEqual(await page.$$eval('.end .series a', (a) => a.map((x) => x.textContent?.trim())), ['Java 1.8 <람다> & "스트림"', '링크하는 글']);
    const none = await open('/ko/notes/filler-1');
    assert.equal(await none.$('.end h2'), null);
  },
};

for (const theme of ['light', 'dark']) {
  searchTests[`audit search ${theme}`] = async (open) => {
    const page = await open('/en', { theme });
    await openSearch(page);
    const problems: string[] = [];
    for (const query of ['', 'mongodb', 'promethues']) {
      if (query) await ask(page, query);
      for (const width of [360, 390, 900, 1440]) {
        await page.setViewport({ width, height: 900 });
        await wait(50);
        problems.push(...(await page.evaluate(audit)).map((p) => `${query} ${width}px: ${p}`));
      }
    }
    assert.deepEqual(problems, []);
  };
}
