// The editor without a server: one draft, kept in this browser.
import { useState } from 'react';
import { EMPTY, fileName, isEmpty, openFile, writeFile, type Draft } from './post/post-file.ts';
import { clearImages, loadDraft, loadImages, onOtherWindow, saveDraft, saveImage } from './post/store.ts';
import type { Theme } from './preview/protocol.ts';
import { ConfirmDialog, ExamplesDialog } from './ui/dialogs.tsx';
import { EditDialogs, EditPane, PaneTabs } from './ui/EditPane.tsx';
import { download, FilePicker } from './ui/files.tsx';
import { Icon } from './ui/Icon.tsx';
import { Menu, type MenuItem } from './ui/Menu.tsx';
import { PostForm } from './ui/PostForm.tsx';
import { Split } from './ui/Split.tsx';
import { chooseTheme, startTheme } from './ui/theme.ts';
import { useEditing, type Pane, type SaveState } from './ui/useEditing.ts';
import { asset, loadWikiData, type Example } from './wiki-data.ts';

const NARROW = '(max-width:899px)';

type Open = { kind: 'examples' } | { kind: 'confirm'; draft: Draft };

const time = (at: number): string => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function App() {
  const [start] = useState(loadDraft);
  const editing = useEditing({ start, data: loadWikiData, save: (draft) => saveDraft(draft).savedAt, onOtherWindow, loadImages, saveImage, clearImages });
  const { meta, images, data, draft, problem, setProblem, isSynced } = editing;
  const [theme, setTheme] = useState<Theme>(startTheme);
  const [tab, setTab] = useState<Pane>('edit');
  const [isFormOpen, setFormOpen] = useState(() => !matchMedia(NARROW).matches);
  const [open, setOpen] = useState<Open>();
  const [asked, setAsked] = useState(0);

  // ---- Opening and keeping files ----
  const replace = (next: Draft): void => {
    setOpen(undefined);
    editing.replace(next);
  };
  const offer = (next: Draft): void => {
    if (editing.isChanged() && !isEmpty(draft())) setOpen({ kind: 'confirm', draft: next });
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

  const fileItems: MenuItem[] = [
    { id: 'new', label: '새 글', run: () => offer(EMPTY) },
    { id: 'examples', label: '예시 글 열기', run: () => setOpen({ kind: 'examples' }) },
    { id: 'open', label: '불러오기', hint: '.md', run: () => setAsked(asked + 1) },
    { id: 'download', label: '내려받기', hint: '.md', run: downloadPost },
    ...(images.length ? [{ id: 'images', label: `이미지 ${images.length}개 내려받기`, run: downloadImages }] : []),
  ];

  return (
    <>
      <header className="bar">
        <h1>글 편집기</h1>
        <SaveStatus state={editing.save} onRetry={editing.store} onTake={() => location.reload()} onKeep={editing.takeOver} />
        <div className="wide-only files">
          {fileItems.map((item) => (
            <button key={item.id} type="button" className={item.id === 'download' ? 'button main' : 'button'} title={item.id === 'open' ? '.md 파일을 연다' : undefined} onClick={item.run}>
              {item.label}
            </button>
          ))}
        </div>
        <Menu className="narrow-only" label="파일" align="right" items={fileItems} />
        <button type="button" className="tool toggle wide-only" aria-pressed={isSynced} title="편집기와 미리보기를 함께 움직인다" onClick={editing.flipSync}>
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
            editing.preview.current?.setTheme(next);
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
        {isFormOpen && <PostForm meta={meta} tagText={editing.tagText} data={data} onChange={editing.changeMeta} />}
      </section>

      <PaneTabs
        tab={tab}
        onTab={(next) => {
          setTab(next);
          if (next === 'preview') editing.alignPreview();
        }}
      />

      <main>
        <Split
          tab={tab}
          left={<EditPane editing={editing} />}
          right={
            <section className="pane preview" id="pane-preview" aria-label="미리보기">
              <div className="frame" ref={editing.previewBox} />
              {editing.facts.isEmpty && (
                <div className="empty">
                  <p>글을 쓰면 위키에 나올 모습이 여기에 보입니다.</p>
                  <button type="button" className="button" onClick={() => setOpen({ kind: 'examples' })}>예시 글 열기</button>
                </div>
              )}
              {problem && (
                <p className="problem" role="status">
                  <Icon name="warning" />
                  {problem}
                </p>
              )}
            </section>
          }
        />
      </main>

      <FilePicker asked={asked} onFile={(file) => void openChosen(file)} />
      <EditDialogs editing={editing} />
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
