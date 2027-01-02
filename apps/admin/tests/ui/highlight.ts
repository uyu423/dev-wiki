// The colours of the source: that they can be read, that languages come late without harm, and what they cost.
import assert from 'node:assert/strict';
import type { HTTPRequest, Page } from 'puppeteer-core';
import { chord, draftOf, textOf, wait, type Opened } from './browser.ts';
import { Korean, seen } from './composing.ts';
import type { Tests } from './run.ts';

/** Everything that has a look of its own */
export const SAMPLE = `# 제목 1
## 제목 2 \`코드\`
### 제목 3 [링크](/ko/a)
#### 제목 4
본문 **굵게** *기울임* ~~지움~~ \`코드\` [글자](https://x.dev/a) ![그림](/logo-mark.svg) <https://x.dev> 각주[^1] $a_1 + b$
> 인용 <b class="x">태그</b> <!-- 주석 -->

> [!NOTE]
> 참고

> [!TIP]
> 팁

> [!IMPORTANT]
> 중요

> [!WARNING]
> 주의

> [!CAUTION]
> 위험

- 목록
1. 번호
- [ ] 할 일
- [x] 한 일

| 항목 | 값 |
|---|---|
| 가 | \`나\` |

\`\`\`kt title="Box.kt"
@Serializable
fun go(a: Int): Box = Box("x", 1) // 글
\`\`\`

\`\`\`yaml
key: "값" # 글
\`\`\`

\`\`\`diff
-앞
+뒤
\`\`\`

\`\`\`text
그대로 class val
\`\`\`

$$
x^2
$$

---

[^1]: 설명
`;

interface Word {
  text: string;
  color: string;
  weight: string;
}
/** The pieces of the source as they are drawn */
const words = (page: Page): Promise<Word[]> =>
  page.evaluate(() => {
    const found: Word[] = [];
    const walker = document.createTreeWalker(document.querySelector('.cm-content')!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const { color, fontWeight } = getComputedStyle(node.parentElement!);
      found.push({ text: node.textContent ?? '', color, weight: fontWeight });
    }
    return found;
  });
const isColoured = (page: Page, text: string): Promise<boolean> =>
  page.evaluate((t) => [...document.querySelectorAll('.cm-code-line span')].some((e) => e.textContent === t && getComputedStyle(e).color !== getComputedStyle(document.querySelector('.cm-editor')!).color), text);
const untilColoured = (page: Page, text: string) =>
  page.waitForFunction(
    (t) => [...document.querySelectorAll('.cm-code-line span')].some((e) => e.textContent === t && getComputedStyle(e).color !== getComputedStyle(document.querySelector('.cm-editor')!).color),
    { timeout: 5000 },
    text,
  );

/** Holds back every script that is asked for from now on. */
async function holdScripts(page: Page): Promise<{ held: HTTPRequest[]; release: () => Promise<void> }> {
  const held: HTTPRequest[] = [];
  let isOpen = false;
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (!isOpen && /\/assets\/.*\.js$/.test(request.url())) held.push(request);
    else void request.continue();
  });
  return {
    held,
    async release() {
      isOpen = true;
      await Promise.all(held.map((request) => request.continue()));
    },
  };
}
const scripts = ({ requests }: Opened): string[] => requests.filter((url) => /\/assets\/.*\.js$/.test(url));

/** Contrast of each colour of the source on each ground, the lowest of all colours that are drawn */
export const contrasts = (page: Page): Promise<Record<string, Record<string, number>>> =>
  page.evaluate(() => {
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
    const light = (color: string): number => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a] = context.getImageData(0, 0, 1, 1).data;
      if (a !== 255) throw new Error(`${color} can be seen through`);
      const part = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
    };
    const probe = document.querySelector('.cm-content')!.appendChild(document.createElement('i'));
    const computed = (name: string): string => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    };
    const names = ['--ink', '--syn-grey', '--syn-red', '--syn-orange', '--syn-green', '--syn-blue', '--syn-purple', '--note', '--tip', '--important', '--warning', '--caution'];
    const grounds = ['--bg', '--code-bg', '--code-inline', '--selected', '--found', '--found-now'];
    const result = Object.fromEntries(
      names.map((name) => [
        name,
        Object.fromEntries(
          grounds.map((ground) => {
            const [a, b] = [light(computed(name)), light(computed(ground))];
            return [ground, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)];
          }),
        ),
      ]),
    );
    const known = new Map(names.map((name) => [computed(name), name]));
    probe.remove();
    for (const e of document.querySelectorAll('.cm-content *')) {
      const { color } = getComputedStyle(e);
      if (e.textContent?.trim() && !known.has(color)) throw new Error(`${color} of "${e.textContent}" is not in the list`);
    }
    return result;
  });

