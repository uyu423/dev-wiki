import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'puppeteer-core';
import { chord, draftOf, openExample, press, previewOf, textOf, wait } from './browser.ts';
import type { Tests } from './run.ts';

const clear = async (page: Page): Promise<void> => {
  await page.focus('.cm-content');
  await chord(page, 'Control', 'KeyA');
  await page.keyboard.press('Backspace');
};
const saved = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('wiki-editor-draft') ?? 'null') as { draft: Record<string, unknown> } | null)?.draft);
const isMenuOpen = (page: Page): Promise<boolean> => page.$('.cm-tooltip-autocomplete').then(Boolean);

const LONG = Array.from({ length: 40 }, (_, i) => `## 제목 ${i + 1}\n\n${'문단의 글이 이어진다. '.repeat(1 + (i % 5) * 6)}\n\n- 하나\n- 둘\n`).join('\n');
/** Where the same heading stands in both panes, as a part of their height */
async function headings(page: Page, leader: 'editor' | 'preview'): Promise<{ editor: Map<string, number>; preview: Map<string, number>; ratio: number }> {
  const frame = await previewOf(page);
  const [inEditor, editorRatio] = await page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller')!;
    const box = scroller.getBoundingClientRect();
    const lines = [...document.querySelectorAll('.cm-line')].filter((line) => line.textContent?.startsWith('## '));
    return [
      lines.map((line) => [line.textContent!.slice(3), (line.getBoundingClientRect().top - box.top) / box.height] as [string, number]),
      scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight),
    ] as const;
  });
  const inPreview = await frame.$$eval('#_content h2', (all) => all.map((h) => [h.firstChild!.textContent!, h.getBoundingClientRect().top / innerHeight] as [string, number]));
  const previewRatio = await frame.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight));
  const ratio = leader === 'editor' ? editorRatio : previewRatio;
  return { editor: new Map(inEditor), preview: new Map(inPreview), ratio };
}
/** The panes agree at one height, which goes from the top to the bottom while the leading pane is scrolled. */
async function assertSame(page: Page, leader: 'editor' | 'preview'): Promise<void> {
  const { editor, preview, ratio } = await headings(page, leader);
  const nearest = [...editor].sort((a, b) => Math.abs(a[1] - ratio) - Math.abs(b[1] - ratio))[0]!;
  const other = preview.get(nearest[0])!;
  assert.ok(Math.abs(nearest[1] - other) < 0.3, `"${nearest[0]}" at ${nearest[1].toFixed(2)} and ${other.toFixed(2)}, scrolled ${ratio.toFixed(2)}`);
}

