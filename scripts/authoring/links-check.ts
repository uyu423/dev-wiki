// The work of `pnpm links:check`: collect the outside links of the posts, ask each address once,
// and put it into a class.
import { target } from './links-address.ts';
import { createRequester, sleep, type Network, type Requester, type Response } from './links-request.ts';
import { analyze } from './markdown.ts';
import { loadPosts, parseRef, type PostFile, type Repo } from './repo.ts';

/** In the order of the report */
export const CLASSES = ['dead', 'moved', 'unsure', 'blocked', 'ok'] as const;
export type LinkClass = (typeof CLASSES)[number];

export interface Use {
  file: string;
  line: number;
  title: string;
  /** Text of the link, alt text of the image */
  text: string;
  image: boolean;
  /** As written in the post */
  url: string;
}

export interface Verdict {
  class: LinkClass;
  /** Why, in a few words */
  reason: string;
  status?: number | undefined;
  /** Where the redirects led */
  final?: string | undefined;
  /** The content is likely gone: a redirect to a home page, or many addresses to one page */
  suspicious?: boolean | undefined;
}

export interface Result extends Verdict {
  url: string;
  uses: Use[];
  /** Of dead links: a copy, `null` when the archive has none, undefined when it was not asked */
  archive?: string | null | undefined;
}

export interface Report {
  createdAt: string;
  /** Not all links of all posts were checked */
  partial: boolean;
  posts: number;
  counts: Record<LinkClass, number>;
  skipped: { url: string; reason: string }[];
  results: Result[];
}

// ---- Collect ----

export function collect(posts: PostFile[]): { addresses: Map<string, Use[]>; skipped: Report['skipped'] } {
  const addresses = new Map<string, Use[]>();
  const skipped = new Map<string, string>();
  for (const post of posts) {
    const md = analyze(post.body, post.offset);
    const links = [...md.links.map((l) => ({ ...l, image: false })), ...md.images.map((l) => ({ ...l, image: true }))];
    for (const link of links.sort((a, b) => a.line - b.line)) {
      const found = target(link.url);
      if (!found) continue;
      if ('skip' in found) {
        skipped.set(link.url, found.skip);
        continue;
      }
      const uses = addresses.get(found.url.href) ?? [];
      uses.push({ file: post.file, line: link.line, title: post.post.title, text: link.text, image: link.image, url: link.url });
      addresses.set(found.url.href, uses);
    }
  }
  return { addresses, skipped: [...skipped].map(([url, reason]) => ({ url, reason })) };
}

// ---- Rules ----

const LOCALE = /^[a-z]{2}(?:[-_][a-z]{2,4})?$/i;
const INDEX = /^(?:index|default|home|main)(?:\.(?:html?|php|aspx?|jsp|do))?$/i;

/** `/`, `/ko/`, `/index.html` */
export const isHome = (url: URL): boolean => !url.search && url.pathname.split('/').every((part) => !part || LOCALE.test(part) || INDEX.test(part));

const LOGIN = /\/(?:log[-_]?in|sign[-_]?in|signup|auth|authorize|sso|captcha|challenge|sorry|consent|checkpoint|servicelogin|nidlogin)(?:[/._-]|$)/i;

/**
 * The same page under a slightly different spelling: not worth a change of the post. Ignored are
 * the scheme, `www.`, a last slash, and a language folder or a query that the server adds.
 */
const sameAddress = (from: URL, to: URL): boolean => {
  if (from.host.replace(/^www\./, '') !== to.host.replace(/^www\./, '')) return false;
  if (from.search && from.search !== to.search) return false;
  const parts = (u: URL) => u.pathname.split('/').filter(Boolean);
  const before = parts(from);
  const after = parts(to);
  if (after.length === before.length + 1) {
    const added = after.findIndex((part, i) => part !== before[i]);
    if (LOCALE.test(after[added] ?? '')) after.splice(added, 1);
  }
  return before.join('/') === after.join('/');
};

export interface Hop {
  status: number;
  url: URL;
}

/** What a chain of redirects and the answer at its end mean. */
export function classify(start: URL, hops: Hop[], end: Response & { url: URL }): Verdict {
  const { status, headers, url } = end;
  const redirected = hops.length > 0;
  const final = redirected ? url.href : undefined;
  const verdict = (kind: LinkClass, reason: string, extra: Partial<Verdict> = {}): Verdict => ({ class: kind, reason, status, final, ...extra });

  const challenged = headers['cf-mitigated'] === 'challenge' || headers['x-amzn-waf-action'] !== undefined;
  if (challenged) return verdict('blocked', 'bot wall');
  if (redirected && LOGIN.test(url.pathname) && !LOGIN.test(start.pathname)) return verdict('blocked', 'redirects to a login or check page');
  if (status === 404 || status === 410) return verdict('dead', `HTTP ${status}`);
  if ([401, 403, 407, 429, 451, 999].includes(status)) return verdict('blocked', `HTTP ${status}`);
  if (status < 200 || status >= 300) return verdict('unsure', `HTTP ${status}`);

  if (redirected && isHome(url) && !isHome(start)) return verdict('moved', 'redirects to a home page', { suspicious: true });
  // Only the permanent redirects at the start of the chain say where the address has moved to.
  let moved: URL | undefined;
  for (const [i, hop] of hops.entries()) {
    if (hop.status !== 301 && hop.status !== 308) break;
    moved = hops[i + 1]?.url ?? url;
  }
  if (moved && !sameAddress(start, moved)) return verdict('moved', 'permanent redirect', { final: moved.href });
  return verdict('ok', `HTTP ${status}`);
}

