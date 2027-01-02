import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { audit } from '../../../../tests/ui/audit.ts';
import { chord, draftOf, foldersReady, openExample, press, previewOf, textOf, wait } from './browser.ts';
import type { Tests } from './run.ts';

/** What has the focus, by its name or text */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const e = document.activeElement;
    return e?.getAttribute('aria-label') || (e as HTMLInputElement | null)?.labels?.[0]?.textContent || e?.textContent?.trim().slice(0, 20) || e?.tagName || '';
  });
const ratio = (page: Page): Promise<number> => page.evaluate(() => document.querySelector('.pane.edit')!.getBoundingClientRect().width / document.querySelector('.split')!.clientWidth);

const auditTests: Tests = {};
for (const theme of ['light', 'dark'] as const) {
  auditTests[`contrast and width, ${theme}`] = async (open) => {
    const { page } = await open({ theme });
    const problems: string[] = [];
    const check = async (name: string): Promise<void> => {
      for (const width of [1440, 1024, 900, 899, 390, 360, 320]) {
        await page.setViewport({ width, height: 860 });
        await wait(140); // CodeMirror moves its menu a little later
        problems.push(...(await page.evaluate(audit)).map((p) => `${name} ${width}px: ${p}`));
      }
      await page.setViewport({ width: 1440, height: 900 });
      await wait(60);
    };
    await check('empty');
    await page.type('.field.title input', '가'.repeat(50));
    await foldersReady(page);
    await page.focus('.field.path input');
    for (const level of ['top', 'dev']) {
      await page.keyboard.press(level === 'top' ? 'ArrowDown' : 'ArrowRight');
      await page.waitForSelector('.folders [aria-selected=true]', { visible: true });
      await check(`folders, ${level}`);
    }
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await page.type('.field.path input', 'dev/git/A');
    await page.focus('.cm-content');
    await page.keyboard.type('## 제목\n\n`코드` [글](https://x.dev) /');
    await page.waitForSelector('.cm-tooltip-autocomplete');
    await check('written');
    await page.keyboard.press('Escape');
    await chord(page, 'Control', 'KeyF');
    await page.waitForSelector('.cm-search');
    await page.keyboard.type('제목');
    await check('search');
    await page.keyboard.press('Escape');
    await press(page, '글 링크');
    await page.waitForSelector('dialog');
    await check('dialog');
    await page.keyboard.press('Escape');
    await wait(100);
    const frame = await openExampleOver(page, 'Kotlin sealed class와 interface');
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 860 });
      await wait(150);
      if (width === 390) await press(page, '미리보기');
      problems.push(...(await frame.evaluate(audit)).map((p) => `preview ${width}px: ${p}`));
    }
    assert.deepEqual(problems, []);
  };
}
async function openExampleOver(page: Page, title: string) {
  await press(page, '예시 글 열기');
  await page.waitForSelector('dialog .choices');
  await press(page, title, 'dialog');
  await wait(200);
  await press(page, '지우고 열기', 'dialog');
  const frame = await previewOf(page);
  await frame.waitForFunction(() => document.querySelector('#_content')!.childElementCount > 5);
  return frame;
}

