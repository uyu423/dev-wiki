// Turns plain rendered markdown into the markup that src/styles/markdown.css expects.
// Runs after rehype-raw, rehypeHeadingIds and rehype-katex, so raw HTML gets the same treatment.
// Runs in Node for the site and in a worker of the browser for the editor, so it must not import anything of Node.
import type { Element, ElementContent, Properties, Root, RootContent } from 'hast';
import { bundledLanguages, bundledLanguagesAlias, codeToHast, type BundledLanguage } from 'shiki';
import type { VFile } from 'vfile';
import { linkList } from './link-list.ts';

/** The words that the conversion adds to a post */
export interface Labels {
  copy: string;
  table: string;
  figure: string;
  code: string;
  footnotes: string;
  footnoteBack: string;
  alerts: { note: string; tip: string; important: string; warning: string; caution: string };
}

/** What belongs to the wiki and not to the conversion comes from outside, see src/lib/markdown.ts of the wiki. */
export interface WikiOptions {
  /** The words for a post in this folder, see `WikiFiles.folderOf` */
  labelsOf: (folder: string) => Labels;
  /** The address to write for one in a post: with the base of the site */
  addressOf: (address: string) => string;
  /** Links to these open in a new window */
  isExternal: (address: string) => boolean;
  files: WikiFiles;
  /** Width and height of images on other hosts by their address, see src/data/image-sizes.json */
  imageSizes?: ImageSizes | undefined;
}

/** Access to the files of the wiki, see node-files.ts */
export interface WikiFiles {
  /** First folder of a post below the posts folder: its language */
  folderOf: (file: string) => string;
  /** Width and height, upright, of an image by its root-absolute address. Undefined when it is not there. */
  imageSize: (src: string, file: string) => Promise<readonly [number, number] | undefined>;
}

export type ImageSizes = Record<string, readonly number[]>;

export interface TocItem {
  depth: 2 | 3;
  id: string;
  text: string;
  /** id of the h2 above an h3 */
  parent: string;
}

/** What a page needs to know about its rendered body. Stored in the frontmatter metadata by Astro. */
export interface RenderInfo {
  toc: TocItem[];
  firstText: string;
}

const THEMES = { light: 'github-light-high-contrast', dark: 'github-dark-default' } as const;
const DATE = /(\d{4}-\d\d-\d\d)/;

type Node = Root | RootContent;

const el = (tagName: string, properties: Properties, children: ElementContent[] = []): Element => ({
  type: 'element',
  tagName,
  properties,
  children,
});
const text = (value: string): ElementContent => ({ type: 'text', value });

function textOf(node: Node): string {
  if (node.type === 'text') return node.value;
  if (!('children' in node)) return '';
  // The annotation repeats a formula as LaTeX source.
  if (node.type === 'element' && node.tagName === 'annotation') return '';
  return node.children.map(textOf).join('');
}

const classes = (node: Element): string[] => [node.properties.className ?? []].flat().map(String);

/** The language of a fence as Shiki knows it, or `text`. An unknown language must not fail the build. */
export function shikiLanguage(name: string): BundledLanguage | 'text' {
  const key = name.toLowerCase();
  return key in bundledLanguages || key in bundledLanguagesAlias ? (key as BundledLanguage) : 'text';
}

