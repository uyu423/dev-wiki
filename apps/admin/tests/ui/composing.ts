// Korean input. The protocol of Chrome takes the steps of an input method: a syllable grows, then it is handed over.
import assert from 'node:assert/strict';
import type { CDPSession, Page } from 'puppeteer-core';
import { draftOf, press, previewOf, textOf, wait } from './browser.ts';
import type { Tests } from './run.ts';

class Korean {
  readonly #client: CDPSession;
  private constructor(client: CDPSession) {
    this.#client = client;
  }
  static async on(page: Page): Promise<Korean> {
    await page.evaluate(() => {
      const seen = { starts: 0, ends: 0 };
      Object.assign(window, { seen });
      addEventListener('compositionstart', () => seen.starts++, true);
      addEventListener('compositionend', () => seen.ends++, true);
    });
    return new Korean(await page.createCDPSession());
  }
  /** Shows the steps of one syllable and leaves it open. */
  async compose(steps: string[], pause = 20): Promise<void> {
    for (const text of steps) {
      await this.#client.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      await wait(pause);
    }
  }
  async commit(text: string): Promise<void> {
    await this.#client.send('Input.insertText', { text });
  }
  /** `ㅎ 하 한 | ㄱ 그 글` */
  async type(word: string, pause = 20): Promise<void> {
    for (const syllable of word.split('|').map((steps) => steps.trim().split(' '))) {
      await this.compose(syllable, pause);
      await this.commit(syllable.at(-1)!);
    }
  }
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: { starts: number; ends: number } }).seen);
const savedBody = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('wiki-editor-draft') ?? '{}') as { draft?: { body: string } }).draft?.body);
const settled = () => wait(250);

