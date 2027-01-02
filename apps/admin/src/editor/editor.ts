// CodeMirror, set up for the posts of the wiki.
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { progress } from '../preview/places.ts';
import type { Place } from '../preview/protocol.ts';
import { isComposing, whenSettled } from './composition.ts';
import { link, wrap, type Change, type Dialog, type Insert } from './inserts.ts';
import { slashMenu } from './slash.ts';

export interface EditorEvents {
  changed: () => void;
  scrolled: () => void;
  dialog: (dialog: Dialog) => void;
  /** Files that were pasted, or dropped at a place in the text */
  files: (files: File[], at: number) => void;
}

// Colour means category in the wiki, so the source is told apart by weight and grey only.
const look = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.monospace, backgroundColor: 'var(--code-inline)' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.meta, tags.comment, tags.labelName], color: 'var(--muted)' },
  { tag: tags.url, color: 'var(--muted)', textDecoration: 'underline', textDecorationColor: 'var(--link-line)' },
]);

/** Text in Korean for the search panel */
const PHRASES = {
  Find: '찾기', Replace: '바꾸기', next: '다음', previous: '이전', all: '모두 선택', 'match case': '대소문자', regexp: '정규식', 'by word': '단어',
  replace: '바꾸기', 'replace all': '모두 바꾸기', close: '닫기', 'current match': '지금 찾은 곳', 'replaced $ matches': '$곳을 바꿨습니다',
  'replaced match on line $': '$행을 바꿨습니다', 'on line': '행:', Completions: '넣을 것',
};

export const apply = (view: EditorView, change: Change): void =>
  whenSettled(view, () => {
    view.dispatch(view.state.update(change(view.state)));
    view.focus();
  });

export const runInsert = (view: EditorView, { change }: Insert, dialog: (name: Dialog) => void): void => {
  if (typeof change === 'string') dialog(change);
  else apply(view, change);
};

/** By the place of the key: with a Korean keyboard the letter may be `ㅠ` */
const KEYS: Record<string, Change | Dialog> = { KeyB: wrap('**'), KeyI: wrap('*'), KeyE: wrap('`'), KeyK: link };

const imagesOf = (data: DataTransfer | null): File[] => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));

export function createEditor(parent: HTMLElement, doc: string, events: EditorEvents): EditorView {
  const view = new EditorView({ parent, state: createState(doc, events) });
  // Before CodeMirror, which ignores every key during a composition: `안녕` and then bold is one movement.
  view.contentDOM.addEventListener(
    'keydown',
    (event) => {
      const isMac = /Mac|iP/.test(navigator.platform);
      if (!(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) || event.altKey) return;
      const command = event.code === 'KeyK' && event.shiftKey ? 'post-link' : event.shiftKey ? undefined : KEYS[event.code];
      if (!command) return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof command === 'string') whenSettled(view, () => events.dialog(command));
      else apply(view, command);
    },
    { capture: true },
  );
  view.scrollDOM.addEventListener('scroll', () => events.scrolled(), { passive: true });
  return view;
}

export function createState(doc: string, events: EditorEvents): EditorState {
  const extensions: Extension[] = [
    slashMenu((view, insert) => runInsert(view, insert, events.dialog)),
    history(),
    // No drawSelection: the cursor and the selection of the system are the ones that input methods know.
    EditorView.lineWrapping,
    lineNumbers(),
    highlightActiveLineGutter(),
    EditorState.phrases.of(PHRASES),
    search({ top: true }),
    keymap.of([indentWithTab, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
    markdown({ base: markdownLanguage, completeHTMLTags: false }),
    syntaxHighlighting(look),
    placeholder('본문을 쓰세요. 줄 처음이나 빈칸 뒤에서 /를 누르면 넣을 것을 고릅니다.'),
    EditorView.contentAttributes.of({ 'aria-label': '본문', lang: 'ko', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) events.changed();
    }),
    EditorView.domEventHandlers({
      paste(event, view) {
        // Word processors put a picture of the text beside the text.
        if (event.clipboardData?.types.includes('text/plain')) return false;
        const files = imagesOf(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        events.files(files, view.state.selection.main.head);
        return true;
      },
      drop(event, view) {
        const files = imagesOf(event.dataTransfer);
        if (!files.length) return false;
        event.preventDefault();
        events.files(files, view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head);
        return true;
      },
    }),
  ];
  return EditorState.create({ doc, extensions });
}

export const openSearch = (view: EditorView): void => {
  if (!isComposing(view)) openSearchPanel(view);
};

// ---- Places, for scrolling together with the preview ----

/** Where the editor is: the line at the same part of the pane as the part of the way that is scrolled */
export function placeOf(view: EditorView): Place {
  const { scrollTop, clientHeight, scrollHeight } = view.scrollDOM;
  const ratio = progress(scrollTop, clientHeight, scrollHeight);
  const y = scrollTop + ratio * clientHeight - view.documentPadding.top;
  const line = view.lineBlockAtHeight(y);
  const part = line.height ? Math.min(1, Math.max(0, (y - line.top) / line.height)) : 0;
  return { line: view.state.doc.lineAt(line.from).number + part, ratio };
}

export function placeOfCursor(view: EditorView): Place {
  const { head } = view.state.selection.main;
  const { scrollTop, clientHeight } = view.scrollDOM;
  const y = view.lineBlockAt(head).top + view.documentPadding.top - scrollTop;
  return { line: view.state.doc.lineAt(head).number, ratio: Math.min(0.9, Math.max(0.1, y / clientHeight)) };
}

let latest = 0;
export function scrollToPlace(view: EditorView, { line, ratio }: Place): void {
  const id = ++latest;
  const number = Math.min(view.state.doc.lines, Math.max(1, Math.floor(line)));
  const target = (): number => {
    if (line <= 1) return 0; // with the space above the first line
    const block = view.lineBlockAt(view.state.doc.line(number).from);
    return block.top + (line - number) * block.height + view.documentPadding.top - ratio * view.scrollDOM.clientHeight;
  };
  view.scrollDOM.scrollTop = target();
  // Lines that were not on the screen have an estimated height until CodeMirror has drawn them, one frame later.
  let calm = 0;
  const settle = (frames: number): void => {
    if (id !== latest || !view.dom.isConnected) return;
    const top = target();
    calm = Math.abs(view.scrollDOM.scrollTop - top) < 2 ? calm + 1 : 0;
    if (!calm) view.scrollDOM.scrollTop = top;
    if (calm < 2 && frames > 1) requestAnimationFrame(() => settle(frames - 1));
  };
  requestAnimationFrame(() => settle(8));
}
