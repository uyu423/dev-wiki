// What the owner does with the admin, from the first note to the published post.
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { LONG } from '../server/fake.ts';
import { DRAFT, langOf, TITLES, wellSaid } from '../server/writer.ts';
import { textOf, wait } from '../ui/browser.ts';
import { click, fill, goTo, heard, listen, sees, select, until, write } from './browser.ts';
import type { Tests } from './run.ts';
import { fileOf, type Stage } from './stage.ts';

export const MEMO = '- git worktree를 쓰면 하던 일을 치우지 않고 다른 브랜치를 새 폴더에 연다\n- git worktree add ../hotfix main\n- 같은 브랜치를 두 폴더에서 열 수 없다';
export const SAVE = '저장하고 PR 만들기';
export const STASH = '#edit/ko/dev%2FGit%2Fgit-stash';
const WORKTREE = fileOf('ko', 'dev/Git/git-worktree');

/** GitHub says how the checks of the newest pull request ended, and the page looks at once instead of after seconds. */
export async function check(on: Stage, page: Page, conclusion: 'success' | 'failure'): Promise<void> {
  on.github.check(on.github.pulls.at(-1)!.head.sha, 'checks', 'completed', conclusion);
  await look(page);
}
export const look = (page: Page): Promise<void> => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
/** The commits of the newest pull request, the oldest first */
export function commitsOf({ github }: Stage): string[] {
  const found: string[] = [];
  const main = github.refs.get('main')!;
  for (let sha = github.pulls.at(-1)!.head.sha; sha !== main && github.commits.has(sha); sha = github.commits.get(sha)!.parents[0] ?? main) found.unshift(github.commits.get(sha)!.message);
  return found;
}
export const merges = ({ github }: Stage): number => github.writes().filter((write) => /^PUT .*\/merge$/.test(write)).length;
/** Everything that a new post needs */
export async function writePost(page: Page, { title = '다른 브랜치를 새 폴더에 열기', path = 'dev/Git/open-branch', body = '새 폴더에서 연다.\n' } = {}): Promise<void> {
  await page.waitForSelector('.cm-content');
  await fill(page, 'title', title);
  await fill(page, 'path', path);
  await fill(page, 'description', LONG);
  await fill(page, 'tags', 'git');
  await write(page, body);
  await wait(600);
}
export async function save(page: Page, button = SAVE): Promise<void> {
  await click(page, button, '.bar');
  await sees(page, 'GitHub에서 누구나 볼 수 있습니다');
  await click(page, button, 'dialog');
}
/** Takes every language away or the ones that are not named. */
export const wantOnly = (page: Page, ...langs: string[]): Promise<void> =>
  page.evaluate((wanted) => {
    for (const label of document.querySelectorAll<HTMLElement>('dialog .langs-to-make label')) {
      const box = label.querySelector('input')!;
      if (box.checked !== wanted.includes(label.querySelector('span')!.textContent ?? '')) box.click();
    }
  }, langs);