export const screenTests: Tests = {
  ...auditTests,
  async 'the border is moved with the pointer and with the keys, and stays there'(open) {
    const { page } = await open();
    assert.ok(Math.abs((await ratio(page)) - 0.5) < 0.01);
    const box = (await (await page.$('.border'))!.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, 500);
    await page.mouse.down();
    // Across the preview, which would take the movement without the capture
    await page.mouse.move(900, 500, { steps: 8 });
    await page.mouse.move(1000, 500, { steps: 8 });
    await page.mouse.up();
    assert.ok(Math.abs((await ratio(page)) - 1000 / 1440) < 0.01, String(await ratio(page)));
    await page.mouse.move(600, 500);
    assert.ok(Math.abs((await ratio(page)) - 1000 / 1440) < 0.01, 'it moved after the button was let go');
    await page.focus('.border');
    await page.keyboard.press('Home');
    assert.ok(Math.abs((await ratio(page)) - 0.25) < 0.01);
    await page.keyboard.press('ArrowRight');
    assert.ok(Math.abs((await ratio(page)) - 0.27) < 0.01);
    assert.equal(await page.$eval('.border', (e) => e.getAttribute('aria-valuenow')), '27');
    await page.reload();
    await page.waitForSelector('.cm-content');
    assert.ok(Math.abs((await ratio(page)) - 0.27) < 0.01);
  },
  async 'a narrow window has tabs'(open) {
    const { page } = await open({ width: 390, height: 844, touch: true });
    const visible = (selector: string) => page.$eval(selector, (e) => e.checkVisibility({ visibilityProperty: true }));
    assert.deepEqual([await visible('.pane.edit'), await visible('.pane.preview'), await visible('.border')], [true, false, false]);
    const frame = await openExample(page, 'Git, GitHub, GitLab flow');
    await frame.waitForSelector('.mermaid-fig svg');
    await page.focus('#tab-edit');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual([await visible('.pane.edit'), await visible('.pane.preview')], [false, true]);
    assert.equal(await focused(page), '미리보기');
    // Drawn while it was hidden, and still of a size
    assert.ok(await frame.$eval('.mermaid-fig svg', (e) => e.getBoundingClientRect().width > 100));
    await page.setViewport({ width: 1000, height: 800 });
    assert.deepEqual([await visible('.pane.edit'), await visible('.pane.preview'), await visible('.border')], [true, true, true]);
    const small = await page.evaluate(() => innerWidth);
    assert.equal(small, 1000);
  },
  async 'buttons of a phone are big enough for a finger'(open) {
    const { page } = await open({ width: 390, height: 844, touch: true });
    await page.click('.fold');
    const small = await page.$$eval('button,input:not([type=file]),select', (all) =>
      all.filter((e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height < 44).map((e) => e.textContent || e.tagName),
    );
    assert.deepEqual(small, []);
  },
  async 'without a server there is no saving to GitHub and no AI, and none is asked for'(open) {
    const { page, requests } = await open({ before: draftOf('본문이다.') });
    await previewOf(page);
    await wait(700);
    const names = await page.$$eval('button,a,[role=tab]', (all) => all.map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''}`).join('\n'));
    assert.doesNotMatch(names, /PR|AI|GitHub|추천|로그아웃|글 목록/);
    assert.deepEqual(requests.filter((url) => /\/(?:api|auth)\/|Admin/.test(url)), []);
  },
  async 'the theme is that of the wiki in both panes, and stays'(open) {
    const { page } = await open({ before: draftOf('```js\nconst a = 1\n```') });
    const frame = await previewOf(page);
    await frame.waitForSelector('.code .line span');
    const colors = async () => [
      await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
      await frame.evaluate(() => getComputedStyle(document.body).backgroundColor),
      await frame.$eval('.code .line span', (e) => getComputedStyle(e).color),
    ];
    const light = await colors();
    await press(page, '어두운 테마로 바꾸기');
    await wait(150);
    const dark = await colors();
    assert.equal(light[0], light[1]);
    assert.equal(dark[0], dark[1]);
    for (let i = 0; i < 3; i++) assert.notEqual(light[i], dark[i]);
    assert.equal(await page.evaluate(() => localStorage.getItem('wiki-editor-theme')), 'dark');
  },
  async 'the fonts of the wiki are in both panes'(open) {
    const { page } = await open({ before: draftOf('본문 글자 `코드 code`') });
    const frame = await previewOf(page);
    await frame.waitForFunction(() => [...document.fonts].length > 3);
    await wait(300);
    for (const [target, selector] of [[page, '.cm-line'], [frame, '#_content p'], [frame, '#_content code'], [page, '.bar h1']] as const) {
      // The width changes when the first family of the element is taken away, so it is the one that is used.
      const [withFont, without] = await target.$eval(selector, (e) => {
        const copy = e.cloneNode(true) as HTMLElement;
        copy.style.cssText = 'position:absolute;white-space:nowrap;width:auto;max-width:none';
        e.parentElement!.append(copy);
        const own = getComputedStyle(copy).fontFamily;
        const width = copy.getBoundingClientRect().width;
        copy.style.fontFamily = own.split(',').slice(1).join(',').includes('sans-serif') ? 'sans-serif' : 'monospace';
        const other = copy.getBoundingClientRect().width;
        copy.remove();
        return [width, other];
      });
      assert.notEqual(withFont, without, selector);
    }
  },
  async 'everything is reached and used with the keyboard'(open) {
    const { page } = await open();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await foldersReady(page);
    await page.focus('.files button');
    const order = [await focused(page)];
    while (order.length < 40 && order.at(-1) !== '본문') {
      await page.keyboard.press('Tab');
      order.push(await focused(page));
    }
    assert.deepEqual(order, ['새 글', '예시 글 열기', '불러오기', '내려받기', '스크롤 맞춤', '어두운 테마로 바꾸기', '글 정보', '제목', '경로', '언어', '부제목', '태그', '굵게', '본문']);
    // Tab indents in the text; Escape lets it out.
    await page.keyboard.type('- a');
    await page.keyboard.press('Tab');
    assert.match(await textOf(page), /^\s+- a$/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    assert.equal(await focused(page), '편집기 너비');

    // The toolbar is one stop, with arrow keys inside.
    await page.focus('.toolbar .tool');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    assert.equal(await focused(page), '제목');
    await page.keyboard.press('Enter');
    await wait(50);
    assert.match(await focused(page), /^제목 2/);
    await page.keyboard.press('ArrowDown');
    assert.match(await focused(page), /^제목 3/);
    await page.keyboard.press('Escape');
    assert.equal(await focused(page), '제목');
    await page.keyboard.press('End');
    assert.equal(await focused(page), '이미지');
    await page.keyboard.press('Tab');
    assert.equal(await focused(page), '본문');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');

    // A dialog keeps the focus and gives it back.
    await page.focus('.files button:nth-child(2)');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog');
    await page.keyboard.press('Escape');
    await wait(50);
    assert.equal(await focused(page), '예시 글 열기');
  },
};
