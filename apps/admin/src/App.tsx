import type { EditorView } from '@codemirror/view';
import { useCallback, useEffect, useRef, useState } from 'react';
import { categoryName } from '../../../src/data/categories.ts';
import { ancestry, folderOf } from '../../../src/lib/site-index.ts';
import { readingMinutes } from '../../../src/lib/text.ts';
import { postPath } from '../../../src/lib/urls.ts';
import { whenSettled } from './editor/composition.ts';
import { apply, createEditor, createState, placeOf, placeOfCursor, runInsert, scrollToPlace, type EditorEvents } from './editor/editor.ts';
import { linkTo, type Dialog } from './editor/inserts.ts';
import { imageMarkdown, type ReadyImage } from './post/images.ts';
import { categoryOf, EMPTY, fileName, isEmpty, openFile, writeFile, type Draft, type Meta } from './post/post-file.ts';
import { clearImages, loadDraft, loadImages, onOtherWindow, saveDraft, saveImage, type StoredImage } from './post/store.ts';
import { Preview } from './preview/client.ts';
import type { PageHead, Theme } from './preview/protocol.ts';
import { ConfirmDialog, ExamplesDialog, ImageDialog, PostLinkDialog } from './ui/dialogs.tsx';
import { Icon } from './ui/Icon.tsx';
import { Menu, type MenuItem } from './ui/Menu.tsx';
import { PostForm } from './ui/PostForm.tsx';
import { recall, remember } from './ui/settings.ts';
import { Split } from './ui/Split.tsx';
import { chooseTheme, startTheme } from './ui/theme.ts';
import { Toolbar } from './ui/Toolbar.tsx';
import { asset, loadWikiData, type Example, type WikiData } from './wiki-data.ts';

const SAVE_DELAY = 500;
const NARROW = '(max-width:899px)';

type SaveState = { kind: 'none' } | { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'failed' } | { kind: 'elsewhere' };
type Open =
  | { kind: 'examples' | 'post-link' }
  | { kind: 'images'; files: File[]; done: number; at: number }
  | { kind: 'confirm'; draft: Draft };

const time = (at: number): string => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

const headOf = (meta: Meta): PageHead => ({
  title: meta.title,
  description: meta.description,
  tags: meta.tags,
  folders: ancestry(folderOf(meta.path)).map((folder) => categoryName(folder, meta.lang)),
  category: categoryOf(meta),
});

const metaOf = ({ lang, path, title, description, tags }: Meta): Meta => ({ lang, path, title, description, tags });

function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const EMPTY_DATA: WikiData = { posts: [], tags: {}, sizes: {} };

