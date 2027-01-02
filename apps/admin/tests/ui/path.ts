// The path field: folders level by level, with the keys, a finger and Korean.
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { chord, foldersReady, press, wait } from './browser.ts';
import { Korean, seen } from './composing.ts';
import type { Open, Tests } from './run.ts';

const PATHS = [
  'tips/a', 'dev/intro', 'dev/Git/first', 'dev/Git/second', 'dev/MongoDB/a', 'dev/Java/b', 'dev/Java/Spring/a', 'dev/Etc/a',
  'study/digging-deep-into-jvm/a', 'study/inflearn-java-advanced-1-kyh/a',
  ...Array.from({ length: 30 }, (_, i) => `dev/Zone${i}/a`),
];
/** The page gets these posts instead of those of the wiki. */
const WITH_POSTS = `{
  const own = fetch;
  const data = ${JSON.stringify({ posts: PATHS.map((path) => ({ path, lang: 'ko', title: path })), tags: {}, sizes: {} })};
  window.fetch = (...all) => (String(all[0]).endsWith('wiki.json') ? Promise.resolve(Response.json(data)) : own(...all));
}`;
const INPUT = '.field.path input';

async function openForm(open: Open, options: Parameters<Open>[0] = {}): Promise<Page> {
  const { page } = await open({ ...options, before: WITH_POSTS });
  if (options.touch) await page.click('.fold');
  await foldersReady(page);
  return page;
}
interface State {
  value: string;
  cursor: number | null;
  isOpen: boolean;
  /** First words of the options */
  options: string[];
  active: string;
  hasFocus: boolean;
  place: string;
}
const state = (page: Page): Promise<State> =>
  page.$eval(INPUT, (e) => {
    const input = e as HTMLInputElement;
    const list = document.getElementById(input.getAttribute('aria-controls')!)!;
    const name = (option: Element | null) => option?.querySelector('span')?.textContent?.split(' ')[0] ?? '';
    return {
      value: input.value,
      cursor: input.selectionStart === input.selectionEnd ? input.selectionStart : null,
      isOpen: input.getAttribute('aria-expanded') === 'true' && list.checkVisibility(),
      options: [...list.querySelectorAll('[role=option]:not(.up)')].map((option) => name(option)),
      active: document.getElementById(input.getAttribute('aria-activedescendant') ?? '-')?.textContent?.trim() ?? '',
      hasFocus: document.activeElement === input,
      place: document.querySelector('.folders b')?.textContent ?? '',
    };
  });
const hint = (page: Page) => page.$eval('.field.path .hint', (e) => e.textContent ?? '');
const keys = async (page: Page, ...all: Parameters<Page['keyboard']['press']>[0][]): Promise<State> => {
  for (const key of all) await page.keyboard.press(key);
  return state(page);
};
const clear = async (page: Page): Promise<void> => {
  await page.focus(INPUT);
  await chord(page, 'Control', 'KeyA');
  await page.keyboard.press('Backspace');
};
/** As a hand does it: pointer events at the place of the option */
const choose = async (page: Page, name: string, isTouch = false): Promise<void> => {
  const options = await page.$$('.folders [role=option]');
  for (const option of options) {
    if (!(await option.evaluate((e) => e.textContent ?? '')).startsWith(name)) continue;
    await option.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    await (isTouch ? option.tap() : option.click());
    await wait(50);
    return;
  }
  throw new Error(`no option "${name}"`);
};

