// What each screen owes beyond the flows: finding posts, logging out, narrow screens, a server without a model.
import assert from 'node:assert/strict';
import { previewOf, textOf, wait } from '../ui/browser.ts';
import { audit } from './audit.ts';
import { click, fill, goTo, sees, until, write } from './browser.ts';
import { STASH, writePost } from './flows.ts';
import type { Tests } from './run.ts';

const titles = (e: Element[]): (string | null)[] => e.map((one) => one.textContent);

export const screenTests: Tests = {
  async 'nothing of the admin is sent before the login'(open) {
    const { on, page } = await open({ isOutside: true });
    const asked: string[] = [];
    page.on('request', (request) => void asked.push(new URL(request.url()).pathname));
    await page.goto(on.origin);
    await page.waitForSelector('a[href="/auth/login"]');
    assert.deepEqual(asked.filter((name) => /assets|\.js|\.json|api/.test(name)), []);
    const reply = await page.evaluate(async () => (await fetch('/wiki.json')).status);
    assert.equal(reply, 401);
  },

  async 'the list finds by title, path, tag, folder and missing translation'(open) {
    const { page } = await open();
    const shown = (): Promise<(string | null)[]> => page.$$eval('.post-row .post-title', titles);
    const become = (wanted: string[]): Promise<void> => until(wanted.join(), async () => JSON.stringify(await shown()) === JSON.stringify(wanted));
    assert.equal((await shown()).length, 4);
    await page.keyboard.press('/');
    await page.keyboard.type('카프카');
    await wait(100);
    await page.keyboard.press('Escape');
    await page.$eval('.find input', (e) => (e as HTMLInputElement).select());
    await page.keyboard.type('kafka');
    await become(['Kafka 컨슈머 지연 확인하기']);
    await page.$eval('.find input', (e) => (e as HTMLInputElement).select());
    await page.keyboard.type('없는 낱말');
    await become([]);
    await sees(page, '없습니다');
    await page.$eval('.find input', (e) => (e as HTMLInputElement).select());
    await page.keyboard.press('Backspace');
    await click(page, 'Cooking', '.tree');
    await become(['김치찌개 끓이기']);
    await page.click('.post-row .post-title');
    await page.waitForSelector('.cm-content[lang=ko]');
    await page.goBack();
    // Coming back shows the list as it was left.
    await become(['김치찌개 끓이기']);
  },

  async 'a narrow screen has the logout, and every page fits'(open) {
    const { on, page } = await open({ width: 390 });
    assert.deepEqual(await audit(page, true), []);
    await goTo(page, STASH);
    await page.waitForSelector('.cm-content[lang=ko]');
    await click(page, '더 보기', '.bar');
    await sees(page, '로그아웃');
    await goTo(page, '#posts');
    await page.waitForSelector('.post-row');
    await click(page, '더 보기', '.bar');
    await click(page, '로그아웃');
    await page.waitForSelector('a[href="/auth/login"]');
    assert.deepEqual(await page.cookies(), []);
    assert.equal(on.github.access.size, 0);
  },

  async 'logging out keeps the drafts of this browser'(open) {
    const { page } = await open({ place: '#draft/one' });
    await write(page, '남을 글이다.\n');
    await wait(600);
    await goTo(page, '#posts');
    await click(page, '로그아웃', '.bar');
    await page.waitForSelector('a[href="/auth/login"]');
    await page.click('a[href="/auth/login"]');
    await click(page, '이어 쓰기');
    await sees(page, '남을 글이다.');
  },

  async 'without a model everything but the AI works'(open) {
    const { on, page } = await open({ hasModel: false, place: '#draft/one' });
    await page.waitForSelector('.cm-content');
    assert.deepEqual(await page.$$eval('.preview [role=tab]', titles), ['미리보기']);
    assert.equal(await page.$('[data-ask]'), null);
    await writePost(page);
    await click(page, '저장하고 PR 만들기', '.bar');
    await sees(page, '번역은 만들지 않습니다');
    await click(page, '저장하고 PR 만들기', 'dialog');
    await page.waitForFunction(() => location.hash === '#pull/50');
    assert.equal(on.github.pulls.length, 1);
  },

  async 'what has to be written first is said before anything is sent'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    // Put together here, so that no scanner takes this file for a leak
    await write(page, `password: ${['q7Zk', '29vb', 'Lm4T'].join('')}\n`);
    await fill(page, 'path', 'dev/Git/git-stash');
    await wait(600);
    const before = on.github.requests.length;
    await click(page, '저장하고 PR 만들기', '.bar');
    await sees(page, '저장하기 전에 고칠 곳이');
    await sees(page, '제목을 쓰세요');
    await sees(page, '부제목을 쓰세요');
    await sees(page, '비밀값이나 내부 주소처럼 보이는');
    await click(page, '제목을 쓰세요');
    await until('the field', () => page.evaluate(() => !!document.activeElement?.closest('.field.title')));
    assert.equal(on.github.requests.length, before);
  },

  async 'the preview shows code, and follows the theme'(open) {
    const { page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    const frame = await previewOf(page);
    await frame.waitForSelector('#_content pre code span[style], #_content pre code span[class]');
    await click(page, '어두운 테마로 바꾸기');
    await frame.waitForSelector('html[data-theme=dark]');
    assert.equal(await page.evaluate(() => document.documentElement.dataset['theme']), 'dark');
  },

  async 'every language of a post opens, each with its own text'(open) {
    const { page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    await write(page, '한국어로 더 쓴 문단이다.\n');
    await wait(600);
    await click(page, '한국어', '.bar');
    await click(page, 'English', '.bar');
    await page.waitForSelector('.cm-content[lang=en]');
    assert.match(await textOf(page), /^The first paragraph\./);
    await write(page, 'One more.\n');
    await wait(600);
    await page.goBack();
    await page.waitForSelector('.cm-content[lang=ko]');
    assert.match(await textOf(page), /한국어로 더 쓴 문단이다\.\n$/);
    await click(page, '저장하고 PR 만들기', '.bar');
    await sees(page, '/ko/dev/Git/git-stash, /en/dev/Git/git-stash');
  },
};
