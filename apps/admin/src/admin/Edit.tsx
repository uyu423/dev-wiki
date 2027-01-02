// Opens a post, or a draft of this browser, and keeps what is written. `Editor` is the screen itself.
import { useCallback, useEffect, useRef, useState } from 'react';
import { LANG_NAMES, type Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import type { Conflict, PostContent } from '../../server/api.ts';
import { api, Problem, problemOf } from './api.ts';
import { go, loadWiki, placeTo, TARGETS, useAdmin } from './context.ts';
import {
  isNew, isWorth, keepWork, loadWork, markSaved, mergeInto, newWork, openClashes, rebase, textOf, toSave, workAt, workOf, type Sources, type Work,
} from './drafts.ts';
import { Editor } from './Editor.tsx';
import { Banner, BackLink, ThemeButton } from './parts.tsx';
import { rememberLangs, rememberTitle, rememberWanted } from './pull-state.ts';
import type { SaveChoice } from './SaveDialog.tsx';

export type EditTarget = { kind: 'draft'; id: string } | { kind: 'post'; lang: Lang; path: string; line?: number | undefined; merge?: boolean };

const publishedOf = (path: string): Promise<Sources> =>
  api.post(path).then(
    ({ sources }) => sources,
    (error: unknown) => {
      if (problemOf(error).code === 'not_found') return {};
      throw error;
    },
  );
const inPull = (path: string, pull: number): Promise<[PostContent, Sources]> => Promise.all([api.post(path, pull), publishedOf(path)]);

async function openPost(path: string, lang: Lang, isMerge: boolean): Promise<Work> {
  let work = workAt(path);
  if (!work || !isWorth(work) || isMerge) {
    const { pulls } = await api.pulls();
    const pull = pulls.find(({ posts }) => posts.some((post) => post.path === path));
    if (!work || !isWorth(work)) {
      if (pull) {
        const [content, published] = await inPull(path, pull.number);
        work = workOf(content, lang, pull.number, published);
      } else work = workOf(await api.post(path), lang);
    }
    // Nothing was changed here, and yet it has to be saved: the main branch has gone on.
    if (isMerge && pull && work.pull === pull.number) work.touched = pull.posts.filter((post) => post.path === path).map((post) => post.lang);
  }
  return work;
}

async function openDraft(id: string): Promise<Work> {
  const work = loadWork(id) ?? newWork(id);
  const draft = work.texts[work.lang];
  // From before there was a list, or from a file: it may be a post that the wiki has.
  if (draft?.source && isNew(work) && draft.path) {
    const content = await api.post(draft.path).catch(() => undefined);
    if (content?.sources[draft.lang] !== undefined) Object.assign(work, { path: content.path, base: content.commit, opened: content.sources });
  }
  return work;
}

export function Edit({ target, resume }: { target: EditTarget; resume: boolean }) {
  const { say } = useAdmin();
  const work = useRef<Work>(undefined);
  const [epoch, setEpoch] = useState(0);
  const [problem, setProblem] = useState<Problem>();
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState<{ isBusy: boolean; problem: Problem | undefined }>({ isBusy: false, problem: undefined });
  /** The server has the text now. What the editor still says while it closes must not become a draft again. */
  const isSaved = useRef(false);
  const isBusy = useRef(false);

  useEffect(() => {
    const open = work.current;
    // A draft that has just become a post goes on as it is, also when the browser cannot keep it.
    if (open && target.kind === 'post' && open.path === target.path) return;
    if (open) {
      work.current = undefined;
      isSaved.current = false;
      setSaving({ isBusy: false, problem: undefined });
      setEpoch((n) => n + 1);
    }
    let isGone = false;
    setProblem(undefined);
    (target.kind === 'draft' ? openDraft(target.id) : openPost(target.path, target.lang, !!target.merge)).then(
      (opened) => {
        if (isGone) return;
        work.current = opened;
        setEpoch((n) => n + 1);
      },
      (error: unknown) => !isGone && setProblem(problemOf(error)),
    );
    return () => void (isGone = true);
    // The language is a matter of the editor. Everything else brings another post.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.kind === 'draft' ? target.id : target.path, round]);

  /** Draws the editor again with what `work` says now */
  const renew = useCallback((lang: Lang) => {
    const now = work.current!;
    now.lang = lang;
    try {
      keepWork(now);
    } catch {
      // The editor says so with its next save.
    }
    if (!isNew(now)) go(placeTo.edit(lang, now.path));
    setEpoch((n) => n + 1);
  }, []);

  const now = work.current;
  if (!now) {
    return (
      <>
        <header className="bar"><BackLink /><span className="spacer" /><ThemeButton /></header>
        {problem && (
          <Banner tone="bad" title={problem.code === 'not_found' ? '이 글을 찾지 못했습니다' : problem.message} actions={<button type="button" className="button" onClick={() => setRound(round + 1)}>다시 열기</button>} />
        )}
        <main className="page" id="main" tabIndex={-1}>{!problem && <p className="pane-note" role="status">글을 여는 중입니다</p>}</main>
      </>
    );
  }
  const lang = isNew(now) ? now.lang : target.kind === 'post' ? target.lang : now.lang;

  // ---- Saving ----
  /** Everybody has changed something. Gives the language that has to be looked at first. */
  const bringTogether = async (conflicts: Conflict[]): Promise<void> => {
    const isMain = now.pull !== undefined && conflicts.every(({ where }) => where === 'main');
    if (isMain) {
      for (const { lang: which, commit, theirs } of conflicts) {
        if (theirs !== undefined) {
          const known = now.published?.[which];
          // When the post was opened after the other change, what it was before is not known here.
          mergeInto(now, which, known === theirs ? undefined : known, theirs);
          now.published = { ...now.published, [which]: theirs };
        }
        now.merged = commit;
        if (!now.touched.includes(which)) now.touched.push(which);
      }
    } else {
      const content = now.pull === undefined ? [await api.post(now.path), undefined] as const : await inPull(now.path, now.pull);
      rebase(now, content[0], now.pull, content[1]);
    }
    say('이 글이 다른 곳에서 먼저 바뀌었습니다');
    setSaving({ isBusy: false, problem: new Problem('conflict') });
    renew(openClashes(now)[0] ?? lang);
  };
  const adopt = async (pull: number): Promise<void> => {
    const path = now.path || textOf(now, lang).path;
    const [content, published] = await inPull(path, pull);
    rebase(now, content, pull, published);
    if (!isWorth(now)) return finish(pull);
    setSaving({ isBusy: false, problem: openClashes(now).length ? new Problem('conflict') : undefined });
    renew(openClashes(now)[0] ?? lang);
  };
  const finish = (pull: number): void => {
    isSaved.current = true;
    now.memo = '';
    now.notes = undefined;
    try {
      keepWork(now);
    } catch {
      // Less is kept than before.
    }
    go(placeTo.pull(pull));
  };
  /** The pull request was closed in the meantime: with the post in the wiki, or without. */
  const leavePull = async (): Promise<void> => {
    const korean = textOf(now, lang);
    try {
      rebase(now, await api.post(now.path));
    } catch (error) {
      if (problemOf(error).code !== 'not_found') throw error;
      now.texts = { [lang]: korean };
      Object.assign(now, { path: '', base: '', opened: {}, published: undefined, pull: undefined, merged: undefined, touched: [], lang });
    }
    setSaving({ isBusy: false, problem: openClashes(now).length ? new Problem('conflict') : new Problem('pull_closed', {}, 'PR이 그사이 닫혔습니다. 다시 저장하면 새 PR을 만듭니다') });
    renew(openClashes(now)[0] ?? lang);
  };

  const translateOnly = async (langs: Target[], pull = now.pull): Promise<void> => {
    const job = await api.translate({ path: now.path, langs, ...(pull !== undefined && { pull }) });
    if (pull === undefined) go(placeTo.translating(job.id));
    else {
      rememberWanted(pull, langs, '');
      go(placeTo.pull(pull));
    }
  };
  const save = async ({ langs, accepted, withErrors }: SaveChoice): Promise<void> => {
    const wasNew = isNew(now);
    const { posts, images, addresses } = await toSave(now);
    const base = now.base || (await loadWiki()).list.commit;
    const result = await api.save({ base, posts, images, accepted, withErrors, ...(now.pull !== undefined && { pull: now.pull }), ...(now.merged && { merged: now.merged }) });
    const path = posts[0]!.path;
    // The list needs it, even if nobody ever looks at the page of the pull request.
    const title = posts.find((post) => post.lang === 'ko')?.title;
    if (title) rememberTitle(result.pull, title);
    await markSaved(now, path, addresses).catch(() => undefined);
    if (now.pull === undefined) now.published = now.opened;
    now.opened = { ...now.opened };
    for (const post of result.posts) {
      now.opened[post.lang] = post.source;
      delete now.texts[post.lang];
      delete now.marks[post.lang];
      delete now.clashes[post.lang];
      delete now.merges[post.lang];
    }
    Object.assign(now, { path, pull: result.pull, base: result.commit, merged: undefined, touched: [] });
    if (wasNew && posts.some((post) => post.lang === 'ko')) rememberLangs(langs);
    if (langs.length) {
      rememberWanted(result.pull, langs, result.commit);
      // The post is saved in any case. The page of the pull request offers the translations again.
      await api.translate({ pull: result.pull, path, langs, withErrors }).catch(() => undefined);
    }
    say('저장했습니다');
    finish(result.pull);
  };
  /** One at a time, however often a button is pressed */
  const attempt = async (work: () => Promise<void>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    setSaving({ isBusy: true, problem: undefined });
    try {
      try {
        await work();
      } catch (error) {
        const found = problemOf(error);
        if (found.code === 'conflict' && found.details.conflicts) await bringTogether(found.details.conflicts);
        else if (found.code === 'pull_closed') await leavePull();
        else if (found.code === 'nothing_changed' && now.pull !== undefined) finish(now.pull);
        // The draft was saved by another try whose answer was lost: the same text is there already.
        else if (found.code === 'pull_exists' && isNew(now)) await resumeLost(found);
        else throw found;
      }
    } catch (error) {
      setSaving({ isBusy: false, problem: problemOf(error) });
    } finally {
      isBusy.current = false;
    }
  };
  const resumeLost = async (found: Problem): Promise<void> => {
    const mine = textOf(now, lang);
    const content = await api.post(mine.path, found.details.pull).catch(() => undefined);
    const theirs = content && textOf(workOf(content, lang), lang);
    if (!theirs || theirs.body.trim() !== mine.body.trim() || theirs.title !== mine.title.trim()) throw found;
    finish(found.details.pull!);
  };

  const has = TARGETS.filter((target) => now.opened[target] !== undefined || now.published?.[target] !== undefined);
  return (
    <Editor
      key={`${epoch}${isNew(now) ? '' : `-${lang}`}`}
      work={now}
      lang={lang}
      has={has}
      line={target.kind === 'post' ? target.line : undefined}
      saving={saving}
      isSaved={isSaved}
      startsSaving={resume || (target.kind === 'post' && !!target.merge)}
      onLang={(next) => {
        say(`${LANG_NAMES[next]} 글을 열었습니다`);
        go(placeTo.edit(next, now.path));
      }}
      onSave={(choice) => void attempt(() => save(choice))}
      onTranslate={(langs, pull) => void attempt(() => translateOnly(langs, pull))}
      onAdopt={(pull) => void attempt(() => adopt(pull))}
      onForgetProblem={() => setSaving({ isBusy: false, problem: undefined })}
    />
  );
}
