// One pull request from its making to the published post: translations, checks, reading, publishing.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LANG_NAMES, type Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import type { ChooseRequest, PostContent, PullDetail, TranslationJob, TranslationPart } from '../../server/api.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { Modal } from '../ui/Modal.tsx';
import { api, isAway, Problem, problemOf } from './api.ts';
import { copyText, duration, go, isNarrow, placeName, placeTo, publicName, publicUrl, TARGETS, useAdmin, useSeconds, useTitle, when } from './context.ts';
import { isWorth, read, workAt } from './drafts.ts';
import { describeFinding, whereOf } from './findings.ts';
import { Away, BackLink, Banner, LoggedOut, MainButton, ThemeButton, Warning } from './parts.tsx';
import {
  corrected, forgetPublished, forgetPull, forgetWanted, isMoving, isOpen, keepFixes, keptFixes, markRead, missingOf, nameOf, readMarks, rememberPublished, rememberTitle, rememberWanted, wantedOf, whyNot, type Words,
} from './pull-state.ts';
import { Choose, Review, type Correcting, type Reading } from './Review.tsx';
import { useJob } from './useJob.ts';

type State = 'wait' | 'run' | 'done' | 'bad';
const ICON: Record<State, IconName> = { wait: 'circle', run: 'clock', done: 'check', bad: 'warning' };
const SPOKEN: Record<State, string> = { wait: '기다림', run: '진행 중', done: '끝남', bad: '문제 있음' };
const Mark = ({ state }: { state: State }) => (
  <span className={`mark-state ${state}`}>
    <Icon name={ICON[state]} />
    <span className="sr">{SPOKEN[state]}</span>
  </span>
);

/** GitHub allows so many questions in an hour, and the checks take minutes. */
const OFTEN = 8000;
const SELDOM = 30_000;

/** Seconds since a time that the server or GitHub gave */
const since = (at: string | undefined): number => (at ? Math.max(0, (Date.now() - Date.parse(at)) / 1000) : 0);