const contrastTests: Tests = {};
for (const theme of ['light', 'dark'] as const) {
  contrastTests[`highlight: every colour can be read on every ground, ${theme}`] = async (open) => {
    const { page } = await open({ theme, height: 1900, before: draftOf(SAMPLE) });
    await untilColoured(page, 'fun');
    await untilColoured(page, 'key');
    const low = Object.entries(await contrasts(page)).flatMap(([name, grounds]) => Object.entries(grounds).filter(([, ratio]) => ratio < 4.5).map(([ground, ratio]) => `${name} on ${ground}: ${ratio.toFixed(2)}`));
    assert.deepEqual(low, []);

    // The grounds are really those of the page. Chrome mixes some colours of selections with white, so this one is read from the picture.
    const ground = (selector: string) => page.$eval(selector, (e) => getComputedStyle(e).backgroundColor);
    const token = (name: string) =>
      page.evaluate((n) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = `var(${n})`;
        const { color } = getComputedStyle(probe);
        probe.remove();
        return color;
      }, name);
    assert.equal(await ground('.cm-code-line'), await token('--code-bg'));
    await page.focus('.cm-content');
    await chord(page, 'Control', 'KeyA');
    await wait(100);
    const at = await page.evaluate(() => {
      const line = [...document.querySelectorAll('.cm-line')].find((e) => e.textContent?.startsWith('본문'))!;
      const range = document.createRange();
      range.setStart(line.firstChild!, 0);
      range.setEnd(line.firstChild!, 2);
      const box = range.getBoundingClientRect();
      return { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: 2 };
    });
    const picture = await page.screenshot({ clip: at, encoding: 'base64' });
    const [drawn, wanted] = await page.evaluate(
      async (data, color) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const context = Object.assign(document.createElement('canvas'), { width: 2, height: 1 }).getContext('2d', { willReadFrequently: true })!;
        context.drawImage(image, 0, 0);
        const first = [...context.getImageData(0, 0, 1, 1).data];
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [first, [...context.getImageData(0, 0, 1, 1).data]];
      },
      picture,
      await token('--selected'),
    );
    assert.ok(drawn!.every((value, i) => Math.abs(value - wanted![i]!) <= 2), `the selection is ${drawn}, not ${wanted}`);
    await chord(page, 'Control', 'KeyF');
    await page.waitForSelector('.cm-search');
    await page.keyboard.type('제목');
    // The panel reads its field when a key goes up, and these letters came without keys.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.cm-searchMatch-selected', { timeout: 3000 });
    assert.equal(await ground('.cm-searchMatch:not(.cm-searchMatch-selected)'), await token('--found'));
    assert.equal(await ground('.cm-searchMatch-selected'), await token('--found-now'));
  };
}

