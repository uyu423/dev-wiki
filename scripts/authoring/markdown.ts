// What the checks need to know about a markdown body, with the line of each thing in the file.
import GithubSlugger from 'github-slugger';
import type { Nodes, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

export interface Link {
  url: string;
  line: number;
  /** Text of a link, alt text of an image */
  text: string;
}

export interface Code {
  lang: string;
  value: string;
  line: number;
  end: number;
  fenced: boolean;
  closed: boolean;
}

export interface Heading {
  depth: number;
  text: string;
  line: number;
}

/** A paragraph, list item or table cell: where the running text is */
export interface Prose {
  line: number;
  text: string;
  links: { url: string; text: string; line: number; at: number }[];
  /** Text of the heading above */
  section: string;
}

export interface Markdown {
  links: Link[];
  images: Link[];
  code: Code[];
  headings: Heading[];
  /** Everything a `#fragment` can lead to */
  anchors: Set<string>;
  prose: Prose[];
  /** The lines of the body with code blanked out, for checks of the syntax */
  textLines: string[];
  /** Lines of the file that `<!-- post-check-allow: … -->` covers, by rule */
  allowed: Map<string, Set<number>>;
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

const attribute = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return found ? (found[1] ?? found[2] ?? found[3]) : undefined;
};

/** The text of a node as the site shows it in a heading: without HTML tags and images. */
function textOf(node: Nodes): string {
  if (node.type === 'html' || node.type === 'image' || node.type === 'imageReference') return '';
  if ('value' in node) return node.value;
  if (node.type === 'break') return '\n';
  return 'children' in node ? node.children.map(textOf).join('') : '';
}

/** A fence is closed when the last line of the block is a fence of the same kind, at least as long. */
function isClosed(block: string): boolean {
  const lines = block.split('\n');
  const open = /^\s*(`{3,}|~{3,})/.exec(lines[0] ?? '')?.[1];
  const last = lines.length > 1 ? /^[\s>]*(`{3,}|~{3,})\s*$/.exec(lines.at(-1) ?? '')?.[1] : undefined;
  return !!open && !!last && last[0] === open[0] && last.length >= open.length;
}

const ALLOW = /<!--\s*post-check-allow:\s*([\w, -]+?)\s*-->/g;

export function analyze(body: string, offset = 0): Markdown {
  const tree = parser.parse(body) as Root;
  const result: Markdown = {
    links: [],
    images: [],
    code: [],
    headings: [],
    anchors: new Set(),
    prose: [],
    textLines: [],
    allowed: new Map(),
  };
  const slugger = new GithubSlugger();
  const blocks: { start: number; end: number }[] = [];
  const masked: [number, number][] = [];
  const definitions = new Map<string, string>();
  let section = '';

  const collect = (node: Nodes): void => {
    if (node.type === 'definition') definitions.set(node.identifier, node.url);
    if ('children' in node) node.children.forEach(collect);
  };
  collect(tree);

  const lineOf = (node: Nodes): number => (node.position?.start.line ?? 1) + offset;

  const html = (value: string, line: number): void => {
    // Comments may hold examples.
    const visible = value.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
    for (const match of visible.matchAll(/<(a|img|h[1-6]|[a-z][\w-]*)\b([^>]*)>/gi)) {
      const [, tag = '', attributes = ''] = match;
      const at = line + visible.slice(0, match.index).split('\n').length - 1;
      const id = attribute(attributes, 'id') ?? (tag === 'a' ? attribute(attributes, 'name') : undefined);
      if (id) result.anchors.add(id);
      const href = tag.toLowerCase() === 'a' ? attribute(attributes, 'href') : undefined;
      if (href !== undefined) result.links.push({ url: href, line: at, text: '' });
      if (tag.toLowerCase() === 'img') {
        result.images.push({ url: attribute(attributes, 'src') ?? '', line: at, text: attribute(attributes, 'alt') ?? '' });
      }
      if (tag.toLowerCase() === 'h1') result.headings.push({ depth: 1, text: '', line: at });
    }
  };

  const walk = (node: Nodes, prose: Prose | undefined): void => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type !== 'root' && node.position) {
      blocks.push({ start: lineOf(node), end: node.position.end.line + offset });
    }
    if (node.type === 'code' || node.type === 'inlineCode') {
      if (start !== undefined && end !== undefined) masked.push([start, end]);
    }

    switch (node.type) {
      case 'code': {
        const block = body.slice(start, end);
        const fenced = /^\s*(```|~~~)/.test(block);
        result.code.push({
          lang: node.lang ?? '',
          value: node.value,
          line: lineOf(node),
          end: (node.position?.end.line ?? 1) + offset,
          fenced,
          closed: !fenced || isClosed(block),
        });
        break;
      }
      case 'heading': {
        const text = textOf(node);
        section = text.trim();
        result.headings.push({ depth: node.depth, text: section, line: lineOf(node) });
        result.anchors.add(slugger.slug(text));
        break;
      }
      case 'link':
      case 'linkReference': {
        const url = node.type === 'link' ? node.url : (definitions.get(node.identifier) ?? '');
        const text = textOf(node);
        result.links.push({ url, line: lineOf(node), text });
        if (prose) {
          const at = prose.text.length;
          prose.links.push({ url, text, line: lineOf(node), at });
        }
        break;
      }
      case 'image':
      case 'imageReference': {
        const url = node.type === 'image' ? node.url : (definitions.get(node.identifier) ?? '');
        result.images.push({ url, line: lineOf(node), text: node.alt ?? '' });
        break;
      }
      case 'footnoteDefinition':
        // Ids as the site writes them, see `clobberPrefix` in packages/markdown/src/processor.ts.
        result.anchors.add(`fn-${node.identifier}`).add(`fnref-${node.identifier}`).add('footnote-label');
        break;
      case 'html':
        html(node.value, lineOf(node));
        for (const [, rules = ''] of node.value.matchAll(ALLOW)) {
          const from = lineOf(node);
          for (const rule of rules.split(/[\s,]+/).filter(Boolean)) {
            const lines = result.allowed.get(rule) ?? new Set<number>();
            result.allowed.set(rule, lines.add(from).add(-from));
          }
        }
        break;
      case 'text':
        if (prose) prose.text += node.value;
        break;
    }

    if (node.type === 'paragraph' || node.type === 'tableCell') {
      prose = { line: lineOf(node), text: '', links: [], section };
      result.prose.push(prose);
    }
    if ('children' in node) for (const child of node.children) walk(child, prose);
  };
  walk(tree, undefined);

  // A comment covers its own line and the whole block that follows it. `-line` marks its place.
  for (const lines of result.allowed.values()) {
    for (const mark of [...lines].filter((n) => n < 0)) {
      lines.delete(mark);
      const next = blocks.filter((b) => b.start > -mark).sort((a, b) => a.start - b.start || b.end - a.end)[0];
      for (let n = next?.start ?? 0; next && n <= next.end; n++) lines.add(n);
    }
  }

  const chars = body.split('');
  for (const [start, end] of masked) {
    for (let i = start; i < end; i++) if (chars[i] !== '\n') chars[i] = ' ';
  }
  result.textLines = chars.join('').split('\n');
  return result;
}
