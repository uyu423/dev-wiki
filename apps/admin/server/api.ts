// What the screens and the server say to each other. Types only, so that both can import it.
//
// Every request goes to the own origin with the session cookie. Requests that change something also need the header
// `X-CSRF-Token` with the value of `GET /api/session`, and JSON as body. Errors are `ErrorBody` with a fixed code.
import type { Lang } from '../../../src/i18n/langs.ts';
import type { AiErrorCode, Draft, Kind, PlaceSuggestions, Refined, Target, TitleSuggestions } from './ai/index.ts';

/** GET /api/session */
export interface SessionInfo {
  login: string;
  csrf: string;
  /** When the login ends at the latest, whatever is done until then */
  expiresAt: string;
  /** False when the server has no model: everything but the AI works. */
  ai: boolean;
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
 * Whatever the model does takes longer than a request should. Such a request answers at once with a `Job`, and
 * `GET /api/jobs/:id?after=<version>` answers when there is something newer than `version`, or after 20 seconds.
 * Polling instead of server-sent events: a job goes on when the window is closed, and after a lost connection the next
 * request simply asks again. The server keeps jobs in memory and shows each only to the session that began it. They end
 * with the session, or with POST /api/jobs/:id/cancel.
 */
export type JobState = 'run' | 'wait' | 'done' | 'failed' | 'cancelled';
interface JobBase {
  id: string;
  /** Grows with each change */
  version: number;
  /** `wait`: a person has to decide, see ChooseRequest */
  state: JobState;
  /** Since it began, by the clock of the server */
  seconds: number;
  error?: JobError;
}
export interface JobError {
  code: ErrorCode | AiErrorCode;
  /** A fixed sentence in Korean, for errors of the model */
  message?: string;
  findings?: Finding[];
}
/** POST /api/ai/titles */
export interface TitlesRequest {
  lang: Lang;
  body: string;
}
/** POST /api/ai/place */
export interface PlaceRequest {
  title: string;
  description: string;
}
/** POST /api/ai/draft */
export interface DraftRequest {
  memo: string;
  kind: Kind;
}
/** POST /api/ai/refine */
export interface RefineRequest {
  text: string;
  wish?: string;
  kind: Kind;
}
export interface TitlesJob extends JobBase {
  kind: 'titles';
  result?: TitleSuggestions;
}
export interface PlaceJob extends JobBase {
  kind: 'place';
  result?: PlaceSuggestions;
}
export interface DraftJob extends JobBase {
  kind: 'draft';
  /** `checking`: the text stands, and is compared with the notes */
  step: 'writing' | 'checking';
  /** What was written so far, unchecked. Only to show. */
  text: string;
  result?: Draft;
}
export interface RefineJob extends JobBase {
  kind: 'refine';
  text: string;
  result?: Refined;
}

/**
 * POST /api/translations: translates the Korean post as it is in the pull request, and adds it there in one commit.
 * Without `pull` it is the published post, and the finished translations open a pull request of their own.
 */
export interface TranslationsRequest {
  pull?: number;
  path: string;
  langs: Target[];
  /** As in SaveRequest: a translation repeats the broken links of the Korean post. */
  withErrors?: boolean;
}
export interface ProposedPart {
  /** Undefined: the sections do not correspond, and the proposal is a whole new translation. */
  at?: number;
  /** The Korean text now */
  source: string;
  /** What a person wrote */
  text: string;
  /** Undefined when the model did not manage it */
  proposal?: string;
}
export interface TranslationPart {
  lang: Target;
  /**
   * `review`: a person wrote sections whose Korean text has changed since. Nothing was replaced, `proposed` has to be read.
   * `rejected`: the model changed what must stay, twice.
   */
  state: 'run' | 'done' | 'review' | 'failed' | 'rejected';
  /** Sections */
  done: number;
  total: number;
  /** What to look at while reading */
  notes: string[];
  /** Why it failed */
  message?: string;
  problems?: { heading: string; message: string }[];
  proposed?: ProposedPart[];
  /** To be read while the others go on */
  text?: { title: string; description: string; body: string };
}
export interface TranslationJob extends JobBase {
  kind: 'translation';
  /** Undefined until there is one */
  pull?: number;
  path: string;
  parts: TranslationPart[];
  /** The commit with all of them */
  commit?: string;
  /** The Korean post was changed while it was being translated. */
  isOutdated?: boolean;
}
export type Job = TitlesJob | PlaceJob | DraftJob | RefineJob | TranslationJob;
/** GET /api/jobs: the translations of this session, without their texts */
export interface JobList {
  jobs: TranslationJob[];
}
/**
 * POST /api/jobs/:id/choose, for a translation in the state `wait`. When nothing is open any more, it is committed.
 * `take` ends a review: `at` names the proposals that replace what a person wrote, the others stay as they are.
 * `save` tries the commit again.
 */
export type ChooseRequest =
  | { lang: Target; choice: 'retry' }
  | { lang: Target; choice: 'drop' }
  | { lang: Target; choice: 'take'; at: number[] | 'all' }
  | { choice: 'save'; accepted?: string[] };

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
  /** The post is being translated already */
  | 'job_exists'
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
  /** The server has no model */
  | 'ai_off'
  /** 500 */
  | 'internal';

export interface ErrorDetails {
  /** For `conflict` */
  conflicts?: Conflict[];
  /** For `check_failed`: everything that was found. Findings with `id` can be accepted. */
  findings?: Finding[];
  /** For `pull_exists`: where the post is being changed already */
  pull?: number;
  /** For `job_exists` */
  job?: string;
  /** For `image_exists` and `image_invalid` */
  image?: string;
  reason?: 'type' | 'pixels' | 'animated' | 'broken' | 'bytes' | 'name';
  /** Seconds, for `too_many_requests` and `github_rate_limited` */
  retryAfter?: number;
}
export interface ErrorBody {
  error: { code: ErrorCode } & ErrorDetails;
}
