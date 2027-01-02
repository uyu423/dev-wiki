// The conversion of the wiki itself (src/markdown), plus the source line of each block for scrolling.
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import type { Element, Root } from 'hast';
import type { Lang } from '../../../../src/i18n/langs.ts';
import { wikiMarkdown } from '../../../../src/markdown/processor.ts';
import { rehypeWiki, type ImageSizes } from '../../../../src/markdown/rehype-wiki.ts';

/** Kept on elements that the wiki conversion may replace, so the lines of the top level are remembered beside them. */
const LINED = /^(?:h[1-6]|p|li|tr|blockquote|dt|dd|summary)$/;

const isElement = (node: { type: string }): node is Element => node.type === 'element';

function sourceLines() {
  let tops: { start: number; end: number }[] = [];
  const mark = (node: Element, start: number, end?: number): void => {
    node.properties['data-line'] = start;
    if (end !== undefined) node.properties['data-line-end'] = end;
  };
  const walk = (node: Root | Element): void => {
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (child.position && LINED.test(child.tagName)) mark(child, child.position.start.line);
      walk(child);
    }
  };
  return {
    before: () => (tree: Root) => {
      tops = tree.children.filter(isElement).map(({ position }) => ({ start: position?.start.line ?? 0, end: position?.end.line ?? 0 }));
      walk(tree);
    },
    // rehype-wiki puts exactly one element in the place of each: a figure for code, a box around a table.
    after: () => (tree: Root) => {
      tree.children.filter(isElement).forEach((node, i) => {
        const at = tops[i];
        if (at?.start) mark(node, at.start, at.end);
      });
    },
  };
}

export interface RenderSetup {
  origin: string;
  base: string;
  imageSizes: ImageSizes;
  /** Of images with a root-absolute address */
  sizeOf: (address: string) => readonly [number, number] | undefined;
  /** False gives exactly the HTML of the wiki */
  lines: boolean;
}

export async function createRenderer({ origin, base, imageSizes, sizeOf, lines }: RenderSetup) {
  const { options } = wikiMarkdown({
    origin,
    base,
    imageSizes,
    files: {
      folderOf: (file) => file.split('/')[1] ?? '',
      imageSize: async (src) => {
        const address = src.split(/[?#]/)[0] ?? '';
        try {
          return sizeOf(decodeURIComponent(address));
        } catch {
          return undefined; // `%` that is no escape
        }
      },
    },
  });
  const plugins = [...options.rehypePlugins];
  if (lines) {
    const last = plugins.at(-1);
    if (!Array.isArray(last) || last[0] !== rehypeWiki) throw new Error('rehype-wiki is expected to be the last plugin of the wiki');
    const { before, after } = sourceLines();
    plugins.splice(-1, 1, before, last, after);
  }
  const processor = await createMarkdownProcessor({ ...options, rehypePlugins: plugins, syntaxHighlight: false } as Parameters<typeof createMarkdownProcessor>[0]);

  return async (markdown: string, lang: Lang): Promise<string> => {
    const { code } = await processor.render(markdown, { fileURL: new URL(`file:///${lang}/preview.md`) } as Parameters<typeof processor.render>[1]);
    return code;
  };
}