/** Seconds or a date, in ms */
export function retryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

const TLS = /CERT|TLS|SSL|SELF_SIGNED|ALTNAME|UNABLE_TO_|EPROTO/;

export function classifyError(error: NodeJS.ErrnoException): Verdict {
  const code = error.code ?? '';
  if (code === 'ENOTFOUND') return { class: 'dead', reason: 'name does not resolve' };
  if (code === 'EFORBIDDEN') return { class: 'unsure', reason: 'leads to a private address, not requested' };
  if (code === 'ETIMEDOUT') return { class: 'unsure', reason: 'timeout' };
  if (TLS.test(code)) return { class: 'unsure', reason: `TLS: ${code}` };
  return { class: 'unsure', reason: code || error.message };
}

// ---- Ask ----

export interface AskOptions {
  /** Tries of an address before its class is final */
  attempts?: number | undefined;
  /** Pause before the second try; it doubles */
  pause?: number | undefined;
  /** A longer `Retry-After` is not waited for */
  maxWait?: number | undefined;
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);
const MAX_HOPS = 10;

/** A Location header may hold raw UTF-8, which Node reads as latin1. */
function location(value: string): string {
  const utf8 = Buffer.from(value, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? value : utf8;
}

/** Follows the redirects with one method. `read`: how many bytes of the body. */
export async function follow(requester: Requester, start: URL, method: 'HEAD' | 'GET', read = 0) {
  const hops: Hop[] = [];
  // Some sites redirect forever to a client that keeps no cookie.
  const cookies = new Map<string, Map<string, string>>();
  let url = start;
  for (;;) {
    const jar = cookies.get(url.host);
    const headers: Record<string, string> = jar ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {};
    const response = await requester.request(url, { method, headers, read });
    for (const line of response.headers['set-cookie'] ?? []) {
      const [, name, value] = /^([^=;]+)=([^;]*)/.exec(line) ?? [];
      if (name) cookies.set(url.host, (cookies.get(url.host) ?? new Map()).set(name, value ?? ''));
    }
    const next = response.headers.location;
    if (!REDIRECT.has(response.status) || !next) return { hops, end: { ...response, url } };
    hops.push({ status: response.status, url });
    if (hops.length > MAX_HOPS) return { hops, end: undefined };
    url = new URL(location(next), url);
    url.hash = '';
  }
}

async function once(requester: Requester, start: URL): Promise<{ verdict: Verdict; wait?: number | undefined; host: URL }> {
  let found: Awaited<ReturnType<typeof follow>>;
  try {
    // Many servers answer HEAD wrongly, so only a success of HEAD is believed.
    found = await follow(requester, start, 'HEAD').then(
      (head) => (head.end && head.end.status >= 200 && head.end.status < 300 ? head : follow(requester, start, 'GET')),
      (error: NodeJS.ErrnoException) => {
        if (['ENOTFOUND', 'EFORBIDDEN', 'ETIMEDOUT'].includes(error.code ?? '') || TLS.test(error.code ?? '')) throw error;
        return follow(requester, start, 'GET');
      },
    );
  } catch (error) {
    return { verdict: classifyError(error as NodeJS.ErrnoException), host: start };
  }
  const { hops, end } = found;
  if (!end) return { verdict: { class: 'unsure', reason: 'too many redirects' }, host: start };
  return { verdict: classify(start, hops, end), wait: retryAfter(end.headers['retry-after']), host: end.url };
}

export async function ask(requester: Requester, url: URL, options: AskOptions = {}): Promise<Verdict> {
  const { attempts = 3, pause = 2_000, maxWait = 60_000 } = options;
  for (let attempt = 1; ; attempt++) {
    const { verdict, wait, host } = await once(requester, url);
    const retry =
      verdict.class === 'dead' ||
      (verdict.class === 'unsure' && !/^(?:TLS|leads to|too many)/.test(verdict.reason)) ||
      verdict.status === 429;
    if (wait !== undefined && (retry || verdict.status === 503)) requester.pause(host, Math.min(wait, maxWait));
    if (!retry || attempt >= attempts || (wait ?? 0) > maxWait) {
      // `vim.org` may have no address while `www.vim.org` has: the site is there.
      const bare = verdict.class === 'dead' && verdict.status === undefined && !url.hostname.startsWith('www.');
      if (bare && (await requester.resolves(`www.${url.hostname}`))) {
        return { class: 'unsure', reason: 'name does not resolve, but with www. it does' };
      }
      return verdict;
    }
    await sleep(Math.max(pause * 2 ** (attempt - 1), wait ?? 0));
  }
}

// ---- Archive ----

export const ARCHIVE_API = 'https://archive.org/wayback/available';

/** The newest usable copy in the Internet Archive; `null` without one, undefined when it cannot tell. */
export async function archived(requester: Requester, url: string, api = ARCHIVE_API, pause = 2_000): Promise<string | null | undefined> {
  const query = new URL(api);
  query.searchParams.set('url', url);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await requester.request(query, { method: 'GET', read: 64 * 1024, headers: { accept: 'application/json' } });
      if (response.status === 200) {
        const closest = (JSON.parse(response.body) as { archived_snapshots?: { closest?: { available?: boolean; url?: string; status?: string } } })
          .archived_snapshots?.closest;
        if (!closest?.available || !closest.url || !closest.status?.startsWith('2')) return null;
        const copy = closest.url.replace(/^http:/, 'https:');
        return copy.startsWith('https://web.archive.org/') ? copy : null;
      }
      requester.pause(query, retryAfter(response.headers['retry-after']) ?? pause);
    } catch {
      // Tried again below
    }
    if (attempt < 3) await sleep(pause * attempt);
  }
  return undefined;
}

