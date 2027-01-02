// Every request goes through `#handle`: address, Cloudflare Access, limits, session, and only then the work.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { LANGS, type Lang } from '../../../src/i18n/langs.ts';
import { AccessCheck } from './access.ts';
import type { Model } from './ai/index.ts';
import type { JobList, PostContent, SessionInfo } from './api.ts';
import { Assistant, readDraft, readPlace, readRefine, readTitles } from './assist.ts';
import { OWNER_ID, type Config } from './config.ts';
import { Content, isCommit } from './content.ts';
import { ApiError } from './errors.ts';
import { GITHUB, GitHub, TIMEOUT, type GitHubUrls } from './github.ts';
import { Jobs } from './jobs.ts';
import { RateLimit } from './limits.ts';
import { consoleLog, describeError, type Log } from './log.ts';
import { GitHubLogin } from './login.ts';
import { isNote, loginPage, type LoginNote } from './login-page.ts';
import { isPostPath, postFile } from './paths.ts';
import { Pulls } from './pulls.ts';
import { readSave, Saver } from './save.ts';
import { LOGIN_TIME, Sessions, WHOLE, type Session } from './sessions.ts';
import { listFiles, type StaticFile } from './static.ts';
import { readChoice, readTranslations, Translator } from './translation.ts';

/** The policy of index.html, and that no other page may show the admin in a frame. The preview inherits it. */
export const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' http: https: data: blob:; media-src http: https:; frame-src https:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";
const HEADERS: Record<string, string> = {
  'Content-Security-Policy': POLICY,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'accelerometer=(), browsing-topics=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), serial=(), usb=(), xr-spatial-tracking=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
};
const SESSION = '__Host-session';
const LOGIN = '__Host-login';
const SMALL = 10 * 1024;
/** Ten images in base64 and ten posts. The browser makes images smaller than 500 KB before it sends them. */
const LARGE = 24 * 1024 * 1024;
/** Notes or a part of a post, and the text of a whole one */
const NOTES = 100 * 1024;
const POST = 1024 * 1024;

export interface Options {
  config: Config;
  /** Folder of the built screens */
  dist: string;
  log?: Log;
  /** Only tests use others than those of GitHub and Cloudflare. */
  urls?: GitHubUrls;
  certs?: string;
  timeout?: number;
  /** Changes in a minute */
  changes?: number;
  /** Without it the routes of the AI answer `ai_off`. */
  model?: Model;
}

interface Call {
  request: IncomingMessage;
  response: ServerResponse;
  query: URLSearchParams;
  session: Session;
  github: GitHub;
  /** The groups of the route */
  parts: string[];
  body: unknown;
}
interface Route {
  method: 'GET' | 'POST';
  /** As it is written to the log */
  name: string;
  pattern: RegExp;
  limit?: number;
  run: (call: Call) => Promise<unknown>;
}

const isSame = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Undefined when the name is there twice: one of them is not ours. */
function cookie(request: IncomingMessage, name: string): string | undefined {
  const found = (request.headers.cookie ?? '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${name}=`));
  return found.length === 1 ? found[0]!.slice(name.length + 1) : undefined;
}
const setCookie = (name: string, value: string, seconds: number): string => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;

async function readBody(request: IncomingMessage, max: number): Promise<unknown> {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '') || request.headers['content-encoding']) throw new ApiError('unsupported_type');
  if (Number(request.headers['content-length'] ?? 0) > max) throw new ApiError('too_large');
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > max) throw new ApiError('too_large');
    parts.push(part);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
  } catch {
    throw new ApiError('bad_request');
  }
}

