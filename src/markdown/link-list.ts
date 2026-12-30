import type { Element, ElementContent } from 'hast';
import { isExternal } from '../lib/urls.ts';

// A list of links is shown as rows that can be clicked as a whole. Two ways to write it:
//   - [Title](address): short note         every item is a link, with or without a note
//   - [Title*short note*](address)         the form of the old Wiki.js, with {.links-list} below the list
const MARKER = /\s*\{\.links-list\}\s*$/;
/** A longer text behind the link is a sentence of its own, not a note */
const MAX_NOTE = 160;

const isBlank = (node: ElementContent): boolean => node.type === 'comment' || (node.type === 'text' && !node.value.trim());
const isElement = (node: ElementContent | undefined, tag?: string): node is Element =>
  node?.type === 'element' && (!tag || node.tagName === tag);
const plain = (node: ElementContent): string => {
  if (node.type === 'text') return node.value;
  return 'children' in node ? node.children.map(plain).join('') : '';
};

function trimBlank(nodes: ElementContent[]): ElementContent[] {
  const from = nodes.findIndex((c) => !isBlank(c));
  const to = nodes.findLastIndex((c) => !isBlank(c));
  return from < 0 ? [] : nodes.slice(from, to + 1);
}

/** The content of an item, without the paragraph that a blank line between the items brings */
function contentOf(item: Element): ElementContent[] {
  const parts = trimBlank(item.children);
  return parts.length === 1 && isElement(parts[0], 'p') ? trimBlank(parts[0].children) : parts;
}

/** Takes `{.links-list}` off the end of the last item. Markdown reads it as a part of that item. */
function takeMarker(last: Element): boolean {
  let holder = last;
  for (;;) {
    const node = holder.children.findLast((c) => !isBlank(c));
    if (isElement(node)) holder = node;
    else if (node?.type === 'text' && MARKER.test(node.value)) {
      node.value = node.value.replace(MARKER, '');
      if (!node.value) holder.children = holder.children.filter((c) => c !== node);
      return true;
    } else return false;
  }
}

interface Row {
  link: Element;
  note: ElementContent[];
}

function readRow(item: Element, marked: boolean): Row | undefined {
  const [link, ...others] = contentOf(item);
  // An address written out in the note became a link of its own. The row is the link already.
  const rest = others.map((c): ElementContent => {
    const address = isElement(c, 'a') ? plain(c) : '';
    return /^(?:https?:\/\/|www\.)\S+$/.test(address) ? { type: 'text', value: address } : c;
  });
  if (!isElement(link, 'a') || !link.properties.href) return undefined;
  const [first] = rest;
  if (!first) {
    const note = link.children.at(-1);
    if (marked && link.children.length > 1 && isElement(note, 'em')) {
      return { link: { ...link, children: link.children.slice(0, -1) }, note: note.children };
    }
    return { link, note: [] };
  }
  if (first.type !== 'text' || !/^\s*:\s/.test(first.value)) return undefined;
  const simple = (c: ElementContent) => c.type === 'text' || isElement(c, 'br') || isElement(c, 'code') || isElement(c, 'em') || isElement(c, 'strong');
  if (!rest.every(simple) || rest.map(plain).join('').length > MAX_NOTE) return undefined;
  return { link, note: [{ type: 'text', value: first.value.replace(/^\s*:\s+/, '') }, ...rest.slice(1)] };
}

/** Changes the list in place if it is a list of links. */
export function linkList(list: Element, origin: string): void {
  const items = list.children.filter((c): c is Element => isElement(c, 'li'));
  const last = items.at(-1);
  if (!last) return;
  const marked = takeMarker(last);
  const rows = items.map((item) => ({ item, row: readRow(item, marked) }));
  const isRow = (x: { item: Element; row: Row | undefined }): x is { item: Element; row: Row } => x.row !== undefined;
  if (!rows.every(isRow)) return;
  // A table of contents within the page stays a plain list
  if (!marked && rows.every(({ row }) => String(row.link.properties.href).startsWith('#'))) return;

  list.properties.className = ['links'];
  for (const { item, row } of rows) {
    const children: ElementContent[] = [row.link];
    if (row.note.length) children.push({ type: 'element', tagName: 'span', properties: { className: ['note'] }, children: row.note });
    if (isExternal(String(row.link.properties.href), origin)) item.properties.className = ['out'];
    item.children = [{ type: 'element', tagName: 'div', properties: {}, children }];
  }
}
