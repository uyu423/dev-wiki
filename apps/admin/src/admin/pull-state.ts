// What a pull request needs next, and what this browser remembers about it. Plain functions, but for the storage.
import type { Lang } from '../../../../src/i18n/langs.ts';
import type { Target } from '../../server/ai/index.ts';
import type { PullBrief, PullDetail, TranslationJob } from '../../server/api.ts';
import { TARGETS } from './context.ts';
import { blocksOf, digest } from './merge.ts';

// ---- Kept in this browser ----

const read = <T>(key: string, other: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? other;
  } catch {
    return other;
  }
};
const write = (key: string, value: unknown): void => {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage it lasts as long as the page.
  }
};

const LANGUAGES = 'wiki-admin-langs';
/** The languages that were chosen for the last new post. At first all of them. */
export const lastLangs = (): Target[] => {
  const kept = read<Lang[]>(LANGUAGES, [...TARGETS]);
  return TARGETS.filter((lang) => kept.includes(lang));
};
export const hasLastLangs = (): boolean => read<Lang[] | undefined>(LANGUAGES, undefined) !== undefined;
export const rememberLangs = (langs: Target[]): void => write(LANGUAGES, langs);

interface Wanted {
  langs: Target[];
  /** The head of the pull request when they were asked for */
  since: string;
}
const wantedKey = (pull: number): string => `wiki-admin-wanted-${pull}`;
/** A job ends with the session. This is what was to come of it. */
export const rememberWanted = (pull: number, langs: Target[], since: string): void => write(wantedKey(pull), { langs, since } satisfies Wanted);
export const forgetWanted = (pull: number): void => write(wantedKey(pull), undefined);
export const wantedOf = (pull: number): Wanted | undefined => read<Wanted | undefined>(wantedKey(pull), undefined);
/** Languages that were wanted and never came */
export const missingOf = (wanted: Wanted | undefined, { head, posts }: PullBrief): Target[] =>
  wanted?.langs.filter((lang) => head === wanted.since || !posts.some((post) => post.lang === lang)) ?? [];

const readKey = (pull: number): string => `wiki-admin-read-${pull}`;
type Marks = Partial<Record<Lang, string>>;
export const readMarks = (pull: number): Marks => read<Marks>(readKey(pull), {});
/** A translation counts as read while it is the text that was read. */
export function markRead(pull: number, lang: Lang, name: string | undefined): Marks {
  const marks = { ...readMarks(pull) };
  if (name === undefined) delete marks[lang];
  else marks[lang] = name;
  write(readKey(pull), marks);
  return marks;
}

const titleKey = (pull: number): string => `wiki-admin-title-${pull}`;
/** The list knows a pull request by its paths only, and a new post is not in the wiki yet. */
export const rememberTitle = (pull: number, title: string): void => write(titleKey(pull), title);
export const titleKept = (pull: number): string | undefined => read<string | undefined>(titleKey(pull), undefined);

/** Corrections of a translation that are not in the pull request yet, by the number of the block */
export interface Fixes {
  /** The text that they belong to */
  of: string;
  edits: Record<number, string>;
}
type AllFixes = Partial<Record<Lang, Fixes>>;
const fixesKey = (pull: number): string => `wiki-admin-fixes-${pull}`;
export const keptFixes = (pull: number): AllFixes => read<AllFixes>(fixesKey(pull), {});
export function keepFixes(pull: number, lang: Lang, fixes: Fixes | undefined): AllFixes {
  const all = { ...keptFixes(pull) };
  if (fixes && Object.keys(fixes.edits).length) all[lang] = fixes;
  else delete all[lang];
  write(fixesKey(pull), Object.keys(all).length ? all : undefined);
  return all;
}

/** A text as it is read: without what the server adds to the file */
export interface Words {
  title: string;
  description: string;
  body: string;
}
export const nameOf = ({ title, description, body }: Words): string => digest([title, description, body.trim()].join('\n'));
/** Title and description come first, then the blocks of the body. */
export const partsOf = ({ title, description, body }: Words): string[] => [title, description, ...blocksOf(body).map(({ text }) => text)];
/** Everything around the corrected blocks stays letter by letter. */
export function corrected(text: Words, edits: Record<number, string>): Words {
  let { body } = text;
  const blocks = blocksOf(body);
  for (let i = blocks.length - 1; i >= 0; i--) {
    const edit = edits[i + 2];
    if (edit !== undefined) body = body.slice(0, blocks[i]!.from) + edit.trim() + body.slice(blocks[i]!.to);
  }
  const line = (value: string): string => value.replace(/\s+/g, ' ').trim();
  return { title: line(edits[0] ?? text.title), description: line(edits[1] ?? text.description), body };
}

