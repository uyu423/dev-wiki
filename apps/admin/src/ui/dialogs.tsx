import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { DEFAULT_LANG, LANG_NAMES, type Lang } from '../../../../src/i18n/langs.ts';
import { search } from '../editor/search.ts';
import { isImageName, readyImage, suggestName, type ReadyImage } from '../post/images.ts';
import { EXAMPLES, type Example, type KnownPost } from '../wiki-data.ts';

/** `dialog` of the browser: it keeps the focus inside, closes with Escape and gives the focus back. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  // In the layout phase: the dialog has to be closed before it leaves the page, or the focus is lost.
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={box}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ onKeep, onDownload, onReplace }: { onKeep: () => void; onDownload: () => void; onReplace: () => void }) {
  return (
    <Modal title="지금 쓰던 글을 지우고 열까요?" onClose={onKeep}>
      <p>이 브라우저에는 글을 하나만 저장합니다. 남겨 둘 글이면 먼저 내려받으세요.</p>
      <div className="actions">
        <button type="button" className="button" onClick={onReplace}>지우고 열기</button>
        <button type="button" className="button" onClick={onDownload}>내려받고 열기</button>
        <button type="button" className="button main" onClick={onKeep}>계속 쓰기</button>
      </div>
    </Modal>
  );
}

export function ExamplesDialog({ onChoose, onClose }: { onChoose: (example: Example) => void; onClose: () => void }) {
  return (
    <Modal title="예시 글 열기" onClose={onClose}>
      <ul className="choices">
        {EXAMPLES.map((example) => (
          <li key={example.id}>
            <button type="button" onClick={() => onChoose(example)}>
              <span>{example.title}</span>
              <small>{example.about}</small>
            </button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" className="button" onClick={onClose}>닫기</button>
      </div>
    </Modal>
  );
}

/** One version of each post: that of the language of the draft, or else the Korean one, as docs/WRITING.md asks. */
export function linkablePosts(posts: KnownPost[], lang: Lang): KnownPost[] {
  const byPath = new Map<string, KnownPost>();
  for (const post of posts) {
    const known = byPath.get(post.path);
    if (!known || post.lang === lang || (post.lang === DEFAULT_LANG && known.lang !== lang)) byPath.set(post.path, post);
  }
  return [...byPath.values()];
}

export function PostLinkDialog({ posts, lang, onChoose, onClose }: { posts: KnownPost[]; lang: Lang; onChoose: (post: KnownPost) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const id = useId();
  const candidates = useMemo(() => linkablePosts(posts, lang), [posts, lang]);
  const found = useMemo(() => search(query, candidates, (post) => [post.title, post.path], 30), [query, candidates]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Newer browsers return a promise, which React would take for the clean-up.
    void list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const onKeyDown = (event: KeyboardEvent): void => {
    // Enter and the arrows belong to the input method while a syllable is open.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 }[event.key];
    if (to !== undefined && found.length) {
      event.preventDefault();
      setAt((to + found.length) % found.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const post = found[at];
      if (post) onChoose(post);
    }
  };
  return (
    <Modal title="내부 글 링크" onClose={onClose}>
      <label htmlFor={`${id}-query`}>제목이나 경로</label>
      <input
        id={`${id}-query`}
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        aria-activedescendant={found.length ? `${id}-${at}` : undefined}
        autoComplete="off"
        autoFocus
        value={query}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          setQuery(event.target.value);
          setAt(0);
        }}
      />
      <ul className="choices results" role="listbox" id={`${id}-list`} aria-label="글" ref={list}>
        {found.map((post, i) => (
          <li key={post.path} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => onChoose(post)} onPointerMove={() => setAt(i)}>
            <span>{post.title}</span>
            <small>
              {post.lang !== lang && `${LANG_NAMES[post.lang]} · `}
              {post.path}
            </small>
          </li>
        ))}
      </ul>
      {!found.length && <p role="status">찾은 글이 없습니다.</p>}
      <div className="actions">
        <button type="button" className="button" onClick={onClose}>닫기</button>
      </div>
    </Modal>
  );
}

interface ImageProps {
  file: File;
  /** `2 / 3` when there are several */
  count: string;
  isTaken: (name: string) => boolean;
  onInsert: (image: ReadyImage, name: string, alt: string) => void;
  onClose: () => void;
}

export function ImageDialog({ file, count, isTaken, onInsert, onClose }: ImageProps) {
  const [ready, setReady] = useState<ReadyImage & { url: string }>();
  const [problem, setProblem] = useState('');
  const [name, setName] = useState(() => suggestName(file.name));
  const [alt, setAlt] = useState('');
  const [isSent, setSent] = useState(false);
  const id = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const altInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let url = '';
    let isGone = false;
    readyImage(file).then(
      (image) => {
        if (isGone) return;
        url = URL.createObjectURL(image.blob);
        setReady({ ...image, url });
      },
      (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      isGone = true;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const nameProblem = !isImageName(name) ? '영어 소문자, 숫자, -로 쓰세요. 예: kafka-lag-dashboard' : isTaken(name) ? '이미 있는 이름입니다' : '';
  const altProblem = alt.trim() ? '' : '이미지가 보여 주는 내용을 쓰세요';
  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    setSent(true);
    if (nameProblem) nameInput.current?.focus();
    else if (altProblem) altInput.current?.focus();
    else if (ready) onInsert(ready, name, alt);
  };
  return (
    <Modal title={`이미지 넣기${count}`} onClose={onClose}>
      {problem ? (
        <>
          <p role="alert">{problem}</p>
          <div className="actions">
            <button type="button" className="button main" onClick={onClose}>닫기</button>
          </div>
        </>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <div className="picture">{ready && <img src={ready.url} alt="" />}</div>
          <p className="hint">
            {ready ? `${ready.width}×${ready.height}, ${Math.ceil(ready.blob.size / 1024)}KB. 위치와 기기 정보는 지웠습니다.` : '줄이는 중입니다…'}
          </p>
          <label htmlFor={`${id}-name`}>파일 이름</label>
          <input
            id={`${id}-name`} ref={nameInput} value={name} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
            aria-describedby={`${id}-name-hint`} aria-invalid={isSent && !!nameProblem} onChange={(event) => setName(event.target.value)}
          />
          <p id={`${id}-name-hint`} className={isSent && nameProblem ? 'hint warn' : 'hint'}>{nameProblem || `/files/${name}.${ready?.extension ?? 'webp'}`}</p>
          <label htmlFor={`${id}-alt`}>대체 텍스트</label>
          <input
            id={`${id}-alt`} ref={altInput} value={alt} autoComplete="off"
            aria-describedby={`${id}-alt-hint`} aria-invalid={isSent && !!altProblem} onChange={(event) => setAlt(event.target.value)}
          />
          <p id={`${id}-alt-hint`} className={isSent && altProblem ? 'hint warn' : 'hint'}>{altProblem || '얼굴, 이름, 계정, 키가 찍히지 않았는지도 보세요'}</p>
          <div className="actions">
            <button type="button" className="button" onClick={onClose}>넣지 않기</button>
            <button type="submit" className="button main">넣기</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
