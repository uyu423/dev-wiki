// The editor and its preview as one: what App.tsx and the screens of the admin have in common. Where the text is kept
// is the business of the caller.
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { categoryName } from '../../../../src/data/categories.ts';
import { ancestry, folderOf } from '../../../../src/lib/site-index.ts';
import { readingMinutes } from '../../../../src/lib/text.ts';
import { whenSettled } from '../editor/composition.ts';
import { createEditor, createState, placeOf, placeOfCursor, scrollToPlace, type EditorEvents } from '../editor/editor.ts';
import type { Dialog } from '../editor/inserts.ts';
import { imageMarkdown, type ReadyImage } from '../post/images.ts';
import { categoryOf, EMPTY, isEmpty, type Draft, type Meta } from '../post/post-file.ts';
import type { StoredImage } from '../post/store.ts';
import { Preview } from '../preview/client.ts';
import type { PageHead } from '../preview/protocol.ts';
import type { WikiData } from '../wiki-data.ts';
import { recall, remember } from './settings.ts';
import { startTheme } from './theme.ts';

const SAVE_DELAY = 500;

export type SaveState = { kind: 'none' } | { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'failed' } | { kind: 'elsewhere' };
export type OpenDialog = { kind: 'post-link' } | { kind: 'images'; files: File[]; done: number; at: number };
export type Pane = 'edit' | 'preview';

/** Where the text lives. Read once: the same functions have to do for as long as the editor is there. */
export interface Keeper {
  start: { draft: Draft; savedAt: number } | undefined;
  data: () => Promise<WikiData>;
  /** Gives the time. Throws when the text cannot be kept. */
  save: (draft: Draft) => number;
  onOtherWindow: (changed: () => void) => () => void;
  loadImages: () => Promise<StoredImage[]>;
  saveImage: (image: StoredImage) => Promise<unknown>;
  clearImages: () => Promise<unknown>;
  extensions?: Extension;
  /** False when something else gets the focus first */
  takesFocus?: boolean;
}

const headOf = (meta: Meta): PageHead => ({
  title: meta.title,
  description: meta.description,
  tags: meta.tags,
  folders: ancestry(folderOf(meta.path)).map((folder) => categoryName(folder, meta.lang)),
  category: categoryOf(meta),
});
const metaOf = ({ lang, path, title, description, tags }: Meta): Meta => ({ lang, path, title, description, tags });

const EMPTY_DATA: WikiData = { posts: [], tags: {}, sizes: {} };

export interface Editing {
  meta: Meta;
  tagText: string;
  save: SaveState;
  facts: { characters: number; minutes: number; isEmpty: boolean };
  data: WikiData;
  images: StoredImage[];
  /** Of the preview or a file, in words; empty without one */
  problem: string;
  setProblem: (text: string) => void;
  isSynced: boolean;
  flipSync: () => void;
  open: OpenDialog | undefined;
  setOpen: (open: OpenDialog | undefined) => void;
  editorBox: RefObject<HTMLDivElement | null>;
  previewBox: RefObject<HTMLDivElement | null>;
  picker: RefObject<HTMLInputElement | null>;
  view: RefObject<EditorView | undefined>;
  preview: RefObject<Preview | undefined>;
  events: EditorEvents;
  /** The text as it is now */
  draft: () => Draft;
  store: () => void;
  /** For what is kept with the text but not written in the editor. Also done when the editor closes. */
  storeSoon: () => void;
  /** Writes here again after another window did */
  takeOver: () => void;
  isChanged: () => boolean;
  changeMeta: (change: Partial<Meta>, tagText?: string) => void;
  /** Another text in place of this one. Its pictures go too, unless they are kept. */
  replace: (next: Draft, keepsImages?: boolean) => void;
  /** The hand is in the editor, so the preview follows it */
  lead: () => void;
  alignPreview: () => void;
  openDialog: (dialog: Dialog) => void;
  insertImage: (ready: ReadyImage, name: string, alt: string) => void;
  nextImage: () => void;
  /** After the dialog is gone: it gives the focus back first. */
  later: (run: (editor: EditorView) => void) => void;
}