/** The pull request, asked again as long as the page is open */
function usePullRequest(number: number | undefined): { pull: PullDetail | undefined; problem: Problem | undefined; refresh: () => void; take: (pull: PullDetail) => void } {
  const [pull, setPull] = useState<PullDetail>();
  const [problem, setProblem] = useState<Problem>();
  const [round, setRound] = useState(0);
  /** An answer that was under way while something newer came does not count. */
  const turn = useRef(0);
  useEffect(() => {
    if (number === undefined) return;
    let timer = 0;
    let isGone = false;
    const ask = async (): Promise<void> => {
      const mine = ++turn.current;
      let isQuick = false;
      try {
        // Nobody is looking: the next visit to the tab asks at once.
        if (document.visibilityState !== 'hidden') {
          const next = await api.pull(number);
          if (isGone || mine !== turn.current) return;
          setPull(next);
          setProblem(undefined);
          isQuick = isMoving(next);
        }
      } catch (error) {
        if (isGone || mine !== turn.current) return;
        const found = problemOf(error);
        setProblem(found);
        if (!isAway(found) && found.code !== 'too_many_requests') return;
      }
      timer = window.setTimeout(() => void ask(), isQuick ? OFTEN : SELDOM);
    };
    void ask();
    const onShow = (): void => {
      if (document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      void ask();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      isGone = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [number, round]);
  const refresh = useCallback(() => setRound((n) => n + 1), []);
  const take = useCallback((next: PullDetail) => {
    turn.current++;
    setPull(next);
    setProblem(undefined);
    setRound((n) => n + 1);
  }, []);
  return { pull, problem, refresh, take };
}

/** `number` is undefined as long as the translations of a published post have no pull request yet. */
export function PullPage({ number, jobId }: { number: number | undefined; jobId: string | undefined }) {
  const { say, isLoggedOut, session } = useAdmin();
  const { pull, problem, refresh, take } = usePullRequest(number);
  const [foundJob, setFoundJob] = useState<string | undefined>(jobId);
  /** Whether the server was asked for translations: before that nothing counts as missing. */
  const [isJobKnown, setJobKnown] = useState(!!jobId);
  const follow = useJob(foundJob);
  const job = follow.job?.kind === 'translation' ? follow.job : undefined;
  const [content, setContent] = useState<PostContent>();
  const [lang, setLang] = useState<Lang>();
  const [dialog, setDialog] = useState<'publish'>();
  const [isPublishing, setPublishing] = useState(false);
  const [publishProblem, setPublishProblem] = useState<Problem>();
  const [saving, setSaving] = useState<Correcting>({ isBusy: false, problem: undefined });
  const [choiceProblem, setChoiceProblem] = useState<Problem>();
  const [isChoosing, setChoosing] = useState(false);
  const [marks, setMarks] = useState(() => (number === undefined ? {} : readMarks(number)));
  const [fixes, setFixes] = useState(() => (number === undefined ? {} : keptFixes(number)));
  const [wanted, setWanted] = useState(() => (number === undefined ? undefined : wantedOf(number)));
  const isBusy = useRef(false);

  const path = pull?.posts.find((post) => post.lang === 'ko')?.path ?? pull?.posts[0]?.path ?? job?.path;
  const head = pull?.head;
  const moment = isOpen(job) ? job : undefined;
  const missing = useMemo(() => (pull && isJobKnown && !moment ? missingOf(wanted, pull) : []), [pull, isJobKnown, moment, wanted]);

  // ---- The translations that this session has begun ----
  const findJob = useCallback(async (): Promise<void> => {
    const { jobs } = await api.jobs();
    const mine = jobs.filter((one) => one.pull === number);
    setFoundJob((mine.find(isOpen) ?? mine.at(-1))?.id);
    setJobKnown(true);
  }, [number]);
  useEffect(() => {
    if (number !== undefined) void findJob().catch(() => undefined);
  }, [number, findJob, isLoggedOut]);
  useEffect(() => {
    // The server was started again, or the session is another one.
    if (follow.problem?.code === 'not_found' && number !== undefined) setFoundJob(undefined);
  }, [follow.problem, number]);
  useEffect(() => {
    if (!job) return;
    if (number === undefined && job.pull !== undefined) return location.replace(placeTo.pull(job.pull));
    if (job.state !== 'done') return;
    if (number !== undefined) {
      forgetWanted(number);
      setWanted(undefined);
      refresh();
    }
  }, [job?.state, job?.commit, job?.pull, number, refresh]);

  // ---- The texts ----
  useEffect(() => {
    if (!path || (number !== undefined && !head)) return;
    let isGone = false;
    api.post(path, number).then(
      (next) => !isGone && setContent(next),
      () => undefined,
    );
    return () => void (isGone = true);
  }, [path, head, number]);
  const words = (which: Lang): Words | undefined => {
    const source = content?.sources[which];
    return source === undefined || !path ? undefined : read(source, which, path);
  };
  const korean = words('ko');
  const readings = useMemo((): Reading[] => {
    return TARGETS.flatMap((which): Reading[] => {
      const part = moment?.parts.find((one) => one.lang === which);
      const text = part ? (part.state === 'done' ? part.text : undefined) : pull?.posts.some((post) => post.lang === which) ? words(which) : undefined;
      if (!text) return [];
      return [{ lang: which, text, isSaved: !part, isRead: marks[which] === nameOf(text), notes: part?.notes ?? job?.parts.find((one) => one.lang === which)?.notes ?? [] }];
    });
    // `words` reads the content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moment, job, pull, content, marks]);
  const left = readings.filter(({ isRead }) => !isRead);
  const title = korean?.title ?? path?.split('/').at(-1) ?? (number === undefined ? '번역' : `PR #${number}`);
  useTitle(title);
  const isOpenPull = pull?.state === 'open';
  useEffect(() => {
    if (number !== undefined && isOpenPull && korean?.title) rememberTitle(number, korean.title);
  }, [number, isOpenPull, korean?.title]);

  // ---- Say what has changed, once ----
  const before = useRef<{ pull: PullDetail | undefined; job: TranslationJob | undefined }>({ pull: undefined, job: undefined });
  useEffect(() => {
    const old = before.current;
    before.current = { pull, job };
    for (const part of job && old.job?.id === job.id ? job.parts : []) {
      if (old.job?.parts.find((one) => one.lang === part.lang)?.state === part.state) continue;
      if (part.state === 'done') say(`${LANG_NAMES[part.lang]} 번역이 끝났습니다`);
      if (part.state === 'failed' || part.state === 'rejected') say(`${LANG_NAMES[part.lang]} 번역에 실패했습니다`);
      if (part.state === 'review') say(`${LANG_NAMES[part.lang]} 번역에서 고를 것이 있습니다`);
    }
    if (!pull || !old.pull) return;
    if (old.pull.checks.state !== pull.checks.state) {
      if (pull.checks.state === 'run') say('검사를 시작했습니다');
      if (pull.checks.state === 'pass') say('검사를 통과했습니다');
      if (pull.checks.state === 'fail') say('검사에서 고칠 곳이 나왔습니다');
    }
    if (old.pull.deployment?.state !== pull.deployment?.state) {
      if (pull.deployment?.state === 'live') say('위키에 공개됐습니다');
      if (pull.deployment?.state === 'failed') say('위키에 올리지 못했습니다');
    }
  }, [pull, job, say]);
  useEffect(() => {
    if (number !== undefined && pull?.deployment?.state === 'live') forgetPublished(number);
  }, [number, pull?.deployment?.state]);

  // ---- What can be done ----
  /** The translation may be below the screen on a phone. */
  const show = (which: Lang): void => {
    setLang(which);
    setTimeout(() => {
      if (isNarrow()) document.querySelector('.review')?.scrollIntoView();
      document.querySelector<HTMLElement>('.review-langs [aria-pressed=true], .review h2')?.focus({ preventScroll: true });
    }, 60);
  };
  const choose = async (request: ChooseRequest): Promise<void> => {
    if (!job || isChoosing) return;
    setChoosing(true);
    setChoiceProblem(undefined);
    try {
      const next = await api.choose(job.id, request);
      if (number !== undefined && request.choice === 'drop' && wanted) {
        const rest = { ...wanted, langs: wanted.langs.filter((one) => one !== request.lang) };
        rememberWanted(number, rest.langs, rest.since);
        setWanted(rest);
      }
      follow.take(next);
      if (request.choice === 'retry') say(`${LANG_NAMES[request.lang]} 번역을 다시 합니다`);
      if (request.choice === 'drop') say(`${LANG_NAMES[request.lang]} 번역을 뺐습니다`);
    } catch (error) {
      setChoiceProblem(problemOf(error));
      // Somebody chose in another window.
      follow.take(job);
    }
    setChoosing(false);
  };
  const translateAgain = async (langs: Target[]): Promise<void> => {
    if (!path || !pull || isChoosing) return;
    setChoosing(true);
    setChoiceProblem(undefined);
    try {
      const next = await api.translate({ pull: pull.number, path, langs, withErrors: true });
      rememberWanted(pull.number, langs, pull.head);
      setWanted({ langs, since: pull.head });
      setFoundJob(next.id);
      say('번역을 다시 합니다');
    } catch (error) {
      const found = problemOf(error);
      if (found.code === 'job_exists' && found.details.job) setFoundJob(found.details.job);
      else setChoiceProblem(found);
    }
    setChoosing(false);
  };
  const giveUp = (): void => {
    if (number === undefined) return;
    forgetWanted(number);
    setWanted(undefined);
    say('끝나지 않은 번역을 뺐습니다');
  };
  const correct = async (reading: Reading, edits: Record<number, string>, isForced: boolean): Promise<void> => {
    if (!pull || !path || !content || isBusy.current) return;
    isBusy.current = true;
    const known = saving.problem?.details.findings ?? [];
    setSaving({ isBusy: true, problem: undefined });
    try {
      const text = corrected(reading.text, edits);
      const { tags } = read(content.sources[reading.lang]!, reading.lang, path);
      const accepted = isForced ? known.flatMap(({ id }) => id ?? []) : [];
      const saved = await api.save({ base: content.commit, pull: pull.number, posts: [{ lang: reading.lang, path, ...text, tags }], accepted, withErrors: isForced });
      const source = saved.posts.find((post) => post.lang === reading.lang)?.source;
      setFixes(keepFixes(pull.number, reading.lang, undefined));
      // Whoever corrects a text has read it, when it was read before.
      if (reading.isRead && source !== undefined) setMarks(markRead(pull.number, reading.lang, nameOf(read(source, reading.lang, path))));
      setSaving({ isBusy: false, problem: undefined });
      say('고친 번역을 저장했습니다. 검사를 다시 합니다');
      refresh();
    } catch (error) {
      setSaving({ isBusy: false, problem: problemOf(error) });
      refresh();
    } finally {
      isBusy.current = false;
    }
  };
  const publish = async (): Promise<void> => {
    if (!pull || isBusy.current) return;
    isBusy.current = true;
    setPublishing(true);
    setPublishProblem(undefined);
    say('게시를 시작했습니다');
    try {
      const next = await api.publish(pull.number, pull.head);
      rememberPublished({ number: pull.number, title, at: Date.now() });
      forgetPull(pull.number);
      setDialog(undefined);
      take(next);
    } catch (error) {
      setPublishProblem(problemOf(error));
      refresh();
    } finally {
      isBusy.current = false;
      setPublishing(false);
    }
  };

  const why = pull ? whyNot(pull, job, missing) : '번역이 끝나면 PR을 만듭니다';
  const isPublished = pull?.state === 'merged';
  const review = moment?.parts.find((part) => part.lang === lang && part.state === 'review') ?? (lang && readings.some((one) => one.lang === lang) ? undefined : moment?.parts.find(({ state }) => state === 'review'));
  const gone = (pull ? undefined : problem) ?? (number === undefined ? follow.problem : undefined);

  return (
    <>
      <header className="bar">
        <BackLink />
        <span className="spacer" />
        {!isPublished && path && pull?.state === 'open' && <button type="button" className="button" onClick={() => go(placeTo.edit('ko', path))}>원문 고치기</button>}
        {!isPublished && pull?.state === 'open' && (
          <MainButton
            className="publish" why={why}
            onClick={() => {
              setPublishProblem(undefined);
              setDialog('publish');
            }}
          >
            <Icon name="globe" />게시
          </MainButton>
        )}
        <ThemeButton />
      </header>
      <LoggedOut>번역과 검사는 계속됩니다. 로그인하면 이 화면으로 돌아옵니다.</LoggedOut>
      {problem && pull && isAway(problem) && !isLoggedOut && (
        <Banner tone="bad" title={problem.message} actions={<button type="button" className="button" onClick={refresh}>다시 연결</button>}>
          <p>마지막으로 받은 상태를 보여 줍니다. 연결되면 새로 받습니다.</p>
        </Banner>
      )}
      <main className="page" id="main" tabIndex={-1}>
        {gone ? (
          !isLoggedOut && (
            <div className="nothing">
              <p role="alert">{gone.code === 'not_found' ? (number === undefined ? '이 번역은 더 남아 있지 않습니다. 다시 만들려면 글을 여세요.' : `#${number} PR을 찾지 못했습니다.`) : gone.message}</p>
              {gone.code !== 'not_found' && <button type="button" className="button" onClick={refresh}>다시 열기</button>}
              <a className="button" href={placeTo.posts}>글 목록으로</a>
            </div>
          )
        ) : !pull && !job ? (
          <p className="pane-note" role="status">{number === undefined ? '번역을 여는 중입니다' : 'PR을 여는 중입니다'}</p>
        ) : (
          <>
            <div className="pr-head">
              <p className="where">
                {path && placeName(path)}
                {pull && <Away href={pull.url}>PR #{pull.number}</Away>}
              </p>
              <h1>{title}</h1>
            </div>
            {pull?.state === 'closed' && <Banner tone="plain" title="닫힌 PR입니다"><p>게시하지 않고 닫았습니다. 글은 GitHub에 남아 있습니다.</p></Banner>}
            {pull?.state === 'open' && <Troubles pull={pull} path={path ?? ''} />}
            {job?.isOutdated && pull?.state === 'open' && !moment && (
              <Banner tone="bad" title="번역하는 동안 한국어 글이 바뀌었습니다" actions={<button type="button" className="button" onClick={() => void translateAgain(job.parts.map((part) => part.lang))}>다시 번역</button>}>
                <p>지금 번역은 바뀌기 전 글을 옮긴 것입니다.</p>
              </Banner>
            )}
            {isPublished ? (
              <Deployment pull={pull} />
            ) : (
              <div className="pr-grid">
                <Steps
                  pull={pull} job={moment} isLost={follow.isLost} readings={readings} missing={missing} why={why} shown={review?.lang ?? lang ?? readings[0]?.lang} isBusy={isChoosing} problem={choiceProblem} canTranslate={!!session?.ai}
                  onShow={show} onChoose={(request) => void choose(request)} onAgain={() => void translateAgain(missing)} onGiveUp={giveUp}
                  onStop={() => job && void api.cancel(job.id).then(follow.take, (error: unknown) => setChoiceProblem(problemOf(error)))}
                />
                <section className="review" aria-label="번역 읽기">
                  {review?.proposed ? (
                    <Choose key={review.lang} part={{ ...review, proposed: review.proposed }} isBusy={isChoosing || job?.state !== 'wait'} onTake={(at) => void choose({ lang: review.lang, choice: 'take', at })} />
                  ) : readings.length && korean ? (
                    <Review
                      korean={korean} readings={readings} lang={lang ?? readings[0]!.lang} saving={saving}
                      onLang={(next) => {
                        setLang(next);
                        setSaving((old) => ({ ...old, problem: undefined }));
                      }}
                      fixes={fixes[lang && readings.some((one) => one.lang === lang) ? lang : readings[0]!.lang]}
                      onFixes={(which, next) => number !== undefined && setFixes(keepFixes(number, which, next))}
                      onRead={({ lang: which, text }, isRead) => {
                        if (number === undefined) setMarks({ ...marks, [which]: isRead ? nameOf(text) : undefined });
                        else setMarks(markRead(number, which, isRead ? nameOf(text) : undefined));
                        say(isRead ? `${LANG_NAMES[which]} 번역을 읽음으로 표시했습니다` : '읽지 않음으로 바꿨습니다');
                      }}
                      onSave={(reading, edits, isForced) => void correct(reading, edits, isForced)}
                    />
                  ) : (
                    <p className="pane-note">
                      {moment || missing.length ? '번역이 끝나면 여기에서 원문과 나란히 읽습니다.' : readings.length || !content ? '번역을 여는 중입니다' : '번역이 없는 PR입니다. 검사가 끝나면 게시할 수 있습니다.'}
                    </p>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </main>
      {dialog === 'publish' && pull?.state === 'open' && path && (
        <PublishDialog
          pull={pull} title={title} left={left} why={why} isBusy={isPublishing} problem={publishProblem} hasFixes={Object.keys(fixes).length > 0} isChangedHere={!!workAt(path) && isWorth(workAt(path)!)}
          onClose={() => !isPublishing && setDialog(undefined)} onPublish={() => void publish()}
          onRead={(which) => {
            setDialog(undefined);
            show(which);
          }}
        />
      )}
    </>
  );
}

/** What keeps the pull request from being published, and where to go */
function Troubles({ pull, path }: { pull: PullDetail; path: string }) {
  const { failures, checks, foreign, merge } = pull;
  return (
    <>
      {foreign.length > 0 && (
        <Banner tone="bad" title="글이 아닌 파일이 들어 있습니다" actions={<Away href={pull.url}>GitHub에서 열기</Away>}>
          <p>{foreign.slice(0, 5).join(', ')}{foreign.length > 5 && ` 밖에 ${foreign.length - 5}개`}</p>
          <p>어드민에서는 게시할 수 없습니다.</p>
        </Banner>
      )}
      {merge === 'conflict' && (
        <Banner tone="bad" title="위키의 글이 그사이 바뀌었습니다" actions={<button type="button" className="button main" onClick={() => go(placeTo.merge(path))}>원문 열어 합치기</button>}>
          <p>열어서 저장하면 겹친 곳을 보여 줍니다. PR의 글은 그대로 있습니다.</p>
        </Banner>
      )}
      {checks.state === 'fail' && (
        <Banner tone="bad" title={failures.length ? `검사에서 고칠 곳이 ${failures.length}개 나왔습니다` : '검사에 실패했습니다'}>
          {failures.map((finding, i) => (
            <div className="failure" key={i}>
              <p><b>{whereOf(finding)}</b></p>
              <p>{describeFinding(finding)}</p>
              {finding.lang && <button type="button" className="button main" onClick={() => go(placeTo.edit(finding.lang!, finding.path, finding.bodyLine))}>고치러 가기</button>}
            </div>
          ))}
          {!failures.length && <p>글의 규칙에는 문제가 없습니다. 다른 단계에서 실패했으니 GitHub의 기록을 보세요.</p>}
          {checks.url && <p><Away href={checks.url}>GitHub에서 기록 보기</Away></p>}
        </Banner>
      )}
    </>
  );
}

interface StepsProps {
  pull: PullDetail | undefined;
  /** Only while it goes on or waits for a choice */
  job: TranslationJob | undefined;
  isLost: boolean;
  readings: Reading[];
  missing: Target[];
  why: string | undefined;
  shown: Lang | undefined;
  isBusy: boolean;
  problem: Problem | undefined;
  canTranslate: boolean;
  onShow: (lang: Lang) => void;
  onChoose: (request: ChooseRequest) => void;
  onAgain: () => void;
  onGiveUp: () => void;
  onStop: () => void;
}
function Steps({ pull, job, isLost, readings, missing, why, shown, isBusy, problem, canTranslate, onShow, onChoose, onAgain, onGiveUp, onStop }: StepsProps) {
  const isRunning = job?.state === 'run';
  const check = pull?.checks;
  useSeconds(isRunning || check?.state === 'run');
  const begun = useMemo(() => Date.now() - (job?.seconds ?? 0) * 1000, [job]);
  const seconds = (Date.now() - begun) / 1000;
  const left = readings.filter(({ isRead }) => !isRead).length;
  type Shown = TranslationPart | { lang: Target; state: 'saved' | 'missing' };
  const parts = TARGETS.flatMap((lang): Shown[] => {
    const part = job?.parts.find((one) => one.lang === lang);
    if (part) return [part];
    if (missing.includes(lang)) return [{ lang, state: 'missing' as const }];
    return pull?.posts.some((post) => post.lang === lang) ? [{ lang, state: 'saved' as const }] : [];
  });
  const isStuck = (job?.state === 'wait') || missing.length > 0;
  const finished = parts.filter(({ state }) => state === 'done' || state === 'saved').length;
  const needsSave = job?.state === 'wait' && job.parts.length > 0 && job.parts.every(({ state }) => state === 'done');
  const ids = job?.error?.findings?.flatMap(({ id }) => id ?? []) ?? [];
  const checked: State = check ? ({ wait: 'wait', run: 'run', pass: 'done', fail: 'bad' } as const)[check.state] : 'wait';
  const hasKorean = pull?.posts.some(({ lang }) => lang === 'ko');

  const rowOf = (part: (typeof parts)[number]): ReactNode => {
    const { lang, state } = part;
    const mark = { run: 'run', done: 'done', saved: 'done', review: 'bad', failed: 'bad', rejected: 'bad', missing: 'bad' }[state] as State;
    const isRead = readings.find((one) => one.lang === lang)?.isRead;
    const canShow = state === 'done' || state === 'saved' || state === 'review';
    return (
      <li key={lang} className={lang === shown ? 'shown' : undefined}>
        <Mark state={mark} />
        {canShow ? <button type="button" className="as-link" onClick={() => onShow(lang)}>{LANG_NAMES[lang]}</button> : <span>{LANG_NAMES[lang]}</span>}
        <small>
          {state === 'run' ? `${Math.floor(seconds)}초 지남, 보통 10~20초` : canShow && state !== 'review' ? (isRead ? '읽음' : '읽지 않음') : state === 'review' ? '고를 것 있음' : state === 'missing' ? '끝나지 않음' : '실패'}
        </small>
        {(state === 'failed' || state === 'rejected') && (
          <div className="job-failed">
            <p>{state === 'rejected' ? '옮긴 글이 바뀌면 안 되는 것을 두 번 바꿔서 쓰지 않았습니다.' : `${(('message' in part && part.message) || '모델이 답을 끝까지 보내지 않았습니다').replace(/\.$/, '')}.`} 다른 번역은 그대로 있습니다.</p>
            {'problems' in part && part.problems && <ul>{part.problems.slice(0, 5).map(({ heading, message }, i) => <li key={i}>{heading && <b>{heading}: </b>}{message}</li>)}</ul>}
            <div className="row-actions">
              <button type="button" className="button" aria-disabled={isBusy || isRunning} onClick={() => !isRunning && onChoose({ lang, choice: 'retry' })}>다시 번역</button>
              <button type="button" className="button" aria-disabled={isBusy || isRunning} onClick={() => !isRunning && onChoose({ lang, choice: 'drop' })}>이 언어 빼기</button>
            </div>
          </div>
        )}
        {state === 'review' && <div className="job-failed"><p>직접 쓴 번역이 있어 덮어쓰지 않았습니다.</p><button type="button" className="button" onClick={() => onShow(lang)}>고르러 가기</button></div>}
      </li>
    );
  };

  return (
    <ol className="plain steps" aria-label="진행">
      {pull && (
        <li>
          <Mark state="done" />
          <div>
            <h2>{hasKorean ? '한국어 글 저장' : 'PR 만들기'}</h2>
            <p className="muted">{when(pull.savedAt)}에 저장됨</p>
          </div>
        </li>
      )}
      {parts.length > 0 && (
        <li>
          <Mark state={isStuck ? 'bad' : isRunning ? 'run' : 'done'} />
          <div>
            <h2>번역 {finished}/{parts.length}</h2>
            <ul className="plain jobs">{parts.map(rowOf)}</ul>
            {isLost && <p className="hint">서버와 연결이 끊겼습니다. 번역은 서버에서 계속됩니다.</p>}
            {missing.length > 0 && (
              <div className="job-failed">
                <p>서버가 다시 시작됐거나 로그인이 끝나서 번역 {missing.length}개가 끝나지 않았습니다.</p>
                <div className="row-actions">
                  {canTranslate && <button type="button" className="button" aria-disabled={isBusy} onClick={onAgain}>다시 번역</button>}
                  <button type="button" className="button" aria-disabled={isBusy} onClick={onGiveUp}>번역 빼기</button>
                </div>
              </div>
            )}
            {needsSave && (
              <div className="job-failed">
                <p>번역은 끝났지만 PR에 저장하지 못했습니다. {job.error && new Problem(job.error.code, {}, job.error.message).message}</p>
                {job.error?.findings && <ul>{job.error.findings.filter(({ severity }) => severity === 'error').slice(0, 5).map((finding, i) => <li key={i}><b>{whereOf(finding)}</b> {describeFinding(finding)}</li>)}</ul>}
                <div className="row-actions">
                  <button type="button" className="button" aria-disabled={isBusy} onClick={() => onChoose({ choice: 'save', ...(ids.length && { accepted: ids }) })}>{ids.length ? '비밀값이 아님, 저장' : '다시 저장'}</button>
                </div>
              </div>
            )}
            {problem && <Warning isAlert>{problem.message}</Warning>}
            {isRunning && <div className="row-actions"><button type="button" className="button" onClick={onStop}>번역 그만두기</button></div>}
          </div>
        </li>
      )}
      <li>
        <Mark state={job ? 'wait' : checked} />
        <div>
          <h2>검사</h2>
          <p className="muted">
            {job ? '번역이 모두 끝나면 시작합니다'
              : check?.state === 'run' ? `${duration(since(check.startedAt))} 지남, 보통 3분`
              : check?.state === 'pass' ? '모두 통과했습니다'
              : check?.state === 'fail' ? '고칠 곳이 있습니다' : '곧 시작합니다'}
          </p>
        </div>
      </li>
      <li>
        <Mark state="wait" />
        <div>
          <h2>게시</h2>
          <p className="muted">{why ?? (left ? `읽지 않은 번역이 ${left}개 있습니다` : '오른쪽 위의 게시를 누르면 위키에 공개됩니다')}</p>
        </div>
      </li>
      {(isRunning || check?.state === 'run') && <li className="note">창을 닫아도 계속됩니다. 글 목록의 ‘하던 일’에서 다시 열 수 있습니다.</li>}
    </ol>
  );
}

interface PublishProps {
  pull: PullDetail;
  title: string;
  left: Reading[];
  /** It may change while the dialog is open. */
  why: string | undefined;
  isBusy: boolean;
  problem: Problem | undefined;
  hasFixes: boolean;
  isChangedHere: boolean;
  onClose: () => void;
  onRead: (lang: Lang) => void;
  onPublish: () => void;
}
function PublishDialog({ pull, title, left, why, isBusy, problem, hasFixes, isChangedHere, onClose, onRead, onPublish }: PublishProps) {
  const names = left.map(({ lang }) => LANG_NAMES[lang]).join(', ');
  const fresh = pull.posts.filter(({ isNew }) => isNew).length;
  /** What was agreed to. Another commit needs another look. */
  const [head] = useState(pull.head);
  const isOther = head !== pull.head;
  const stop = isOther ? '그사이 PR이 바뀌었습니다. 창을 닫고 다시 확인하세요' : why;
  const publish = (className: string, label: ReactNode): ReactNode => (
    <button type="button" className={`button ${className}`} aria-disabled={isBusy || !!stop} onClick={() => !isBusy && !stop && onPublish()}>{isBusy ? '게시하는 중' : label}</button>
  );
  return (
    <Modal title="위키에 게시할까요?" onClose={onClose} className="publish-dialog" startsAtTitle>
      <p><b>{title}</b></p>
      <p>{fresh === pull.posts.length ? '아래 주소가 새로 생기고 누구나 볼 수 있습니다.' : fresh ? '아래 주소의 글이 바뀌거나 새로 생깁니다.' : '아래 주소의 글이 바뀝니다.'} 게시한 뒤에는 어드민에서 지울 수 없습니다.</p>
      <ul className="plain addresses">
        {pull.posts.map(({ lang, path, isNew }) => (
          <li key={`${lang}/${path}`}>
            <span>{LANG_NAMES[lang]}</span>
            <span className="url">{publicName(lang, path)}{fresh > 0 && fresh < pull.posts.length && <small> {isNew ? '새 글' : '바뀜'}</small>}</span>
            {left.some((reading) => reading.lang === lang) && <span className="unread"><Icon name="warning" />읽지 않음</span>}
          </li>
        ))}
      </ul>
      {left.length > 0 && <p className="hint warn" role="alert"><Icon name="warning" /><span>AI가 옮긴 {names} 글을 아직 읽지 않았습니다.</span></p>}
      {isChangedHere && <Warning>이 브라우저에 PR에 올리지 않은 글이 있습니다. 그 글은 게시되지 않습니다.</Warning>}
      {hasFixes && <Warning>고친 번역 중에 PR에 저장하지 않은 것이 있습니다. 그것은 게시되지 않습니다.</Warning>}
      {stop && !isBusy && <Warning isAlert>{stop}</Warning>}
      {problem && !isBusy && <Warning isAlert>{problem.message}</Warning>}
      <div className="actions">
        <button type="button" className="button" aria-disabled={isBusy} onClick={onClose}>취소</button>
        {left.length > 0 ? (
          <>
            {publish('publish-quiet', '읽지 않고 게시')}
            <button type="button" className="button main" onClick={() => onRead(left[0]!.lang)}>번역 읽으러 가기</button>
          </>
        ) : (
          publish('publish', <><Icon name="globe" />{pull.posts.length}개 언어 게시</>)
        )}
      </div>
      {isBusy && <p className="sr" role="status">게시하는 중입니다</p>}
    </Modal>
  );
}

function Deployment({ pull }: { pull: PullDetail }) {
  const { say } = useAdmin();
  const { state, startedAt, completedAt, url } = pull.deployment ?? { state: 'wait' as const };
  const [copied, setCopied] = useState('');
  const isOn = state === 'run' || state === 'wait';
  useSeconds(isOn);
  const step = (mark: State, name: string, note: ReactNode): ReactNode => (
    <li>
      <Mark state={mark} />
      <div><h2>{name}</h2><p className="muted">{note}</p></div>
    </li>
  );
  const took = startedAt && completedAt ? duration((Date.parse(completedAt) - Date.parse(startedAt)) / 1000) : '';
  const record = <p><Away href={url ?? pull.url}>GitHub에서 기록 보기</Away></p>;
  return (
    <div className="deployment">
      {state === 'live' ? <Banner tone="good" title="위키에 공개됐습니다" />
        : state === 'failed' ? <Banner tone="bad" title="위키에 올리지 못했습니다"><p>글은 저장소에 들어갔습니다. 위키는 게시하기 전 모습 그대로 열립니다. GitHub에서 실패한 작업을 다시 실행하세요.</p></Banner>
        : state === 'approval' ? <Banner tone="wait" title="GitHub에서 승인을 기다립니다"><p>글이 아닌 변경이 먼저 승인을 기다리고 있어 이 글도 함께 멈췄습니다. GitHub에서 승인하면 이어집니다.</p></Banner>
        : state === 'unknown' ? <Banner tone="bad" title="위키에 올라갔는지 확인하지 못했습니다"><p>글은 저장소에 들어갔습니다. 아래 주소를 열어 보거나 GitHub의 기록을 확인하세요.</p></Banner>
        : <Banner tone="wait" title="게시하는 중입니다"><p>창을 닫아도 계속됩니다.</p></Banner>}
      <ol className="plain steps" aria-label="게시 진행">
        {step('done', '글 합치기', `#${pull.number} PR을 합쳤습니다`)}
        {step(
          state === 'live' ? 'done' : state === 'failed' || state === 'unknown' ? 'bad' : state === 'run' ? 'run' : 'wait', '위키에 올리기',
          state === 'run' ? `${duration(since(startedAt))} 지남, 보통 1~2분` : state === 'failed' ? (took ? `${took} 만에 멈췄습니다` : '멈췄습니다') : state === 'live' ? (took ? `${took} 걸렸습니다` : '올렸습니다') : state === 'approval' ? '승인을 기다림' : state === 'unknown' ? '기록을 찾지 못했습니다' : '곧 시작합니다',
        )}
        {step(state === 'live' ? 'done' : 'wait', '공개', state === 'live' ? '아래 주소로 볼 수 있습니다' : '올리기가 끝나면 아래 주소로 볼 수 있습니다')}
      </ol>
      <ul className="plain addresses big">
        {pull.posts.map(({ lang, path }) => {
          const name = publicName(lang, path);
          const isLink = state === 'live' || state === 'unknown';
          return (
            <li key={name}>
              <span>{LANG_NAMES[lang]}</span>
              {isLink ? <a className="url" href={publicUrl(lang, path)} target="_blank" rel="noopener noreferrer">{name}<span className="sr"> 새 창</span></a> : <span className="url">{name}</span>}
              {state === 'live' && (
                <button
                  type="button" className="button" aria-label={`${LANG_NAMES[lang]} 주소 복사`}
                  onClick={() => {
                    const isDone = copyText(publicUrl(lang, path));
                    if (isDone) setCopied(name);
                    say(isDone ? '주소를 복사했습니다' : '주소를 복사하지 못했습니다');
                  }}
                >
                  {copied === name ? '복사됨' : '주소 복사'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {state === 'live' && (
        <div className="row-actions">
          <a className="button main" href={placeTo.posts}>글 목록으로</a>
          <a className="button" href={placeTo.fresh}>새 글</a>
        </div>
      )}
      {(state === 'failed' || state === 'approval' || state === 'unknown') && record}
    </div>
  );
}
