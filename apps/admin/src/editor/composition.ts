// While a Hangul syllable is being put together, the input method owns the text around the cursor. A change of the
// document in that moment breaks the syllable or doubles it, so every change that is not typing goes through here.
import type { EditorView } from '@codemirror/view';

export const isComposing = (view: EditorView): boolean => view.compositionStarted || view.composing;

/** Runs `change` now, or ends the composition first and runs it when CodeMirror has read the finished syllable. */
export function whenSettled(view: EditorView, change: () => void): void {
  if (!isComposing(view)) {
    change();
    return;
  }
  let isDone = false;
  const run = (): void => {
    if (isDone) return;
    isDone = true;
    change();
  };
  // CodeMirror reads the last change of a composition within 50 ms after its end.
  view.contentDOM.addEventListener('compositionend', () => setTimeout(run, 60), { once: true });
  // Some systems report no end when there was nothing left to finish.
  setTimeout(run, 400);
  // Losing the focus makes the input method hand over what it has.
  view.contentDOM.blur();
  view.focus();
}
