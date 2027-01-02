// The numbers beside the lines of the editor
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { chord, draftOf, textOf, wait } from './browser.ts';
import { Korean, seen } from './composing.ts';
import type { Tests } from './run.ts';

const LONG = '긴 줄은 화면 끝에서 다음 줄로 넘어간다. '.repeat(20).trim();
/** The numbers that can be seen, without the hidden one that keeps the width */
const numbers = (page: Page): Promise<{ text: string; isActive: boolean }[]> =>
  page.$$eval('.cm-lineNumbers .cm-gutterElement', (all) =>
    all.filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => ({ text: e.textContent ?? '', isActive: e.classList.contains('cm-activeLineGutter') })),
  );
const textLeft = (page: Page): Promise<number> =>
  page.$eval('.cm-line', (e) => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft));

export const lineTests: Tests = {
  async 'lines: a wrapped line has one number, beside its first row'(open) {
    for (const width of [1440, 390, 320]) {
      const { page } = await open({ width, touch: width < 900, before: draftOf(`# 제목\n${LONG}\n\n끝`) });
      assert.deepEqual((await numbers(page)).map(({ text }) => text), ['1', '2', '3', '4']);
      const { gaps, rows, share } = await page.evaluate(() => {
        const shown = [...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement')].filter((e) => getComputedStyle(e).visibility !== 'hidden');
        const firstRow = (e: Element) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const box = range.getClientRects()[0]!;
          return box.top + box.height / 2;
        };
        const lines = [...document.querySelectorAll('.cm-line')];
        const style = getComputedStyle(lines[1]!);
        const inner = lines[1]!.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return {
          gaps: [0, 1, 3].map((i) => Math.abs(firstRow(shown[i]!) - firstRow(lines[i]!))),
          rows: lines[1]!.getBoundingClientRect().height / parseFloat(style.lineHeight),
          share: inner / document.querySelector('.cm-scroller')!.clientWidth,
        };
      });
      assert.ok(rows > 1.5, 'the line must wrap');
      assert.ok(Math.max(...gaps) <= 2, `${width}px: ${gaps}`);
      if (width < 900) assert.ok(share > 0.82, `${width}px: only ${share} of the width is left for the text`);
    }
  },
  async 'lines: the number of the line with the cursor stands out'(open) {
    const { page } = await open({ before: draftOf('가\n나\n다') });
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    const active = async () => (await numbers(page)).filter(({ isActive }) => isActive).map(({ text }) => text);
    assert.deepEqual(await active(), ['3']);
    await page.keyboard.press('ArrowUp');
    assert.deepEqual(await active(), ['2']);
    const look = (selector: string) => page.$eval(selector, (e) => [getComputedStyle(e).color, getComputedStyle(e).fontWeight]);
    const [color, weight] = await look('.cm-activeLineGutter');
    const [otherColor, otherWeight] = await look('.cm-lineNumbers .cm-gutterElement:last-child');
    assert.ok(color !== otherColor && weight !== otherWeight, 'by more than the colour');
  },
  async 'lines: the text stays where it is at line 10, 100 and 1,000'(open) {
    for (const width of [1440, 390]) {
      const { page } = await open({ width, touch: width < 900, before: draftOf(Array(998).fill('a').join('\n')) });
      await page.focus('.cm-content');
      await chord(page, 'Control', 'End');
      await wait(200);
      const before = await textLeft(page);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await wait(200);
      assert.equal((await numbers(page)).at(-1)?.text, '1001');
      assert.equal(await textLeft(page), before);
      await chord(page, 'Control', 'KeyA');
      await page.keyboard.type('a');
      await wait(200);
      assert.deepEqual([(await numbers(page)).length, await textLeft(page)], [1, before]);
    }
  },
  async 'lines: the numbers are not copied and not read out'(open) {
    const { page } = await open({ before: draftOf('첫째\n둘째\n셋째') });
    await page.focus('.cm-content');
    await chord(page, 'Control', 'KeyA');
    const copied = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          addEventListener('copy', (event) => resolve(event.clipboardData?.getData('text/plain') ?? ''), { once: true });
          document.execCommand('copy');
        }),
    );
    assert.equal(copied, '첫째\n둘째\n셋째');
    // A selection across the whole page, as made by dragging from outside
    const selected = await page.evaluate(() => {
      getSelection()!.selectAllChildren(document.querySelector('.cm-scroller')!);
      return getSelection()!.toString();
    });
    assert.doesNotMatch(selected, /\d/);
    const read = JSON.stringify(await page.accessibility.snapshot({ root: (await page.$('.editor'))!, interestingOnly: false }), ['name', 'value', 'children']);
    assert.match(read, /둘째/);
    assert.doesNotMatch(read, /"[123]"/);
  },
  async 'lines: Korean goes on over new lines'(open) {
    const { page } = await open({ before: draftOf(Array(9).fill('a').join('\n')) });
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    const korean = await Korean.on(page);
    await page.keyboard.press('Enter');
    await korean.type('ㅎ 하 한 | ㄱ 그 글');
    assert.deepEqual(await seen(page), { starts: 2, ends: 2 });
    assert.ok((await textOf(page)).endsWith('a\n한글'));
    assert.deepEqual((await numbers(page)).at(-1), { text: '10', isActive: true });
  },
};
