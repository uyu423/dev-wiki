// Loads the slices of the web fonts that the text needs. A browser does this by itself for a page with an
// origin. This one has none, and fonts are only served to it with CORS headers, so the editor sends the files.
import type { FontFace as Slice } from '../protocol.ts';

const CODE = /U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/gi;

/** family -> weight -> character -> file */
let index = new Map<string, Map<number, Map<number, string>>>();
let slices = new Map<string, Slice>();
const asked = new Set<string>();
const waiting = new Map<string, { promise: Promise<void>; done: () => void }>();

export function setFaces(faces: Slice[]): void {
  slices = new Map(faces.map((face) => [face.url, face]));
  index = new Map();
  for (const { family, weight, range, url } of faces) {
    const weights = index.get(family) ?? new Map<number, Map<number, string>>();
    index.set(family, weights);
    const characters = weights.get(Number(weight)) ?? new Map<number, string>();
    weights.set(Number(weight), characters);
    for (const [, from = '', to] of range.matchAll(CODE)) {
      const last = parseInt(to ?? from.replaceAll('?', 'F'), 16);
      for (let code = parseInt(from.replaceAll('?', '0'), 16); code <= last; code++) characters.set(code, url);
    }
  }
}

const unquoted = (name: string): string => name.trim().replace(/^["']|["']$/g, '');

function filesFor(text: string, families: string, weight: number, into: Set<string>): void {
  const known = families.split(',').flatMap((name) => {
    const weights = index.get(unquoted(name));
    if (!weights) return [];
    const nearest = [...weights.keys()].sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight))[0];
    return nearest === undefined ? [] : [weights.get(nearest)!];
  });
  if (!known.length) return;
  for (const character of new Set(text)) {
    const code = character.codePointAt(0)!;
    const url = known.find((characters) => characters.has(code))?.get(code);
    if (url) into.add(url);
  }
}

/** The files for the text below these nodes. Asks the editor for those that are not here yet. */
export function needFonts(nodes: Iterable<Node>, ask: (urls: string[]) => void): Promise<unknown> {
  const urls = new Set<string>();
  const body = getComputedStyle(document.body).fontFamily;
  for (const root of nodes) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      const text = node.nodeValue ?? '';
      if (!element || !text.trim()) continue;
      const style = getComputedStyle(element);
      filesFor(text, style.fontFamily, Number(style.fontWeight), urls);
      // The source of a diagram is set in the code font, its drawing in that of the page
      if (element.matches('.mermaid-src')) for (const weight of [400, 700]) filesFor(text, body, weight, urls);
    }
  }
  const fresh = [...urls].filter((url) => !asked.has(url));
  for (const url of fresh) {
    asked.add(url);
    let done = (): void => undefined;
    const promise = new Promise<void>((resolve) => (done = resolve));
    waiting.set(url, { promise, done });
  }
  if (fresh.length) ask(fresh);
  return Promise.all([...urls].map((url) => waiting.get(url)?.promise));
}

export function addFont(url: string, data: ArrayBuffer): void {
  const slice = slices.get(url);
  if (slice && data.byteLength) {
    const face = new FontFace(slice.family, data, { weight: slice.weight, unicodeRange: slice.range });
    document.fonts.add(face);
  }
  waiting.get(url)?.done();
}