export function App() {
  const [start] = useState(loadDraft);
  const [meta, setMeta] = useState<Meta>(() => metaOf(start?.draft ?? EMPTY));
  const [tagText, setTagText] = useState(() => meta.tags.join(', '));
  const [save, setSave] = useState<SaveState>(start ? { kind: 'saved', at: start.savedAt } : { kind: 'none' });
  const [facts, setFacts] = useState({ characters: start?.draft.body.length ?? 0, minutes: readingMinutes(start?.draft.body ?? ''), isEmpty: isEmpty(start?.draft ?? EMPTY) });
  const [data, setData] = useState<WikiData>(EMPTY_DATA);
  const [images, setImages] = useState<StoredImage[]>([]);
  const [problem, setProblem] = useState('');
  const [failedDiagrams, setFailedDiagrams] = useState(0);
  const [theme, setTheme] = useState<Theme>(startTheme);
  const [isSynced, setSynced] = useState(() => recall('sync') !== 'off');
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [isFormOpen, setFormOpen] = useState(() => !matchMedia(NARROW).matches);
  const [open, setOpen] = useState<Open>();

  const editorBox = useRef<HTMLDivElement>(null);
  const previewBox = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLInputElement>(null);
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
    const current = draft();
    setFacts({ characters: current.body.length, minutes: readingMinutes(current.body), isEmpty: isEmpty(current) });
    if (now.current.isStopped) return;
    try {
      setSave({ kind: 'saved', at: saveDraft(current).savedAt });
    } catch {
      setSave({ kind: 'failed' });
    }
  }, [draft]);
  const changed = useCallback((): void => {
    now.current.isChanged = true;
    const { body, lang } = draft();
    preview.current?.update({ markdown: body, lang, head: headOf(now.current.meta) });
    // A timer that already runs is left alone, so that somebody who never stops is saved too.
    now.current.timer ||= window.setTimeout(store, SAVE_DELAY);
    if (!now.current.isStopped) setSave((old) => (old.kind === 'saving' ? old : { kind: 'saving' }));
  }, [draft, store]);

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
    const editor = createEditor(editorBox.current!, start?.draft.body ?? '', events);
    view.current = editor;
    editor.focus();
    return () => editor.destroy();
  }, [events, start]);

  // ---- Preview ----
  useEffect(() => {
    let isGone = false;
    void (async () => {
      const [known, stored] = await Promise.all([loadWikiData(), loadImages().catch(() => [])]);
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
  }, [draft]);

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
    const stopListening = onOtherWindow(() => {
      now.current.isStopped = true;
      setSave({ kind: 'elsewhere' });
    });
    return () => {
      removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      stopListening();
    };
  }, [store]);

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
    const next = { ...meta, ...change };
    setMeta(next);
    now.current.meta = next;
    if (text !== undefined) setTagText(text);
    changed();
  };

  // ---- Opening and keeping files ----
  const replace = (next: Draft): void => {
    setOpen(undefined);
    now.current.source = next.source;
    now.current.meta = metaOf(next);
    now.current.isStopped = false;
    setMeta(now.current.meta);
    setTagText(next.tags.join(', '));
    setImages([]);
    setFailedDiagrams(0);
    void clearImages().catch(() => undefined);
    preview.current?.forgetImages();
    view.current?.setState(createState(next.body, events));
    view.current?.scrollDOM.scrollTo(0, 0);
    now.current.leader = 'editor';
    changed();
    store();
    now.current.isChanged = false;
    preview.current?.scrollTo('align', { line: 1, ratio: 0 });
    setTimeout(() => view.current?.focus());
  };
  const offer = (next: Draft): void => {
    const current = draft();
    if (now.current.isChanged && !isEmpty(current)) setOpen({ kind: 'confirm', draft: next });
    else replace(next);
  };
  const openExample = async ({ id, lang, path }: Example): Promise<void> => {
    const text = await (await fetch(asset(`examples/${id}.md`))).text();
    offer({ ...openFile(text, `${path}.md`, data.posts), lang, path });
  };
  const openChosen = async (file: File): Promise<void> => {
    try {
      offer(openFile(await file.text(), file.name, data.posts));
      setProblem('');
    } catch (error) {
      setProblem(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const downloadPost = (): void => {
    const current = draft();
    download(fileName(current), new Blob([writeFile(current)], { type: 'text/markdown' }));
  };
  const downloadImages = (): void => {
    for (const { address, blob } of images) download(address.slice('/files/'.length), blob);
  };

  // ---- What the dialogs put into the text ----
  /** After the dialog is gone: it gives the focus back first. */
  const later = (run: (editor: EditorView) => void): void => {
    setTimeout(() => view.current && run(view.current));
  };
  const insertImage = (ready: ReadyImage, name: string, alt: string): void => {
    if (open?.kind !== 'images') return;
    const { files, done, at } = open;
    const address = `/files/${name}.${ready.extension}`;
    const image: StoredImage = { address, blob: ready.blob, width: ready.width, height: ready.height };
    setImages((old) => [...old, image]);
    saveImage(image).catch(() => setProblem('이미지를 이 브라우저에 저장하지 못했습니다. 창을 닫으면 사라집니다.'));
    preview.current?.addImage(address, ready.blob, [ready.width, ready.height]);
    const insert = (done ? '\n\n' : '') + imageMarkdown(alt, address);
    later((editor) =>
      whenSettled(editor, () => {
        editor.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: 'input.paste' });
        editor.focus();
      }),
    );
    nextImage(files, done, at + insert.length);
  };
  const nextImage = (files: File[], done: number, at: number): void => {
    setOpen(done + 1 < files.length ? { kind: 'images', files, done: done + 1, at } : undefined);
    if (done + 1 >= files.length) later((editor) => editor.focus());
  };

  const fileItems: MenuItem[] = [
    { id: 'new', label: '새 글', run: () => offer(EMPTY) },
    { id: 'examples', label: '예시 글 열기', run: () => setOpen({ kind: 'examples' }) },
    { id: 'open', label: '불러오기', hint: '.md', run: () => opener.current?.click() },
    { id: 'download', label: '내려받기', hint: '.md', run: downloadPost },
    ...(images.length ? [{ id: 'images', label: `이미지 ${images.length}개 내려받기`, run: downloadImages }] : []),
  ];
  const showTab = (next: 'edit' | 'preview'): void => {
    setTab(next);
    if (next === 'preview' && view.current) preview.current?.scrollTo('align', placeOf(view.current));
  };
  const diagramProblem =
    failedDiagrams < 0 ? '도표 라이브러리를 불러오지 못했습니다' : failedDiagrams ? `도표 ${failedDiagrams}개의 mermaid 문법을 확인하세요` : '';
  const file = open?.kind === 'images' ? open.files[open.done] : undefined;

  return (
    <>
      <header className="bar">
        <h1>글 편집기</h1>
        <SaveStatus
          state={save}
          onRetry={store}
          onTake={() => location.reload()}
          onKeep={() => {
            now.current.isStopped = false;
            store();
          }}
        />
        <div className="wide-only files">
          {fileItems.map((item) => (
            <button key={item.id} type="button" className={item.id === 'download' ? 'button main' : 'button'} title={item.id === 'open' ? '.md 파일을 연다' : undefined} onClick={item.run}>
              {item.label}
            </button>
          ))}
        </div>
        <Menu className="narrow-only" label="파일" align="right" items={fileItems} />
        <button
          type="button"
          className="tool toggle wide-only"
          aria-pressed={isSynced}
          title="편집기와 미리보기를 함께 움직인다"
          onClick={() => {
            remember('sync', isSynced ? 'off' : 'on');
            setSynced(!isSynced);
          }}
        >
          <span className="box">{isSynced && <Icon name="check" />}</span>
          스크롤 맞춤
        </button>
        <button
          type="button"
          className="tool icon-only"
          aria-label={theme === 'dark' ? '밝은 테마로 바꾸기' : '어두운 테마로 바꾸기'}
          title={theme === 'dark' ? '밝은 테마' : '어두운 테마'}
          onClick={() => {
            const next = theme === 'dark' ? 'light' : 'dark';
            setTheme(next);
            chooseTheme(next);
            preview.current?.setTheme(next);
          }}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </header>

      <section className={isFormOpen ? 'post-info open' : 'post-info'} aria-label="글 정보">
        <button type="button" className="tool fold" aria-expanded={isFormOpen} onClick={() => setFormOpen(!isFormOpen)}>
          <Icon name="chevron" />
          글 정보
          {!isFormOpen && <span className="now">{meta.title || '제목 없음'}</span>}
        </button>
        {isFormOpen && <PostForm meta={meta} tagText={tagText} data={data} onChange={changeMeta} />}
      </section>

      <div className="tabs narrow-only" role="tablist" aria-label="화면">
        {(['edit', 'preview'] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`pane-${name}`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => showTab(name)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              const other = name === 'edit' ? 'preview' : 'edit';
              showTab(other);
              document.getElementById(`tab-${other}`)?.focus();
            }}
          >
            {name === 'edit' ? '편집' : '미리보기'}
          </button>
        ))}
      </div>

      <main>
        <Split
          tab={tab}
          left={
            <section
              className="pane edit"
              id="pane-edit"
              aria-label="편집"
              onWheel={() => (now.current.leader = 'editor')}
              onPointerMove={() => (now.current.leader = 'editor')}
              onTouchStart={() => (now.current.leader = 'editor')}
              onKeyDownCapture={() => (now.current.leader = 'editor')}
            >
              <Toolbar apply={(change) => view.current && apply(view.current, change)} insert={(insert) => view.current && runInsert(view.current, insert, openDialog)} />
              <div className="editor" ref={editorBox} />
              <footer>
                <span>{facts.characters.toLocaleString('ko-KR')}자</span>
                <span>읽는 시간 {facts.minutes}분</span>
                <span className="wide-only">편집기에서 나가기: Esc, Tab</span>
              </footer>
            </section>
          }
          right={
            <section className="pane preview" id="pane-preview" aria-label="미리보기">
              <div className="frame" ref={previewBox} />
              {facts.isEmpty && (
                <div className="empty">
                  <p>글을 쓰면 위키에 나올 모습이 여기에 보입니다.</p>
                  <button type="button" className="button" onClick={() => setOpen({ kind: 'examples' })}>예시 글 열기</button>
                </div>
              )}
              {(problem || diagramProblem) && (
                <p className="problem" role="status">
                  <Icon name="warning" />
                  {problem || diagramProblem}
                </p>
              )}
            </section>
          }
        />
      </main>

      <input
        type="file" accept="image/*" multiple hidden ref={picker} data-picker="image"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) events.files(files, view.current?.state.selection.main.head ?? 0);
        }}
      />
      <input
        type="file" accept=".md,.markdown,text/markdown" hidden ref={opener} data-picker="post"
        onChange={(event) => {
          const [chosen] = event.target.files ?? [];
          event.target.value = '';
          if (chosen) void openChosen(chosen);
        }}
      />

      {open?.kind === 'examples' && <ExamplesDialog onChoose={(example) => void openExample(example).catch((error: unknown) => setProblem(String(error)))} onClose={() => setOpen(undefined)} />}
      {open?.kind === 'confirm' && (
        <ConfirmDialog
          onKeep={() => setOpen(undefined)}
          onReplace={() => replace(open.draft)}
          onDownload={() => {
            downloadPost();
            downloadImages();
            replace(open.draft);
          }}
        />
      )}
      {open?.kind === 'post-link' && (
        <PostLinkDialog
          posts={data.posts}
          lang={meta.lang}
          onClose={() => {
            setOpen(undefined);
            later((editor) => editor.focus());
          }}
          onChoose={(post) => {
            setOpen(undefined);
            later((editor) => apply(editor, linkTo(post.title, postPath(post.lang, post.path))));
          }}
        />
      )}
      {open?.kind === 'images' && file && (
        <ImageDialog
          key={open.done}
          file={file}
          count={open.files.length > 1 ? ` ${open.done + 1} / ${open.files.length}` : ''}
          isTaken={(name) => [...images.map((image) => image.address), ...Object.keys(data.sizes)].some((address) => address.replace(/\.\w+$/, '') === `/files/${name}`)}
          onInsert={insertImage}
          onClose={() => nextImage(open.files, open.done, open.at)}
        />
      )}
    </>
  );
}

function SaveStatus({ state, onRetry, onTake, onKeep }: { state: SaveState; onRetry: () => void; onTake: () => void; onKeep: () => void }) {
  if (state.kind === 'failed') {
    return (
      <div className="save bad" role="alert">
        <Icon name="warning" />
        저장하지 못했습니다. 내려받아 두세요.
        <button type="button" className="button" onClick={onRetry}>다시 저장</button>
      </div>
    );
  }
  if (state.kind === 'elsewhere') {
    return (
      <div className="save bad" role="alert">
        <Icon name="warning" />
        다른 창에서 글이 바뀌었습니다.
        <button type="button" className="button" onClick={onTake}>그 글 열기</button>
        <button type="button" className="button" onClick={onKeep}>이 창의 글 저장</button>
      </div>
    );
  }
  const text = { none: '자동 저장', saving: '저장 중', saved: '' }[state.kind];
  return <div className="save" title="글은 이 브라우저에만 저장됩니다">{text || `저장됨 ${state.kind === 'saved' ? time(state.at) : ''}`}</div>;
}
