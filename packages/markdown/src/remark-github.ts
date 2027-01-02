import { nameToEmoji } from 'gemoji';
import type { Nodes, Parents, Root } from 'mdast';
import type { VFile } from 'vfile';

// What GitHub does beyond the GFM specification: `:rocket:`, the rules for `$`, and no active HTML.

/** Not inside a time, a path or `a:b:c` */
const EMOJI = /(?<![\w:/]):([+\w-]+):(?![\w:])/g;
/** The tags of the "Disallowed Raw HTML" extension. `iframe` stays allowed, for videos. */
const DISALLOWED = /<(?=\/?(?:title|textarea|style|xmp|noembed|noframes|script|plaintext)\b)/gi;

const withEmoji = (value: string): string =>
  value.replace(EMOJI, (code: string, name: string) => (Object.hasOwn(nameToEmoji, name) ? (nameToEmoji[name] ?? code) : code));

/** In `$5 and $10` the dollars are prices: a formula has no space inside its `$` and no digit or letter outside. */
function isFormula(source: string, start: number, end: number): boolean {
  const written = source.slice(start, end);
  if (written.startsWith('$$')) return true;
  return !/^\$\s|\s\$$/.test(written) && !/[A-Za-z0-9]/.test(source[start - 1] ?? '') && !/[A-Za-z0-9]/.test(source[end] ?? '');
}

export function remarkGitHub() {
  return (tree: Root, file: VFile): void => {
    const source = String(file);
    const visit = (node: Nodes, parent?: Parents): void => {
      if (node.type === 'text') node.value = withEmoji(node.value);
      else if (node.type === 'html') node.value = node.value.replace(DISALLOWED, '&lt;');
      else if (node.type === 'inlineMath' && parent) {
        const start = node.position?.start.offset ?? 0;
        const end = node.position?.end.offset ?? 0;
        const written = source.slice(start, end);
        if (!isFormula(source, start, end)) {
          parent.children.splice(parent.children.indexOf(node as never), 1, { type: 'text', value: written } as never);
          return;
        }
        // $`x`$ is for formulas with characters that markdown would take
        const quoted = /^\$`(.*)`\$$/s.exec(written)?.[1];
        if (quoted !== undefined) {
          node.value = quoted;
          node.data = { ...node.data, hChildren: [{ type: 'text', value: quoted }] };
        }
        // $$x$$ within a line is a block on GitHub too
        if (written.startsWith('$$')) {
          node.data = { ...node.data, hProperties: { className: ['language-math', 'math-display'] } };
        }
      }
      if ('children' in node) for (const child of [...node.children]) visit(child, node);
    };
    visit(tree);
  };
}
