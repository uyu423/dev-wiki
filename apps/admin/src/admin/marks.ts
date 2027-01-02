// Places in the text that somebody has to look at. They move along with every change around them.
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { Mark } from './drafts.ts';

export const setMarks = StateEffect.define<Mark[]>();
/** The one that is being looked at */
export const setCurrent = StateEffect.define<string | undefined>();

interface Marks {
  list: Mark[];
  current: string | undefined;
  shown: DecorationSet;
}

const look = (list: Mark[], current: string | undefined): DecorationSet =>
  Decoration.set(
    list
      .filter(({ from, to, doubt, spot }) => to > from && (doubt || spot))
      .map(({ id, from, to, doubt }) => Decoration.mark({ class: `cm-${doubt ? 'doubt' : 'spot'}${id === current ? ' cm-now' : ''}` }).range(from, to)),
    true,
  );

const field = StateField.define<Marks>({
  create: () => ({ list: [], current: undefined, shown: Decoration.none }),
  update(old, transaction) {
    let { list, current } = old;
    if (transaction.docChanged) {
      const { changes } = transaction;
      list = list
        // What is written at the edge does not belong to it.
        .map((mark) => (mark.from === mark.to ? { ...mark, from: changes.mapPos(mark.from, 1), to: changes.mapPos(mark.to, 1) } : { ...mark, from: changes.mapPos(mark.from, 1), to: changes.mapPos(mark.to, -1) }))
        .map((mark) => (mark.to < mark.from ? { ...mark, to: mark.from } : mark))
        // A doubtful sentence that was removed is settled.
        .filter(({ from, to, doubt }) => !doubt || to > from);
    }
    for (const effect of transaction.effects) {
      if (effect.is(setMarks)) list = effect.value;
      if (effect.is(setCurrent)) current = effect.value;
    }
    if (list === old.list && current === old.current) return old;
    return { list, current, shown: look(list, current) };
  },
  provide: (of) => EditorView.decorations.from(of, ({ shown }) => shown),
});

export const marksOf = (state: EditorState): Mark[] => state.field(field, false)?.list ?? [];

/** `changed` hears of every other list of marks, and of another selection. */
export const markField = (start: Mark[], changed: (view: EditorView) => void): Extension => [
  field.init((state) => {
    const list = start.filter(({ to }) => to <= state.doc.length);
    return { list, current: undefined, shown: look(list, undefined) };
  }),
  EditorView.updateListener.of((update) => {
    if (update.selectionSet || update.startState.field(field) !== update.state.field(field)) changed(update.view);
  }),
];

/**
 * The change that puts another text in the place of a mark. Whole lines come and go with their line end,
 * because an empty side of a conflict has no line at all.
 */
export function replaceMark(state: EditorState, { from, to }: Mark, insert: string): { from: number; to: number; insert: string; at: [number, number] } {
  const size = state.doc.length;
  if (from === to && insert) {
    const isEnd = from === size;
    return isEnd ? { from, to, insert: `\n${insert}`, at: [from + 1, from + 1 + insert.length] } : { from, to, insert: `${insert}\n`, at: [from, from + insert.length] };
  }
  if (from !== to && !insert) {
    if (to < size) return { from, to: to + 1, insert, at: [from, from] };
    return { from: Math.max(0, from - 1), to, insert, at: [Math.max(0, from - 1), Math.max(0, from - 1)] };
  }
  return { from, to, insert, at: [from, from + insert.length] };
}
