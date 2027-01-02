// Asks the server. Every failure becomes a `Problem` with a fixed code, whatever went wrong on the way.
import type {
  ChooseRequest, DraftRequest, ErrorBody, ErrorDetails, Job, JobError, JobList, PlaceRequest, PostContent, PostList, PullDetail, PullList, RefineRequest, SaveRequest, SaveResult, SessionInfo, TitlesRequest, TranslationsRequest,
} from '../../server/api.ts';

/** `offline`: no answer of the server at all */
export type Code = JobError['code'] | 'offline';
export class Problem extends Error {
  readonly code: Code;
  readonly details: ErrorDetails;

  constructor(code: Code, details: ErrorDetails = {}, message = wordsFor(code, details)) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
/** Anything else is a mistake of the screens themselves. */
export const problemOf = (error: unknown): Problem => (error instanceof Problem ? error : new Problem('internal'));
export const fromJob = ({ code, message, findings }: JobError): Problem => new Problem(code, findings ? { findings } : {}, message);

const WORDS: Partial<Record<Code, string>> = {
  offline: '서버에 연결하지 못했습니다',
  not_logged_in: '로그인이 끝났습니다',
  access_denied: '접근 확인이 끝났습니다. 페이지를 새로 여세요',
  forbidden: '서버가 요청을 받지 않았습니다. 페이지를 새로 여세요',
  not_found: '찾는 것이 없습니다',
  too_large: '한 번에 보내기에는 너무 큽니다. 이미지를 나눠 저장하세요',
  too_many_requests: '짧은 시간에 너무 많이 요청했습니다',
  conflict: '이 글이 다른 곳에서 먼저 바뀌었습니다',
  nothing_changed: 'GitHub에 있는 글과 같습니다',
  pull_changed: '그사이 PR이 바뀌었습니다',
  pull_closed: '이미 닫힌 PR입니다',
  not_publishable: '글이 아닌 파일이 든 PR입니다. GitHub에서 확인하세요',
  checks_not_passed: '검사를 통과한 뒤에 게시할 수 있습니다',
  not_mergeable: '위키의 글이 그사이 바뀌어 합치지 못했습니다. 원문을 열어 다시 저장하세요',
  job_exists: '이 글은 이미 번역하는 중입니다',
  path_not_allowed: '쓸 수 없는 경로입니다',
  check_failed: '글에 고칠 곳이 있습니다',
  github_unavailable: 'GitHub에 연결하지 못했습니다',
  github_timeout: 'GitHub이 제때 답하지 않았습니다',
  github_rate_limited: 'GitHub의 요청 한도를 다 썼습니다',
  github_forbidden: 'GitHub이 권한이 없다고 답했습니다. GitHub App의 권한을 확인하세요',
  github_rejected: 'GitHub이 요청을 거절했습니다',
  busy: '다른 작업이 많아서 지금은 시작하지 못했습니다',
  ai_off: '서버에 AI가 설정되어 있지 않습니다',
};
const IMAGE: Record<NonNullable<ErrorDetails['reason']>, string> = {
  type: 'PNG, JPEG, WebP, GIF만 넣을 수 있습니다', pixels: '가로세로가 너무 큽니다', animated: '움직이는 이미지는 넣을 수 없습니다', broken: '파일이 깨졌습니다', bytes: '용량이 너무 큽니다', name: '이름은 영어 소문자, 숫자, -로 씁니다',
};
export function wordsFor(code: Code, { retryAfter, image, reason, pull }: ErrorDetails = {}): string {
  const wait = retryAfter ? `. ${retryAfter < 100 ? `${retryAfter}초` : `${Math.ceil(retryAfter / 60)}분`} 뒤에 다시 하세요` : '';
  if (code === 'pull_exists') return `같은 글을 고치는 PR이 열려 있습니다(#${pull})`;
  if (code === 'image_exists') return `다른 글이 같은 이름의 이미지를 쓰고 있습니다(${image}). 다른 이름으로 다시 넣으세요`;
  if (code === 'image_invalid') return `이미지를 저장하지 못했습니다(${image})${reason ? `. ${IMAGE[reason]}` : ''}`;
  return (WORDS[code] ?? '서버에서 문제가 생겼습니다') + wait;
}

/** Nothing is wrong with the text: the same request may work later. */
export const isAway = ({ code }: Problem): boolean => ['offline', 'github_unavailable', 'github_timeout', 'github_rate_limited'].includes(code);

// ---- Requests ----

let session: Promise<SessionInfo> | undefined;
const listeners = new Set<(isLoggedIn: boolean) => void>();
/** Hears when the server does not know this browser any more, and when it does again. */
export function onLogin(heard: (isLoggedIn: boolean) => void): () => void {
  listeners.add(heard);
  return () => void listeners.delete(heard);
}
const tell = (isLoggedIn: boolean): void => listeners.forEach((heard) => heard(isLoggedIn));

async function send<T>(address: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(address, { ...init, redirect: 'manual' });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Problem('offline');
  }
  // Cloudflare Access sends strangers to its own page.
  if (response.type === 'opaqueredirect') {
    tell(false);
    throw new Problem('not_logged_in');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (init.signal?.aborted) throw error;
    // A page of a proxy in between
    throw new Problem('offline');
  }
  if (response.ok) return body as T;
  const { code = 'internal', ...details } = ((body as Partial<ErrorBody> | null)?.error ?? {}) as Partial<ErrorBody['error']>;
  if (code === 'not_logged_in') {
    session = undefined;
    tell(false);
  }
  throw new Problem(code, details);
}