export const composingTests: Tests = {
  async 'Korean: saving and the preview go on while a syllable stays open'(open) {
    const { page } = await open();
    const frame = await previewOf(page);
    await page.focus('.cm-content');
    const korean = await Korean.on(page);
    await korean.type('ㅎ 하 한 | ㄱ 그 글', 30);
    await korean.compose(['ㅇ', '이', '입'], 50);
    // Longer than the delay of the autosave and of the preview
    await wait(1200);
    assert.deepEqual(await seen(page), { starts: 3, ends: 2 }, 'the open syllable was broken off');
    assert.equal(await savedBody(page), '한글입');
    assert.match(await frame.$eval('#_content', (e) => e.textContent ?? ''), /한글입/);
    await korean.compose(['입', '이'], 300);
    await korean.commit('이');
    await korean.type('ㄹ 려 력', 300);
    await settled();
    assert.equal(await textOf(page), '한글이력');
    assert.deepEqual(await seen(page), { starts: 4, ends: 4 });
  },
  async 'Korean: a long line at the speed of a fast writer keeps every letter'(open) {
    const { page } = await open({ before: draftOf('첫 줄\n\n') });
    await page.focus('.cm-content');
    await page.keyboard.down('Control');
    await page.keyboard.press('End');
    await page.keyboard.up('Control');
    const korean = await Korean.on(page);
    for (let i = 0; i < 12; i++) {
      await korean.type('ㄷ 도 동 | ㅎ 해 | ㅁ 무 물 | ㄱ 고 과', 8);
      await page.keyboard.type(' ');
    }
    await settled();
    assert.equal(await textOf(page), `첫 줄\n\n${'동해물과 '.repeat(12)}`);
  },
  async 'Korean: the / menu filters while a syllable is open, and Enter takes the choice'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    const korean = await Korean.on(page);
    await page.keyboard.type('/');
    await page.waitForSelector('.cm-tooltip-autocomplete');
    await korean.compose(['ㅍ', '표'], 120);
    await page.waitForFunction(() => document.querySelector('.cm-tooltip-autocomplete [aria-selected]')?.textContent?.startsWith('표'), { timeout: 3000 });
    assert.equal(await textOf(page), '/표');
    assert.deepEqual(await seen(page), { starts: 1, ends: 0 }, 'the menu broke the syllable off');
    await korean.commit('표');
    await settled();
    await page.keyboard.press('Enter');
    await settled();
    assert.equal(await textOf(page), '| 항목 | 설명 |\n|---|---|\n|  |  |');
  },
  async 'Korean: a click in the / menu in the middle of a syllable leaves nothing behind'(open) {
    const { page } = await open({ before: draftOf('앞 글\n') });
    await page.focus('.cm-content');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const korean = await Korean.on(page);
    await page.keyboard.type('/');
    await korean.compose(['ㅈ', '제', '젬'], 120);
    const choice = await page.waitForSelector('.cm-tooltip-autocomplete li');
    assert.match(await choice!.evaluate((e) => e.textContent ?? ''), /^제목 2/);
    await wait(150);
    await choice!.click();
    await wait(600);
    assert.equal(await textOf(page), '앞 글\n## ');
    await korean.type('ㄱ 가 | ㄴ 나');
    await settled();
    assert.equal(await textOf(page), '앞 글\n## 가나');
  },
  async 'Korean: keys and the toolbar finish the syllable first'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    const korean = await Korean.on(page);
    const clear = async (): Promise<void> => {
      await page.keyboard.down('Control');
      await page.keyboard.press('KeyA');
      await page.keyboard.up('Control');
      await page.keyboard.press('Backspace');
      await settled();
      assert.equal(await textOf(page), '');
    };
    await korean.compose(['ㄱ', '가', '강']);
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyB');
    await page.keyboard.up('Control');
    await wait(600);
    assert.equal(await textOf(page), '강****');
    await korean.type('ㅈ 조 | ㅈ 지');
    await settled();
    assert.equal(await textOf(page), '강**조지**');
    await clear();
    await korean.compose(['ㄱ', '가']);
    await press(page, '굵게');
    await wait(600);
    assert.equal(await textOf(page), '가****');
    await clear();
    await korean.compose(['ㄱ', '그', '글']);
    await press(page, '알림');
    await press(page, '알림: 팁');
    await wait(600);
    assert.equal(await textOf(page), '글\n\n> [!TIP]\n> 내용');
  },
  async 'Korean: undo takes back what was written, not half of a syllable'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    const korean = await Korean.on(page);
    await korean.type('ㄱ 가 | ㄴ 나');
    await wait(700);
    await korean.type('ㄷ 다');
    await settled();
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyZ');
    await page.keyboard.up('Control');
    await settled();
    assert.ok(['가나', ''].includes(await textOf(page)), await textOf(page));
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await page.keyboard.press('KeyZ');
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
    await settled();
    assert.equal(await textOf(page), '가나다');
  },
  async 'Korean: the form and the search of posts take it too'(open) {
    const { page } = await open();
    const frame = await previewOf(page);
    await page.waitForFunction(() => document.querySelector('datalist option'));
    await page.focus('.field.title input');
    const korean = await Korean.on(page);
    await korean.type('ㅈ 제 | ㅁ 모 목', 60);
    await wait(900);
    assert.equal(await page.$eval('.field.title input', (e) => (e as HTMLInputElement).value), '제목');
    assert.equal(await frame.$eval('h1', (e) => e.textContent), '제목');
    await page.focus('.cm-content');
    await press(page, '글 링크');
    await page.waitForSelector('dialog input');
    await page.focus('dialog input');
    await korean.compose(['ㅂ', '비', '빅', '비교'], 60);
    await page.keyboard.press('Enter');
    await wait(100);
    assert.ok(await page.$('dialog'), 'Enter of the input method chose a post');
    await korean.commit('비교');
    await wait(100);
    const title = await page.$eval('dialog [aria-selected=true] span', (e) => e.textContent);
    await page.keyboard.press('Enter');
    await wait(300);
    assert.equal(await page.$('dialog'), null);
    assert.match(title ?? '', /비교/);
    assert.match(await textOf(page), /^\[.*비교.*\]\(\/ko\/\S+\)$/);
  },
};
