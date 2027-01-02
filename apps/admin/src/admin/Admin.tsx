// The admin: which screen an address means, the login, and what every screen shares.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../admin.css';
import type { SessionInfo } from '../../server/api.ts';
import type { Theme } from '../preview/protocol.ts';
import { chooseTheme, startTheme } from '../ui/theme.ts';
import { asset } from '../wiki-data.ts';
import { api, getSession, onLogin, problemOf } from './api.ts';
import { AdminContext, placeTo } from './context.ts';
import { moveOldDraft, newId } from './drafts.ts';
import { Edit } from './Edit.tsx';
import { placeOf } from './place.ts';
import { Posts } from './Posts.tsx';
import { PullPage } from './Pull.tsx';

// Translations are read next to the Korean text, in the fonts of the wiki. index.html brings only what the editor needs.
for (const lang of ['en', 'ja']) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = asset(`fonts/${lang}.css`);
  document.head.append(link);
}

/** For this tab only: the way through GitHub and back loses the address. */
const LAST = 'wiki-admin-place';
const RESUME = 'wiki-admin-resume';
const keep = (name: string, value: string | undefined): void => {
  try {
    if (value === undefined) sessionStorage.removeItem(name);
    else sessionStorage.setItem(name, value);
  } catch {
    // Then it begins with the list.
  }
};
const kept = (name: string): string | null => {
  try {
    return sessionStorage.getItem(name);
  } catch {
    return null;
  }
};

/** Settles addresses that stand for another one, without leaving them in the history. */
function here(): string {
  if (!location.hash) history.replaceState(null, '', kept(LAST) ?? placeTo.posts);
  if (location.hash === placeTo.fresh) history.replaceState(null, '', placeTo.draft(newId()));
  keep(LAST, location.hash);
  return location.hash;
}

export function Admin() {
  const [theme, setTheme] = useState<Theme>(startTheme);
  const [spoken, setSpoken] = useState('');
  const [session, setSession] = useState<SessionInfo>();
  const [isLoggedOut, setLoggedOut] = useState(false);
  const [isReady, setReady] = useState(false);
  const [hash, setHash] = useState(here);
  const [resume, setResume] = useState(() => kept(RESUME) === hash);
  const place = useMemo(() => placeOf(hash), [hash]);

  const toSay = useRef<string[]>([]);
  const say = useCallback((text: string): void => {
    toSay.current.push(text.replace(/\.$/, ''));
    if (toSay.current.length > 1) return;
    // Emptied first: the same words twice are said twice. What comes at the same moment is said together.
    setSpoken('');
    setTimeout(() => {
      setSpoken(toSay.current.join('. '));
      toSay.current = [];
    }, 50);
  }, []);

  useEffect(() => {
    keep(RESUME, undefined);
    const stop = onLogin((isLoggedIn) => {
      setLoggedOut(!isLoggedIn);
      if (isLoggedIn) void getSession().then(setSession, () => undefined);
    });
    // The list and the editor have to know both before they are drawn for the first time.
    void Promise.allSettled([getSession().then(setSession), moveOldDraft()]).then(() => setReady(true));
    return stop;
  }, []);
  useEffect(() => {
    if (!isLoggedOut) return;
    // Logged in again in another tab
    const onFocus = (): void => void getSession(true).catch(() => undefined);
    addEventListener('focus', onFocus);
    return () => removeEventListener('focus', onFocus);
  }, [isLoggedOut]);

  const page = useRef(place.page);
  useEffect(() => {
    const onChange = (): void => {
      setResume(false);
      setHash(here());
    };
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  useEffect(() => {
    if (page.current === place.page) return;
    page.current = place.page;
    // The screen is a new one: screen readers and the keyboard start at its top.
    const timer = setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('#main')?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(timer);
  }, [place.page]);

  const flipTheme = useCallback(() => {
    setTheme((old) => {
      const next = old === 'dark' ? 'light' : 'dark';
      chooseTheme(next);
      return next;
    });
  }, []);
  const login = useCallback((isResumed = false) => {
    keep(LAST, location.hash);
    keep(RESUME, isResumed ? location.hash : undefined);
    location.assign('/auth/login');
  }, []);
  const logout = useCallback(() => {
    api.logout().then(
      () => {
        keep(LAST, undefined);
        location.assign('/');
      },
      (error: unknown) => {
        const problem = problemOf(error);
        if (problem.code === 'not_logged_in') location.assign('/');
        else say(`로그아웃하지 못했습니다. ${problem.message}`);
      },
    );
  }, [say]);
  const shared = useMemo<AdminContext>(() => ({ session, isLoggedOut, login, logout, say, theme, flipTheme }), [session, isLoggedOut, login, logout, say, theme, flipTheme]);

  return (
    <AdminContext value={shared}>
      <a
        className="skip" href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.querySelector<HTMLElement>('#main')?.focus();
        }}
      >
        본문으로
      </a>
      <div className="screen">
        {!isReady ? <p className="pane-note" role="status">여는 중입니다</p>
          : place.page === 'posts' ? <Posts />
          : place.page === 'edit' ? <Edit target={place.target} resume={resume} />
          : <PullPage key={place.number ?? place.job} number={place.number} jobId={place.job} />}
      </div>
      <div className="sr" role="status" aria-live="polite" data-said>{spoken}</div>
    </AdminContext>
  );
}
