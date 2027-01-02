// What must not get lost, and what must not happen twice.
import assert from 'node:assert/strict';
import type { Page } from 'puppeteer-core';
import { DRAFT, taskOf, wellSaid } from '../server/writer.ts';
import { chord, textOf, wait } from '../ui/browser.ts';
import { Korean, seen } from '../ui/composing.ts';
import { click, fill, goTo, sees, select, until, words, write } from './browser.ts';
import { check, commitsOf, look, MEMO, merges, SAVE, save, STASH, wantOnly, writePost } from './flows.ts';
import type { Tests } from './run.ts';
import { fileOf, type Stage } from './stage.ts';

const KO = fileOf('ko', 'dev/Git/git-stash');
const logOut = async (page: Page): Promise<void> => page.deleteCookie(...(await page.cookies()));
const isPull = (page: Page, number: number): Promise<unknown> =>
  page.waitForFunction((hash) => location.hash === hash, {}, `#pull/${number}`).catch(async () => {
    throw new Error(`#pull/${number} is not open:\n${await words(page)}`);
  });
/** Lets the model answer when the test says so */
function held(on: Stage, when: (task: string) => boolean = () => true): () => void {
  let go = (): void => undefined;
  const gate = new Promise<void>((resolve) => (go = resolve));
  on.say(async (question) => {
    if (when(taskOf(question))) await gate;
    return wellSaid(question);
  });
  return go;
}