async function codeFigure(code: Element, ui: Labels, heading: string): Promise<Element> {
  const fence = classes(code)
    .find((c) => c.startsWith('language-'))
    ?.slice('language-'.length);
  const source = textOf(code).replace(/\n$/, '');
  const meta = String(code.properties.dataMeta ?? '');
  const title = /title="([^"]+)"/.exec(meta)?.[1];

  if (fence === 'mermaid') {
    const name = title ?? (heading ? `${ui.figure}: ${heading}` : ui.figure);
    return el('figure', { className: ['mermaid-fig'], role: 'img', ariaLabel: name }, [
      el('pre', { className: ['mermaid-src'] }, [text(source)]),
    ]);
  }

  const lang = shikiLanguage(fence ?? 'text');
  const lines = source.split('\n');
  const highlighted = await codeToHast(source, {
    lang,
    themes: THEMES,
    defaultColor: false,
    transformers: [
      {
        line(node, number) {
          const mark = lines[number - 1]?.[0];
          if (lang === 'diff' && (mark === '+' || mark === '-')) {
            this.addClassToHast(node, mark === '+' ? 'add' : 'del');
          }
        },
      },
    ],
  });
  const label = title ?? (fence && fence !== 'text' ? fence : ui.code);
  // A long path may break after each slash.
  const name = label.split(/(?<=\/)/).flatMap((part, i) => (i ? [el('wbr', {}), text(part)] : [text(part)]));
  return el('figure', { className: ['code'] }, [
    el('figcaption', {}, [
      el('span', { className: ['fname'] }, name),
      el('button', { type: 'button', className: ['copy'] }, [text(ui.copy)]),
    ]),
    highlighted.children[0] as Element,
  ]);
}

/** Of a file in this repository, or as recorded for an image on another host */
async function naturalSize(src: string, { files, imageSizes }: WikiOptions, file: VFile): Promise<readonly number[] | undefined> {
  if (/^(?:https?:)?\/\//.test(src)) return imageSizes?.[src];
  if (!src.startsWith('/')) return undefined;
  return files.imageSize(src, file.path);
}

/** Width and height in the markup, so that the text does not jump when the image arrives. */
async function completeImage(img: Element, options: WikiOptions, file: VFile): Promise<void> {
  const src = String(img.properties.src ?? '');
  img.properties.loading ??= 'lazy';
  img.properties.decoding ??= 'async';
  img.properties.alt ??= '';
  const { width: w, height: h } = img.properties;
  if (w && h) return;
  const [width, height] = (await naturalSize(src, options, file)) ?? [];
  if (!width || !height) return;
  if (w || h) {
    const given = Number(w ?? h);
    if (!Number.isFinite(given)) {
      // `width="100%"`
      img.properties.style ??= `aspect-ratio:${width}/${height}`;
      return;
    }
    img.properties.width = w ?? Math.round((given * width) / height);
    img.properties.height = h ?? Math.round((given * height) / width);
    return;
  }
  img.properties.width = width;
  img.properties.height = height;
}

const THEME_MEDIA = /^\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)\s*$/;

/** GitHub's `<picture>` with one image for each theme. Here the reader chooses the theme, so CSS does, not the browser. */
function themePicture(picture: Element): Element | undefined {
  const parts = picture.children.filter((c): c is Element => c.type === 'element');
  const fallback = parts.find((c) => c.tagName === 'img');
  const sources = parts.filter((c) => c.tagName === 'source');
  if (!fallback || !sources.length) return undefined;
  const found: { dark?: string; light?: string } = {};
  for (const { properties } of sources) {
    const theme = THEME_MEDIA.exec(String(properties.media ?? ''))?.[1] as 'dark' | 'light' | undefined;
    const src = [properties.srcSet ?? []].flat().join(' ').trim().split(/[\s,]+/)[0];
    if (!theme || !src) return undefined;
    found[theme] ??= src;
  }
  const image = (theme: 'dark' | 'light') =>
    el('img', { ...fallback.properties, src: found[theme] ?? fallback.properties.src, className: [`only-${theme}`] });
  return el('span', {}, [image('light'), image('dark')]);
}