// ---- All together ----

/**
 * When several deep addresses move to one page, their contents are most likely gone, as after a
 * site was taken over. Marks them.
 */
export function markCollapsed(results: Result[], least = 3): void {
  const moved = results.filter((r) => r.class === 'moved' && !r.suspicious);
  const page = (address: string) => address.replace(/#.*$/, '').replace(/\/+$/, '');
  const count = new Map<string, Set<string>>();
  for (const r of moved) count.set(page(r.final!), (count.get(page(r.final!)) ?? new Set()).add(page(r.url)));
  for (const r of moved) {
    if (count.get(page(r.final!))!.size < least) continue;
    r.reason = 'several addresses move to this one page';
    r.suspicious = true;
  }
}

export interface CheckOptions extends AskOptions {
  paths?: string[] | undefined;
  /** Only the first addresses, for trials */
  limit?: number | undefined;
  network?: Network | undefined;
  /** False: no lookup of archived copies */
  archive?: boolean | undefined;
  archiveApi?: string | undefined;
  now?: Date | undefined;
  progress?: ((done: number, all: number) => void) | undefined;
}

function choose(repo: Repo, posts: PostFile[], paths: string[]): PostFile[] {
  const chosen = paths.flatMap((value) => {
    const ref = parseRef(repo, value);
    const folder = value.replace(/\/+$/, '');
    const found = posts.filter(
      (p) => p.file === folder || p.file.startsWith(`${folder}/`) || (p.path === ref.path && (!ref.lang || p.lang === ref.lang)),
    );
    if (!found.length) throw new Error(`${value}: there is no such post. Fix: give a file, a folder of posts or a path like dev/Kafka/x`);
    return found;
  });
  return [...new Set(chosen)];
}

export async function checkLinks(repo: Repo, options: CheckOptions = {}): Promise<Report> {
  const all = loadPosts(repo);
  if (!all.length) throw new Error(`no posts in ${repo.postsDir}`);
  const posts = options.paths?.length ? choose(repo, all, options.paths) : all;
  const { addresses, skipped } = collect(posts);
  const entries = [...addresses].slice(0, options.limit ?? Infinity);
  const requester = createRequester(options.network);

  let done = 0;
  let next = 0;
  const results: Result[] = [];
  // More workers than connections: a worker that pauses before a retry holds none.
  const worker = async (): Promise<void> => {
    while (next < entries.length) {
      const index = next++;
      const [url, uses] = entries[index]!;
      results[index] = { url, uses, ...(await ask(requester, new URL(url), options)) };
      options.progress?.(++done, entries.length);
    }
  };
  await Promise.all(Array.from({ length: 40 }, worker));

  markCollapsed(results);

  // Without a network every name fails; that is a failure of the check, not of the links.
  if (results.length >= 5 && results.every((r) => r.status === undefined)) {
    throw new Error('not one address answered. Fix: check the network, then run again');
  }

  if (options.archive !== false) {
    for (const result of results.filter((r) => r.class === 'dead')) {
      result.archive = await archived(requester, result.url, options.archiveApi, options.pause);
    }
  }

  const counts = Object.fromEntries(CLASSES.map((c) => [c, results.filter((r) => r.class === c).length])) as Report['counts'];
  return {
    createdAt: (options.now ?? new Date()).toISOString(),
    partial: !!options.paths?.length || entries.length < addresses.size,
    posts: posts.length,
    counts,
    skipped,
    results,
  };
}