export const highlightTests: Tests = {
  ...contrastTests,
  async 'highlight: the text keeps its colour, and the same meaning has the same one'(open) {
    const { page } = await open({ height: 1900, before: draftOf(SAMPLE) });
    await untilColoured(page, 'fun');
    const all = await words(page);
    const of = (text: string): Word => all.find((word) => word.text === text) ?? assert.fail(`"${text}" is not one piece in ${all.map((word) => word.text).join('|')}`);
    const ink = await page.$eval('.cm-editor', (e) => getComputedStyle(e).color);
    for (const text of ['본문 ', '굵게', '기울임', '지움', '그대로 class val', ' 참고']) assert.equal(of(text).color, ink, text);
    assert.equal(of('굵게').weight, '700');
    for (const [a, b] of [['글자', '그림'], ['글자', '[^1]'], ['[ ]', '1.'], ['[ ]', '[x]'], ['kt title="Box.kt"', '$a_1 + b$']] as const) assert.equal(of(a).color, of(b).color, `${a} ${b}`);
    for (const mark of ['-', '>']) assert.ok(all.some(({ text, color }) => text === mark && color === of('[ ]').color), mark);
    const alerts = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'];
    const colors = alerts.map((kind) => of(`[!${kind}]`).color);
    const wiki = await page.evaluate((names) => {
      const probe = document.body.appendChild(document.createElement('i'));
      return names.map((name) => ((probe.style.color = `var(--${name.toLowerCase()})`), getComputedStyle(probe).color));
    }, alerts);
    assert.deepEqual(colors, wiki);
  },
  async 'highlight: every line is as high as a line of text'(open) {
    for (const width of [1440, 390]) {
      const { page } = await open({ width, height: 1900, touch: width < 900, before: draftOf(SAMPLE.replace(/^본문.*$/m, '본문 **굵게** `코드`')) });
      await untilColoured(page, 'fun');
      const heights = await page.evaluate(() => {
        const row = parseFloat(getComputedStyle(document.querySelector('.cm-line')!).lineHeight);
        return [...document.querySelectorAll('.cm-line')].map((e) => [e.textContent, e.getBoundingClientRect().height / row] as const);
      });
      // Long lines have two rows on a phone.
      assert.deepEqual(heights.filter(([, rows]) => Math.abs(rows - Math.round(rows)) > 0.01), []);
      assert.deepEqual(heights.slice(0, 4).map(([, rows]) => Math.round(rows)), [1, 1, 1, 1]);
    }
  },
  async 'highlight: a language is loaded when a post uses it, once, and never for text'(open) {
    const opened = await open({ before: draftOf('글\n\n') });
    const { page } = opened;
    await wait(500);
    const before = scripts(opened).length;
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    await page.keyboard.type('```text\nclass A\n```\n\n```nothing\nclass A\n```\n\n```js\nlet a\n```\n\n');
    await untilColoured(page, 'let');
    // The preview loads its own languages in its worker.
    const main = () => page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\/assets\/.*\.js$/.test(e.name)).length);
    const count = await main();
    await page.keyboard.type('```kt\nval a = 1\n```\n\n');
    await untilColoured(page, 'val');
    const after = await main();
    assert.ok(after > count && after <= count + 2, `${after - count} scripts for Kotlin`);
    await page.keyboard.type('```kotlin\nfun b() = 1\n```\n');
    await untilColoured(page, 'fun');
    assert.equal(await main(), after);
    assert.ok(before > 0);
  },
  async 'highlight: a language that comes in the middle of a syllable does not break it'(open) {
    for (const place of ['in the code', 'in the text']) {
      const { page } = await open({ before: draftOf(place === 'in the code' ? '글\n\n```' : '```kt\nval a = 1 // 글\n```\n\n글 ') });
      const scriptsHeld = await holdScripts(page);
      await page.focus('.cm-content');
      await chord(page, 'Control', 'End');
      const korean = await Korean.on(page);
      if (place === 'in the code') await page.keyboard.type('java\nint b;\nlong a = 1; // ');
      else {
        await chord(page, 'Control', 'Home');
        await page.keyboard.type('```java\nint a = 1;\n```\n\n');
        await chord(page, 'Control', 'End');
      }
      await korean.type('ㅎ 하 한');
      await korean.compose(['ㄱ', '그', '글'], 60);
      assert.ok(scriptsHeld.held.length, 'no language was asked for');
      assert.equal(await isColoured(page, 'int'), false);
      assert.deepEqual(await seen(page), { starts: 2, ends: 1 });
      await scriptsHeld.release();
      await untilColoured(page, 'int');
      await wait(200);
      assert.deepEqual(await seen(page), { starts: 2, ends: 1 }, `${place}: the open syllable was broken off`);
      assert.ok((await textOf(page)).endsWith('한글'), await textOf(page));
      // The same syllable goes on, and the next one starts.
      await korean.compose(['그', '긂', '글'], 60);
      await korean.commit('글');
      await korean.type('ㅇ 이 | ㄷ 다', 30);
      await wait(250);
      const text = await textOf(page);
      assert.ok(text.endsWith(place === 'in the code' ? '// 한글이다' : '\n\n글 한글이다'), text);
      assert.equal(text.match(/한/g)?.length, 1);
      assert.deepEqual(await seen(page), { starts: 4, ends: 4 });
      // CodeMirror leaves the line of an open syllable as it is, and colours it afterwards.
      if (place === 'in the code') await untilColoured(page, 'long');
      const drawn = await page.$$eval('.cm-line', (all) => all.at(-1)!.textContent);
      assert.ok(drawn?.endsWith('한글이다'), drawn ?? '');
    }
  },
  async 'highlight: code stays plain when its language cannot be loaded'(open) {
    const { page, problems } = await open();
    await page.setRequestInterception(true);
    page.on('request', (request) => void (/\/assets\/.*\.js$/.test(request.url()) ? request.abort() : request.continue()));
    await page.focus('.cm-content');
    await page.keyboard.type('```java\nint a\n```\n\n글');
    await wait(400);
    assert.equal(await textOf(page), '```java\nint a\n```\n\n글');
    assert.equal(await isColoured(page, 'int'), false);
    // Chrome writes of the requests, and the preview misses its own languages.
    assert.ok(problems.every((text) => /Failed to load resource|Failed to parse Markdown/.test(text)), problems.join('\n'));
    problems.length = 0;
  },
  async 'highlight: in code the / menu stays closed and Enter keeps the indentation'(open) {
    const { page } = await open({ before: draftOf('```java\nclass A {\n    int a;') });
    await untilColoured(page, 'class');
    await page.focus('.cm-content');
    await chord(page, 'Control', 'End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await wait(250);
    assert.equal(await page.$('.cm-tooltip-autocomplete'), null);
    assert.equal(await textOf(page), '```java\nclass A {\n    int a;\n    /');
    await page.keyboard.type('/ {');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    assert.equal(await textOf(page), '```java\nclass A {\n    int a;\n    // {\n    b');
  },
};
