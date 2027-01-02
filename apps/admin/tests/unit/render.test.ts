import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import imageSizes from '../../../../src/data/image-sizes.json' with { type: 'json' };
import { nodeFiles } from '../../../../src/markdown/node-files.ts';
import { wikiMarkdown } from '../../../../src/markdown/processor.ts';
import type { ImageSizes } from '../../../../src/markdown/rehype-wiki.ts';
import { openFile } from '../../src/post/post-file.ts';
import { createRenderer } from '../../src/preview/render.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const postsDir = path.join(root, 'tests/fixtures/posts');
const publicDir = path.join(root, 'public');
const origin = 'https://wiki.example';
const files = nodeFiles({ postsDir, publicDir });
const logo = (await files.imageSize('/logo-mark.svg', 'test'))!;

const { options } = wikiMarkdown({ origin, base: '', files, imageSizes: imageSizes as unknown as ImageSizes });
const wiki = await createMarkdownProcessor({ ...options, syntaxHighlight: false } as Parameters<typeof createMarkdownProcessor>[0]);
const setup = { origin, base: '', imageSizes: imageSizes as unknown as ImageSizes, sizeOf: (address: string) => (address === '/logo-mark.svg' ? logo : undefined) };
const plain = await createRenderer({ ...setup, lines: false });
const lined = await createRenderer({ ...setup, lines: true });

const withoutLines = (html: string): string => html.replace(/ data-line(?:-end)?="\d+"/g, '');
const posts = fs.readdirSync(postsDir, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.md'));
/** A little of everything that the preview has to show */
const MIXED = `# 머리

앞 ![로고](/logo-mark.svg) $a^2$

- [하나](/ko/a): 설명
- [둘](https://x.dev/): 설명

| a | b |
|---|---|
| 1 | 2 |

\`\`\`kotlin title="A.kt" {2}
val a = 1
val b = 2
\`\`\`

> [!WARNING]
> 조심

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

<details>
<summary>접기</summary>

안

</details>

$$
x = 1
$$

각주[^1]

[^1]: 내용
`;

describe('the conversion of the preview', () => {
  it('gives the same HTML as the wiki, with and without line numbers', async () => {
    assert.ok(posts.length > 10);
    const sources: [string, 'ko' | 'en' | 'ja' | 'zh' | 'es'][] = posts.map((name) => [
      openFile(fs.readFileSync(path.join(postsDir, name), 'utf8'), name, []).body,
      name.slice(0, 2) as 'ko',
    ]);
    for (const [body, lang] of [...sources, [MIXED, 'ko'] as const]) {
      const { code } = await wiki.render(body, { fileURL: pathToFileURL(path.join(postsDir, lang, 'dev/x.md')) } as Parameters<typeof wiki.render>[1]);
      assert.equal(await plain(body, lang), code);
      assert.equal(withoutLines(await lined(body, lang)), code);
    }
  });
  it('gives every block the line of its source', async () => {
    const html = await lined(MIXED, 'ko');
    const lines = MIXED.split('\n');
    const at = (text: string): number => lines.findIndex((line) => line.startsWith(text)) + 1;
    for (const [tag, start] of [['<h2', '# 머리'], ['<ul', '- [하나]'], ['<div', '| a'], ['<figure', '```kotlin'], ['<details', '<details>']] as const) {
      assert.match(html, new RegExp(`${tag}[^>]* data-line="${at(start)}"`), `${start} in ${html.slice(0, 400)}`);
    }
    assert.match(html, new RegExp(`data-line="${at('```mermaid')}" data-line-end="${at('```mermaid') + 3}"`));
  });
  it('keeps going with text that is half written', async () => {
    for (const text of ['```', '| a |\n|--', '<details>\n<summary>', '$$', '[a](', '> [!NOTE]', '<img src="/files/', '- [ ]', '<!--']) {
      assert.equal(typeof (await lined(text, 'ko')), 'string', text);
    }
    // Astro refuses this one too. The editor says so and keeps the last preview.
    await assert.rejects(lined('![](/files/%E0%A4%A.png)', 'ko'), /URI malformed/);
  });
});
