// The first screen: what was begun, and every post of the wiki.
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { categoryName } from '../../../../src/data/categories.ts';
import { LANG_NAMES, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import { ancestry } from '../../../../src/lib/site-index.ts';
import type { ListedPost, PostBrief, PullBrief, PullDetail, TranslationJob } from '../../server/api.ts';
import { search } from '../editor/search.ts';
import { Folders } from '../post/folders.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { Menu } from '../ui/Menu.tsx';
import { Modal } from '../ui/Modal.tsx';
import { api, isAway, Problem, problemOf } from './api.ts';
import { briefOf, count, isNarrow, knownWiki, loadWiki, placeName, placeTo, TARGETS, topOf, useAdmin, useTitle, when, type Wiki } from './context.ts';
import { allWorks, isNew, isWorth, textOf, type Work } from './drafts.ts';
import { Banner, LoggedOut, ThemeButton } from './parts.tsx';
import { forgetPublished, forgetWanted, isOpen, missingOf, nextOf, publishing, readMarks, titleKept, wantedOf, type Next, type Publishing } from './pull-state.ts';

interface Filter {
  query: string;
  folder: string;
  lang: Lang | '';
  missing: Lang | 'any' | '';
}
const NONE: Filter = { query: '', folder: '', lang: '', missing: '' };
/** What the list was set to, for the way back from a post */
let kept = NONE;

const mainOf = ({ langs }: ListedPost): PostBrief => langs.ko ?? Object.values(langs)[0]!;
const dayOf = (at: string): string => at.slice(0, 10);

interface Begun {
  pulls: PullBrief[];
  jobs: TranslationJob[];
  published: { one: Publishing; detail: PullDetail | undefined }[];
  at: number;
}
const isBusy = ({ pulls, jobs, published }: Begun): boolean => published.length > 0 || jobs.some(({ state }) => state === 'run') || pulls.some(({ checks }) => checks.state === 'run' || checks.state === 'wait');

async function loadBegun(): Promise<Begun> {
  const [{ pulls }, { jobs }, published] = await Promise.all([
    api.pulls(),
    api.jobs(),
    Promise.all(publishing().map(async (one) => ({ one, detail: await api.pull(one.number).catch(() => undefined) }))),
  ]);
  for (const { one, detail } of published) if (detail?.deployment?.state === 'live') forgetPublished(one.number);
  for (const { pull, state } of jobs) if (pull !== undefined && state === 'done' && !jobs.some((other) => other.pull === pull && isOpen(other))) forgetWanted(pull);
  return { pulls, jobs, published: published.filter(({ detail }) => detail?.deployment?.state !== 'live'), at: Date.now() };
}

export function Posts() {
  const { say, logout, isLoggedOut } = useAdmin();
  const [wiki, setWiki] = useState<Wiki>();
  const [begun, setBegun] = useState<Begun>();
  const [problem, setProblem] = useState<Problem>();
  const [works, setWorks] = useState(() => allWorks().filter(isWorth));
  // The editor that was left keeps its last words only now, after this screen was drawn.
  useEffect(() => setWorks(allWorks().filter(isWorth)), []);
  const [filter, setFilter] = useState(kept);
  const [isChoosing, setChoosing] = useState(false);
  const [round, setRound] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const found = useRef<HTMLElement>(null);
  useTitle('글 목록');
  const change = (next: Partial<Filter>): void => setFilter((old) => (kept = { ...old, ...next }));

  // ---- From the server, and until it answers from this browser ----
  useEffect(() => {
    void knownWiki().then((known) => known && setWiki((now) => now ?? known));
  }, []);
  useEffect(() => {
    let isGone = false;
    let timer = 0;
    const fail = (error: unknown): void => {
      if (!isGone) setProblem(problemOf(error));
    };
    const askWork = async (): Promise<void> => {
      let isQuick = false;
      if (document.visibilityState !== 'hidden') {
        const next = await loadBegun();
        if (isGone) return;
        setBegun(next);
        isQuick = isBusy(next);
      }
      timer = window.setTimeout(() => void askWork().catch(fail), isQuick ? 12_000 : 60_000);
    };
    void Promise.all([
      loadWiki().then((next) => !isGone && setWiki(next)),
      askWork(),
    ]).then(() => {
      if (isGone) return;
      setProblem(undefined);
      if (round) say('다시 연결했습니다');
    }, fail);
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, [round, say]);

  // ---- Finding ----
  const posts = useMemo(
    () => (wiki?.list.posts ?? []).filter(({ langs }) => Object.keys(langs).length).sort((a, b) => (mainOf(a).updatedAt < mainOf(b).updatedAt ? 1 : -1)),
    [wiki],
  );
  const folders = useMemo(() => new Folders(posts.map((post) => ({ lang: 'ko', path: post.path, title: mainOf(post).title }))), [posts]);
  const used = useDeferredValue(filter);
  const shown = useMemo(() => {
    const { query, folder, lang, missing } = used;
    const fits = ({ path, langs }: ListedPost): boolean =>
      (!folder || path.startsWith(`${folder}/`)) && (!lang || !!langs[lang]) && (!missing || (missing === 'any' ? LANGS.some((one) => !langs[one]) : !langs[missing]));
    return search(query, posts.filter(fits), (post) => [mainOf(post).title, post.path, ...mainOf(post).tags, ...Object.values(post.langs).map(({ title }) => title)]);
  }, [used, posts]);
  const pullOf = useMemo(() => new Map(begun?.pulls.flatMap(({ number, posts: changed }) => changed.map(({ path }) => [path, number] as const))), [begun]);
  const { query, folder, lang, missing } = filter;
  const isFiltered = !!(query || folder || lang || missing);
  const clear = (): void => {
    change(NONE);
    field.current?.focus();
  };
  const isFirst = useRef(true);
  useEffect(() => {
    if (!wiki) return;
    const timer = setTimeout(() => say(`글 ${shown.length}편`), 600);
    return () => clearTimeout(timer);
  }, [shown.length, say, wiki]);
  // On a phone the work in hand fills the first screen: show what was found.
  useEffect(() => {
    if (!isFirst.current && isFiltered && isNarrow()) found.current?.scrollIntoView();
    isFirst.current = false;
  }, [isFiltered, query, folder, lang, missing]);
  useEffect(() => {
    if (kept.folder) document.querySelector('.browse>.tree [aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [wiki]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || /INPUT|TEXTAREA|SELECT/.test((event.target as Element).tagName) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      field.current?.focus();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  /** From the search field into the titles, and between them */
  const onArrows = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    const titles = [...(list.current?.querySelectorAll<HTMLElement>('.post-title') ?? [])];
    const at = titles.indexOf(document.activeElement as HTMLElement);
    if (at < 0 && document.activeElement !== field.current) return;
    event.preventDefault();
    const to = at + (event.key === 'ArrowDown' ? 1 : -1);
    (to < 0 ? field.current : titles[Math.min(to, titles.length - 1)])?.focus();
  };

  const tree = (
    <FolderTree
      folders={folders} total={posts.length} folder={folder}
      onChoose={(next) => {
        change({ folder: next });
        setChoosing(false);
      }}
    />
  );
  return (
    <>
      <header className="bar">
        <a className="home-link" href="#posts">
          <img src="/wiki/logo-mark.svg" alt="" width="28" height="28" onError={(event) => void (event.currentTarget.style.visibility = 'hidden')} />
          <h1>요우데브위키 어드민</h1>
        </a>
        <span className="spacer" />
        <a className="button main" href="#new">새 글</a>
        <button type="button" className="tool wide-only" onClick={logout}>로그아웃</button>
        <Menu className="narrow-only" label="더 보기" align="right" items={[{ id: 'logout', label: '로그아웃', run: logout }]} />
        <ThemeButton />
      </header>
      <LoggedOut>쓰던 글은 이 브라우저에 그대로 있습니다. 로그인하면 이 화면으로 돌아옵니다.</LoggedOut>
      <main className="page" id="main" tabIndex={-1} onKeyDown={onArrows}>
        {problem && !isLoggedOut && (
          <Banner tone="bad" title={problem.message} actions={<button type="button" className="button" onClick={() => setRound(round + 1)}>다시 연결</button>}>
            <p>{wiki ? `${when(wiki.at)}에 받은 목록을 보여 줍니다. ` : ''}글은 계속 쓸 수 있고 PR의 상태는 연결되면 새로 받습니다.</p>
          </Banner>
        )}
        <WorkInHand works={works} begun={begun} wiki={wiki} isAway={!!problem && isAway(problem)} />
        {!wiki ? (
          <p className="pane-note" role="status">{problem ? '글 목록을 받지 못했습니다' : '글 목록을 받는 중입니다'}</p>
        ) : (
          <div className="browse">
            <nav className="tree wide-only" aria-label="분류">{tree}</nav>
            <section className="found" aria-labelledby="posts-title" ref={found}>
              <div className="filters" role="search">
                <h2 id="posts-title">{folder ? categoryName(folder, 'ko') : '모든 글'} <span>{count(shown.length)}편</span></h2>
                <div className="find">
                  <Icon name="search" />
                  <input ref={field} type="search" value={query} autoComplete="off" aria-label="글 검색" placeholder="제목, 경로, 태그" onChange={(event) => change({ query: event.target.value })} />
                  <kbd className="wide-only" aria-hidden="true">/</kbd>
                </div>
                <button type="button" className="button narrow-only folder-button" onClick={() => setChoosing(true)}>
                  분류: {folder ? categoryName(folder, 'ko') : '전체'}
                  <Icon name="chevron" />
                </button>
                <label className="pick">
                  <span>언어</span>
                  <select value={lang} onChange={(event) => change({ lang: event.target.value as Filter['lang'] })}>
                    <option value="">전체</option>
                    {LANGS.map((one) => <option key={one} value={one}>{LANG_NAMES[one]}</option>)}
                  </select>
                </label>
                <label className="pick">
                  <span>번역</span>
                  <select value={missing} onChange={(event) => change({ missing: event.target.value as Filter['missing'] })}>
                    <option value="">전체</option>
                    <option value="any">하나라도 없는 글</option>
                    {TARGETS.map((one) => <option key={one} value={one}>{LANG_NAMES[one]} 없음</option>)}
                  </select>
                </label>
                {isFiltered && <button type="button" className="tool clear" onClick={clear}><Icon name="close" />모두 지우기</button>}
              </div>
              {shown.length ? (
                <>
                  <div className="post-row post-head wide-only" aria-hidden="true">
                    <span className="post-name"><span>글</span><span className="wide-where">분류</span></span>
                    <span>수정일</span>
                    <span className="langs">{LANGS.map((one) => <span key={one}>{one}</span>)}</span>
                  </div>
                  <ul className="plain post-list" ref={list}>
                    {shown.map((post) => <Row key={post.path} post={post} pull={pullOf.get(post.path)} />)}
                  </ul>
                </>
              ) : (
                <div className="nothing">
                  <p>{used.folder && `${categoryName(used.folder, 'ko')} 분류에서 `}{used.query ? `"${used.query}"에 맞는 글이 없습니다.` : '맞는 글이 없습니다.'}</p>
                  {folder && query && <button type="button" className="button" onClick={() => change({ folder: '' })}>모든 분류에서 찾기</button>}
                  <button type="button" className="button" onClick={clear}>모두 지우기</button>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
      {isChoosing && (
        <Modal title="분류" onClose={() => setChoosing(false)} className="tree-dialog">
          <nav className="tree" aria-label="분류">{tree}</nav>
          <div className="actions"><button type="button" className="button" onClick={() => setChoosing(false)}>닫기</button></div>
        </Modal>
      )}
    </>
  );
}

const Row = memo(function Row({ post, pull }: { post: ListedPost; pull: number | undefined }) {
  const main = mainOf(post);
  const first = LANGS.find((lang) => post.langs[lang])!;
  return (
    <li className="post-row">
      <div className="post-name">
        <a className="post-title" href={placeTo.edit(first, post.path)}>{main.title}</a>
        <p className="where">
          <span className="cat" data-cat={topOf(post.path)}>{placeName(post.path)}</span>
          {main.draft && <span className="busy">공개하지 않음</span>}
          {pull !== undefined && <a className="busy" href={placeTo.pull(pull)}>PR #{pull} 열림</a>}
        </p>
      </div>
      <time dateTime={main.updatedAt}>{dayOf(main.updatedAt)}</time>
      <ul className="plain langs" aria-label="언어">
        {LANGS.map((lang) => (
          <li key={lang}>
            {post.langs[lang] ? (
              <a href={placeTo.edit(lang, post.path)} aria-label={`${LANG_NAMES[lang]} 열기`} title={`${LANG_NAMES[lang]} 열기`}>{lang}</a>
            ) : (
              <span className="none" title={`${LANG_NAMES[lang]} 없음`}>
                <span aria-hidden="true">{lang}</span>
                <span className="sr">{LANG_NAMES[lang]} 없음</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
});

function FolderTree({ folders, total, folder, onChoose }: { folders: Folders; total: number; folder: string; onChoose: (folder: string) => void }) {
  const open = new Set(ancestry(folder));
  const level = (parent: string, depth: number): ReactNode => (
    <ul className="plain">
      {folders.children(parent).map(({ path, title, posts, folders: below }) => (
        <li key={path}>
          <button type="button" className={`depth-${depth}`} aria-current={path === folder || undefined} aria-expanded={below ? open.has(path) : undefined} onClick={() => onChoose(path)}>
            <span>{title}</span>
            <small>{posts}</small>
          </button>
          {open.has(path) && below > 0 && level(path, depth + 1)}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <button type="button" className="depth-0" aria-current={!folder || undefined} onClick={() => onChoose('')}>
        <span>전체</span>
        <small>{total}</small>
      </button>
      {level('', 0)}
    </>
  );
}

const TONE: Record<Next['tone'], IconName | undefined> = { good: 'check', bad: 'warning', wait: 'clock', plain: undefined };

/** What the owner has begun: drafts of this browser, open pull requests, translations, and what is on its way to the wiki */
function WorkInHand({ works, begun, wiki, isAway }: { works: Work[]; begun: Begun | undefined; wiki: Wiki | undefined; isAway: boolean }) {
  const titleOf = (path: string): string => {
    const post = wiki && briefOf(wiki.list, path);
    return (post && mainOf(post).title) || (path.split('/').at(-1) ?? path);
  };
  const row = (key: string, kind: string, title: string, place: string, { tone, text, action }: Next): ReactNode => (
    <li key={key}>
      <span className="kind">{kind}</span>
      <div>
        <a className="post-title" href={place}>{title}</a>
        <p className={`state ${tone}`}>{TONE[tone] && <Icon name={TONE[tone]} />}{text}</p>
      </div>
      <a className="button" href={place} aria-label={`${action}: ${title}`}>{action}</a>
    </li>
  );
  const pulls = (begun?.pulls ?? []).map((pull) => {
    const path = pull.posts.find(({ lang }) => lang === 'ko')?.path ?? pull.posts[0]?.path;
    const mine = (begun?.jobs ?? []).filter((job) => job.pull === pull.number);
    const job = mine.find(isOpen);
    return row(`pull-${pull.number}`, `PR #${pull.number}`, titleKept(pull.number) ?? (path ? titleOf(path) : pull.title), placeTo.pull(pull.number), nextOf(pull, job, readMarks(pull.number), job ? [] : missingOf(wantedOf(pull.number), pull)));
  });
  const jobs = (begun?.jobs ?? []).filter((job) => job.pull === undefined && isOpen(job)).map((job) =>
    row(`job-${job.id}`, '번역', titleOf(job.path), placeTo.translating(job.id), job.state === 'run' ? { tone: 'wait', text: '번역하는 중', action: '열기' } : { tone: 'bad', text: '번역에서 고를 것이 있습니다', action: '고르기' }),
  );
  const published = (begun?.published ?? []).map(({ one, detail }) => {
    const state = detail?.deployment?.state;
    const next: Next =
      state === 'failed' ? { tone: 'bad', text: '위키에 올리지 못했습니다', action: '보기' }
      : state === 'approval' ? { tone: 'bad', text: 'GitHub에서 승인을 기다립니다', action: '보기' }
      : state === 'unknown' ? { tone: 'bad', text: '위키에 올라갔는지 확인하지 못했습니다', action: '보기' }
      : { tone: 'wait', text: '위키에 올리는 중', action: '보기' };
    return row(`published-${one.number}`, `PR #${one.number}`, one.title, placeTo.pull(one.number), next);
  });
  const drafts = works.map((work) => {
    const title = textOf(work, work.lang).title || (work.path ? titleOf(work.path) : '제목 없는 글');
    return row(work.id, isNew(work) ? '초안' : '고치던 글', title, isNew(work) ? placeTo.draft(work.id) : placeTo.edit(work.lang, work.path), { tone: 'plain', text: `${when(work.savedAt)}에 이 브라우저에 저장됨`, action: '이어 쓰기' });
  });
  const rows = [...published, ...jobs, ...pulls, ...drafts];
  if (!rows.length) return null;
  return (
    <section className="work" aria-labelledby="work-title">
      <h2 id="work-title">하던 일</h2>
      <ul className="plain">{rows}</ul>
      {isAway && begun && <p className="muted">PR의 상태는 {when(begun.at)} 기준입니다.</p>}
    </section>
  );
}