export const safetyTests: Tests = {
  async 'a conflict: what does not touch comes together, the rest is chosen'(open) {
    const { on, page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    await select(page, '마지막 문단이다.');
    await page.keyboard.type('마지막 문단을 내가 고쳤다.');
    await wait(600);
    const old = on.github.text('main', KO)!;
    on.github.push('main', { [KO]: old.replace('첫 문단이다.', '첫 문단을 다른 사람이 고쳤다.').replace('마지막 문단이다.', '마지막 문단도 다른 사람이 고쳤다.') });
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await sees(page, '이 글이 다른 곳에서 먼저 바뀌었습니다');
    assert.match(await textOf(page), /^첫 문단을 다른 사람이 고쳤다\.[\s\S]*마지막 문단을 내가 고쳤다\.\n$/);
    assert.equal(on.github.pulls.length, 0);
    assert.equal(await page.$eval('.bar .main', (e) => e.getAttribute('title')), '겹친 곳에서 남길 글을 고르세요');
    await click(page, 'GitHub의 글');
    await until('the other text', async () => (await textOf(page)).includes('마지막 문단도 다른 사람이 고쳤다.'));
    assert.ok(!(await textOf(page)).includes('내가'));
    await click(page, '둘 다 넣고 직접 고치기');
    await until('both texts', async () => /내가 고쳤다\.\n\n마지막 문단도/.test(await textOf(page)));
    await sees(page, '겹친 곳을 모두 정했습니다');
    // The choice outlives the page.
    await page.reload();
    await sees(page, '겹친 곳을 모두 정했습니다');
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await isPull(page, 50);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, KO)!, /첫 문단을 다른 사람이[\s\S]*내가 고쳤다\.\n\n마지막 문단도/);
  },

  async 'the wiki changes while a pull request is open: the post is merged into it'(open) {
    const { on, page } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    await select(page, '첫 문단이다.');
    await page.keyboard.type('첫 문단을 내가 고쳤다.');
    await wait(600);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await isPull(page, 50);
    on.github.push('main', { [KO]: on.github.text('main', KO)!.replace('첫 문단이다.', '첫 문단을 다른 사람이 고쳤다.') });
    on.github.pulls[0]!.mergeable = false;
    await look(page);
    await sees(page, '위키의 글이 그사이 바뀌었습니다');
    await click(page, '원문 열어 합치기');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, 'PR에 저장', 'dialog');
    await sees(page, '겹친 곳');
    await click(page, '내가 쓴 글');
    await sees(page, '겹친 곳을 모두 정했습니다');
    await click(page, 'PR에 저장', '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, 'PR에 저장', 'dialog');
    await until('a commit that knows both sides', () => on.github.commits.get(on.github.pulls[0]!.head.sha)!.parents.length === 2);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, KO)!, /첫 문단을 내가 고쳤다\./);
  },

  async 'the login ends while saving: the text stays, and the save goes on after it'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await logOut(page);
    await save(page);
    await sees(page, '로그인이 끝나서 GitHub에 저장하지 못했습니다');
    await sees(page, '글은 이 브라우저에 있습니다');
    assert.equal(on.github.pulls.length, 0);
    await click(page, 'GitHub으로 다시 로그인');
    await page.waitForFunction(() => location.hash === '#draft/one' && !!document.querySelector('dialog[open]'));
    await sees(page, '번역할 언어');
    assert.equal(await textOf(page), '새 폴더에서 연다.\n');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await isPull(page, 50);
    assert.equal(on.github.pulls.length, 1);
  },

  async 'the connection is lost: writing goes on, and saving works when it is back'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await on.goDown();
    await save(page);
    await sees(page, '서버에 연결하지 못했습니다');
    await sees(page, '글은 이 브라우저에 그대로 있습니다');
    await click(page, '취소', 'dialog');
    assert.equal(await page.$eval('.bar .main', (e) => e.getAttribute('title')), '서버에 연결되면 저장할 수 있습니다');
    await write(page, '\n끊긴 동안 쓴 문단이다.\n');
    await wait(600);
    await goTo(page, '#posts');
    await sees(page, '받은 목록을 보여 줍니다');
    await click(page, '이어 쓰기');
    await sees(page, '끊긴 동안 쓴 문단이다.');
    await on.comeBack();
    // The server forgets its sessions when it starts again.
    await click(page, '다시 연결').catch(() => undefined);
    await sees(page, '로그인이 끝났습니다');
    await click(page, '다시 로그인');
    await page.waitForFunction(() => location.hash === '#draft/one' && !!document.querySelector('.cm-content'));
    await save(page);
    await isPull(page, 50);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, fileOf('ko', 'dev/Git/open-branch'))!, /끊긴 동안 쓴 문단이다\./);
  },

  async 'the answer to a save is lost: the second try finds the pull request'(open) {
    const { on, page } = await open({ place: '#draft/one', timeout: 1200 });
    await writePost(page);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    // The pull request is made, but the browser never hears of it.
    const client = await page.createCDPSession();
    await client.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/saves', requestStage: 'Response' }] });
    client.once('Fetch.requestPaused', ({ requestId }) => void client.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }).then(() => client.send('Fetch.disable')));
    await click(page, SAVE, 'dialog');
    await sees(page, '서버에 연결하지 못했습니다');
    assert.equal(on.github.pulls.length, 1);
    await click(page, '다시 저장', 'dialog');
    await isPull(page, 50);
    assert.equal(on.github.pulls.length, 1);
    assert.equal(commitsOf(on).length, 1);
  },

  async 'pressed twice: one pull request, one translation, one publication'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page, 'English');
    const twice = (selector: string): Promise<void> =>
      page.evaluate((wanted) => {
        const button = document.querySelector<HTMLElement>(wanted)!;
        for (let i = 0; i < 4; i++) button.click();
        setTimeout(() => button.click());
      }, selector);
    await twice('dialog .actions .main');
    await isPull(page, 50);
    await until('the translation', () => commitsOf(on).length === 2);
    await wait(300);
    assert.equal(on.github.pulls.length, 1);
    assert.equal(commitsOf(on).length, 2);
    await check(on, page, 'success');
    await sees(page, '모두 통과했습니다');
    await twice('.bar .publish');
    await sees(page, '위키에 게시할까요?');
    assert.equal(await page.$$eval('dialog', (all) => all.length), 1);
    await twice('dialog .publish-quiet');
    await sees(page, '게시하는 중입니다');
    await wait(300);
    assert.equal(merges(on), 1);
  },

  async 'a commit that nobody looked at is not published'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await isPull(page, 50);
    await check(on, page, 'success');
    await sees(page, '모두 통과했습니다');
    await click(page, '게시', '.bar');
    await sees(page, '위키에 게시할까요?');
    const { ref } = on.github.pulls[0]!.head;
    const sha = on.github.push(ref, { [fileOf('ko', 'dev/Git/open-branch')]: on.github.text(ref, fileOf('ko', 'dev/Git/open-branch'))!.replace('새 폴더에서', '다른 폴더에서') });
    on.github.check(sha, 'checks', 'completed', 'success');
    await click(page, '1개 언어 게시');
    await sees(page, 'PR이 바뀌었습니다');
    assert.equal(merges(on), 0);
    assert.equal(on.github.pulls[0]!.state, 'open');
  },

  async 'several drafts side by side, and the one of the old editor among them'(open) {
    const old = { draft: { lang: 'ko', path: '', title: '예전 초안', description: '', tags: [], source: '', body: '예전에 쓴 글이다.\n' }, savedAt: Date.parse('2026-11-05T10:00:00Z') };
    const { on, page } = await open({ before: `if(window===top&&!localStorage.getItem('wiki-editor-draft'))localStorage.setItem('wiki-editor-draft',${JSON.stringify(JSON.stringify(old))})` });
    await sees(page, '예전 초안');
    for (const title of ['첫째 초안', '둘째 초안']) {
      await goTo(page, '#posts');
      await page.waitForSelector('.post-row');
      await click(page, '새 글', '.bar');
      await page.waitForFunction(() => document.querySelector<HTMLInputElement>('.field.title input')?.value === '');
      await fill(page, 'title', title);
      await write(page, `${title}의 본문이다.\n`);
      await wait(600);
    }
    await goTo(page, '#posts');
    await page.waitForSelector('.work');
    assert.deepEqual(await page.$$eval('.work .post-title', (all) => all.map((e) => e.textContent)), ['둘째 초안', '첫째 초안', '예전 초안']);
    await click(page, '이어 쓰기: 예전 초안');
    await sees(page, '예전에 쓴 글이다.');
    assert.equal(await textOf(page), '예전에 쓴 글이다.\n');
    // The editor without a server still has it.
    assert.match(await page.evaluate(() => localStorage.getItem('wiki-editor-draft') ?? ''), /예전에 쓴 글이다/);
    await page.goto(on.origin);
    await goTo(page, '#posts');
    await page.waitForSelector('.work');
    assert.equal(await page.$$eval('.work .post-title', (all) => all.length), 3, 'the old draft was moved twice');
    await click(page, '이어 쓰기: 첫째 초안');
    await page.waitForSelector('.cm-content');
    await click(page, '파일', '.bar');
    await click(page, '초안 지우기');
    await click(page, '지우기', 'dialog');
    await sees(page, '둘째 초안');
    assert.equal(await page.$$eval('.work .post-title', (all) => all.length), 2);
  },

  async 'leaving at once keeps the last words, notes too'(open) {
    const { page } = await open({ place: '#draft/one' });
    await write(page, '방금 쓴 글이다.');
    await click(page, 'AI', '.preview');
    await page.type('#memo', '방금 쓴 메모');
    await goTo(page, '#posts');
    await click(page, '이어 쓰기');
    await sees(page, '방금 쓴 글이다.');
    await click(page, 'AI', '.preview');
    assert.equal(await page.$eval('#memo', (e) => (e as HTMLTextAreaElement).value), '방금 쓴 메모');
  },

  async 'the storage is full: it says so, and the text can be downloaded'(open) {
    const { page } = await open({ place: '#draft/one' });
    await write(page, '첫 문단이다.\n');
    await wait(600);
    await page.evaluate(() => {
      const real = Storage.prototype.setItem;
      Object.assign(window, { free: () => (Storage.prototype.setItem = real) });
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await write(page, '둘째 문단이다.\n');
    await sees(page, '이 브라우저에 저장하지 못했습니다');
    await sees(page, '내려받기');
    await page.evaluate(() => (window as unknown as { free: () => void }).free());
    await click(page, '다시 저장');
    await until('the warning goes', async () => !(await page.$('.banner')));
    await page.reload();
    await page.waitForSelector('.cm-content');
    assert.equal(await textOf(page), '첫 문단이다.\n둘째 문단이다.\n');
  },

  async 'Korean: an answer of the model never breaks a syllable off'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await click(page, 'AI', '.preview');
    await page.type('#memo', MEMO);
    const go = held(on);
    await click(page, '초안 쓰기');
    await sees(page, '초안을 쓰는 중');
    await page.focus('.cm-content');
    const korean = await Korean.on(page);
    await korean.type('ㅎ 하 한 | ㄱ 그 글', 30);
    await korean.compose(['ㅇ', '이', '입'], 50);
    go();
    await sees(page, '커서가 있는 곳에 넣기');
    await wait(400);
    assert.deepEqual(await seen(page), { starts: 3, ends: 2 }, 'the open syllable was broken off');
    assert.equal(await textOf(page), '한글입');
    // The button in the middle of the syllable
    await click(page, '커서가 있는 곳에 넣기');
    await wait(700);
    const text = await textOf(page);
    assert.ok(text.startsWith('한글입\n\n`git worktree`를 쓰면'), text.slice(0, 60));
    assert.equal(text.split('한글입').length, 2, 'the syllable was written twice');
    await chord(page, 'Control', 'KeyZ');
    await wait(200);
    assert.equal(await textOf(page), '한글입', 'the draft cannot be taken back in one step');
  },

  async 'writing goes on while a part is refined, and a changed part is not replaced'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await write(page, '폴더를 만드는 것은 매우 쉽다.\n\n둘째 문단이다.\n');
    await click(page, 'AI', '.preview');
    await select(page, '폴더를 만드는 것은 매우 쉽다.');
    let go = held(on);
    await click(page, '다듬기');
    await sees(page, '고른 글을 다듬는 중');
    await page.focus('.cm-content');
    await chord(page, 'Control', 'Home');
    await page.keyboard.type('앞에 쓴 글. ');
    go();
    await sees(page, '이 글로 바꾸기');
    assert.ok((await textOf(page)).startsWith('앞에 쓴 글. 폴더를 만드는 것은 매우 쉽다.'), 'the text was replaced by itself');
    await click(page, '이 글로 바꾸기');
    await until('the new text', async () => (await textOf(page)) === '앞에 쓴 글. 폴더를 만드는 것은 쉽다.\n\n둘째 문단이다.\n');

    await select(page, '둘째 문단이다.');
    await click(page, 'AI', '.preview');
    go = held(on);
    await click(page, '다듬기');
    await sees(page, '고른 글을 다듬는 중');
    await select(page, '둘째');
    await page.keyboard.type('셋째');
    on.say(() => '전혀 다른 글이다.');
    go();
    await sees(page, '그대로 두기');
    const text = await textOf(page);
    if ((await page.$$eval('.ai button', (all) => all.map((e) => e.textContent))).includes('이 글로 바꾸기')) {
      await click(page, '이 글로 바꾸기');
      await sees(page, '그사이 본문에서 이 글이 바뀌었습니다');
    }
    assert.equal(await textOf(page), text);
  },

  async 'a suggestion says when the text has changed since, and keeps what was typed'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await write(page, '첫 문단이다.\n');
    const go = held(on);
    await click(page, '제목과 부제목 추천');
    await sees(page, '제목과 부제목을 고르는 중입니다');
    await write(page, '더 쓴 문단이다.\n');
    await fill(page, 'title', '직접 쓴 제목');
    go();
    await sees(page, '추천을 부탁한 뒤에 본문이 바뀌었습니다');
    await click(page, '고른 것 넣기');
    assert.equal(await page.$eval('.field.title input', (e) => (e as HTMLInputElement).value), '직접 쓴 제목');
    assert.equal(await textOf(page), '첫 문단이다.\n더 쓴 문단이다.\n');
    await click(page, '되돌리기');
    await until('the old description', () => page.$eval('.field.description input', (e) => (e as HTMLInputElement).value === ''));
  },

  async 'a post that already has a pull request goes on in it'(open) {
    const { on, page, visit } = await open({ place: STASH });
    await page.waitForSelector('.cm-content[lang=ko]');
    await select(page, '마지막 문단이다.');
    await page.keyboard.type('마지막 문단을 고쳤다.');
    await wait(600);
    const other = await visit({});
    await goTo(other, STASH);
    await other.waitForSelector('.cm-content[lang=ko]');
    await select(other, '첫 문단이다.');
    await other.keyboard.type('첫 문단을 고쳤다.');
    await wait(600);
    for (const one of [other, page]) {
      await click(one, SAVE, '.bar');
      await sees(one, 'GitHub에서 누구나');
      await wantOnly(one);
      await click(one, SAVE, 'dialog');
      if (one === other) await isPull(other, 50);
    }
    await click(page, 'PR #50에 이어서 저장');
    await sees(page, '다른 곳에서 바뀐 것을 합쳤습니다');
    assert.match(await textOf(page), /^첫 문단을 고쳤다\.[\s\S]*마지막 문단을 고쳤다\.\n$/);
    await click(page, 'PR에 저장', '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, 'PR에 저장', 'dialog');
    await isPull(page, 50);
    assert.equal(on.github.pulls.length, 1);
    assert.match(on.github.text(on.github.pulls[0]!.head.ref, KO)!, /첫 문단을 고쳤다\.[\s\S]*마지막 문단을 고쳤다\.\n$/);
  },

  async 'a pull request is closed in the meantime: the text becomes a new one'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await writePost(page);
    await click(page, SAVE, '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, SAVE, 'dialog');
    await isPull(page, 50);
    await click(page, '원문 고치기');
    await page.waitForSelector('.cm-content');
    await write(page, '더 쓴 문단이다.\n');
    await wait(600);
    on.github.pulls[0]!.state = 'closed';
    await click(page, 'PR에 저장', '.bar');
    await sees(page, 'GitHub에서 누구나');
    await wantOnly(page);
    await click(page, 'PR에 저장', 'dialog');
    await sees(page, 'PR이 그사이 닫혔습니다');
    await wantOnly(page);
    await click(page, '다시 저장', 'dialog');
    await isPull(page, 51);
    assert.match(on.github.text(on.github.pulls[1]!.head.ref, fileOf('ko', 'dev/Git/open-branch'))!, /새 폴더에서 연다\.\n더 쓴 문단이다\.\n$/);
  },

  async 'the same draft in two windows: none overwrites the other unasked'(open) {
    const { on, page } = await open({ place: '#draft/one' });
    await write(page, '첫 창의 글이다.\n');
    await wait(600);
    const second = await page.browserContext().newPage();
    await second.setExtraHTTPHeaders(on.headers());
    await second.goto(page.url());
    await second.waitForSelector('.cm-content');
    await write(second, '둘째 창의 글이다.\n');
    await page.bringToFront();
    await sees(page, '다른 창에서 이 글이 바뀌었습니다');
    await write(page, '저장되면 안 되는 글이다.\n');
    await wait(700);
    assert.ok(!(await second.evaluate(() => localStorage.getItem('wiki-admin-draft-one') ?? '')).includes('안 되는'));
  },

  async 'words of GitHub and of the model are only letters'(open) {
    const evil = '<img src=x onerror="window.top.hacked=1"><script>window.top.hacked=1</script>';
    const attack = `git ${evil} [누르기](javascript:window.top.hacked=1)`;
    const { on, page } = await open({ place: '#draft/one' });
    await click(page, 'AI', '.preview');
    await page.type('#memo', MEMO);
    on.say((question) => {
      const task = taskOf(question);
      if (task === 'titles') return JSON.stringify({ titles: [attack, `${attack} 2`, `${attack} 3`], descriptions: [attack, `${attack} 2`, `${attack} 3`] });
      if (task === 'draft') return `${attack}\n\n${DRAFT}`;
      if (task === 'refine') return attack;
      if (task === 'translate') return wellSaid(question).replaceAll('word', evil.replaceAll('"', '\\"'));
      return wellSaid(question);
    });
    const isSafe = async (where: string): Promise<void> => {
      await wait(250);
      for (const frame of page.frames()) assert.equal(await frame.evaluate(() => (window as unknown as { hacked?: number }).hacked), undefined, where);
      assert.equal(await page.evaluate(() => document.querySelectorAll('img[src="x"],a[href^="javascript:"]').length), 0, where);
    };
    await click(page, '초안 쓰기');
    await sees(page, '본문에 넣기');
    await isSafe('the draft');
    await click(page, '본문에 넣기');
    await isSafe('the preview');
    await click(page, '제목과 부제목 추천');
    await sees(page, '고른 것 넣기');
    await isSafe('the suggestions');
    await click(page, '고른 것 넣기');
    await isSafe('the form');
    await goTo(page, '#draft/two');
    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent === '' || !!document.querySelector('.cm-placeholder'));
    await writePost(page);
    await save(page);
    await isPull(page, 50);
    await sees(page, '번역');
    await wait(600);
    await isSafe('the pull request');
    on.github.addPull('admin/other', on.github.commit([on.github.refs.get('main')!], { [fileOf('ko', 'dev/Git/git-stash')]: on.github.text('main', KO)!.replace('첫 문단이다.', attack) }), { title: attack });
    await goTo(page, '#posts');
    await sees(page, '하던 일');
    await isSafe('the list');
    await goTo(page, '#pull/51');
    await sees(page, 'Git stash');
    await isSafe('the other pull request');
  },
};
