// What every screen of the admin may use, and small things that several of them need.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { LIVE_SITE_URL } from '../../../../site.config.ts';
import { categoryName } from '../../../../src/data/categories.ts';
import { DEFAULT_LANG, LANGS, type Lang } from '../../../../src/i18n/langs.ts';
import { ancestry, folderOf } from '../../../../src/lib/site-index.ts';
import { postPath } from '../../../../src/lib/urls.ts';
import { tagCounts } from '../../../../scripts/authoring/text-rules.ts';
import type { ListedPost, PostList, SessionInfo } from '../../server/api.ts';
import type { Theme } from '../preview/protocol.ts';
import { loadWikiData, type WikiData } from '../wiki-data.ts';
import { api } from './api.ts';
import { recallLarge, rememberLarge } from './drafts.ts';

export interface AdminContext {
  session: SessionInfo | undefined;
  isLoggedOut: boolean;
  /** To the login and back to this place. With `resume` the save dialog opens again. */
  login: (resume?: boolean) => void;
  logout: () => void;
  /** Said by screen readers, seen by nobody */
  say: (text: string) => void;
  theme: Theme;
  flipTheme: () => void;
}
export const AdminContext = createContext<AdminContext>(undefined as never);
export const useAdmin = (): AdminContext => useContext(AdminContext);

// ---- Addresses of the screens ----

export const placeTo = {
  posts: '#posts',
  fresh: '#new',
  draft: (id: string): string => `#draft/${id}`,
  edit: (lang: Lang, path: string, line?: number): string => `#edit/${lang}/${encodeURIComponent(path)}${line ? `?line=${line}` : ''}`,
  merge: (path: string): string => `#edit/ko/${encodeURIComponent(path)}?merge`,
  pull: (number: number): string => `#pull/${number}`,
  translating: (job: string): string => `#translating/${job}`,
};
export const go = (place: string): void => void (location.hash = place);

// ---- The posts of the wiki ----

export interface Wiki extends WikiData {
  /** `commit` is empty in a list that only the build knows. */
  list: PostList;
  /** When the list came from GitHub; undefined when it is from before */
  at: number;
  isFresh: boolean;
}

const wikiOf = (list: PostList, at: number, isFresh: boolean, sizes: WikiData['sizes']): Wiki => ({
  list, at, isFresh, sizes,
  posts: list.posts.flatMap(({ path, langs }) => LANGS.flatMap((lang) => (langs[lang] ? [{ lang, path, title: langs[lang].title }] : []))),
  tags: Object.fromEntries([...tagCounts(list.posts.flatMap(({ path, langs }) => Object.values(langs).map(({ tags }) => ({ path, tags }))))].sort(([, a], [, b]) => b - a)),
});

let sizes: Promise<WikiData> | undefined;
const built = (): Promise<WikiData> => {
  sizes ??= loadWikiData().catch((): WikiData => {
    sizes = undefined;
    return { posts: [], tags: {}, sizes: {} };
  });
  return sizes;
};
/** The newest list from GitHub. Throws a Problem. */
export async function loadWiki(): Promise<Wiki> {
  const [list, known] = await Promise.all([api.posts(), built()]);
  const at = Date.now();
  void rememberLarge('posts', { list, at }).catch(() => undefined);
  return wikiOf(list, at, true, known.sizes);
}
/** What this browser knows without asking */
export async function knownWiki(): Promise<Wiki | undefined> {
  const [kept, known] = await Promise.all([recallLarge<{ list: PostList; at: number }>('posts').catch(() => undefined), built()]);
  return kept && wikiOf(kept.list, kept.at, false, known.sizes);
}
/** For the editor, which has to open in any case */
export const anyWiki = async (): Promise<WikiData> => (await loadWiki().catch(() => knownWiki())) ?? built();

export const briefOf = ({ posts }: PostList, path: string): ListedPost | undefined => posts.find((post) => post.path === path);

// ---- Words ----

export const TARGETS = LANGS.filter((lang): lang is Exclude<Lang, 'ko'> => lang !== DEFAULT_LANG);
export const count = (n: number): string => n.toLocaleString('ko-KR');
export const placeName = (path: string): string => ancestry(folderOf(path)).map((folder) => categoryName(folder, 'ko')).join(' / ');
export const topOf = (path: string): string => path.split('/')[0] ?? '';
export const clock = (at: number): string => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
/** `20:41` today, `1월 2일 20:41` otherwise */
export function when(at: number | string): string {
  const date = new Date(at);
  if (date.toDateString() === new Date().toDateString()) return clock(date.getTime());
  return `${date.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} ${clock(date.getTime())}`;
}
export const duration = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return whole < 60 ? `${whole}초` : `${Math.floor(whole / 60)}분 ${String(whole % 60).padStart(2, '0')}초`;
};

const SITE = new URL(LIVE_SITE_URL);
/** Where readers will find a post: `wiki.yowu.dev/ko/dev/Git/git-stash` */
export const publicUrl = (lang: Lang, path: string): string => SITE.origin + postPath(lang, path);
export const publicName = (lang: Lang, path: string): string => `${SITE.host}/${lang}/${path}`;

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} | 위키 어드민`;
  }, [title]);
}

export const NARROW = '(max-width:899px)';
export const isNarrow = (): boolean => matchMedia(NARROW).matches;

/** Draws again every second while it is on. */
export function useSeconds(isOn: boolean): void {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!isOn) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [isOn]);
}
/** The newest value for callbacks that are made once */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export function copyText(text: string): boolean {
  // Without `navigator.clipboard`, which needs HTTPS
  const field = Object.assign(document.createElement('textarea'), { value: text });
  const before = document.activeElement as HTMLElement | null;
  document.body.append(field);
  field.select();
  const isDone = document.execCommand('copy');
  field.remove();
  before?.focus();
  return isDone;
}
