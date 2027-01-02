// The editor with everything that needs the server around it: suggestions, drafts, differences, conflicts, saving.
import { EditorView } from '@codemirror/view';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LANG_NAMES, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import { whenSettled } from '../editor/composition.ts';
import { fileName, isEmpty, openFile, writeFile, type Draft, type Meta } from '../post/post-file.ts';
import { EditDialogs, EditPane } from '../ui/EditPane.tsx';
import { download, FilePicker } from '../ui/files.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu, type MenuItem } from '../ui/Menu.tsx';
import { Modal } from '../ui/Modal.tsx';
import { PostForm } from '../ui/PostForm.tsx';
import { Split } from '../ui/Split.tsx';
import { useEditing } from '../ui/useEditing.ts';
import { AiPane, LIMIT, type DraftResult } from './AiPane.tsx';
import { isAway, Problem, problemOf } from './api.ts';
import { anyWiki, clock, go, isNarrow, knownWiki, loadWiki, placeTo, TARGETS, useAdmin, useLatest } from './context.ts';
import { changesOf, ConflictView, DiffView } from './Diff.tsx';
import {
  addImage, changedLangs, imagesOf, isNew, isOpenClash, isSame, isWorth, keepWork, newId, onOtherWindow, openClashes, openedOf, originalOf, removeWork, textOf, type Choice, type FieldClash, type Mark, type Work,
} from './drafts.ts';
import { markField, marksOf, replaceMark, setCurrent, setMarks } from './marks.ts';
import { Banner, BackLink, MainButton, ThemeButton, themeLabel } from './parts.tsx';
import { lastLangs } from './pull-state.ts';
import { SaveDialog, SessionDialog, type SaveChoice, type Todo } from './SaveDialog.tsx';
import { SuggestPanel, type HelpField } from './Suggest.tsx';

type Tab = 'edit' | 'preview' | 'ai' | 'diff' | 'conflict';
const TAB_NAMES: Record<Tab, string> = { edit: '편집', preview: '미리보기', ai: 'AI', diff: '차이', conflict: '겹친 곳' };
type Dialog = { kind: 'save'; only?: Target } | { kind: 'session' | 'remove' } | { kind: 'replace'; draft: Draft };
/** The part that is being refined */
const TARGET = 'target';

interface Props {
  /** Changed in place, and kept by this screen */
  work: Work;
  lang: Lang;
  has: Lang[];
  line: number | undefined;
  saving: { isBusy: boolean; problem: Problem | undefined };
  isSaved: RefObject<boolean>;
  startsSaving: boolean;
  onLang: (lang: Lang) => void;
  onSave: (choice: SaveChoice) => void;
  onTranslate: (langs: Target[], pull?: number) => void;
  onAdopt: (pull: number) => void;
  onForgetProblem: () => void;
}

