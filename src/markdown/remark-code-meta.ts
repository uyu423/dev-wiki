import type { Nodes, Root } from 'mdast';

/** rehype-raw drops the text behind the language of a code fence, so carry it as an attribute. */
export function remarkCodeMeta() {
  return (tree: Root): void => {
    const walk = (node: Nodes): void => {
      if (node.type === 'code' && node.meta) {
        node.data = { ...node.data, hProperties: { dataMeta: node.meta } };
      }
      if ('children' in node) for (const child of node.children) walk(child);
    };
    walk(tree);
  };
}