export const editingTests: Tests = {
  async 'the editor runs without the APIs of HTTPS and asks no other host'(open) {
    const { page, requests } = await open();
    await openExample(page, 'Git, GitHub, GitLab flow');
    await (await previewOf(page)).waitForSelector('.mermaid-fig svg');
    await wait(300);
    assert.equal(await page.evaluate(() => isSecureContext || 'randomUUID' in crypto || !!navigator.clipboard), false);
    const host = new URL(page.url()).host;
    assert.deepEqual(requests.filter((url) => url.startsWith('http') && new URL(url).host !== host), []);
  },
  async 'a new visit starts empty'(open) {
    const { page } = await open();
    assert.equal(await textOf(page), '');
    assert.ok(await page.$('.empty'));
    await page.keyboard.type('a');
    await page.waitForFunction(() => !document.querySelector('.empty'));
  },
  async 'the / menu opens at the start of a line and after a space, and is used with the keys'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    await page.keyboard.type('/');
    await page.waitForSelector('.cm-tooltip-autocomplete');
    await page.keyboard.press('Escape');
    await wait(50);
    assert.equal(await isMenuOpen(page), false);
    assert.equal(await textOf(page), '/');
    await clear(page);
    for (const text of ['a/b', 'https://x.dev/', '1/2']) {
      await page.keyboard.type(text);
      await wait(150);
      assert.equal(await isMenuOpen(page), false, text);
      await clear(page);
    }
    await page.keyboard.type('글 /quote');
    await wait(150);
    assert.equal(await isMenuOpen(page), false);
    await clear(page);
    await page.keyboard.type('글 /warn');
    await page.waitForFunction(() => document.querySelector('.cm-tooltip-autocomplete [aria-selected]')?.textContent?.startsWith('알림: 주의'));
    await page.keyboard.press('Enter');
    assert.equal(await textOf(page), '글 \n\n> [!WARNING]\n> 내용');
    await page.keyboard.type('조심');
    assert.equal(await textOf(page), '글 \n\n> [!WARNING]\n> 조심');
  },
  async 'every item of the toolbar gives its block in the preview'(open) {
    const { page } = await open();
    const frame = await previewOf(page);
    const items: [string[], string][] = [
      [['제목', '제목 2'], '#_content h3, #_content h2'],
      [['목록', '목록'], '#_content ul'],
      [['목록', '번호 목록'], '#_content ol'],
      [['목록', '할 일'], '#_content input[type=checkbox]'],
      [['알림', '알림: 위험'], '#_content .markdown-alert-caution'],
      [['표'], '#_content table'],
      [['코드 블록'], '#_content figure.code'],
      [['도표'], '#_content .mermaid-fig svg'],
      [['접기'], '#_content details'],
      [['링크 목록'], '#_content ul.links'],
      [['링크'], '#_content a'],
      [['굵게'], '#_content strong'],
      [['기울임'], '#_content em'],
      [['코드'], '#_content code'],
    ];
    for (const [names, selector] of items) {
      await clear(page);
      await frame.waitForFunction(() => !document.querySelector('#_content')!.childElementCount);
      await press(page, names[0]!, '.toolbar');
      if (names[1]) await press(page, names[1], '.toolbar [role=menu]');
      await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'));
      await page.keyboard.type('x');
      if (names[0] === '표') assert.match(await textOf(page), /^\| x \| 설명 \|/);
      await frame.waitForSelector(selector, { timeout: 5000 }).catch(() => assert.fail(`${names.join(' > ')}: no ${selector}`));
    }
  },
  async 'keys for bold, italic, code, links and posts'(open) {
    const { page } = await open();
    for (const [key, expected] of [['KeyB', '**가**'], ['KeyI', '*가*'], ['KeyE', '`가`'], ['KeyK', '[가](주소)']] as const) {
      await clear(page);
      await page.keyboard.type('가');
      await chord(page, 'Control', 'KeyA');
      await chord(page, 'Control', key);
      assert.equal(await textOf(page), expected);
    }
    await page.waitForFunction(() => document.querySelector('datalist option'));
    await clear(page);
    await page.keyboard.down('Shift');
    await chord(page, 'Control', 'KeyK');
    await page.keyboard.up('Shift');
    await page.waitForSelector('dialog');
    await page.keyboard.type('git-stash');
    await page.keyboard.press('Enter');
    await wait(200);
    assert.match(await textOf(page), /^\[.+\]\(\/ko\/dev\/Git\/git-stash\)$/);
  },
  async 'links to posts use the language of the draft and fall back to Korean'(open) {
    const { page } = await open();
    await page.waitForFunction(() => document.querySelector('datalist option'));
    await page.select('.field.lang select', 'en');
    await page.focus('.cm-content');
    await press(page, '글 링크');
    await page.waitForSelector('dialog');
    await page.keyboard.type('ordered-bulk');
    assert.match(await page.$eval('dialog [role=option]', (e) => e.textContent ?? ''), /dev\/MongoDB/);
    await page.keyboard.press('Enter');
    await wait(200);
    assert.match(await textOf(page), /\(\/en\/dev\/MongoDB\/ordered-bulk/);
  },
  async 'both panes scroll together from either side, and stop when it is turned off'(open) {
    const { page } = await open({ before: draftOf(LONG) });
    const frame = await previewOf(page);
    await frame.waitForSelector('#_content h2');
    await wait(500);
    const editor = (await (await page.$('.cm-scroller'))!.boundingBox())!;
    await page.mouse.move(editor.x + 100, editor.y + 200);
    for (let i = 0; i < 5; i++) {
      await page.mouse.wheel({ deltaY: 1100 });
      await wait(250);
      await assertSame(page, 'editor');
    }
    await page.mouse.wheel({ deltaY: 99_999 });
    await wait(400);
    assert.ok(await frame.evaluate(() => scrollY + innerHeight > document.documentElement.scrollHeight - 30), 'the preview is not at its end');

    await page.mouse.move(editor.x + editor.width + 300, editor.y + 200);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel({ deltaY: -1700 });
      await wait(300);
      await assertSame(page, 'preview');
    }
    await page.mouse.wheel({ deltaY: -99_999 });
    await wait(400);
    assert.ok((await page.$eval('.cm-scroller', (e) => e.scrollTop)) < 10);

    await press(page, '스크롤 맞춤');
    await page.mouse.wheel({ deltaY: 3000 });
    await wait(300);
    assert.ok((await page.$eval('.cm-scroller', (e) => e.scrollTop)) < 10);
  },
  async 'the preview shows the place that is written, and keeps its place otherwise'(open) {
    const { page } = await open({ before: draftOf(LONG) });
    const frame = await previewOf(page);
    await frame.waitForSelector('#_content h2');
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    await page.keyboard.type('\n끝에 쓴 글');
    await frame.waitForFunction(() => document.querySelector('#_content')!.textContent!.includes('끝에 쓴 글'));
    await wait(200);
    const y = await frame.evaluate(() => scrollY);
    assert.ok(await frame.evaluate(() => [...document.querySelectorAll('#_content p')].at(-1)!.getBoundingClientRect().top < innerHeight));
    await page.keyboard.type(' 더');
    await wait(400);
    assert.ok(Math.abs((await frame.evaluate(() => scrollY)) - y) < 60, 'the preview jumped');
  },
  async 'the draft is saved and comes back, with its form'(open) {
    const { page } = await open();
    await page.type('.field.title input', '제목');
    await page.type('.field.path input', 'dev/Git/a-b');
    await page.type('.field.description input', '설명');
    await page.type('.field.tags input', 'git, b');
    await page.focus('.cm-content');
    await page.keyboard.type('본문');
    await page.waitForFunction(() => document.querySelector('.save')?.textContent?.startsWith('저장됨'));
    assert.deepEqual(await saved(page), { lang: 'ko', path: 'dev/Git/a-b', title: '제목', description: '설명', tags: ['git', 'b'], source: '', body: '본문' });
    // Closed before the next save is due
    await page.keyboard.type(' 더');
    await page.reload();
    await page.waitForSelector('.cm-content');
    assert.equal(await textOf(page), '본문 더');
    assert.equal(await page.$eval('.field.tags input', (e) => (e as HTMLInputElement).value), 'git, b');
    const frame = await previewOf(page);
    await frame.waitForFunction(() => document.querySelector('#_content')!.textContent!.includes('본문 더'));
    assert.equal(await frame.$eval('h1', (e) => e.textContent), '제목');
    assert.equal(await frame.$eval('html', (e) => e.dataset['cat']), 'dev');
  },
  async 'saving and the preview do not wait for a pause'(open) {
    const { page } = await open();
    const frame = await previewOf(page);
    await page.focus('.cm-content');
    let isSaved = false;
    let isShown = false;
    for (let i = 0; i < 50; i++) {
      await page.keyboard.type('a');
      await wait(30);
      isSaved ||= !!(await saved(page));
      isShown ||= await frame.$eval('#_content', (e) => !!e.textContent);
    }
    assert.deepEqual({ isSaved, isShown }, { isSaved: true, isShown: true });
  },
  async 'a failed save and a second window are told, and nothing is overwritten'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    await page.keyboard.type('하나');
    await page.waitForFunction(() => document.querySelector('.save')?.textContent?.startsWith('저장됨'));
    const second = await page.browserContext().newPage();
    await second.goto(page.url());
    await second.waitForSelector('.cm-content');
    await second.focus('.cm-content');
    await chord(second, 'Control', 'End');
    await second.keyboard.type('둘');
    await wait(800);
    await page.bringToFront();
    await page.waitForFunction(() => document.querySelector('.save.bad')?.textContent?.includes('다른 창'));
    await page.focus('.cm-content');
    await page.keyboard.type('셋');
    await wait(700);
    assert.equal((await saved(page))?.['body'], '하나둘');
    await second.close();
    await press(page, '이 창의 글 저장');
    assert.match(String((await saved(page))?.['body']), /셋/);
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.keyboard.type('넷');
    await page.waitForFunction(() => document.querySelector('.save.bad[role=alert]')?.textContent?.includes('저장하지 못했습니다'));
  },
  async 'a file is opened and downloaded as it was, and changed where it was changed'(open) {
    const { page } = await open();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-editor-'));
    try {
      const source = '---\ntitle: "옛 제목"\ndescription: "설명"\ncreatedAt: 2020-01-01T00:00:00.000Z\nupdatedAt: 2020-01-01T00:00:00.000Z\ntags: ["a", "b", "c"]\n---\n\n본문\n';
      const file = path.join(dir, 'old-post.md');
      fs.writeFileSync(file, source);
      const client = await page.createCDPSession();
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: path.join(dir, 'out') });
      await (await page.$('[data-picker=post]') as import('puppeteer-core').ElementHandle<HTMLInputElement>).uploadFile(file);
      await page.waitForFunction(() => (document.querySelector('.field.title input') as HTMLInputElement).value === '옛 제목');
      assert.equal(await textOf(page), '본문\n');
      const download = async (name: string): Promise<string> => {
        await press(page, '내려받기');
        for (let i = 0; i < 50; i++) {
          await wait(100);
          if (fs.existsSync(path.join(dir, 'out', name))) return fs.readFileSync(path.join(dir, 'out', name), 'utf8');
        }
        return assert.fail('no download');
      };
      assert.equal(await download('old-post.md'), source);
      fs.rmSync(path.join(dir, 'out'), { recursive: true });
      await page.type('.field.title input', '!');
      assert.equal(await download('old-post.md'), source.replace('옛 제목', '옛 제목!'));
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  },
  async 'a written draft is not replaced without a question'(open) {
    const { page } = await open();
    await page.focus('.cm-content');
    await page.keyboard.type('내 글');
    await press(page, '새 글');
    await page.waitForSelector('dialog');
    await page.keyboard.press('Escape');
    await wait(100);
    assert.equal(await textOf(page), '내 글');
    await press(page, '새 글');
    await press(page, '지우고 열기', 'dialog');
    await page.waitForFunction(() => !document.querySelector('dialog'));
    assert.equal(await textOf(page), '');
    for (const title of ['MongoDB ordered bulk write', 'Git, GitHub, GitLab flow', 'Kotlin sealed class와 interface', 'git stash']) {
      await openExample(page, title);
      assert.ok((await textOf(page)).length > 100, title);
    }
  },
  async 'a diagram with an error is told and the last drawing of a good one stays while it is redrawn'(open) {
    const { page, problems } = await open({ before: draftOf('```mermaid\nflowchart LR\n  A --> B\n```\n\n글') });
    const frame = await previewOf(page);
    await frame.waitForSelector('.mermaid-fig svg');
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    // The drawing of an unchanged diagram is the same element afterwards.
    await frame.$eval('.mermaid-fig', (e) => e.setAttribute('data-kept', ''));
    await page.keyboard.type(' 더');
    await frame.waitForFunction(() => document.querySelector('#_content')!.textContent!.includes('글 더'));
    assert.ok(await frame.$('.mermaid-fig[data-kept] svg'));
    await clear(page);
    await page.keyboard.type('```mermaid\nflowchart LR\nA --> \n```');
    await page.waitForFunction(() => document.querySelector('.problem')?.textContent?.includes('mermaid'));
    // The wiki writes the reason to the console as well.
    assert.ok(problems.length && problems.every((text) => text.startsWith('Diagram could not be drawn')), problems.join('\n'));
    problems.length = 0;
  },
};