export function Editor({ work, lang, has, line, saving, isSaved, startsSaving, onLang, onSave, onTranslate, onAdopt, onForgetProblem }: Props) {
  const { session, isLoggedOut, login, logout, say, theme, flipTheme } = useAdmin();
  const wasNarrow = useRef(isNarrow()).current;
  const isNewPost = isNew(work);
  const original = useMemo(() => originalOf(work, lang), [work, lang]);
  const opened = useMemo(() => openedOf(work, lang), [work, lang]);
  const [marks, showMarks] = useState<Mark[]>(work.marks[lang] ?? []);
  const [clashes, setClashes] = useState<FieldClash[]>(work.clashes[lang] ?? []);
  const hasConflict = clashes.length > 0 || marks.some(({ spot }) => spot) || (work.merges[lang]?.theirs ?? 0) > 0;
  const [chosen, setChosen] = useState('');
  const [snapshot, setSnapshot] = useState<Draft>(() => textOf(work, lang));
  const [tab, setTab] = useState<Tab>(hasConflict ? 'conflict' : wasNarrow ? 'edit' : 'preview');
  const [isFormOpen, setFormOpen] = useState(!wasNarrow);
  const [help, setHelp] = useState<HelpField>();
  const [undo, setUndo] = useState<{ field: HelpField; old: Partial<Meta> }>();
  const [memo, setMemo] = useState(work.memo);
  const [notes, setNotes] = useState(work.notes);
  const [dialog, setDialog] = useState<Dialog | undefined>(startsSaving || saving.isBusy || (saving.problem && saving.problem.code !== 'conflict') ? { kind: 'save' } : undefined);
  const [away, setAway] = useState<Problem>();
  const [asked, setAsked] = useState(0);
  const [at, setAt] = useState(0);

  const put = (draft: Draft): number => {
    if (isSaved.current) return Date.now();
    setSnapshot(draft);
    const state = editing.view.current?.state;
    const open = state ? marksOf(state).filter(({ doubt, spot }) => doubt || spot) : (work.marks[lang] ?? []);
    if (isNewPost) {
      // The language is a field of the form as long as the post is new.
      work.texts = { [draft.lang]: draft };
      work.marks = { [draft.lang]: open };
      work.lang = draft.lang;
    } else {
      if (opened && isSame(opened, draft)) delete work.texts[lang];
      else work.texts[lang] = draft;
      work.marks[lang] = open;
      work.lang = lang;
    }
    return keepWork(work);
  };
  const putLatest = useLatest(put);
  const editing = useEditing({
    start: { draft: textOf(work, lang), savedAt: isWorth(work) ? work.savedAt : 0 },
    data: async () => {
      try {
        return await loadWiki();
      } catch (error) {
        const problem = problemOf(error);
        if (isAway(problem)) setAway(problem);
        return (await knownWiki()) ?? anyWiki();
      }
    },
    save: (draft) => putLatest.current(draft),
    onOtherWindow: (changed) => onOtherWindow(work.id, changed),
    loadImages: () => imagesOf(work),
    saveImage: (image) => addImage(work, image),
    // The pictures of the old text may stand in the new one.
    clearImages: () => Promise.resolve(),
    takesFocus: !wasNarrow && !startsSaving && !hasConflict && !dialog,
    extensions: [
      EditorView.contentAttributes.of({ lang }),
      markField(work.marks[lang] ?? [], (view) => {
        const { from, to } = view.state.selection.main;
        setChosen(from === to ? '' : view.state.sliceDoc(from, to));
        showMarks(marksOf(view.state));
      }),
    ],
  });
  const { view, meta, data, draft, facts, changeMeta } = editing;

  useEffect(() => editing.preview.current?.setTheme(theme), [theme, editing.preview]);
  useEffect(() => {
    const onOffline = (): void => setAway(new Problem('offline'));
    addEventListener('offline', onOffline);
    return () => removeEventListener('offline', onOffline);
  }, []);
  const reconnect = (): void => {
    loadWiki().then(
      () => {
        setAway(undefined);
        say('다시 연결했습니다');
      },
      (error: unknown) => {
        const problem = problemOf(error);
        setAway(isAway(problem) ? problem : undefined);
        say(problem.message);
      },
    );
  };
  useEffect(() => {
    if (saving.problem?.code === 'not_logged_in') setDialog({ kind: 'session' });
    else if (saving.problem && isAway(saving.problem)) setAway(saving.problem);
  }, [saving.problem]);

  // ---- Showing a place ----
  const show = (next: Tab): void => {
    setTab(next);
    if (next === 'edit') setTimeout(() => view.current?.focus());
    if (next === 'preview') editing.alignPreview();
  };
  const showLine = (number: number): void => {
    if (isNarrow()) setTab('edit');
    setTimeout(() => {
      const editor = view.current;
      if (!editor) return;
      const { from, to } = editor.state.doc.line(Math.min(Math.max(1, number), editor.state.doc.lines));
      editor.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) });
      editor.focus();
    });
  };
  useEffect(() => {
    if (line) showLine(line);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line]);
  const goTo = (todo: Todo): void => {
    setDialog(undefined);
    onForgetProblem();
    if (todo.lang !== lang && !isNewPost) return go(placeTo.edit(todo.lang, work.path, typeof todo.at === 'number' ? todo.at : undefined));
    if (typeof todo.at === 'number') return showLine(todo.at);
    setFormOpen(true);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-field=${todo.at}] input`)?.focus());
  };

  // ---- Marks ----
  const doubts = marks.filter(({ doubt }) => doubt);
  const doubtNow = Math.min(at, Math.max(0, doubts.length - 1));
  const showMark = (mark: Mark): void => {
    if (isNarrow()) setTab('edit');
    view.current?.dispatch({ effects: [setCurrent.of(mark.id), EditorView.scrollIntoView(mark.from, { y: 'center' })] });
  };
  const stepTo = (next: number): void => {
    const to = (next + doubts.length) % doubts.length;
    setAt(to);
    showMark(doubts[to]!);
    say(`${to + 1}번째, ${view.current?.state.sliceDoc(doubts[to]!.from, doubts[to]!.to) ?? ''}`);
  };
  const settle = (ids: string[]): void => {
    const editor = view.current;
    if (!editor) return;
    const rest = marksOf(editor.state).filter(({ id }) => !ids.includes(id));
    editor.dispatch({ effects: setMarks.of(rest) });
    editing.store();
    const left = rest.filter(({ doubt }) => doubt);
    say(left.length ? `확인했습니다. ${left.length}개 남았습니다` : '모두 확인했습니다');
    const next = left[Math.min(doubtNow, left.length - 1)];
    if (next) showMark(next);
    else editor.focus();
  };

  // ---- What the model gave ----
  const insertDraft = (result: DraftResult): void => {
    const editor = view.current;
    if (!editor) return;
    whenSettled(editor, () => {
      const { doc, selection } = editor.state;
      const isBlank = !doc.toString().trim();
      const from = isBlank ? 0 : selection.main.head;
      const insert = isBlank ? result.body : `\n\n${result.body}`;
      editor.dispatch({ changes: { from, to: isBlank ? doc.length : from, insert }, selection: { anchor: from + insert.length }, userEvent: 'input' });
      const start = from + insert.length - result.body.length;
      const fresh = result.unsupported.map((one): Mark => ({ id: newId(), from: start + one.start, to: start + one.end, doubt: one.part ? { part: one.part } : {} }));
      editor.dispatch({ effects: setMarks.of([...marksOf(editor.state), ...fresh]) });
      const { questions, unknownNumbers, calculatedNumbers, removedLinks, sameTopic, isChecked } = result;
      const isNoted = questions.length || unknownNumbers.length || calculatedNumbers.length || removedLinks.length || sameTopic.length || !isChecked;
      work.notes = isNoted ? { questions, unknownNumbers, calculatedNumbers, removedLinks, sameTopic, isChecked } : undefined;
      setNotes(work.notes);
      editing.store();
      setAt(0);
      if (fresh[0]) showMark(fresh[0]);
      show('edit');
      if (!isNarrow()) setTab('preview');
      say(`초안을 본문에 넣었습니다. Ctrl+Z로 되돌립니다.${fresh.length ? ` 메모에 없는 문장 ${fresh.length}개를 표시했습니다.` : ''}`);
    });
  };
  const beginRefine = (): void => {
    const editor = view.current;
    if (!editor) return;
    const { from, to } = editor.state.selection.main;
    editor.dispatch({ effects: setMarks.of([...marksOf(editor.state).filter(({ id }) => id !== TARGET), { id: TARGET, from, to }]) });
  };
  const replaceTarget = (before: string, after: string): boolean => {
    const editor = view.current;
    const isThere = (): Mark | undefined => editor && marksOf(editor.state).find((mark) => mark.id === TARGET && editor.state.sliceDoc(mark.from, mark.to) === before);
    if (!editor || !isThere()) return false;
    whenSettled(editor, () => {
      const mark = isThere();
      if (!mark) return say('그사이 본문이 바뀌어 넣지 않았습니다');
      editor.dispatch({
        changes: { from: mark.from, to: mark.to, insert: after }, selection: { anchor: mark.from, head: mark.from + after.length }, scrollIntoView: true, userEvent: 'input',
        effects: setMarks.of(marksOf(editor.state).filter(({ id }) => id !== TARGET)),
      });
      editor.focus();
      setTab(isNarrow() ? 'edit' : original ? 'diff' : 'preview');
      say('고른 글을 바꿨습니다. Ctrl+Z로 되돌립니다.');
    });
    return true;
  };
  const pickShorter = (): void => {
    const editor = view.current;
    if (!editor) return;
    const { from } = editor.state.selection.main;
    const text = editor.state.sliceDoc(from, from + LIMIT);
    const end = text.lastIndexOf('\n\n');
    editor.dispatch({ selection: { anchor: from, head: from + (end > 0 ? end : text.length) } });
  };

  // ---- Conflicts ----
  const chooseSpot = (mark: Mark, choice: Choice): void => {
    const editor = view.current;
    if (!editor) return;
    whenSettled(editor, () => {
      const now = marksOf(editor.state).find(({ id }) => id === mark.id);
      if (!now?.spot) return;
      const { mine, theirs } = now.spot;
      const { at: [from, to], ...changes } = replaceMark(editor.state, now, choice === 'both' ? [mine, theirs].filter(Boolean).join('\n\n') : choice === 'mine' ? mine : theirs);
      editor.dispatch({ changes, userEvent: 'input', effects: EditorView.scrollIntoView(Math.min(changes.from, editor.state.doc.length - changes.to + changes.from + changes.insert.length), { y: 'center' }) });
      editor.dispatch({ effects: setMarks.of(marksOf(editor.state).map((one) => (one.id === mark.id ? { ...one, from, to, spot: { ...now.spot!, choice } } : one))) });
      editing.store();
      say('고른 글을 본문에 넣었습니다');
    });
  };
  const chooseField = (clash: FieldClash, choice: 'mine' | 'theirs'): void => {
    const text = clash[choice];
    changeMeta(clash.name === 'tags' ? { tags: text.split(', ').filter(Boolean) } : { [clash.name]: text }, clash.name === 'tags' ? text : undefined);
    const next = clashes.map((one) => (one.name === clash.name ? { ...one, choice } : one));
    setClashes(next);
    work.clashes[lang] = next;
    editing.store();
  };
  const isUnresolved = clashes.some(({ choice }) => !choice) || marks.some(({ spot }) => spot && !spot.choice);
  const others = openClashes(work).filter((other) => other !== lang && isOpenClash(work, other));

  // ---- Saving ----
  const isChanged = editing.save.kind === 'saving' || (isNewPost ? !isEmpty({ ...snapshot, path: '' }) : changedLangs(work).length > 0 || work.touched.length > 0);
  const why =
    isUnresolved || others.length ? '겹친 곳에서 남길 글을 고르세요'
    : away ? `${away.code === 'offline' ? '서버' : 'GitHub'}에 연결되면 저장할 수 있습니다`
    : isChanged ? undefined
    : isNewPost ? '글을 먼저 쓰세요' : '바뀐 곳이 없습니다';
  const openSave = (only?: Target): void => {
    editing.store();
    setHelp(undefined);
    onForgetProblem();
    setDialog(isLoggedOut ? { kind: 'session' } : { kind: 'save', ...(only && { only }) });
  };
  const closeDialog = (): void => {
    setDialog(undefined);
    onForgetProblem();
  };
  const savedLangs = LANGS.filter((other) => changedLangs(work).includes(other) || work.touched.includes(other)).sort((a, b) => Number(b === lang) - Number(a === lang));

  // ---- Files and languages ----
  const downloadPost = (): void => {
    const current = draft();
    download(fileName(current), new Blob([writeFile(current)], { type: 'text/markdown' }));
  };
  const replaceText = (next: Draft): void => {
    setDialog(undefined);
    work.marks[lang] = [];
    editing.replace(isNewPost ? next : { ...next, path: work.path, lang, source: draft().source }, true);
    // The places belonged to the old text.
    view.current?.dispatch({ effects: setMarks.of([]) });
    editing.store();
  };
  const openChosen = async (file: File): Promise<void> => {
    try {
      const next = openFile(await file.text(), file.name, data.posts);
      if (isEmpty(draft())) replaceText(next);
      else setDialog({ kind: 'replace', draft: next });
    } catch (error) {
      editing.setProblem(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const fileItems: MenuItem[] = [
    { id: 'open', label: '불러오기', hint: '.md', run: () => setAsked(asked + 1) },
    { id: 'download', label: '내려받기', hint: '.md', run: downloadPost },
    ...(editing.images.length
      ? [{ id: 'images', label: `이미지 ${editing.images.length}개 내려받기`, run: () => editing.images.forEach(({ address, blob }) => download(address.slice('/files/'.length), blob)) }]
      : []),
    ...(isWorth(work) ? [{ id: 'remove', label: isNewPost ? '초안 지우기' : '고친 것 버리기', run: () => setDialog({ kind: 'remove' }) }] : []),
  ];
  const languageItems: MenuItem[] = LANGS.map((other) => {
    const isThere = other === lang || work.opened[other] !== undefined;
    return {
      id: other,
      label: LANG_NAMES[other],
      hint: other === lang ? '지금 보는 글' : !isThere ? (session?.ai ? '없음, 번역 만들기' : '없음') : changedLangs(work).includes(other) ? '고치던 글' : '열기',
      run: () => {
        if (other === lang) return;
        if (isThere) onLang(other);
        else if (session?.ai && other !== 'ko') openSave(other);
        else say('이 언어로 쓴 글이 없습니다');
      },
    };
  });

  // ---- Tabs ----
  const shownText = useDeferredValue(snapshot);
  const changes = useMemo(() => (original ? changesOf(original, shownText) : 0), [original, shownText]);
  const open = clashes.filter(({ choice }) => !choice).length + marks.filter(({ spot }) => spot && !spot.choice).length;
  const tabs: Tab[] = ['preview', ...(session?.ai ? (['ai'] as const) : []), ...(original ? (['diff'] as const) : []), ...(hasConflict ? (['conflict'] as const) : [])];
  const now = tab !== 'edit' && !tabs.includes(tab) ? 'preview' : tab;
  const badge = (name: Tab): number => (name === 'diff' ? changes : name === 'conflict' ? open : name === 'ai' && notes ? notes.questions.length : 0);
  const tablist = (names: Tab[], className: string): ReactNode => (
    <div className={`tabs ${className}`} role="tablist" aria-label="화면">
      {names.map((name, i) => {
        const isOn = now === name || (now === 'edit' && name === 'preview' && !names.includes('edit'));
        return (
          <button
            key={name} type="button" role="tab" id={`${className}-${name}`} aria-selected={isOn} aria-controls={`pane-${name}`} tabIndex={isOn ? 0 : -1}
            onClick={() => show(name)}
            onKeyDown={(event) => {
              const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
              if (!step) return;
              const next = names[(i + step + names.length) % names.length]!;
              setTab(next);
              document.getElementById(`${className}-${next}`)?.focus();
            }}
          >
            {TAB_NAMES[name]}
            {badge(name) > 0 && <span className="count">{badge(name)}<span className="sr">곳</span></span>}
          </button>
        );
      })}
    </div>
  );

  // ---- Suggestions ----
  const closeHelp = (): void => {
    const field = help;
    setHelp(undefined);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-ask=${field}]`)?.focus());
  };
  const ask = (field: HelpField, label: string): ReactNode =>
    session?.ai && (
      <span className="ask">
        {undo?.field === field && (
          <button
            type="button" className="button undo" title="추천을 넣기 전으로 되돌리기"
            onClick={() => {
              changeMeta(undo.old, undo.old.tags?.join(', '));
              setUndo(undefined);
              say('되돌렸습니다');
            }}
          >
            <Icon name="undo" />
            <span>되돌리기</span>
          </button>
        )}
        <button type="button" className="button" aria-expanded={help === field} aria-label={label} title={label} data-ask={field} onClick={() => setHelp(help === field ? undefined : field)}>추천</button>
      </span>
    );

  const { save: kept } = editing;
  const isTranslation = !isNewPost && lang !== 'ko';
  return (
    <>
      <header className="bar edit-bar">
        <h1 className="sr">글 편집기</h1>
        <BackLink />
        <p className={kept.kind === 'failed' || kept.kind === 'elsewhere' ? 'save bad' : 'save'} title="글은 이 브라우저에 저장됩니다">
          {kept.kind === 'failed' || kept.kind === 'elsewhere' ? '저장되지 않음' : kept.kind === 'saving' ? '저장 중' : kept.kind === 'none' || !isWorth(work) ? '자동 저장' : <span>이 브라우저에 <span className="nb">저장됨 {clock(kept.at)}</span></span>}
          {work.pull !== undefined && <span className="wide-only">{isChanged ? `그 뒤 고친 것은 PR #${work.pull}에 올리지 않았습니다` : `PR #${work.pull}에 있는 글입니다`}</span>}
        </p>
        {!isNewPost && <Menu className="wide-only" label={LANG_NAMES[lang]} align="right" items={languageItems} />}
        <Menu className="wide-only" label="파일" align="right" items={fileItems} />
        <Menu
          className="narrow-only" label="더 보기" align="right"
          items={[...(isNewPost ? [] : languageItems), ...fileItems, { id: 'theme', label: themeLabel(theme), run: flipTheme }, { id: 'logout', label: '로그아웃', run: logout }]}
        />
        <button type="button" className="tool toggle wide-only" aria-pressed={editing.isSynced} title="편집기와 미리보기를 함께 움직인다" onClick={editing.flipSync}>
          <span className="box">{editing.isSynced && <Icon name="check" />}</span>
          스크롤 맞춤
        </button>
        <MainButton why={why} onClick={() => openSave()}>
          {work.pull !== undefined ? 'PR에 저장' : <><span className="wide-only">저장하고 PR 만들기</span><span className="narrow-only">PR 만들기</span></>}
        </MainButton>
        <span className="wide-only"><ThemeButton /></span>
      </header>

      {isLoggedOut && (
        <Banner tone="bad" title="로그인이 끝났습니다" actions={<button type="button" className="button" onClick={() => login()}>다시 로그인</button>}>
          <p>글은 이 브라우저에 계속 저장됩니다. 로그인하면 이 화면으로 돌아옵니다.</p>
        </Banner>
      )}
      {away && !isLoggedOut && (
        <Banner tone="bad" title={away.message} actions={<button type="button" className="button" onClick={reconnect}>다시 연결</button>}>
          <p>글은 이 브라우저에 계속 저장됩니다. 연결되면 PR을 만들 수 있습니다.</p>
        </Banner>
      )}
      {kept.kind === 'failed' && (
        <Banner
          tone="bad" title="이 브라우저에 저장하지 못했습니다"
          actions={<><button type="button" className="button" onClick={editing.store}>다시 저장</button><button type="button" className="button main" onClick={downloadPost}>내려받기</button></>}
        >
          <p>저장 공간이 찼거나 막혀 있습니다. 창을 닫으면 {work.savedAt ? `${clock(work.savedAt)} 뒤에 쓴 글이` : '쓴 글이'} 사라집니다.</p>
        </Banner>
      )}
      {kept.kind === 'elsewhere' && (
        <Banner
          tone="bad" title="다른 창에서 이 글이 바뀌었습니다"
          actions={<><button type="button" className="button" onClick={() => location.reload()}>그 글 열기</button><button type="button" className="button" onClick={editing.takeOver}>이 창의 글 저장</button></>}
        >
          <p>지금 이 창에서 쓰는 글은 저장되지 않습니다.</p>
        </Banner>
      )}
      {hasConflict && (
        <Banner
          tone={isUnresolved || others.length ? 'bad' : 'good'}
          title={isUnresolved ? '이 글이 다른 곳에서 먼저 바뀌었습니다' : others.length ? `${LANG_NAMES[others[0]!]} 글에도 겹친 곳이 있습니다` : open === 0 && !clashes.length && !marks.some(({ spot }) => spot) ? '다른 곳에서 바뀐 것을 합쳤습니다' : '겹친 곳을 모두 정했습니다'}
          actions={!isUnresolved && others[0] && <button type="button" className="button" onClick={() => onLang(others[0]!)}>{LANG_NAMES[others[0]]} 열기</button>}
        >
          <p>{isUnresolved ? `내 글은 이 브라우저에 그대로 있습니다. 겹친 곳 ${open}개에서 남길 글을 고르세요.` : '저장하면 합친 글이 올라갑니다.'}</p>
        </Banner>
      )}

      <section className={isFormOpen ? 'post-info open' : 'post-info'} aria-label="글 정보">
        <button type="button" className="tool fold" aria-expanded={isFormOpen} onClick={() => setFormOpen(!isFormOpen)}>
          <Icon name="chevron" />
          글 정보
          {!isFormOpen && <span className="now">{meta.title || '제목 없음'}</span>}
        </button>
        {isFormOpen && (
          <PostForm
            meta={meta} tagText={editing.tagText} data={data} isTranslation={isTranslation}
            fixedPath={isNewPost ? undefined : original ? '공개된 주소라서 바꾸지 않습니다' : 'PR을 만든 뒤에는 바꾸지 않습니다'}
            onChange={(change, text) => {
              setUndo(undefined);
              changeMeta(change, text);
            }}
            after={{ title: ask('title', '제목과 부제목 추천'), path: ask('path', isNewPost ? '경로와 태그 추천' : '태그 추천') }}
            panel={
              help && (
                <SuggestPanel
                  key={help} field={help} meta={meta} draft={draft} isPathFixed={!isNewPost} onClose={closeHelp}
                  onApply={(next) => {
                    setUndo({ field: help, old: Object.fromEntries(Object.keys(next).map((name) => [name, meta[name as keyof Meta]])) });
                    changeMeta(next, next.tags?.join(', '));
                    closeHelp();
                    say('추천을 넣었습니다');
                  }}
                />
              )
            }
          />
        )}
      </section>

      {tablist(['edit', ...tabs], 'narrow-only')}
      <main id="main" tabIndex={-1}>
        <Split
          tab={now === 'edit' ? 'edit' : 'preview'}
          left={
            <EditPane editing={editing}>
              {doubts.length > 0 && (
                <div className="doubts" role="group" aria-label="메모에 없는 문장">
                  <p><Icon name="warning" /><span><b>메모에 없는 문장 {doubtNow + 1}/{doubts.length}</b>{doubts[doubtNow]?.doubt?.part && <> {doubts[doubtNow].doubt.part}</>}</span></p>
                  <div>
                    <button type="button" className="tool" onClick={() => stepTo(doubtNow - 1)}>이전</button>
                    <button type="button" className="tool" onClick={() => stepTo(doubtNow + 1)}>다음</button>
                    <button type="button" className="button" onClick={() => settle([doubts[doubtNow]!.id])}>확인함</button>
                    {doubts.length > 1 && <button type="button" className="tool" onClick={() => settle(doubts.map(({ id }) => id))}>모두 확인함</button>}
                  </div>
                </div>
              )}
            </EditPane>
          }
          right={
            <section className="pane preview" aria-label={TAB_NAMES[now === 'edit' ? 'preview' : now]}>
              {tablist(tabs, 'wide-only')}
              <div className="frame" id="pane-preview" role="tabpanel" aria-label="미리보기" hidden={now !== 'preview' && now !== 'edit'} ref={editing.previewBox}>
                {facts.isEmpty && (
                  <div className="empty">
                    <p>글을 쓰면 위키에 나올 모습이 여기에 보입니다.</p>
                    {session?.ai && <button type="button" className="button" onClick={() => show('ai')}>메모로 초안 쓰기</button>}
                  </div>
                )}
              </div>
              {editing.problem && (now === 'preview' || now === 'edit') && <p className="problem" role="status"><Icon name="warning" />{editing.problem}</p>}
              {session?.ai && (
                <div className="scroll" id="pane-ai" role="tabpanel" aria-label="AI" hidden={now !== 'ai'}>
                  <AiPane
                    memo={memo} chosen={chosen} isBodyEmpty={!snapshot.body.trim()} notes={notes}
                    onMemo={(text) => {
                      setMemo(text);
                      work.memo = text;
                      editing.storeSoon();
                    }}
                    onForget={() => {
                      work.notes = undefined;
                      setNotes(undefined);
                      editing.store();
                    }}
                    onInsert={insertDraft} onBegin={beginRefine} onReplace={replaceTarget} onPickAgain={pickShorter}
                  />
                </div>
              )}
              {original && <div className="scroll" id="pane-diff" role="tabpanel" aria-label="차이" hidden={now !== 'diff'}>{now === 'diff' && <DiffView before={original} after={shownText} />}</div>}
              {hasConflict && (
                <div className="scroll" id="pane-conflict" role="tabpanel" aria-label="겹친 곳" hidden={now !== 'conflict'}>
                  <ConflictView spots={marks.filter(({ spot }) => spot)} clashes={clashes} merges={work.merges[lang] ?? { mine: 0, theirs: 0 }} onSpot={chooseSpot} onField={chooseField} onShow={showMark} />
                </div>
              )}
            </section>
          }
        />
      </main>

      <FilePicker asked={asked} onFile={(file) => void openChosen(file)} />
      <EditDialogs editing={editing} />
      {dialog?.kind === 'save' && (
        <SaveDialog
          drafts={savedLangs.map((other) => (other === lang ? draft() : textOf(work, other)))} isNewPost={isNewPost} path={work.path || meta.path} title={meta.title} data={data} has={has}
          only={dialog.only} first={isNewPost ? lastLangs() : TARGETS.filter((other) => has.includes(other))} pull={work.pull} problem={saving.problem} isBusy={saving.isBusy}
          onGoTo={goTo} onClose={closeDialog} onSave={(choice) => (dialog.only ? onTranslate(choice.langs) : onSave(choice))}
          onAdopt={(pull) => (dialog.only ? onTranslate([dialog.only], pull) : onAdopt(pull))}
        />
      )}
      {dialog?.kind === 'session' && <SessionDialog size={facts.characters} savedAt={kept.kind === 'saved' ? clock(kept.at) : undefined} onDownload={downloadPost} onClose={closeDialog} />}
      {dialog?.kind === 'replace' && (
        <Modal title="지금 쓰던 글을 바꿀까요?" onClose={closeDialog} startsAtTitle>
          <p>불러온 글이 제목과 본문을 대신합니다. 남겨 둘 글이면 먼저 내려받으세요.</p>
          <div className="actions">
            <button type="button" className="button" onClick={() => replaceText(dialog.draft)}>바꾸기</button>
            <button type="button" className="button" onClick={() => { downloadPost(); replaceText(dialog.draft); }}>내려받고 바꾸기</button>
            <button type="button" className="button main" onClick={closeDialog}>계속 쓰기</button>
          </div>
        </Modal>
      )}
      {dialog?.kind === 'remove' && (
        <Modal title={isNewPost ? '이 초안을 지울까요?' : '고친 것을 버릴까요?'} onClose={closeDialog} startsAtTitle>
          <p>{isNewPost ? '이 브라우저에만 있는 글이라 되돌릴 수 없습니다.' : `이 브라우저에만 있는 변경이라 되돌릴 수 없습니다. ${work.pull !== undefined ? 'PR' : '위키'}에 있는 글은 그대로입니다.`}</p>
          <div className="actions">
            <button
              type="button" className="button"
              onClick={() => {
                isSaved.current = true;
                void removeWork(work.id).then(() => {
                  say(isNewPost ? '초안을 지웠습니다' : '고친 것을 버렸습니다');
                  go(placeTo.posts);
                });
              }}
            >
              {isNewPost ? '지우기' : '버리기'}
            </button>
            <button type="button" className="button main" onClick={closeDialog}>계속 쓰기</button>
          </div>
        </Modal>
      )}
    </>
  );
}