export function useEditing(given: Keeper): Editing {
  const [keeper] = useState(given);
  const { start } = keeper;
  const [meta, setMeta] = useState<Meta>(() => metaOf(start?.draft ?? EMPTY));
  const [tagText, setTagText] = useState(() => meta.tags.join(', '));
  const [save, setSave] = useState<SaveState>(start?.savedAt ? { kind: 'saved', at: start.savedAt } : { kind: 'none' });
  const [facts, setFacts] = useState({ characters: start?.draft.body.length ?? 0, minutes: readingMinutes(start?.draft.body ?? ''), isEmpty: isEmpty(start?.draft ?? EMPTY) });
  const [data, setData] = useState<WikiData>(EMPTY_DATA);
  const [images, setImages] = useState<StoredImage[]>([]);
  const [problem, setProblem] = useState('');
  const [failedDiagrams, setFailedDiagrams] = useState(0);
  const [isSynced, setSynced] = useState(() => recall('sync') !== 'off');
  const [open, setOpen] = useState<OpenDialog>();

  const editorBox = useRef<HTMLDivElement>(null);
  const previewBox = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const view = useRef<EditorView>(undefined);
  const preview = useRef<Preview>(undefined);
  /** What the callbacks of the editor need, without drawing anything again for each key */
  const now = useRef({ meta, isSynced, source: start?.draft.source ?? '', isChanged: !!start && !isEmpty(start.draft), isEdited: false, leader: 'editor', timer: 0, isStopped: false });
  now.current.meta = meta;
  now.current.isSynced = isSynced;

  const draft = useCallback((): Draft => ({ ...now.current.meta, source: now.current.source, body: view.current?.state.doc.toString() ?? '' }), []);

  // ---- Saving: reads the text only, so it may run in the middle of a syllable ----
  const store = useCallback((): void => {
    clearTimeout(now.current.timer);
    now.current.timer = 0;
    // The editor is closed and has kept everything. Without it the text would look empty.
    if (!view.current) return;
    const current = draft();
    setFacts({ characters: current.body.length, minutes: readingMinutes(current.body), isEmpty: isEmpty(current) });
    if (now.current.isStopped) return;
    try {
      setSave({ kind: 'saved', at: keeper.save(current) });
    } catch {
      setSave({ kind: 'failed' });
    }
  }, [draft, keeper]);
  const storeSoon = useCallback((): void => {
    // A timer that already runs is left alone, so that somebody who never stops is saved too.
    now.current.timer ||= window.setTimeout(store, SAVE_DELAY);
    if (!now.current.isStopped) setSave((old) => (old.kind === 'saving' ? old : { kind: 'saving' }));
  }, [store]);
  const changed = useCallback((): void => {
    now.current.isChanged = true;
    const { body, lang } = draft();
    preview.current?.update({ markdown: body, lang, head: headOf(now.current.meta) });
    storeSoon();
  }, [draft, storeSoon]);

  const openDialog = useCallback((dialog: Dialog): void => {
    if (dialog === 'image') picker.current?.click();
    else setOpen({ kind: dialog });
  }, []);

  const [events] = useState<EditorEvents>(() => ({
    changed: () => {
      now.current.isEdited = true;
      changed();
    },
    scrolled: () => {
      if (now.current.isSynced && now.current.leader === 'editor' && view.current) preview.current?.scrollTo('align', placeOf(view.current));
    },
    dialog: openDialog,
    files: (files, at) => setOpen({ kind: 'images', files, done: 0, at }),
  }));

  // ---- Editor ----
  useEffect(() => {
    const editor = createEditor(editorBox.current!, start?.draft.body ?? '', events, keeper.extensions);
    view.current = editor;
    if (keeper.takesFocus !== false) editor.focus();
    return () => {
      // Left for another screen within the half second: the last words are kept as well.
      if (now.current.timer) store();
      editor.destroy();
      view.current = undefined;
    };
  }, [events, start, keeper, store]);

  // ---- Preview ----
  useEffect(() => {
    let isGone = false;
    void (async () => {
      const [known, stored] = await Promise.all([keeper.data(), keeper.loadImages().catch(() => [])]);
      if (isGone) return;
      setData(known);
      setImages(stored);
      const made = new Preview(previewBox.current!, known, startTheme(), {
        rendered: ({ ms, convert }) => {
          setProblem('');
          performance.measure('preview', { start: performance.now() - ms, duration: ms, detail: convert });
          const { isEdited, leader } = now.current;
          now.current.isEdited = false;
          if (isEdited && now.current.isSynced && leader === 'editor' && view.current) made.scrollTo('reveal', placeOfCursor(view.current));
        },
        failed: setProblem,
        diagrams: setFailedDiagrams,
        scrolled: (place) => {
          now.current.leader = 'preview';
          if (now.current.isSynced && view.current) scrollToPlace(view.current, place);
        },
      });
      preview.current = made;
      for (const { address, blob, width, height } of stored) made.addImage(address, blob, [width, height]);
      const { body, lang } = draft();
      made.update({ markdown: body, lang, head: headOf(now.current.meta) });
    })().catch((error: unknown) => setProblem(`미리보기를 열지 못했습니다. ${String(error)}`));
    return () => {
      isGone = true;
      preview.current?.close();
      preview.current = undefined;
    };
  }, [draft, keeper]);

  // ---- Leaving, and other windows ----
  useEffect(() => {
    const flush = (): void => {
      if (now.current.timer) store();
    };
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') flush();
    };
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    const stopListening = keeper.onOtherWindow(() => {
      now.current.isStopped = true;
      setSave({ kind: 'elsewhere' });
    });
    return () => {
      removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      stopListening();
    };
  }, [store, keeper]);

  // A picture that misses the editor goes to the cursor, and never opens in place of the page.
  useEffect(() => {
    const onDragOver = (event: DragEvent): void => event.preventDefault();
    const onDrop = (event: DragEvent): void => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const files = [...(event.dataTransfer?.files ?? [])].filter((file) => file.type.startsWith('image/'));
      if (files.length) events.files(files, view.current?.state.selection.main.head ?? 0);
    };
    addEventListener('dragover', onDragOver);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('dragover', onDragOver);
      removeEventListener('drop', onDrop);
    };
  }, [events]);

  const changeMeta = (change: Partial<Meta>, text?: string): void => {
    const next = { ...now.current.meta, ...change };
    setMeta(next);
    now.current.meta = next;
    if (text !== undefined) setTagText(text);
    changed();
  };

  const replace = (next: Draft, keepsImages = false): void => {
    setOpen(undefined);
    now.current.source = next.source;
    now.current.meta = metaOf(next);
    now.current.isStopped = false;
    setMeta(now.current.meta);
    setTagText(next.tags.join(', '));
    setFailedDiagrams(0);
    if (!keepsImages) {
      setImages([]);
      void keeper.clearImages().catch(() => undefined);
      preview.current?.forgetImages();
    }
    view.current?.setState(createState(next.body, events, keeper.extensions));
    view.current?.scrollDOM.scrollTo(0, 0);
    now.current.leader = 'editor';
    changed();
    store();
    now.current.isChanged = false;
    preview.current?.scrollTo('align', { line: 1, ratio: 0 });
    setTimeout(() => view.current?.focus());
  };

  // ---- What the dialogs put into the text ----
  const later = (run: (editor: EditorView) => void): void => {
    setTimeout(() => view.current && run(view.current));
  };
  const goOn = (at?: number): void => {
    if (open?.kind !== 'images') return;
    const isLast = open.done + 1 >= open.files.length;
    setOpen(isLast ? undefined : { ...open, done: open.done + 1, at: at ?? open.at });
    if (isLast) later((editor) => editor.focus());
  };
  const insertImage = (ready: ReadyImage, name: string, alt: string): void => {
    if (open?.kind !== 'images') return;
    const { done, at } = open;
    const address = `/files/${name}.${ready.extension}`;
    const image: StoredImage = { address, blob: ready.blob, width: ready.width, height: ready.height };
    setImages((old) => [...old, image]);
    keeper.saveImage(image).catch(() => setProblem('이미지를 이 브라우저에 저장하지 못했습니다. 창을 닫으면 사라집니다.'));
    preview.current?.addImage(address, ready.blob, [ready.width, ready.height]);
    const insert = (done ? '\n\n' : '') + imageMarkdown(alt, address);
    later((editor) =>
      whenSettled(editor, () => {
        editor.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: 'input.paste' });
        editor.focus();
      }),
    );
    goOn(at + insert.length);
  };

  const diagramProblem =
    failedDiagrams < 0 ? '도표 라이브러리를 불러오지 못했습니다' : failedDiagrams ? `도표 ${failedDiagrams}개의 mermaid 문법을 확인하세요` : '';

  return {
    ...{ meta, tagText, save, facts, data, images, setProblem, isSynced, open, setOpen, editorBox, previewBox, picker, view, preview, events },
    ...{ draft, store, storeSoon, changeMeta, replace, openDialog, insertImage, later },
    problem: problem || diagramProblem,
    flipSync: () => {
      remember('sync', isSynced ? 'off' : 'on');
      setSynced(!isSynced);
    },
    takeOver: () => {
      now.current.isStopped = false;
      store();
    },
    isChanged: () => now.current.isChanged,
    lead: () => void (now.current.leader = 'editor'),
    alignPreview: () => view.current && preview.current?.scrollTo('align', placeOf(view.current)),
    nextImage: () => goOn(),
  };
}
