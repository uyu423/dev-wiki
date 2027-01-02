import { useRef, useState, type ReactNode } from 'react';
import { findLeaks } from '../../../../scripts/authoring/secrets.ts';
import { LANG_NAMES, type Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import type { Finding } from '../../server/api.ts';
import { descriptionHint, pathHint, tagsHint, titleHint } from '../post/hints.ts';
import type { Draft } from '../post/post-file.ts';
import { Icon } from '../ui/Icon.tsx';
import { Modal } from '../ui/Modal.tsx';
import type { WikiData } from '../wiki-data.ts';
import { isAway, type Problem } from './api.ts';
import { count, TARGETS, useAdmin } from './context.ts';
import { describeFinding, whereOf } from './findings.ts';
import { GitHubMark, Safe, Warning } from './parts.tsx';
import { hasLastLangs } from './pull-state.ts';

/** Something to change before, or after, the post is saved */
export interface Todo {
  text: string;
  lang: Lang;
  /** A field of the form, or a line of the text */
  at: 'title' | 'path' | 'description' | 'tags' | number;
  isLeak?: boolean;
}

/** What cannot be saved like this. The rules are those of the form and of `pnpm post:check`. */
export function todosOf(draft: Draft, isNewPost: boolean, data: WikiData): { must: Todo[]; should: Todo[] } {
  const must: Todo[] = [];
  const should: Todo[] = [];
  const { lang, body } = draft;
  const add = (list: Todo[], at: Todo['at'], text: string): void => void list.push({ lang, at, text });
  const [title, description, tags, path] = [titleHint(draft), descriptionHint(draft), tagsHint(draft, data.tags), pathHint(draft, data.posts)];
  if (!draft.title.trim()) add(must, 'title', '제목을 쓰세요');
  else if (title.isWarning) add(should, 'title', `제목: ${title.text}`);
  if (isNewPost) {
    if (!draft.path) add(must, 'path', '경로를 정하세요');
    else if (path.isWarning) add(must, 'path', `경로: ${path.text}`);
    else if (data.posts.some((post) => post.path === draft.path)) add(must, 'path', '이 경로에는 이미 글이 있습니다. 다른 경로를 쓰거나 글 목록에서 그 글을 여세요');
  }
  if (!draft.description.trim()) add(must, 'description', '부제목을 쓰세요. 목록과 검색 결과에 나옵니다');
  else if (description.isWarning) add(should, 'description', `부제목: ${description.text}`);
  if (!body.trim()) add(must, 1, '본문을 쓰세요');
  for (const [at, text] of [['title', draft.title], ['description', draft.description]] as const) {
    if (findLeaks(text).length) must.push({ lang, at, isLeak: true, text: `${at === 'title' ? '제목' : '부제목'}에 비밀값이나 내부 주소처럼 보이는 글이 있습니다` });
  }
  for (const { line, rule } of findLeaks(body)) {
    if (rule !== 'private-ip') must.push({ lang, at: line, isLeak: true, text: `본문 ${line}행에 비밀값이나 내부 주소처럼 보이는 글이 있습니다` });
    else add(should, line, `본문 ${line}행에 내부망의 IP 주소가 있습니다`);
  }
  body.split('\n').forEach((text, i) => {
    if (text.includes('[확인 필요')) add(should, i + 1, `본문 ${i + 1}행에 [확인 필요]가 남아 있습니다`);
  });
  if (tags.isWarning) add(should, 'tags', `태그: ${tags.text}`);
  return { must, should };
}

/** These stop a save whatever the owner says: see ALWAYS in server/save.ts */
const ALWAYS = ['secret', 'internal', 'frontmatter', 'place', 'date', 'created-changed'];
/** What looks like a secret can be accepted one by one, a broken link all the same. */
export const canForce = (findings: Finding[]): boolean => findings.every(({ id, rule }) => id || !ALWAYS.includes(rule));

export interface SaveChoice {
  langs: Target[];
  accepted: string[];
  withErrors: boolean;
}
interface Props {
  /** What is saved: the changed languages, the one on the screen first */
  drafts: Draft[];
  isNewPost: boolean;
  path: string;
  title: string;
  data: WikiData;
  /** Languages that the post has */
  has: Lang[];
  /** Only this translation is wanted, the post itself has not changed. */
  only: Target | undefined;
  first: Target[];
  pull: number | undefined;
  /** Of the last try */
  problem: Problem | undefined;
  isBusy: boolean;
  onGoTo: (todo: Todo) => void;
  onClose: () => void;
  onSave: (choice: SaveChoice) => void;
  /** Goes on in the pull request that already has the post */
  onAdopt: (pull: number) => void;
}

export function SaveDialog({ drafts, isNewPost, path, title, data, has, only, first, pull, problem, isBusy, onGoTo, onClose, onSave, onAdopt }: Props) {
  const { session } = useAdmin();
  const [chosen, setChosen] = useState<Target[]>(only ? [only] : first);
  const [isTrusted, setTrusted] = useState(false);
  const accepted = useRef<string[]>([]);
  const withErrors = useRef(false);
  const todos = only ? [] : drafts.map((draft) => todosOf(draft, isNewPost, data));
  const must = todos.flatMap((todo) => todo.must).filter(({ isLeak }) => !isLeak || !isTrusted);
  const should = todos.flatMap((todo) => todo.should);
  const isKorean = !!only || drafts.some(({ lang }) => lang === 'ko');
  const canTranslate = isKorean && !!session?.ai;
  const save = (): void => {
    if (!isBusy) onSave({ langs: canTranslate ? chosen : [], accepted: accepted.current, withErrors: withErrors.current });
  };
  const list = (items: { text: string; where?: string; go: (() => void) | undefined }[]): ReactNode => (
    <ul className="choices problems">
      {items.map(({ text, where, go }, i) => (
        <li key={i}>
          <button type="button" onClick={go} disabled={!go}><Icon name="warning" /><span>{where && <b>{where} </b>}{text}</span></button>
        </li>
      ))}
    </ul>
  );
  const ofTodo = (todo: Todo): { text: string; go: () => void } => ({ text: (drafts.length > 1 ? `${LANG_NAMES[todo.lang]} ` : '') + todo.text, go: () => onGoTo(todo) });

  if (must.length) {
    const areLeaks = must.every(({ isLeak }) => isLeak);
    return (
      <Modal title={`저장하기 전에 고칠 곳이 ${must.length}개 있습니다`} onClose={onClose} startsAtTitle>
        <p>누르면 그 자리로 갑니다. GitHub에는 아무것도 올리지 않았습니다.</p>
        {list(must.map(ofTodo))}
        {should.length > 0 && (
          <>
            <h3>고치면 좋은 곳</h3>
            {list(should.map(ofTodo))}
          </>
        )}
        <div className="actions">
          {areLeaks && <button type="button" className="button" onClick={() => setTrusted(true)}>비밀값이 아닙니다</button>}
          <button type="button" className="button main" onClick={onClose}>계속 쓰기</button>
        </div>
      </Modal>
    );
  }

  const findings = problem?.code === 'check_failed' ? (problem.details.findings ?? []).filter(({ severity }) => severity === 'error') : [];
  if (findings.length && !isBusy) {
    const secrets = findings.filter(({ id }) => id);
    const others = findings.filter(({ id }) => !id);
    const goOf = ({ lang, path: where, bodyLine }: Finding): (() => void) | undefined => (lang && where === path ? () => onGoTo({ lang, at: bodyLine ?? 'title', text: '' }) : undefined);
    return (
      <Modal title={`검사에서 고칠 곳이 ${findings.length}개 나왔습니다`} onClose={onClose} startsAtTitle>
        <p>누르면 그 자리로 갑니다. GitHub에는 아무것도 올리지 않았습니다.</p>
        {list(findings.map((finding) => ({ text: describeFinding(finding), where: whereOf(finding), go: goOf(finding) })))}
        {secrets.length > 0 && <p className="hint">비밀값이 아니면 그 앞에 확인했다는 표시를 넣고 저장합니다. 표시는 위키 화면에 나오지 않습니다.</p>}
        <div className="actions">
          {canForce(findings) && (
            <button
              type="button" className="button"
              onClick={() => {
                accepted.current = [...accepted.current, ...secrets.map(({ id }) => id!)];
                if (others.length) withErrors.current = true;
                save();
              }}
            >
              {others.length ? '고치지 않고 저장' : '비밀값이 아님, 저장'}
            </button>
          )}
          <button type="button" className="button main" onClick={onClose}>계속 쓰기</button>
        </div>
      </Modal>
    );
  }

  const label = only ? '번역 만들기' : pull ? 'PR에 저장' : '저장하고 PR 만들기';
  return (
    <Modal title={only ? `${LANG_NAMES[only]} 번역 만들기` : pull ? `PR #${pull}에 저장` : '저장하고 PR 만들기'} onClose={isBusy ? () => undefined : onClose} startsAtTitle>
      <p className="save-what">
        <strong lang={drafts[0]?.lang}>{title}</strong>
        <small>{only ? `/ko/${path}` : drafts.map(({ lang }) => `/${lang}/${path}`).join(', ')}</small>
      </p>
      {problem && !isBusy && (
        <>
          <Warning isAlert>{problem.message}</Warning>
          {isAway(problem) && <Safe text="글은 이 브라우저에 그대로 있습니다" />}
        </>
      )}
      {should.length > 0 && (
        <details>
          <summary>고치면 좋은 곳 {should.length}개</summary>
          {list(should.map(ofTodo))}
        </details>
      )}
      {canTranslate && (
        <fieldset className="langs-to-make" disabled={isBusy}>
          <legend>번역할 언어</legend>
          <p className="muted">{only ? '글은 바꾸지 않고 번역만 만듭니다.' : isNewPost ? `${hasLastLangs() ? '지난번에 고른 언어입니다. ' : ''}나중에 만들어도 됩니다.` : '이미 있는 번역을 골라 두었습니다. 바뀐 곳만 다시 번역합니다.'}</p>
          {TARGETS.map((lang) => (
            <label key={lang}>
              <input type="checkbox" checked={chosen.includes(lang)} onChange={(event) => setChosen(TARGETS.filter((other) => (other === lang ? event.target.checked : chosen.includes(other))))} />
              <span lang={lang}>{LANG_NAMES[lang]}</span>
              <small>{has.includes(lang) ? '번역 있음' : '번역 없음'}</small>
            </label>
          ))}
        </fieldset>
      )}
      {isKorean && !session?.ai && <p className="hint">서버에 AI가 설정되어 있지 않아 번역은 만들지 않습니다.</p>}
      <p className="notice"><GitHubMark /><span>공개 저장소라서 PR은 GitHub에서 누구나 볼 수 있습니다. 위키에는 <b>게시</b>를 눌러야 나옵니다.</span></p>
      <div className="actions">
        {canTranslate && <span className="muted" role="status">{chosen.length ? `번역 ${chosen.length}개` : '번역하지 않음'}</span>}
        <button type="button" className="button" aria-disabled={isBusy} onClick={() => !isBusy && onClose()}>취소</button>
        {problem?.code === 'pull_exists' && problem.details.pull ? (
          <button type="button" className="button main" aria-disabled={isBusy} onClick={() => !isBusy && onAdopt(problem.details.pull!)}>PR #{problem.details.pull}에 이어서 저장</button>
        ) : (
          <button type="button" className="button main" aria-disabled={isBusy || (!!only && !chosen.length)} onClick={() => (!only || chosen.length) && save()}>
            {isBusy ? '저장하는 중' : problem ? '다시 저장' : label}
          </button>
        )}
      </div>
      {isBusy && <p className="sr" role="status">저장하는 중입니다</p>}
    </Modal>
  );
}

export function SessionDialog({ size, savedAt, onDownload, onClose }: { size: number; savedAt: string | undefined; onDownload: () => void; onClose: () => void }) {
  const { login } = useAdmin();
  return (
    <Modal title="로그인이 끝나서 GitHub에 저장하지 못했습니다" onClose={onClose} startsAtTitle>
      {savedAt ? <Safe text={`글은 이 브라우저에 있습니다. ${count(size)}자, ${savedAt}에 저장됨`} /> : <Warning isAlert>글을 이 브라우저에 저장하지 못했습니다. 로그인하기 전에 내려받으세요.</Warning>}
      <p>다시 로그인하면 이 화면으로 돌아와 저장을 이어서 합니다.</p>
      <div className="actions">
        <button type="button" className="button" onClick={onDownload}>내려받기</button>
        <button type="button" className="button" onClick={onClose}>나중에</button>
        <button type="button" className="button main" onClick={() => login(true)}>
          <GitHubMark />
          GitHub으로 다시 로그인
        </button>
      </div>
    </Modal>
  );
}