export const flowTests: Tests = {
  async 'a new post goes from notes to the wiki'(open) {
    const { on, page } = await open();
    await click(page, '새 글');
    await click(page, '메모로 초안 쓰기');
    await page.type('#memo', MEMO);
    await listen(page);
    await click(page, '초안 쓰기');
    await sees(page, '메모에 없는 문장이 2개 있습니다');
    await sees(page, '메모에 없는 숫자: 30');
    await sees(page, '다 쓴 폴더를 지우는 명령');
    assert.equal(await textOf(page), '', 'the draft went into the text by itself');
    await click(page, '본문에 넣기');
    await sees(page, '메모에 없는 문장 1/2');
    const body = await textOf(page);
    assert.ok(body.startsWith(DRAFT.slice(0, 60)));
    assert.equal(await page.$$eval('.cm-doubt', (all) => all.length), 2);
    await click(page, '다음', '.doubts');
    await sees(page, '메모에 없는 문장 2/2');
    await click(page, '확인함');
    await sees(page, '메모에 없는 문장 1/1');
    await click(page, '확인함');
    await until('the marks go', async () => !(await page.$('.cm-doubt')));
    assert.equal(await textOf(page), body, 'looking at a sentence changed it');

    await click(page, '제목과 부제목 추천');
    await click(page, '고른 것 넣기');
    await click(page, '경로와 태그 추천');
    await click(page, '고른 것 넣기');
    await until('the title', () => page.$eval('.field.title input', (e, title) => (e as HTMLInputElement).value === title, TITLES[0]!));
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나 볼 수 있습니다');
    await wantOnly(page, 'English', '日本語');
    await click(page, SAVE, 'dialog');
    await page.waitForFunction(() => location.hash === '#pull/50');
    await sees(page, '번역 2/2');
    await until('the translations are in the pull request', () => commitsOf(on).length === 2);
    const pull = on.github.pulls[0]!;
    assert.match(on.github.text(pull.head.ref, WORKTREE)!, /git worktree add \.\.\/hotfix main/);
    assert.ok(on.github.text(pull.head.ref, fileOf('ja', 'dev/Git/git-worktree')));
    assert.equal(on.github.text('main', WORKTREE), undefined);

    await look(page);
    await sees(page, '곧 시작합니다');
    assert.equal(await page.$eval('.bar .publish', (e) => e.getAttribute('aria-disabled')), 'true');
    await check(on, page, 'success');
    await sees(page, '모두 통과했습니다');
    await click(page, 'English 다 읽음');
    await click(page, '게시', '.bar');
    await sees(page, 'AI가 옮긴 日本語 글을 아직 읽지 않았습니다');
    await sees(page, 'wiki.yowu.dev/ja/dev/Git/git-worktree');
    await click(page, '번역 읽으러 가기');
    await click(page, '日本語 다 읽음');
    await click(page, '게시', '.bar');
    await click(page, '3개 언어 게시');
    await sees(page, '게시하는 중입니다');
    assert.equal(merges(on), 1);
    assert.ok(on.github.text('main', WORKTREE));
    on.github.check(on.github.refs.get('main')!, 'deploy', 'completed', 'success');
    await look(page);
    await sees(page, '위키에 공개됐습니다');
    await wait(100);
    const said = (await heard(page)).join('\n');
    for (const words of ['초안을 쓰기 시작했습니다', '초안이 나왔습니다', '추천을 넣었습니다', '검사를 통과했습니다', '게시를 시작했습니다', '위키에 공개됐습니다']) {
      assert.ok(said.includes(words), `never said: ${words}\n${said}`);
    }
    await click(page, '글 목록으로', 'main');
    await sees(page, '모든 글 5편');
    assert.equal(await page.$('.work'), null);
  },

  async 'a published post is changed, and only what is new is translated'(open) {
    const { on, page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    assert.equal(await page.$('.field.path input:not([disabled]):not([readonly])'), null, 'the address of a published post can be changed');
    await click(page, '차이');
    await sees(page, '게시된 글과 같습니다');
    await select(page, '변경을 치워 둔다.');
    await page.keyboard.type('변경을 잠시 치워 둔다.');
    await sees(page, '변경을 잠시 치워 둔다.');
    await until('the new word is marked', () => page.$$eval('.line.add ins', (all) => all.map((e) => e.textContent?.trim()).join('|') === '잠시'));
    await click(page, SAVE, '.bar');
    await sees(page, '이미 있는 번역을 골라 두었습니다');
    assert.deepEqual(await page.$$eval('dialog .langs-to-make label', (all) => all.filter((e) => e.querySelector('input')!.checked).map((e) => e.querySelector('span')!.textContent)), ['English']);
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await page.waitForFunction(() => location.hash === '#pull/50');
    await sees(page, '번역이 없는 PR입니다');
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, fileOf('ko', 'dev/Git/git-stash'))!, /변경을 잠시 치워 둔다\./);
    assert.equal(on.model.questions.length, 0);
    await check(on, page, 'success');
    await click(page, '게시', '.bar');
    await sees(page, '아래 주소의 글이 바뀝니다');
    await click(page, '1개 언어 게시');
    await sees(page, '게시하는 중입니다');
    assert.match(on.github.text('main', fileOf('ko', 'dev/Git/git-stash'))!, /잠시/);
  },

  async 'one language fails: the others stay, it is done again, and all go up in one commit'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    let isBroken = true;
    on.say((question) => (isBroken && langOf(question) === 'Japanese' ? { status: 400 } : wellSaid(question)));
    await save(page);
    await sees(page, '번역 3/4');
    await sees(page, '이 언어 빼기');
    assert.equal(commitsOf(on).length, 1, 'a part of the translations was committed');
    assert.equal(await page.$eval('.bar .publish', (e) => e.getAttribute('title')), '실패한 번역을 다시 하거나 빼세요');
    isBroken = false;
    const asked = on.model.questions.length;
    await click(page, '다시 번역');
    await sees(page, '번역 4/4');
    await until('the commit of the translations', () => commitsOf(on).length === 2);
    assert.ok(on.model.questions.slice(asked).every((question) => langOf(question) === 'Japanese'));
    for (const lang of ['en', 'ja', 'zh', 'es']) assert.ok(on.github.text(on.github.pulls[0]!.head.ref, fileOf(lang, 'dev/Git/open-branch')), lang);
  },

  async 'a language that fails can be left out'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    on.say((question) => (langOf(question) === 'Spanish' ? { status: 400 } : wellSaid(question)));
    await save(page);
    await click(page, '이 언어 빼기');
    await sees(page, '번역 3/3');
    await until('the commit of the translations', () => commitsOf(on).length === 2);
    assert.equal(on.github.text(on.github.pulls[0]!.head.ref, fileOf('es', 'dev/Git/open-branch')), undefined);
  },

  async 'the translation goes on without the page, and is found again in the list'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    let finish = (): void => undefined;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    on.say(async (question) => {
      await gate;
      return wellSaid(question);
    });
    await save(page);
    await sees(page, '번역 그만두기');
    await page.goto('about:blank');
    finish();
    await until('the commit of the translations', () => commitsOf(on).length === 2);
    await page.goto(on.origin);
    await goTo(page, '#posts');
    await sees(page, '다른 브랜치를 새 폴더에 열기');
    await click(page, '열기', '.work');
    await sees(page, '번역 4/4');
  },

  async 'failed checks lead to the line, and the correction goes into the same pull request'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page, { body: '첫 문단이다.\n\n[없는 글](/ko/dev/Git/nothing)을 본다.\n' });
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await sees(page, '검사에서 고칠 곳이 1개 나왔습니다');
    assert.equal(on.github.pulls.length, 0, 'something went to GitHub');
    await click(page, '고치지 않고 저장');
    await page.waitForFunction(() => location.hash === '#pull/50');
    await check(on, page, 'failure');
    await sees(page, '/ko/dev/Git/nothing 주소에 글이 없습니다');
    await click(page, '고치러 가기');
    await page.waitForSelector('.cm-content');
    await wait(300);
    assert.equal(await page.evaluate(() => getSelection()?.toString()), '[없는 글](/ko/dev/Git/nothing)을 본다.');
    await page.keyboard.type('고친 문단이다.');
    await wait(600);
    await click(page, 'PR에 저장', '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, 'PR에 저장', 'dialog');
    await page.waitForFunction(() => location.hash === '#pull/50');
    await until('the second commit', () => commitsOf(on).length === 2);
    assert.equal(on.github.pulls.length, 1);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, fileOf('ko', 'dev/Git/open-branch'))!, /고친 문단이다\./);
    await look(page);
    await sees(page, '곧 시작합니다');
  },

  async 'a translation is corrected beside the Korean text'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page, 'English');
    await click(page, SAVE, 'dialog');
    await until('the translation', () => on.github.pulls.length && commitsOf(on).length === 2);
    await look(page);
    await click(page, '1번째 문단 고치기');
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.type('Open it in a new folder.');
    await click(page, '고치기', '.target');
    // It is kept in this browser until it is saved.
    await page.reload();
    await click(page, '고친 1곳 PR에 저장');
    await until('the correction', () => commitsOf(on).length === 3);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, fileOf('en', 'dev/Git/open-branch'))!, /\nOpen it in a new folder\.\n$/);
    await sees(page, 'English 다 읽음');
  },

  async 'a translation by hand is not overwritten: the new one is proposed'(open) {
    const { on, page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    await select(page, '마지막 문단이다.');
    await page.keyboard.type('마지막 문단을 고쳤다.');
    await wait(600);
    await save(page);
    await sees(page, '직접 쓴 English 번역');
    assert.equal(commitsOf(on).length, 1);
    const before = on.github.text('main', fileOf('en', 'dev/Git/git-stash'))!;
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement>('.review input[type=radio]:nth-of-type(1)').forEach((input) => input.closest('label')!.textContent!.includes('직접 쓴 번역') && input.click()));
    await click(page, '고른 대로 하기');
    await until('the end of the translation', async () => !(await page.$('.review .conflict')));
    const after = on.github.text(on.github.pulls[0]!.head.ref, fileOf('en', 'dev/Git/git-stash'))!;
    assert.equal(after.split('---').at(-1), before.split('---').at(-1));
  },

  async 'a missing translation of a published post is made in a pull request of its own'(open) {
    const { on, page } = await open({ place: '#edit/ko/dev%2FGit%2Fgit-rebase' });
    await page.waitForSelector('.cm-content[lang=ko]');
    await click(page, '한국어', '.bar');
    await click(page, 'English', '.bar');
    await click(page, '번역 만들기', 'dialog');
    await page.waitForFunction(() => location.hash === '#pull/50');
    assert.ok(on.github.text(on.github.pulls[0]!.head.ref, fileOf('en', 'dev/Git/git-rebase')));
    assert.equal(commitsOf(on).length, 1);
    await sees(page, 'English 다 읽음');
  },

  async 'the whole way with the keyboard alone'(open) {
    const { on, page } = await open({ isOutside: true });
    await page.goto(on.origin);
    /** Tab until this is reached. Everything on the way has to show where the focus is. */
    const reach = async (name: string, back = false): Promise<void> => {
      for (let i = 0; i < 90; i++) {
        const now = await page.evaluate(() => {
          const e = document.activeElement as HTMLElement | null;
          if (!e || e === document.body) return undefined;
          const { outlineStyle, boxShadow } = getComputedStyle(e);
          return { name: (e.getAttribute('aria-label') ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? e.innerText ?? '').replace(/\s+/g, ' ').trim(), isShown: outlineStyle !== 'none' || boxShadow !== 'none' || e.matches('.cm-content,iframe,[tabindex="-1"]') };
        });
        if (now) assert.ok(now.isShown, `the focus cannot be seen on "${now.name}"`);
        if (now?.name.startsWith(name)) return;
        if (back) await page.keyboard.down('Shift');
        // The editor takes Tab for itself. Escape lets it go, as the line below it says.
        if (await page.evaluate(() => document.activeElement?.matches('.cm-content'))) await page.keyboard.press('Escape');
        await page.keyboard.press('Tab');
        if (back) await page.keyboard.up('Shift');
      }
      throw new Error(`the keyboard never reaches "${name}"`);
    };
    await reach('GitHub으로 로그인');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.post-row .post-title');
    await reach('새 글');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cm-content');
    await wait(300);
    assert.ok(await page.evaluate(() => document.activeElement?.matches('.cm-content')), 'a new post does not begin in the text');
    await page.keyboard.type('하던 일을 두고 새 폴더에서 연다.');
    await reach('제목과 부제목 추천', true);
    await page.keyboard.press('Enter');
    await sees(page, '고른 것 넣기');
    await reach('고른 것 넣기');
    await page.keyboard.press('Enter');
    await wait(150);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '제목과 부제목 추천', 'the focus was lost with the suggestions');
    await reach('경로와 태그 추천');
    await page.keyboard.press('Enter');
    await sees(page, '고른 것 넣기');
    await reach('고른 것 넣기');
    await page.keyboard.press('Enter');
    await wait(600);
    await reach(SAVE, true);
    await page.keyboard.press('Enter');
    await sees(page, '번역할 언어');
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('dialog')));
    await reach('日本語');
    await page.keyboard.press('Space');
    await reach(SAVE);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#pull/50');
    await sees(page, '번역 3/3');
    await until('the translations', () => commitsOf(on).length === 2);
    await check(on, page, 'success');
    await sees(page, '모두 통과했습니다');
    await reach('English 다 읽음');
    await page.keyboard.press('Enter');
    await sees(page, '읽지 않은 번역이 2개');
    await reach('게시', true);
    await page.keyboard.press('Enter');
    await sees(page, '위키에 게시할까요?');
    await reach('읽지 않고 게시');
    await page.keyboard.press('Enter');
    await sees(page, '게시하는 중입니다');
    assert.equal(merges(on), 1);
  },
};
