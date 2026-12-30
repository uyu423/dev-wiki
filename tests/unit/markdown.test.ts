import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { wikiMarkdown } from '../../src/markdown/processor.ts';
import type { RenderInfo } from '../../src/markdown/rehype-wiki.ts';

const postsDir = path.resolve('some/posts');
const { options } = wikiMarkdown({ base: '/dev-wiki', postsDir, publicDir: path.resolve('public') });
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
  it('gives images their size and keeps the ratio when only the width is set', async () => {
    const { html } = await render('![logo](/logo-mark.svg)\n\n<img src="/logo-mark.svg" width="50">');
    const images = html.match(/<img[^>]+>/g) ?? [];
    assert.equal(images.length, 2);
    for (const img of images) assert.match(img, /loading="lazy"[^>]*decoding="async"|decoding="async"[^>]*loading="lazy"/);
    assert.match(images[0] ?? '', /width="\d+"/);
    assert.match(images[1] ?? '', /width="50"/);
    assert.match(images[1] ?? '', /height="50"/); // the logo is square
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
  it('renders formulas as MathML only', async () => {
    const { html } = await render('$1/S$\n\n$$\nx^2\n$$');
    assert.equal(html.match(/<math/g)?.length, 2);
    assert.doesNotMatch(html, /katex-html/);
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