export function rehypeWiki(options: WikiOptions) {
  const { labelsOf, addressOf, isExternal, files } = options;
  return async (tree: Root, file: VFile): Promise<void> => {
    const ui = labelsOf(files.folderOf(String(file.path ?? '')));
    const toc: TocItem[] = [];
    let parent = '';
    /** Text of the last heading of any level: it names a diagram without a title. */
    let heading = '';

    const visit = async (node: Element, inItem = false): Promise<Element> => {
      const { properties, tagName } = node;
      const className = classes(node);

      if (tagName === 'picture') {
        const themed = themePicture(node);
        if (themed) return visit(themed);
      }
      if (tagName === 'ul' && !inItem) linkList(node, isExternal);
      if (tagName === 'img') {
        const theme = /#gh-(dark|light)-mode-only$/.exec(String(properties.src ?? ''))?.[1];
        if (theme) properties.className = [`only-${theme}`];
        await completeImage(node, options, file);
      }
      for (const key of ['href', 'src', 'poster'] as const) {
        const value = properties[key];
        if (typeof value === 'string') properties[key] = addressOf(value);
      }

      // The arrow and its spoken text come from CSS, so the text of the post stays as it was written.
      if (tagName === 'a' && isExternal(String(properties.href ?? ''))) {
        properties.target = '_blank';
        properties.rel = ['noopener'];
      }

      const alert = className.find((c) => c.startsWith('markdown-alert-') && c !== 'markdown-alert-title');
      if (className.includes('markdown-alert') && alert) {
        const kind = alert.slice('markdown-alert-'.length) as keyof Labels['alerts'];
        const title = node.children.find(
          (c): c is Element => c.type === 'element' && classes(c).includes('markdown-alert-title'),
        );
        if (title && kind in ui.alerts) {
          title.children = [
            ...title.children.filter((c) => c.type === 'element' && c.tagName === 'svg'),
            text(ui.alerts[kind]),
          ];
        }
      }

      const id = String(properties.id ?? '');
      if (/^h[2-6]$/.test(tagName)) heading = textOf(node).trim();
      if (id === 'footnote-label') {
        node.children = [text(ui.footnotes)];
        properties.className = ['fn-title'];
      } else if ((tagName === 'h2' || tagName === 'h3') && id) {
        const label = textOf(node).trim();
        if (tagName === 'h2') parent = id;
        toc.push({ depth: tagName === 'h2' ? 2 : 3, id, text: label, parent });
        node.children.push(el('a', { className: ['anchor'], href: `#${id}`, ariaLabel: `# ${label}` }, [text('#')]));
      }
      if ('dataFootnoteBackref' in properties) properties.ariaLabel = ui.footnoteBack;

      if (tagName === 'pre') {
        const code = node.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
        return code ? codeFigure(code, ui, heading) : node;
      }
      await visitChildren(node, inItem || tagName === 'li');
      if (tagName === 'table') {
        return el('div', { className: ['table-wrap'], tabIndex: 0, role: 'region', ariaLabel: ui.table }, [node]);
      }
      return node;
    };

    const visitChildren = async (node: Root | Element, inItem = false): Promise<void> => {
      const out: RootContent[] = [];
      for (const child of node.children) {
        if (child.type === 'element') out.push(await visit(child, inItem));
        else if (child.type === 'text' && DATE.test(child.value)) {
          // A date must not break at its hyphens.
          for (const part of child.value.split(DATE)) {
            if (part) out.push(DATE.test(part) ? el('span', { className: ['nb'] }, [text(part)]) : text(part));
          }
        } else out.push(child);
      }
      node.children = out as typeof node.children;
    };

    const paragraph = tree.children.find(
      (c): c is Element => c.type === 'element' && c.tagName === 'p' && textOf(c).trim() !== '',
    );
    const firstText = textOf(paragraph ?? { type: 'root', children: tree.children })
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400);

    // The title is the h1 of the page. Some old posts use h1 for their sections: move all down a level.
    const demote = (node: Root | Element, change: boolean): boolean => {
      let found = false;
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        if (child.tagName === 'h1') found = true;
        if (change && /^h[1-5]$/.test(child.tagName) && child.properties.id !== 'footnote-label') {
          child.tagName = `h${Number(child.tagName[1]) + 1}`;
        }
        if (demote(child, change)) found = true;
      }
      return found;
    };
    if (demote(tree, false)) demote(tree, true);

    await visitChildren(tree);

    const info: RenderInfo = { toc, firstText };
    const astro = file.data.astro as { frontmatter: Record<string, unknown> } | undefined;
    if (astro) astro.frontmatter.render = info;
  };
}