export function getSession(isFresh = false): Promise<SessionInfo> {
  if (isFresh) session = undefined;
  session ??= send<SessionInfo>('/api/session').then(
    (info) => {
      tell(true);
      return info;
    },
    (error: unknown) => {
      session = undefined;
      throw error;
    },
  );
  return session;
}

async function post<T>(address: string, body: unknown = {}): Promise<T> {
  const text = JSON.stringify(body);
  const attempt = async (isFresh: boolean): Promise<T> => {
    const { csrf } = await getSession(isFresh);
    return send<T>(address, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: text });
  };
  try {
    return await attempt(false);
  } catch (error) {
    // Another tab has logged in again: this one still has the token of the old session.
    if (!(error instanceof Problem) || error.code !== 'forbidden') throw error;
    return attempt(true);
  }
}
const get = <T>(address: string, signal?: AbortSignal): Promise<T> => send<T>(address, signal && { signal });

export const api = {
  posts: () => get<PostList>('/api/posts'),
  post: (path: string, pull?: number) => get<PostContent>(`/api/post?path=${encodeURIComponent(path)}${pull === undefined ? '' : `&pull=${pull}`}`),
  save: (request: SaveRequest) => post<SaveResult>('/api/saves', request),
  pulls: () => get<PullList>('/api/pulls'),
  pull: (number: number) => get<PullDetail>(`/api/pulls/${number}`),
  publish: (number: number, head: string) => post<PullDetail>(`/api/pulls/${number}/publish`, { head }),
  titles: (request: TitlesRequest) => post<Job>('/api/ai/titles', request),
  place: (request: PlaceRequest) => post<Job>('/api/ai/place', request),
  draft: (request: DraftRequest) => post<Job>('/api/ai/draft', request),
  refine: (request: RefineRequest) => post<Job>('/api/ai/refine', request),
  translate: (request: TranslationsRequest) => post<Job>('/api/translations', request),
  jobs: () => get<JobList>('/api/jobs'),
  job: (id: string, after: number, signal: AbortSignal) => get<Job>(`/api/jobs/${id}?after=${after}`, signal),
  cancel: (id: string) => post<Job>(`/api/jobs/${id}/cancel`),
  choose: (id: string, request: ChooseRequest) => post<Job>(`/api/jobs/${id}/choose`, request),
  logout: () => post<object>('/auth/logout'),
};
