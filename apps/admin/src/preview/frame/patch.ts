// Puts new HTML into the page, and touches only the blocks that changed: images do not blink,
// diagrams are not drawn again and an open <details> stays open.
const keys = new WeakMap<Node, string>();

const serialize = (node: Node): string =>
  node instanceof Element ? node.outerHTML.replace(/ data-line(?:-end)?="\d+"/g, '') : `${node.nodeType}:${node.textContent}`;

/** Lines move whenever one is added above. */
export function copyLines(from: Element, to: Element): void {
  const all = (root: Element): Element[] => [root, ...root.querySelectorAll('[data-line]')];
  const target = all(to);
  all(from).forEach((source, i) => {
    for (const name of ['data-line', 'data-line-end']) {
      const value = source.getAttribute(name);
      if (value !== null) target[i]?.setAttribute(name, value);
    }
  });
}

/** `standIn` counts as `node` from now on, while it takes its place. */
export function adopt(standIn: Node, node: Node): void {
  const key = keys.get(node);
  if (key !== undefined) keys.set(standIn, key);
}

/**
 * Nothing of this is needed in a post, and some of it would lead the frame away from the preview.
 * What keeps the editor safe is the sandbox and the CSP of the frame, not this list.
 */
const UNWANTED = 'script,meta,base,link,object,embed,frame,frameset';

export interface Patched {
  added: Node[];
  /** Diagrams that the new ones replace, in order: shown until the new ones are drawn */
  removed: Element[];
}

/** `prepare` gets the new blocks before they are shown, while their images are not loading yet. */
export function patch(target: Element, html: string, prepare: (content: DocumentFragment) => void): Patched {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const element of template.content.querySelectorAll(UNWANTED)) element.remove();
  const next = [...template.content.childNodes];
  const now = [...target.childNodes];
  for (const node of next) keys.set(node, serialize(node));
  const isSame = (a: Node | undefined, b: Node | undefined): boolean => !!a && !!b && keys.get(a) === keys.get(b);

  let start = 0;
  while (isSame(now[start], next[start])) start++;
  let end = 0;
  while (end < Math.min(now.length, next.length) - start && isSame(now.at(-1 - end), next.at(-1 - end))) end++;

  const keep = (old: Node | undefined, fresh: Node | undefined): void => {
    if (old instanceof Element && fresh instanceof Element) copyLines(fresh, old);
  };
  for (let i = 0; i < start; i++) keep(now[i], next[i]);
  for (let i = 1; i <= end; i++) keep(now.at(-i), next.at(-i));

  const added = next.slice(start, next.length - end);
  const gone = now.slice(start, now.length - end);
  const fragment = document.createDocumentFragment();
  const holder = template.content;
  holder.replaceChildren(...added);
  prepare(holder);
  fragment.append(...added);
  target.insertBefore(fragment, now[now.length - end] ?? null);
  for (const node of gone) target.removeChild(node);
  return { added, removed: gone.filter((node) => node instanceof Element) };
}