export class App {
  readonly #config: Config;
  readonly #host: string;
  readonly #log: Log;
  readonly #urls: GitHubUrls;
  readonly #timeout: number;
  readonly #access: AccessCheck | undefined;
  readonly #login: GitHubLogin;
  readonly #sessions: Sessions;
  readonly #files: Map<string, StaticFile>;
  readonly #content = new Content();
  readonly #pulls = new Pulls(this.#content);
  readonly #saver = new Saver(this.#content, this.#pulls);
  readonly #index: string;
  readonly #ai: Model | undefined;
  readonly #jobs: Jobs;
  readonly #assistant: Assistant;
  readonly #translator: Translator;
  // Counts for everybody together. Only people whom Cloudflare Access lets in can use them up.
  readonly #logins = new RateLimit(20, 600);
  readonly #strangers = new RateLimit(300, 60);
  readonly #reads = new RateLimit(300, 60);
  // A post alone asks for up to 60 fonts and scripts. They must not use up what the API may be asked.
  readonly #fileReads = new RateLimit(3000, 60);
  readonly #changes: RateLimit;
  readonly #routes: Route[];
  readonly server: http.Server;
  readonly #sweep: NodeJS.Timeout;

  constructor({ config, dist, log = consoleLog, urls = GITHUB, certs, timeout = TIMEOUT, changes = 30, model }: Options) {
    this.#config = config;
    this.#host = new URL(config.origin).host;
    this.#log = log;
    this.#urls = urls;
    this.#timeout = timeout;
    this.#changes = new RateLimit(changes, 60);
    this.#access = config.access && new AccessCheck(config.access, certs);
    this.#login = new GitHubLogin(config, urls, timeout);
    this.#ai = model;
    this.#jobs = new Jobs((error) => log({ event: 'error', route: 'job', error: describeError(error) }));
    this.#assistant = new Assistant(this.#content, this.#jobs);
    this.#translator = new Translator(this.#content, this.#pulls, this.#saver, this.#jobs);
    this.#sessions = new Sessions(this.#login, (session) => this.#jobs.endSession(session));
    this.#files = listFiles(dist);
    // The same build is also the editor without a server. This tells the screens that there is one.
    const index = path.join(dist, 'index.html');
    this.#index = fs.existsSync(index) ? fs.readFileSync(index, 'utf8').replace('<title>', '<meta name="admin-server" />\n    <title>') : '';
    this.#routes = this.#api();
    this.server = http.createServer(
      { headersTimeout: 10_000, requestTimeout: 60_000, keepAliveTimeout: 90_000, maxHeaderSize: 32 * 1024 },
      (request, response) => void this.#answer(request, response),
    );
    this.server.maxConnections = 200;
    this.#sweep = setInterval(() => void this.#sessions.sweep(), 60_000);
    this.#sweep.unref();
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.#config.port, this.#config.host, () => resolve((this.server.address() as { port: number }).port));
    });
  }

  /** Stops listening and takes the tokens back. */
  async close(): Promise<void> {
    clearInterval(this.#sweep);
    this.server.close();
    this.server.closeIdleConnections();
    await this.#sessions.closeAll();
  }

  // ---- What the screens can ask for ----

  #model(): Model {
    if (!this.#ai) throw new ApiError('ai_off');
    return this.#ai;
  }

  /** The model takes its time, so each of these begins a job and answers at once. */
  #work(): Route[] {
    const [jobs, assistant, translator] = [this.#jobs, this.#assistant, this.#translator];
    return [
      { method: 'POST', name: '/api/ai/titles', pattern: /^\/api\/ai\/titles$/, limit: POST, run: async ({ session, body }) => assistant.titles(this.#model(), session, readTitles(body)) },
      { method: 'POST', name: '/api/ai/place', pattern: /^\/api\/ai\/place$/, run: async ({ session, github, body }) => assistant.place(this.#model(), session, github, readPlace(body)) },
      { method: 'POST', name: '/api/ai/draft', pattern: /^\/api\/ai\/draft$/, limit: NOTES, run: async ({ session, github, body }) => assistant.draft(this.#model(), session, github, readDraft(body)) },
      { method: 'POST', name: '/api/ai/refine', pattern: /^\/api\/ai\/refine$/, limit: NOTES, run: async ({ session, body }) => assistant.refine(this.#model(), session, readRefine(body)) },
      { method: 'POST', name: '/api/translations', pattern: /^\/api\/translations$/, run: async ({ session, github, body }) => translator.start(this.#model(), session, github, readTranslations(body)) },
      { method: 'GET', name: '/api/jobs', pattern: /^\/api\/jobs$/, run: async ({ session }): Promise<JobList> => ({ jobs: jobs.translations(session) }) },
      {
        method: 'GET', name: '/api/jobs/:id', pattern: /^\/api\/jobs\/([0-9a-f]{32})$/,
        run: async ({ response, session, parts, query }) => {
          const after = query.get('after') ?? '0';
          if (!/^\d{1,9}$/.test(after)) throw new ApiError('bad_request');
          const gone = new AbortController();
          response.once('close', () => gone.abort());
          return jobs.poll(session, parts[0]!, Number(after), gone.signal);
        },
      },
      {
        method: 'POST', name: '/api/jobs/:id/cancel', pattern: /^\/api\/jobs\/([0-9a-f]{32})\/cancel$/,
        run: async ({ session, parts }) => {
          const job = jobs.get(session, parts[0]!);
          job.cancel();
          return job.show();
        },
      },
      { method: 'POST', name: '/api/jobs/:id/choose', pattern: /^\/api\/jobs\/([0-9a-f]{32})\/choose$/, run: async ({ session, parts, body }) => translator.choose(this.#model(), session, parts[0]!, readChoice(body)) },
    ];
  }

  #api(): Route[] {
    const number = (parts: string[]): number => Number(parts[0]);
    return [
      ...this.#work(),
      {
        method: 'GET', name: '/api/session', pattern: /^\/api\/session$/,
        run: async ({ session }): Promise<SessionInfo> => ({ login: session.login, csrf: session.csrf, expiresAt: new Date(session.since + WHOLE).toISOString(), ai: this.#ai !== undefined }),
      },
      { method: 'GET', name: '/api/posts', pattern: /^\/api\/posts$/, run: ({ github }) => this.#content.list(github) },
      { method: 'GET', name: '/api/post', pattern: /^\/api\/post$/, run: ({ github, query }) => this.#post(github, query) },
      { method: 'POST', name: '/api/saves', pattern: /^\/api\/saves$/, limit: LARGE, run: ({ github, body }) => this.#saver.save(github, readSave(body)) },
      { method: 'GET', name: '/api/pulls', pattern: /^\/api\/pulls$/, run: ({ github }) => this.#pulls.list(github) },
      { method: 'GET', name: '/api/pulls/:number', pattern: /^\/api\/pulls\/([1-9]\d{0,8})$/, run: ({ github, parts }) => this.#pulls.detail(github, number(parts)) },
      {
        method: 'POST', name: '/api/pulls/:number/publish', pattern: /^\/api\/pulls\/([1-9]\d{0,8})\/publish$/,
        run: async ({ github, parts, body }) => {
          const head = (body as { head?: unknown } | null)?.head;
          if (!isCommit(head)) throw new ApiError('bad_request');
          await this.#pulls.publish(github, number(parts), head);
          return this.#pulls.detail(github, number(parts));
        },
      },
      {
        method: 'POST', name: '/auth/logout', pattern: /^\/auth\/logout$/,
        run: async ({ request, response }) => {
          response.setHeader('Set-Cookie', setCookie(SESSION, '', 0));
          await this.#sessions.close(cookie(request, SESSION));
          this.#log({ event: 'logout' });
          return {};
        },
      },
    ];
  }

  async #post(github: GitHub, query: URLSearchParams): Promise<PostContent> {
    const path = query.get('path') ?? '';
    const pull = query.get('pull');
    if (!isPostPath(path)) throw new ApiError('path_not_allowed');
    if (pull !== null && !/^[1-9]\d{0,8}$/.test(pull)) throw new ApiError('bad_request');
    const commit = pull === null ? await this.#content.main(github) : (await this.#pulls.get(github, Number(pull))).head.sha;
    const snapshot = await this.#content.at(github, commit);
    const sources: Partial<Record<Lang, string>> = {};
    for (const lang of LANGS) {
      const source = await this.#content.text(github, snapshot, postFile(lang, path));
      if (source !== undefined) sources[lang] = source;
    }
    if (!Object.keys(sources).length) throw new ApiError('not_found');
    return { commit, path, sources };
  }

  // ---- Requests ----

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const from = performance.now();
    const id = randomBytes(6).toString('hex');
    let route = '-';
    let code: string | undefined;
    for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
    try {
      await this.#handle(request, response, (name) => (route = name));
    } catch (error) {
      const known = error instanceof ApiError ? error : new ApiError('internal');
      code = known.code;
      if (known.code === 'internal') this.#log({ event: 'error', id, route, error: describeError(error) });
      if (response.headersSent) response.destroy();
      else {
        if (known.details.retryAfter) response.setHeader('Retry-After', known.details.retryAfter);
        // What was not read of the body is not worth waiting for.
        if (!request.complete) response.setHeader('Connection', 'close');
        this.#json(response, known.status, known.body);
      }
    }
    this.#log({ event: 'request', id, method: request.method, route, status: response.statusCode, ms: Math.round(performance.now() - from), code });
  }

  #json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  }

  #html(response: ServerResponse, status: number, body: string): void {
    response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
  }

  #redirect(response: ServerResponse, address: string, cookies: string[] = []): void {
    if (cookies.length) response.setHeader('Set-Cookie', cookies);
    response.writeHead(303, { Location: address }).end();
  }

  async #handle(request: IncomingMessage, response: ServerResponse, name: (route: string) => void): Promise<void> {
    const [pathname = '', search = ''] = (request.url ?? '').split(/\?(.*)/s);
    const isLocal = request.socket.remoteAddress === '127.0.0.1' || request.socket.remoteAddress === '::ffff:127.0.0.1';
    // The check of the container itself, which has no token of Cloudflare. It learns nothing but that the server runs.
    if (pathname === '/healthz' && isLocal && !request.headers['cf-access-jwt-assertion']) {
      name('/healthz');
      response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      return;
    }
    if (request.headers.host !== this.#host) throw new ApiError('access_denied');
    if (this.#access && !(await this.#access.isValid(request.headers['cf-access-jwt-assertion']))) {
      this.#log({ event: 'access-refused' });
      throw new ApiError('access_denied');
    }
    const session = this.#sessions.find(cookie(request, SESSION));
    const isFile = !/^\/(?:$|api\/|auth\/|healthz$)/.test(pathname);
    (isFile ? this.#fileReads : session ? this.#reads : this.#strangers).take();
    const isRead = request.method === 'GET' || request.method === 'HEAD';

    if (pathname === '/healthz') {
      name('/healthz');
      response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    } else if (pathname === '/auth/login' && request.method === 'GET') {
      name('/auth/login');
      this.#begin(response, new URLSearchParams(search).has('other'));
    } else if (pathname === '/auth/callback' && request.method === 'GET') {
      name('/auth/callback');
      await this.#callback(request, response, new URLSearchParams(search));
    } else if (pathname === '/' && isRead) {
      name('/');
      const note = new URLSearchParams(search).get('login');
      const isExpired = cookie(request, SESSION) !== undefined;
      if (session) this.#html(response, 200, this.#index);
      else this.#html(response, 200, loginPage(isNote(note) ? note : isExpired ? 'expired' : undefined));
    } else if (pathname.startsWith('/api/') || pathname.startsWith('/auth/')) {
      await this.#route(request, response, { pathname, search, session, name });
    } else {
      name('file');
      const file = this.#files.get(pathname);
      if (!session && !file?.isOpen) throw new ApiError('not_logged_in');
      if (!file) throw new ApiError('not_found');
      if (!isRead) throw new ApiError('method_not_allowed');
      await this.#file(request, response, file);
    }
  }

  async #route(
    request: IncomingMessage,
    response: ServerResponse,
    { pathname, search, session, name }: { pathname: string; search: string; session: Session | undefined; name: (route: string) => void },
  ): Promise<void> {
    name('/api');
    // Before anything else, so that a stranger cannot even learn which addresses there are.
    if (!session) throw new ApiError('not_logged_in');
    const site = request.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none') throw new ApiError('forbidden');
    const routes = this.#routes.filter(({ pattern }) => pattern.test(pathname));
    if (!routes.length) throw new ApiError('not_found');
    name(routes[0]!.name);
    const route = routes.find(({ method }) => method === request.method);
    if (!route) throw new ApiError('method_not_allowed');
    let body: unknown;
    if (route.method !== 'GET') {
      const token = request.headers['x-csrf-token'];
      if (request.headers.origin !== this.#config.origin || typeof token !== 'string' || !isSame(token, session.csrf)) throw new ApiError('forbidden');
      this.#changes.take();
      body = await readBody(request, route.limit ?? SMALL);
    }
    const github = new GitHub(this.#urls, session, this.#log, this.#timeout);
    const parts = route.pattern.exec(pathname)!.slice(1);
    this.#json(response, 200, await route.run({ request, response, query: new URLSearchParams(search), session, github, parts, body }));
  }

  async #file(request: IncomingMessage, response: ServerResponse, { file, size, headers }: StaticFile): Promise<void> {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    if (request.headers['if-none-match'] === headers['ETag']) {
      response.writeHead(304).end();
      return;
    }
    response.writeHead(200, { 'Content-Length': size });
    if (request.method === 'HEAD') response.end();
    // A reader who leaves in the middle is no error.
    else await pipeline(fs.createReadStream(file), response).catch(() => undefined);
  }

  // ---- Logging in ----

  #begin(response: ServerResponse, isOther: boolean): void {
    this.#logins.take();
    const { id, state, verifier } = this.#sessions.begin();
    this.#redirect(response, this.#login.address(state, verifier, isOther), [setCookie(LOGIN, id, LOGIN_TIME / 1000)]);
  }

  async #callback(request: IncomingMessage, response: ServerResponse, query: URLSearchParams): Promise<void> {
    const done = setCookie(LOGIN, '', 0);
    const back = (note: LoginNote): void => this.#redirect(response, `/?login=${note}`, [done]);
    const verifier = this.#sessions.finish(cookie(request, LOGIN), query.get('state'));
    if (verifier === undefined) return back('failed');
    const code = query.get('code');
    if (!code) return back(query.get('error') === 'access_denied' ? 'denied' : 'failed');
    try {
      const tokens = await this.#login.exchange(code, verifier);
      let account;
      try {
        account = await this.#login.account(tokens.access);
      } catch (error) {
        await this.#login.revoke(tokens.access);
        throw error;
      }
      // The number, never the name: names can be given up and taken by somebody else.
      if (account.id !== OWNER_ID) {
        await this.#login.revoke(tokens.access);
        this.#log({ event: 'refused-login' });
        response.setHeader('Set-Cookie', done);
        return this.#html(response, 403, loginPage('other', account.login));
      }
      // A session from before the login, whoever it belongs to, ends here. The new one has a new id.
      await this.#sessions.close(cookie(request, SESSION));
      const id = this.#sessions.open(account.login, tokens);
      this.#log({ event: 'login' });
      this.#redirect(response, '/', [done, setCookie(SESSION, id, WHOLE / 1000)]);
    } catch (error) {
      back(error instanceof ApiError ? 'github' : 'failed');
    }
  }
}
