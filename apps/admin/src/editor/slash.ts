// The `/` menu: at the start of a line or after a space, never in code or addresses.
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { whenSettled } from './composition.ts';
import { INSERTS, type Insert } from './inserts.ts';
import { search } from './search.ts';

const COMMAND = /(?:^|\s)(\/[^\s/]*)$/;

const isText = (state: EditorState, at: number): boolean => {
  // On a slow or busy machine the tree may not reach the cursor yet, and code would pass for text.
  const tree = ensureSyntaxTree(state, state.doc.lineAt(at).to, 200) ?? syntaxTree(state);
  for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
    if (/Code|URL|HTML|Comment/.test(node.name)) return false;
  }
  return true;
};

/** The command before the cursor: where it starts and what is typed of it */
export function slashCommand(state: EditorState, at: number): { from: number; query: string } | undefined {
  const line = state.doc.lineAt(at);
  const found = COMMAND.exec(line.text.slice(0, at - line.from))?.[1];
  if (found === undefined) return undefined;
  const from = at - found.length;
  return isText(state, from) ? { from, query: found.slice(1) } : undefined;
}

export const findInserts = (query: string): Insert[] => search(query, INSERTS, (insert) => [insert.label, ...insert.names]);

export function slashMenu(run: (view: EditorView, insert: Insert) => void): Extension {
  const apply = (insert: Insert) => (view: EditorView) => {
    // A click can come in the middle of a syllable.
    whenSettled(view, () => {
      const at = view.state.selection.main.head;
      const command = slashCommand(view.state, at);
      if (command) view.dispatch({ changes: { from: command.from, to: at }, userEvent: 'delete' });
      run(view, insert);
    });
  };
  const source = ({ state, pos }: CompletionContext): CompletionResult | null => {
    const command = slashCommand(state, pos);
    if (!command) return null;
    const found = findInserts(command.query);
    if (!found.length) return null;
    const options = found.map((insert): Completion => ({ label: insert.label, detail: insert.hint, apply: apply(insert) }));
    return { from: command.from, options, filter: false };
  };
  return autocompletion({ override: [source], icons: false, interactionDelay: 0, maxRenderedOptions: 40 });
}
