// What the screens and the server say to each other. Types only, so that both can import it.
//
// Every request goes to the own origin with the session cookie. Requests that change something also need the header
// `X-CSRF-Token` with the value of `GET /api/session`, and JSON as body. Errors are `ErrorBody` with a fixed code.
import type { Lang } from '../../../src/i18n/langs.ts';

/** GET /api/session */
export interface SessionInfo {
  login: string;
  csrf: string;
  /** When the login ends at the latest, whatever is done until then */
  expiresAt: string;
}

// ---- Posts ----

export interface PostBrief {
  title: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  draft: boolean;
}
export interface ListedPost {
  path: string;
  langs: Partial<Record<Lang, PostBrief>>;
  missing: Lang[];
}
/** GET /api/posts: the posts on the main branch */
export interface PostList {
  /** The commit that the list shows */
  commit: string;
  posts: ListedPost[];
}
/** GET /api/post?path=dev/Git/git-stash, with `&pull=52` as it is in that pull request */
export interface PostContent {
  /** Hand it back as `base` when the post is saved. */
  commit: string;
  path: string;
  /** The whole files with their frontmatter */
  sources: Partial<Record<Lang, string>>;
}

// ---- Saving ----

export interface PostToSave {
  lang: Lang;
  path: string;
  title: string;
  description: string;
  /** Not read for a new translation: it gets those of the Korean post. */
  tags: string[];
  /** Without frontmatter. The server writes the dates and keeps the fields that the form does not show. */
  body: string;
}
export interface ImageToSave {
  /** `git-stash-list` becomes /files/git-stash-list.webp */
  name: string;
  /** Base64 of a PNG, JPEG, WebP or GIF */
  data: string;
}
/** POST /api/saves */
export interface SaveRequest {
  /** The commit that the texts were opened from: `commit` of PostContent, or of PostList for a new post */
  base: string;
  /** Adds to this pull request. Without it a new one is opened. */
  pull?: number;
  /** After a conflict with the main branch: `commit` of the conflict whose text was worked in */
  merged?: string;
  posts: PostToSave[];
  images?: ImageToSave[];
  /** `id` of findings that look like a secret and are none. The server marks the place in the post. */
  accepted?: string[];
  /** Saves although links or images are wrong. The checks of the pull request will fail. */
  withErrors?: boolean;
}
export interface SavedPost {
  lang: Lang;
  path: string;
  /** As it was saved, with dates and marks */
  source: string;
}
export interface SaveResult {
  pull: number;
  url: string;
  /** `base` for the next save */
  commit: string;
  posts: SavedPost[];
  /** Addresses like /files/a.webp */
  images: string[];
  warnings: Finding[];
}

/** What `pnpm post:check` says about one line */
export interface Finding {
  /** Undefined for an image */
  lang?: Lang;
  path: string;
  /** Line of the file, frontmatter included */
  line: number;
  /** Line of the body, when it is there */
  bodyLine?: number;
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  /** Only for what looks like a secret or an internal address: send it as `accepted` to save all the same. */
  id?: string;
}
export interface Conflict {
  lang: Lang;
  path: string;
  /** Where the other change is: on the main branch, or in the pull request itself */
  where: 'main' | 'pull';
  /** `merged` of the next try for `main`, `base` for `pull` */
  commit: string;
  /** Undefined when the post was removed */
  theirs?: string;
}

// ---- Pull requests ----

/** `wait`: not begun. Only `pass` can be published. */
export type CheckState = 'wait' | 'run' | 'pass' | 'fail';
export interface Checks {
  state: CheckState;
  startedAt?: string;
  completedAt?: string;
  /** The record on GitHub */
  url?: string;
}
export interface PullBrief {
  number: number;
  title: string;
  url: string;
  /** Hand it back to publish what was looked at, and as `base` to save. */
  head: string;
  savedAt: string;
  posts: { lang: Lang; path: string; isNew: boolean }[];
  images: string[];
  /** Files that are neither posts nor WebP images, or that are removed. Such a pull request is published on GitHub. */
  foreign: string[];
  checks: Checks;
}
/** GET /api/pulls: the open pull requests of the admin, the newest first */
export interface PullList {
  pulls: PullBrief[];
}
/** GET /api/pulls/:number, also after it was published */
export interface PullDetail extends PullBrief {
  state: 'open' | 'merged' | 'closed';
  /** `unknown` while GitHub works it out */
  merge: 'ready' | 'conflict' | 'unknown';
  /** What the rules for posts say, when the checks failed. Empty when another step failed: see `checks.url`. */
  failures: Finding[];
  deployment?: Deployment;
}
/**
 * `approval`: a change that is no post waits for its approval on GitHub and holds back the posts.
 * `unknown`: GitHub shows no deployment although there should be one.
 */
export interface Deployment {
  state: 'wait' | 'run' | 'approval' | 'live' | 'failed' | 'unknown';
  startedAt?: string;
  completedAt?: string;
  url?: string;
}
/** POST /api/pulls/:number/publish, answers with PullDetail */
export interface PublishRequest {
  head: string;
}

// ---- Long work ----

/**
 * Translations and drafts take longer than a request should. Such a request answers at once with a `Job`, and
 * `GET /api/jobs/:id?after=<version>` answers when there is something newer than `version`, or after 20 seconds.
 * Polling instead of server-sent events: a job goes on when the window is closed, and after a lost connection the next
 * request simply asks again. The server keeps jobs in memory. The routes come with the AI functions.
 */
export interface Job<Part = unknown> {
  id: string;
  /** Grows with each change */
  version: number;
  state: 'run' | 'done' | 'failed' | 'cancelled';
  /** One for each language of a translation, or the text so far of a draft */
  parts: Part[];
}

// ---- Errors ----

export type ErrorCode =
  /** 400 */
  | 'bad_request'
  /** 401: log in again. The text is still in the browser. */
  | 'not_logged_in'
  /** 403: Cloudflare Access, or a request from another page */
  | 'access_denied'
  | 'forbidden'
  /** 404, 405, 413, 415, 429 */
  | 'not_found'
  | 'method_not_allowed'
  | 'too_large'
  | 'unsupported_type'
  | 'too_many_requests'
  /** 409 */
  | 'conflict'
  | 'image_exists'
  | 'nothing_changed'
  | 'pull_exists'
  | 'pull_changed'
  | 'pull_closed'
  | 'not_publishable'
  | 'checks_not_passed'
  | 'not_mergeable'
  /** 422 */
  | 'path_not_allowed'
  | 'image_invalid'
  | 'check_failed'
  /** 503: nothing was lost, try again later */
  | 'github_unavailable'
  | 'github_timeout'
  | 'github_rate_limited'
  | 'github_forbidden'
  | 'github_rejected'
  | 'busy'
  /** 500 */
  | 'internal';

export interface ErrorDetails {
  /** For `conflict` */
  conflicts?: Conflict[];
  /** For `check_failed`: everything that was found. Findings with `id` can be accepted. */
  findings?: Finding[];
  /** For `pull_exists`: where the post is being changed already */
  pull?: number;
  /** For `image_exists` and `image_invalid` */
  image?: string;
  reason?: 'type' | 'pixels' | 'animated' | 'broken' | 'bytes' | 'name';
  /** Seconds, for `too_many_requests` and `github_rate_limited` */
  retryAfter?: number;
}
export interface ErrorBody {
  error: { code: ErrorCode } & ErrorDetails;
}
