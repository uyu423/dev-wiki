import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { nodeFiles } from '../../src/markdown/node-files.ts';
import { wikiMarkdown } from '../../src/markdown/processor.ts';
import type { ImageSizes, RenderInfo } from '../../src/markdown/rehype-wiki.ts';

const postsDir = path.resolve('some/posts');
const imageSizes: ImageSizes = { 'https://x.dev/a.png': [1200, 800] };
const { options } = wikiMarkdown({ origin: 'https://uyu423.github.io', base: '/dev-wiki', files: nodeFiles({ postsDir, publicDir: path.resolve('public') }), imageSizes });
const processor = await createMarkdownProcessor({ ...options, syntaxHighlight: false } as Parameters<typeof createMarkdownProcessor>[0]);

async function render(markdown: string, lang = 'ko') {
  const { code, metadata } = await processor.render(markdown, {
    fileURL: pathToFileURL(path.join(postsDir, lang, 'dev/한글.md')),
  } as Parameters<typeof processor.render>[1]);
  return { html: code, info: metadata.frontmatter.render as RenderInfo };
}

describe('markdown', () => {
  it('adds the base to links and images, also in raw HTML', async () => {
    const { html } = await render('[a](/ko/dev/X#b) [c](https://x.dev/)\n\n<a href="/ko/raw">r</a> <img src="/logo-mark.svg">');
    assert.match(html, /href="\/dev-wiki\/ko\/dev\/X#b"/);
    assert.match(html, /href="https:\/\/x\.dev\/"/);
    assert.match(html, /href="\/dev-wiki\/ko\/raw"/);
    assert.match(html, /src="\/dev-wiki\/logo-mark\.svg"/);
  });
  it('opens other hosts in a new window, but not the wiki, mail and anchors', async () => {
    const isNew = async (address: string) => /target="_blank" rel="noopener"/.test((await render(`[a](${address})`)).html);
    for (const address of ['https://x.dev/', 'http://x.dev', '//x.dev/a', 'https://tools.yowu.dev']) assert.equal(await isNew(address), true, address);
    for (const address of ['/ko/a', '#a', 'mailto:me@yowu.dev', 'https://uyu423.github.io/dev-wiki/ko/a', 'https://wiki.yowu.dev/ko/a']) {
      assert.equal(await isNew(address), false, address);
    }
    assert.match((await render('<a href="https://x.dev">raw</a>')).html, /target="_blank"/);
  });
  it('gives images their size and keeps the ratio when only the width is set', async () => {
    const { html } = await render('![logo](/logo-mark.svg)\n\n<img src="/logo-mark.svg" width="50">');
    const images = html.match(/<img[^>]+>/g) ?? [];
    assert.equal(images.length, 2);
    for (const img of images) assert.match(img, /loading="lazy"[^>]*decoding="async"|decoding="async"[^>]*loading="lazy"/);
    assert.match(images[0] ?? '', /width="\d+"/);
    assert.match(images[1] ?? '', /width="50"/);
    assert.match(images[1] ?? '', /height="50"/); // the logo is square
  });
  it('gives images on other hosts the recorded size', async () => {
    const image = async (source: string) => /<img[^>]+>/.exec((await render(source)).html)?.[0] ?? '';
    assert.match(await image('![a](https://x.dev/a.png)'), /width="1200" height="800"/);
    assert.match(await image('<img src="https://x.dev/a.png" width="300">'), /width="300"[^>]*height="200"/);
    assert.match(await image('<img src="https://x.dev/a.png" width="100%">'), /width="100%"[^>]*style="aspect-ratio:1200\/800"/);
    assert.doesNotMatch(await image('![b](https://x.dev/unknown.png)'), /width=|height=|style=/);
  });
  it('names alerts, buttons and footnotes in the language of the post', async () => {
    const source = '> [!WARNING]\n> x\n\ny[^1]\n\n```js\n1\n```\n\n[^1]: z';
    assert.match((await render(source, 'ko')).html, /<\/svg>주의[\s\S]*>복사<[\s\S]*각주/);
    assert.match((await render(source, 'es')).html, /<\/svg>Advertencia[\s\S]*>Copiar<[\s\S]*Notas/);
  });
  it('survives an unknown code language', async () => {
    const { html } = await render('```nosuchlang\na <b>\n```');
    assert.match(html, /class="fname">nosuchlang</);
    assert.match(html, /a &#x3C;b>|a &lt;b/);
  });
  it('marks added and removed lines and shows the file name', async () => {
    const { html } = await render('```diff title="src/a.kt"\n a\n-b\n+c\n```');
    assert.match(html, /src\/<wbr>a\.kt/);
    assert.equal(html.match(/class="line add"/g)?.length, 1);
    assert.equal(html.match(/class="line del"/g)?.length, 1);
  });
  it('leaves diagrams as source for the browser', async () => {
    const { html } = await render('```mermaid\ngraph TD; a-->b\n```');
    assert.match(html, /<figure class="mermaid-fig" role="img" aria-label="도표"><pre class="mermaid-src">graph TD; a-->b/);
  });
  it('names a diagram after its title or the heading above it', async () => {
    const name = async (source: string) => /class="mermaid-fig" role="img" aria-label="([^"]*)"/.exec((await render(source)).html)?.[1];
    assert.equal(await name('## 요청 `순서`\n\ntext\n\n```mermaid\ngraph TD; a-->b\n```'), '도표: 요청 순서');
    assert.equal(await name('## 하나\n\n#### 둘\n\n```mermaid\ngraph TD; a-->b\n```'), '도표: 둘');
    assert.equal(await name('## 하나\n\n```mermaid title="셋"\ngraph TD; a-->b\n```'), '셋');
  });
  it('renders formulas as MathML only', async () => {
    const { html } = await render('$1/S$\n\n$$\nx^2\n$$');
    assert.equal(html.match(/<math/g)?.length, 2);
    assert.doesNotMatch(html, /katex-html/);
  });
  it('knows the rules of GitHub for dollar signs', async () => {
    const formulas = async (markdown: string) =>
      [...(await render(markdown)).html.matchAll(/<annotation[^>]*>([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(await formulas('Price $5 and $10, or $5-$10.'), []);
    assert.deepEqual(await formulas('A $x$ and $`a_b`$, $1/S$는 비율이다.'), ['x', 'a_b', '1/S']);
    assert.match((await render('Price $5 and $10.')).html, /<p>Price \$5 and \$10\.<\/p>/);
    assert.match((await render('a $$x^2$$ b')).html, /display="block"/);
    assert.match((await render('```math\nx^2\n```')).html, /<math[^>]*display="block"/);
  });
  it('turns emoji codes into emoji, but not times, paths and code', async () => {
    const { html } = await render(':rocket: :+1: 10:30:45 a:b:c :nosuch: `:rocket:`');
    assert.match(html, /<p>🚀 👍 10:30:45 a:b:c :nosuch: <code>:rocket:</);
  });
  it('shows active HTML as text', async () => {
    const { html } = await render('<script>alert(1)</script>\n\nx <style>p{}</style> <kbd>Ctrl</kbd>');
    assert.doesNotMatch(html, /<(script|style)/);
    assert.match(html, /<kbd>Ctrl<\/kbd>/);
  });
  it('shows one image for each theme', async () => {
    const { html } = await render(
      '<picture><source media="(prefers-color-scheme: dark)" srcset="/d.svg"><img alt="L" src="/logo-mark.svg"></picture>\n\n![x](/logo-mark.svg#gh-dark-mode-only)',
    );
    assert.doesNotMatch(html, /<picture|<source/);
    const images = (html.match(/<img[^>]+>/g) ?? []).map((i) => [/src="([^"]+)"/.exec(i)?.[1], /only-\w+/.exec(i)?.[0]]);
    assert.deepEqual(images, [
      ['/dev-wiki/logo-mark.svg', 'only-light'],
      ['/dev-wiki/d.svg', 'only-dark'],
      ['/dev-wiki/logo-mark.svg#gh-dark-mode-only', 'only-dark'],
    ]);
  });
  it('makes rows of a list of links, also in the form of Wiki.js', async () => {
    const row = '<li><div><a href="/dev-wiki/ko/a">01. 제목</a><span class="note">01-title</span></div></li>';
    for (const source of ['- [01. 제목](/ko/a): 01-title', '- [01. 제목*01-title*](/ko/a)\n{.links-list}', '- [01. 제목](/ko/a): 01-title\n\n- [b](/ko/b)']) {
      const { html } = await render(source);
      assert.ok(html.includes('<ul class="links">') && html.includes(row), html);
      assert.doesNotMatch(html, /links-list/);
    }
    assert.match((await render('- [x](https://x.dev)')).html, /<li class="out">/);
    assert.match((await render('- [x](https://x.dev/a): https://x.dev')).html, /<span class="note">https:\/\/x\.dev<\/span>/);
    assert.match((await render('- [a](/ko/a): one\\\n  two')).html, /<span class="note">one<br>\s*two<\/span>/);
  });
  it('leaves other lists alone', async () => {
    const long = 'long '.repeat(40);
    for (const source of ['- [a](/ko/a)\n- text', '- [a](/ko/a) and more', '- [a](#a)\n- [b](#b)', '- x\n  - [a](/ko/a)', `- [a](/ko/a): ${long}`, '- [ ] [a](/ko/a)']) {
      assert.doesNotMatch((await render(source)).html, /class="links"/, source);
    }
  });
  it('makes tables scrollable and keeps dates on one line', async () => {
    const { html } = await render('| a |\n|---|\n| 2023-04-30 |');
    assert.match(html, /<div class="table-wrap" tabindex="0" role="region" aria-label="표"><table>/);
    assert.match(html, /<span class="nb">2023-04-30<\/span>/);
  });
  it('collects h2 and h3 with their parents, without footnotes', async () => {
    const { info } = await render('### 먼저\n\n## 하나 `code`\n\n### 둘\n\n#### 넷\n\nx[^1]\n\n[^1]: y');
    assert.deepEqual(info.toc, [
      { depth: 3, id: '먼저', text: '먼저', parent: '' },
      { depth: 2, id: '하나-code', text: '하나 code', parent: '하나-code' },
      { depth: 3, id: '둘', text: '둘', parent: '하나-code' },
    ]);
  });
  it('moves headings down when a post uses h1', async () => {
    const { html, info } = await render('# 하나\n\n## 둘\n\n### 셋\n\nx[^1]\n\n[^1]: y');
    assert.doesNotMatch(html, /<h1/);
    assert.deepEqual(info.toc.map((t) => [t.depth, t.text]), [[2, '하나'], [3, '둘']]);
    assert.match(html, /<h4 id="셋"/);
    assert.match(html, /<h2[^>]*id="footnote-label"/);
  });
  it('takes the first paragraph, not an alert, as the description', async () => {
    const { info } = await render('> [!NOTE]\n> alert\n\n## title\n\nfirst **text** here');
    assert.equal(info.firstText, 'first text here');
  });
});