/** What was published from here, until the wiki shows it */
export interface Publishing {
  number: number;
  title: string;
  at: number;
}
const PUBLISHED = 'wiki-admin-published';
const SHOWN = 24 * 3600_000;
export const publishing = (): Publishing[] => read<Publishing[]>(PUBLISHED, []).filter(({ at }) => Date.now() - at < SHOWN);
export const rememberPublished = (one: Publishing): void => write(PUBLISHED, [one, ...publishing().filter(({ number }) => number !== one.number)]);
export const forgetPublished = (number: number): void => write(PUBLISHED, publishing().filter((one) => one.number !== number));
/** Nothing of a pull request that is over has to be kept. */
export const forgetPull = (pull: number): void => {
  write(readKey(pull), undefined);
  write(fixesKey(pull), undefined);
  write(titleKey(pull), undefined);
  forgetWanted(pull);
};

// ---- What is next ----

/** What the page shows of the work on the translations, or undefined when nothing goes on */
export const isOpen = (job: TranslationJob | undefined): job is TranslationJob => job?.state === 'run' || job?.state === 'wait';

/** Why nothing can be published yet, in the words of the owner */
export function whyNot(pull: PullDetail, job: TranslationJob | undefined, missing: Lang[] = []): string | undefined {
  if (pull.state !== 'open') return '이미 닫힌 PR입니다';
  if (pull.foreign.length) return '글이 아닌 파일이 있어 GitHub에서 게시해야 합니다';
  if (job?.state === 'run') return '번역이 끝나면 검사를 다시 합니다';
  if (job?.state === 'wait') {
    if (job.parts.some(({ state }) => state === 'review')) return '직접 쓴 번역을 어떻게 할지 고르세요';
    return job.parts.some(({ state }) => state !== 'done') ? '실패한 번역을 다시 하거나 빼세요' : '번역을 PR에 저장하세요';
  }
  if (missing.length) return '끝나지 않은 번역을 다시 하거나 빼세요';
  if (pull.merge === 'conflict') return '위키의 글이 그사이 바뀌었습니다. 원문을 열어 합치세요';
  if (pull.checks.state === 'fail') return '검사에서 나온 문제를 고치세요';
  return pull.checks.state === 'pass' ? undefined : '검사가 끝나면 게시할 수 있습니다';
}

/** Whether something changes by itself, so that the page asks often */
export const isMoving = ({ state, checks, deployment, merge }: PullDetail): boolean =>
  state === 'merged' ? !deployment || ['wait', 'run', 'approval'].includes(deployment.state) : state === 'open' && (checks.state === 'wait' || checks.state === 'run' || merge === 'unknown');

export interface Next {
  tone: 'good' | 'bad' | 'wait' | 'plain';
  text: string;
  action: string;
}
/** One line for the list of the work in hand */
export function nextOf(pull: PullBrief, job: TranslationJob | undefined, marks: Marks, missing: Lang[]): Next {
  if (job?.state === 'run') {
    const done = job.parts.filter(({ state }) => state !== 'run').length;
    return { tone: 'wait', text: `번역하는 중. ${done}/${job.parts.length}개 끝남`, action: '열기' };
  }
  if (job?.state === 'wait') {
    const failed = job.parts.filter(({ state }) => state === 'failed' || state === 'rejected').length;
    return { tone: 'bad', text: failed ? `번역 ${failed}개 실패` : '번역에서 고를 것이 있습니다', action: '고르기' };
  }
  if (missing.length) return { tone: 'bad', text: `끝나지 않은 번역 ${missing.length}개`, action: '열기' };
  const { state } = pull.checks;
  if (state === 'fail') return { tone: 'bad', text: '검사 실패', action: '고치기' };
  if (state !== 'pass') return { tone: 'wait', text: state === 'run' ? '검사하는 중' : '검사를 기다리는 중', action: '열기' };
  const unread = new Set(pull.posts.filter(({ lang }) => lang !== 'ko' && !marks[lang]).map(({ lang }) => lang)).size;
  return unread ? { tone: 'good', text: `검사 통과. 읽지 않은 번역 ${unread}개`, action: '번역 읽기' } : { tone: 'good', text: '검사 통과. 게시할 수 있습니다', action: '열기' };
}