export const pathTests: Tests = {
  async 'path: folders are chosen level by level with the keys'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    assert.equal((await state(page)).isOpen, false, 'the focus alone opens nothing');
    let now = await keys(page, 'ArrowDown');
    assert.deepEqual([now.isOpen, now.options, now.place], [true, ['dev', 'tips', 'study'], '전체']);
    assert.match(now.active, /^dev Dev .*하위 34개, 글 37개/);
    now = await keys(page, 'ArrowRight');
    assert.deepEqual([now.value, now.isOpen, now.place], ['dev/', true, '전체 / dev']);
    assert.match(now.active, /^Git/);
    now = await keys(page, 'ArrowDown', 'ArrowDown');
    assert.match(now.active, /^MongoDB.*글 1개/);
    now = await keys(page, 'Enter');
    assert.deepEqual([now.value, now.cursor, now.isOpen, now.hasFocus], ['dev/MongoDB/', 12, false, true]);
    await page.keyboard.type('new-name');
    now = await state(page);
    assert.deepEqual([now.value, now.isOpen], ['dev/MongoDB/new-name', false], 'a file name needs no list');
    // Back, with the file name
    now = await keys(page, 'ArrowDown');
    assert.match(now.active, /^위 단계: dev/);
    now = await keys(page, 'ArrowLeft');
    assert.equal(now.value, 'dev/new-name');
    assert.match(now.active, /^MongoDB/);
    now = await keys(page, 'ArrowUp', 'Enter');
    assert.deepEqual([now.value, now.isOpen], ['dev/Java/new-name', true], 'Java has folders of its own');
    assert.match(now.active, /^Spring/);
    now = await keys(page, 'ArrowLeft', 'ArrowLeft');
    assert.equal(now.value, 'new-name');
    assert.match(now.active, /^dev/);
    now = await keys(page, 'Escape');
    assert.deepEqual([now.value, now.isOpen, now.hasFocus], ['new-name', false, true]);
  },
  async 'path: the cursor moves in the text, whether the list is open or not'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    await page.keyboard.type('dev/Git/abc');
    assert.equal((await keys(page, 'ArrowLeft', 'ArrowLeft', 'ArrowRight')).cursor, 10);
    await page.keyboard.type('X');
    assert.equal((await state(page)).value, 'dev/Git/abXc');
    await clear(page);
    await page.keyboard.type('dev/');
    let now = await state(page);
    assert.ok(now.isOpen && !now.active);
    now = await keys(page, 'ArrowLeft', 'ArrowLeft');
    assert.deepEqual([now.value, now.cursor, now.isOpen], ['dev/', 2, true]);
    now = await keys(page, 'ArrowRight');
    assert.deepEqual([now.value, now.cursor], ['dev/', 3]);
    // Out of the list with Home, or past its start; then the arrows belong to the text again
    now = await keys(page, 'ArrowDown', 'Home', 'ArrowRight');
    assert.deepEqual([now.value, now.cursor, now.active], ['dev/', 1, '']);
    now = await keys(page, 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowRight');
    assert.deepEqual([now.value, now.cursor, now.active], ['dev/', 2, '']);
    await chord(page, 'Shift', 'ArrowLeft');
    assert.equal(await page.$eval(INPUT, (e) => (e as HTMLInputElement).selectionEnd! - (e as HTMLInputElement).selectionStart!), 1);
  },
  async 'path: typing narrows the list, and never chooses by itself'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    await page.keyboard.type('dev/Mon');
    let now = await state(page);
    assert.deepEqual([now.isOpen, now.options], [true, ['MongoDB']]);
    now = await keys(page, 'Enter');
    assert.deepEqual([now.value, now.isOpen], ['dev/Mon', false]);
    await clear(page);
    await page.keyboard.type('dev/mon');
    now = await keys(page, 'ArrowDown', 'Enter');
    assert.equal(now.value, 'dev/MongoDB/');
    for (const query of ['digging', 'JVM 밑']) {
      await clear(page);
      await page.keyboard.type(query);
      assert.deepEqual((await state(page)).options, ['study/digging-deep-into-jvm'], query);
      assert.match((await keys(page, 'ArrowDown')).active, /JVM 밑바닥까지 파헤치기/);
      now = await keys(page, 'ArrowRight');
      assert.deepEqual([now.value, now.cursor], ['study/digging-deep-into-jvm/', 28]);
    }
  },
  async 'path: says what is new, misspelled or there already'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    for (const [path, expected] of [
      ['dev/Brand-new/', /^새 폴더입니다: dev\/Brand-new/],
      ['dev/Brand-new/one', /^새 폴더입니다: dev\/Brand-new$/],
      ['dev/git/', /대소문자.*: dev\/Git$/],
      ['dev/git/one', /대소문자.*: dev\/Git$/],
      ['dev/Git/one', /^쓸 수 있는 경로입니다$/],
      ['dev/Git/first', /^이미 있는 글입니다$/],
    ] as const) {
      await clear(page);
      await page.keyboard.type(path);
      const now = await state(page);
      assert.deepEqual([now.value, now.isOpen], [path, false], 'the list must not cover the message');
      assert.match(await hint(page), expected);
    }
    await clear(page);
    await page.keyboard.type('dev/Brand-new/');
    assert.match((await keys(page, 'ArrowDown')).active, /^위 단계: dev/);
    assert.equal((await keys(page, 'Enter')).value, 'dev/');
  },
  async 'path: roles and states fit what is shown'(open) {
    const page = await openForm(open);
    const check = (): Promise<string[]> =>
      page.$eval(INPUT, (input) => {
        const problems: string[] = [];
        const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
        if (input.getAttribute('role') !== 'combobox' || input.getAttribute('aria-autocomplete') !== 'list') problems.push('input');
        if (list?.getAttribute('role') !== 'listbox' || !list.getAttribute('aria-label')) problems.push('list');
        const isShown = list?.checkVisibility() ?? false;
        for (const e of [input, document.querySelector('.path-picker>button')]) if (e?.getAttribute('aria-expanded') !== String(isShown)) problems.push('expanded');
        if ([...(list?.children ?? [])].some((e) => e.getAttribute('role') !== 'option')) problems.push('options');
        const active = input.getAttribute('aria-activedescendant');
        const selected = [...document.querySelectorAll('.folders [aria-selected=true]')].map((e) => e.id);
        if (selected.join() !== (active ?? '')) problems.push(`active ${active}, selected ${selected}`);
        if (!document.getElementById(input.getAttribute('aria-describedby') ?? '')) problems.push('description');
        return problems;
      });
    await page.focus(INPUT);
    assert.deepEqual(await check(), []);
    for (const key of ['ArrowDown', 'Enter', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'Escape'] as const) {
      await page.keyboard.press(key);
      assert.deepEqual(await check(), [], key);
    }
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.$eval('.path-picker [role=status]', (e) => e.textContent), '전체 / dev, 폴더 34개');
    assert.ok(await page.$eval('.path-picker [role=status]', (e) => e.getBoundingClientRect().height <= 1), 'it is for screen readers only');
    // The option at the keys is on the screen in a list that scrolls.
    for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowDown');
    await wait(50);
    const isSeen = await page.evaluate(() => {
      const option = document.querySelector('.folders [aria-selected=true]')!.getBoundingClientRect();
      const list = document.querySelector('.folders ul')!.getBoundingClientRect();
      return option.top >= list.top && option.bottom <= list.bottom;
    });
    assert.ok(isSeen);
    // Tab leaves the field and not for the list, which closes.
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SELECT');
    assert.equal((await state(page)).isOpen, false);
  },
  async 'path: a phone has room for a finger and for the whole list'(open) {
    for (const width of [390, 320]) {
      const page = await openForm(open, { width, height: 700, touch: true });
      await page.tap('.path-picker>button');
      await wait(50);
      assert.ok((await state(page)).isOpen);
      const check = async (name: string): Promise<void> => {
        const problems = await page.evaluate(() => {
          const found: string[] = [];
          for (const e of document.querySelectorAll('.folders [role=option],.path-picker>*:not(.sr,.folders)')) {
            if (e.getBoundingClientRect().height < 44) found.push(`small: ${e.textContent}`);
          }
          for (const e of document.querySelectorAll('.folders,.folders *')) {
            const { left, right } = e.getBoundingClientRect();
            if (left < 0 || right > innerWidth) found.push(`outside: ${e.tagName} ${left} ${right}`);
          }
          const box = document.querySelector('.folders')!.getBoundingClientRect();
          const form = document.querySelector('.post-info')!.getBoundingClientRect();
          if (box.top < form.top || box.bottom > form.bottom) found.push(`cut off: ${box.top} ${box.bottom} in ${form.top} ${form.bottom}`);
          if (document.documentElement.scrollWidth > innerWidth) found.push('page too wide');
          return found;
        });
        assert.deepEqual(problems, [], `${name}, ${width}px`);
      };
      await check('top');
      await choose(page, 'study', true);
      await check('study');
      await choose(page, 'digging', true);
      let now = await state(page);
      assert.deepEqual([now.value, now.cursor, now.isOpen, now.hasFocus], ['study/digging-deep-into-jvm/', 28, false, true]);
      await page.keyboard.type('chapter-1');
      await page.tap(INPUT);
      await wait(50);
      await choose(page, '위 단계', true);
      await choose(page, '위 단계', true);
      await choose(page, 'dev', true);
      await check('dev');
      await choose(page, 'Git', true);
      now = await state(page);
      assert.deepEqual([now.value, now.cursor], ['dev/Git/chapter-1', 17]);
    }
  },
  async 'path: the pointer opens and closes the list, the focus stays'(open) {
    const page = await openForm(open);
    await page.click('.path-picker>button');
    assert.ok((await state(page)).isOpen && (await state(page)).hasFocus);
    await page.click('.folders .place');
    assert.ok((await state(page)).isOpen && (await state(page)).hasFocus, 'a click beside the options closed it');
    await page.click('.path-picker>button');
    assert.equal((await state(page)).isOpen, false);
    await page.click(INPUT);
    await choose(page, 'dev');
    assert.equal((await state(page)).value, 'dev/');
    await page.click('.field.title input');
    assert.equal((await state(page)).isOpen, false);
  },
  async 'path: follows a value from outside'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    await page.keyboard.type('dev/Mon');
    await press(page, '예시 글 열기');
    await page.waitForSelector('dialog .choices');
    await press(page, 'git stash', 'dialog');
    await wait(200);
    await press(page, '지우고 열기', 'dialog');
    await page.waitForFunction((s) => (document.querySelector(s) as HTMLInputElement).value === 'dev/Git/git-stash', {}, INPUT);
    await wait(100);
    await page.focus(INPUT);
    const now = await keys(page, 'ArrowDown', 'ArrowLeft');
    assert.deepEqual([now.value, now.options.length], ['dev/git-stash', 34], 'the last part is a file name and no search');
    assert.match(now.active, /^Git/);
  },
  async 'path: Korean finds folders, and a syllable stays whole'(open) {
    const page = await openForm(open);
    await page.focus(INPUT);
    const korean = await Korean.on(page);
    await korean.type('ㅁ 미 밑', 40);
    await korean.compose(['ㅂ', '바', '받'], 40);
    let now = await state(page);
    assert.deepEqual([now.value, now.options], ['밑받', ['study/digging-deep-into-jvm']], 'on the way to 밑바닥');
    await korean.compose(['바'], 40);
    now = await state(page);
    assert.deepEqual([now.value, now.options], ['밑바', ['study/digging-deep-into-jvm']]);
    // These belong to the input method.
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    now = await state(page);
    assert.deepEqual([now.value, now.active, now.isOpen], ['밑바', '', true]);
    await korean.commit('바');
    assert.deepEqual(await seen(page), { starts: 2, ends: 2 });
    assert.equal((await keys(page, 'ArrowDown', 'Enter')).value, 'study/digging-deep-into-jvm/');

    // Chosen with the pointer while the syllable is open
    await clear(page);
    await korean.compose(['ㅁ', '미', '밑'], 40);
    await choose(page, 'study/digging');
    await wait(200);
    now = await state(page);
    assert.deepEqual([now.value, now.cursor], ['study/digging-deep-into-jvm/', 28]);
    await page.keyboard.type('a');
    assert.equal((await state(page)).value, 'study/digging-deep-into-jvm/a');
  },
};
