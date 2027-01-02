// A small GitHub and a small Cloudflare Access that answer over HTTP, and a browser for the admin.
// Commits, trees and branches behave like in git, so that conflicts and races are real ones.
import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import fs from 'node:fs';
import { once } from 'node:events';
import http, { type IncomingHttpHeaders } from 'node:http';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { frontmatterOf } from '../../../../scripts/authoring/new.ts';
import type { Model } from '../../server/ai/index.ts';
import { App } from '../../server/app.ts';
import { OWNER_ID } from '../../server/config.ts';
import { blobSha } from '../../server/content.ts';
import type { LogEntry } from '../../server/log.ts';

export const ORIGIN = 'https://admin.test';
export const HOST = 'admin.test';
export const AUDIENCE = 'a'.repeat(64);
export const TEAM = 'team.cloudflareaccess.com';
export const CLIENT = { id: 'Iv23.testclient', secret: 'client-secret-0123456789abcdef' };
const REPO = '/repos/uyu423/dev-wiki';

interface Entry {
  sha: string;
  mode: string;
}
interface Commit {
  tree: string;
  parents: string[];
  message: string;
  date: string;
}
export interface FakePull {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  user: { id: number };
  head: { ref: string; sha: string; repo: { full_name: string } };
  base: { ref: string };
  merged_at: string | null;
  merge_commit_sha: string | null;
  mergeable?: boolean | null;
}
export interface Answer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Carries the request out and then loses the answer */
  isLost?: boolean;
  /** Never answers */
  hangs?: boolean;
}
interface Fault extends Answer {
  method: string;
  path: RegExp;
  times: number;
}

const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex');
const body = async (request: http.IncomingMessage): Promise<Buffer> => {
  const parts: Buffer[] = [];
  for await (const part of request as AsyncIterable<Buffer>) parts.push(part);
  return Buffer.concat(parts);
};

export class FakeGitHub {
  readonly blobs = new Map<string, Buffer>();
  readonly trees = new Map<string, Map<string, Entry>>();
  readonly commits = new Map<string, Commit>();
  readonly refs = new Map<string, string>();
  readonly pulls: FakePull[] = [];
  readonly runs = new Map<string, object[]>();
  /** Everything that was asked, in order */
  readonly requests: { method: string; path: string; token: string; body: string }[] = [];
  faults: Fault[] = [];
  /** The next person who logs in */
  account = { id: OWNER_ID, login: 'uyu423' };
  lifetime = 28_800;
  /** Milliseconds that a refresh takes */
  refreshTime = 0;
  readonly codes = new Map<string, { challenge: string; account: { id: number; login: string } }>();
  readonly access = new Map<string, { id: number; login: string }>();
  readonly refresh = new Map<string, { account: { id: number; login: string }; access: string }>();
  readonly revoked: string[] = [];
  keys = [newKey('one')];
  certRequests = 0;
  isCertsDown = false;
  #clock = Date.parse('2026-12-01T00:00:00Z');
  /** When a commit is made. The demo takes the real time. */
  now = (): number => (this.#clock += 1000);
  #server = http.createServer((request, response) => void this.#answer(request, response));
  url = '';

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.#server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.#server.address() as { port: number }).port}`;
  }

  stop(): void {
    this.#server.closeAllConnections();
    this.#server.close();
  }

  fail(method: string, path: RegExp, answer: Answer, times = 1): void {
    this.faults.push({ method, path, times, ...answer });
  }

  writes(): string[] {
    return this.requests.filter(({ method, path }) => method !== 'GET' && path.startsWith(REPO)).map(({ method, path }) => `${method} ${path.slice(REPO.length)}`);
  }

  // ---- git ----

  blob(data: Buffer | string): string {
    const bytes = Buffer.from(data);
    const sha = blobSha(bytes);
    this.blobs.set(sha, bytes);
    return sha;
  }

  #tree(files: Map<string, Entry>): string {
    const sha = sha1(JSON.stringify([...files].sort(([a], [b]) => (a < b ? -1 : 1))));
    this.trees.set(sha, files);
    return sha;
  }

  /** `null` removes a file. */
  commit(parents: string[], changes: Record<string, string | Buffer | null | Entry>, message = 'change'): string {
    const files = new Map(parents[0] ? this.files(parents[0]) : []);
    for (const [file, value] of Object.entries(changes)) {
      if (value === null) files.delete(file);
      else files.set(file, typeof value === 'string' || Buffer.isBuffer(value) ? { sha: this.blob(value), mode: '100644' } : value);
    }
    return this.#commit(this.#tree(files), parents, message);
  }

  #commit(tree: string, parents: string[], message: string): string {
    const commit = { tree, parents, message, date: new Date(this.now()).toISOString() };
    const sha = sha1(JSON.stringify(commit) + randomBytes(4).toString('hex'));
    this.commits.set(sha, commit);
    return sha;
  }

  files(commit: string): Map<string, Entry> {
    return this.trees.get(this.commits.get(commit)!.tree)!;
  }

  text(ref: string, file: string): string | undefined {
    const entry = this.files(this.refs.get(ref) ?? ref).get(file);
    return entry && this.blobs.get(entry.sha)!.toString('utf8');
  }

  /** Somebody else pushes to a branch. */
  push(ref: string, changes: Parameters<FakeGitHub['commit']>[1]): string {
    const sha = this.commit([this.refs.get(ref)!], changes);
    this.#move(ref, sha);
    return sha;
  }

  #move(ref: string, sha: string): void {
    this.refs.set(ref, sha);
    for (const pull of this.pulls) if (pull.head.ref === ref && pull.state === 'open') pull.head.sha = sha;
  }

  #ancestors(commit: string): Set<string> {
    const all = new Set<string>();
    const walk = (sha: string): void => {
      if (all.has(sha)) return;
      all.add(sha);
      this.commits.get(sha)?.parents.forEach(walk);
    };
    walk(commit);
    return all;
  }

  addPull(ref: string, sha: string, more: Partial<FakePull> = {}): FakePull {
    this.refs.set(ref, sha);
    const number = this.pulls.length + 50;
    const pull: FakePull = {
      number,
      title: 'a pull request',
      html_url: `https://github.com/uyu423/dev-wiki/pull/${number}`,
      state: 'open',
      user: { id: OWNER_ID },
      head: { ref, sha, repo: { full_name: 'uyu423/dev-wiki' } },
      base: { ref: 'main' },
      merged_at: null,
      merge_commit_sha: null,
      mergeable: true,
      ...more,
    };
    this.pulls.push(pull);
    return pull;
  }

  check(commit: string, name: string, status: string, conclusion: string | null = null, slug = 'github-actions'): void {
    const isDone = status === 'completed';
    const run = {
      name, status, conclusion, app: { slug },
      started_at: '2026-12-01T00:00:00Z', completed_at: isDone ? '2026-12-01T00:03:00Z' : null, html_url: 'https://github.com/uyu423/dev-wiki/actions/runs/1',
    };
    this.runs.set(commit, [...(this.runs.get(commit) ?? []).filter((other) => (other as { name: string }).name !== name || slug !== 'github-actions'), run]);
  }

  // ---- HTTP ----

  async #answer(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const method = request.method ?? '';
    const url = new URL(request.url ?? '/', this.url);
    const text = (await body(request)).toString('utf8');
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] ?? '';
    const address = url.pathname + url.search;
    this.requests.push({ method, path: address, token, body: text });
    const send = ({ status, body: content, headers = {} }: Answer): void => {
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(status === 204 ? undefined : JSON.stringify(content ?? {}));
    };
    const fault = this.faults.find((one) => one.method === method && one.path.test(address));
    if (fault) {
      if (!--fault.times) this.faults = this.faults.filter((one) => one !== fault);
      if (fault.isLost) await this.#handle(method, url, text, token, request.headers);
      if (!fault.hangs) send({ body: { message: 'Raw words of GitHub about SECRET-DETAIL' }, ...fault });
      return;
    }
    send(await this.#handle(method, url, text, token, request.headers));
  }

  async #handle(method: string, url: URL, text: string, token: string, headers: IncomingHttpHeaders): Promise<Answer> {
    const { pathname, searchParams } = url;
    if (pathname === '/certs') {
      this.certRequests++;
      return this.isCertsDown ? { status: 500 } : { status: 200, body: { keys: this.keys.map(({ jwk }) => jwk), public_certs: [] } };
    }
    if (pathname === '/login/oauth/authorize') {
      // The owner agrees at once.
      const { code, state } = this.authorize(url.href);
      return { status: 302, headers: { Location: `${searchParams.get('redirect_uri')}?code=${code}&state=${state}` } };
    }
    if (pathname === '/login/oauth/access_token') return this.#token(new URLSearchParams(text));
    if (pathname.startsWith('/applications/')) {
      if (headers.authorization !== `Basic ${Buffer.from(`${CLIENT.id}:${CLIENT.secret}`).toString('base64')}`) return { status: 401 };
      const { access_token: old } = JSON.parse(text) as { access_token: string };
      this.revoked.push(old);
      return { status: this.access.delete(old) ? 204 : 422 };
    }
    const account = this.access.get(token);
    if (!account) return { status: 401, body: { message: 'Bad credentials' } };
    if (pathname === '/user') return { status: 200, body: account };
    if (pathname === '/graphql') return this.#graphql(text);
    return this.#repo(method, decodeURIComponent(pathname.slice(REPO.length)), searchParams, text ? (JSON.parse(text) as Record<string, unknown>) : {});
  }

  /** What GitHub does when the owner agrees: a code for the callback */
  authorize(address: string): { code: string; state: string } {
    const query = new URL(address).searchParams;
    const code = randomBytes(10).toString('hex');
    this.codes.set(code, { challenge: query.get('code_challenge') ?? '', account: { ...this.account } });
    return { code, state: query.get('state') ?? '' };
  }

  async #token(form: URLSearchParams): Promise<Answer> {
    const refused = (error: string): Answer => ({ status: 200, body: { error } });
    if (form.get('client_id') !== CLIENT.id || form.get('client_secret') !== CLIENT.secret) return refused('incorrect_client_credentials');
    let account;
    if (form.get('grant_type') === 'refresh_token') {
      const old = this.refresh.get(form.get('refresh_token') ?? '');
      if (!old) return refused('bad_refresh_token');
      // Both old tokens end at once.
      this.refresh.delete(form.get('refresh_token')!);
      this.access.delete(old.access);
      await new Promise((resolve) => setTimeout(resolve, this.refreshTime));
      account = old.account;
    } else {
      const known = this.codes.get(form.get('code') ?? '');
      this.codes.delete(form.get('code') ?? '');
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!known || known.challenge !== challenge) return refused('bad_verification_code');
      account = known.account;
    }
    const access = `ghu_${randomBytes(18).toString('hex')}`;
    const refresh = `ghr_${randomBytes(30).toString('hex')}`;
    this.access.set(access, account);
    this.refresh.set(refresh, { account, access });
    return { status: 200, body: { access_token: access, refresh_token: refresh, expires_in: this.lifetime, refresh_token_expires_in: 15_897_600, token_type: 'bearer', scope: '' } };
  }

  #graphql(text: string): Answer {
    const { query } = JSON.parse(text) as { query: string };
    const found = [...query.matchAll(/(b\d+):object\(oid:"([0-9a-f]{40})"\)/g)];
    return { status: 200, body: { data: { repository: Object.fromEntries(found.map(([, name, sha]) => [name, { text: this.blobs.get(sha!)?.toString('utf8') ?? null }])) } } };
  }

  #repo(method: string, route: string, query: URLSearchParams, input: Record<string, unknown>): Answer {
    const ok = (content: unknown, status = 200): Answer => ({ status, body: content });
    const none: Answer = { status: 404, body: { message: 'Not Found' } };
    const at = (pattern: RegExp): string[] | undefined => pattern.exec(route)?.slice(1);
    let parts: string[] | undefined;
    if (method === 'GET') {
      if ((parts = at(/^\/git\/ref\/heads\/(.+)$/))) return this.refs.has(parts[0]!) ? ok({ object: { sha: this.refs.get(parts[0]!) } }) : none;
      if ((parts = at(/^\/git\/commits\/(.+)$/))) {
        const commit = this.commits.get(parts[0]!);
        return commit ? ok({ tree: { sha: commit.tree }, committer: { date: commit.date }, parents: commit.parents.map((sha) => ({ sha })) }) : none;
      }
      if ((parts = at(/^\/git\/trees\/(.+)$/))) {
        const files = this.trees.get(parts[0]!);
        return files ? ok({ truncated: false, tree: [...files].map(([name, { sha, mode }]) => ({ path: name, mode, type: 'blob', sha, size: this.blobs.get(sha)?.length })) }) : none;
      }
      if ((parts = at(/^\/git\/blobs\/(.+)$/))) return ok({ content: this.blobs.get(parts[0]!)?.toString('base64') });
      if ((parts = at(/^\/compare\/(.+)\.\.\.(.+)$/))) return ok(this.#compare(parts[0]!, parts[1]!));
      if (route === '/commits') return ok(this.#history(query.get('sha')!, query.get('path')!).slice(0, Number(query.get('per_page'))));
      if ((parts = at(/^\/commits\/(.+)\/check-runs$/))) return ok({ check_runs: this.runs.get(parts[0]!) ?? [] });
      if ((parts = at(/^\/pulls\/(\d+)$/))) {
        const pull = this.pulls.find(({ number }) => number === Number(parts![0]));
        return pull ? ok(pull) : none;
      }
      if (route === '/pulls') {
        const head = query.get('head')?.split(':')[1];
        return ok(this.pulls.filter((pull) => pull.state === 'open' && (!head || pull.head.ref === head)).map(({ mergeable: _, ...pull }) => pull));
      }
      return none;
    }
    if (method === 'POST' && route === '/git/blobs') return ok({ sha: this.blob(Buffer.from(String(input['content']), 'base64')) }, 201);
    if (method === 'POST' && route === '/git/trees') {
      const files = new Map(this.trees.get(String(input['base_tree'])));
      for (const { path: name, mode, sha, content } of input['tree'] as { path: string; mode: string; sha?: string; content?: string }[]) {
        if (sha && !this.blobs.has(sha)) return { status: 422 };
        files.set(name, { mode, sha: sha ?? this.blob(content ?? '') });
      }
      return ok({ sha: this.#tree(files) }, 201);
    }
    if (method === 'POST' && route === '/git/commits') return ok({ sha: this.#commit(String(input['tree']), input['parents'] as string[], String(input['message'])) }, 201);
    if (method === 'POST' && route === '/git/refs') {
      const ref = String(input['ref']).replace('refs/heads/', '');
      if (this.refs.has(ref)) return { status: 422 };
      this.refs.set(ref, String(input['sha']));
      return ok({}, 201);
    }
    if ((parts = at(/^\/git\/refs\/heads\/(.+)$/))) {
      const old = this.refs.get(parts[0]!);
      if (!old) return { status: 422 };
      if (method === 'DELETE') {
        this.refs.delete(parts[0]!);
        return { status: 204 };
      }
      const sha = String(input['sha']);
      if (!input['force'] && !this.#ancestors(sha).has(old)) return { status: 422, body: { message: 'Update is not a fast forward' } };
      this.#move(parts[0]!, sha);
      return ok({});
    }
    if (method === 'POST' && route === '/pulls') {
      const head = String(input['head']);
      return ok(this.addPull(head, this.refs.get(head)!, { title: String(input['title']) }), 201);
    }
    if (method === 'PUT' && (parts = at(/^\/pulls\/(\d+)\/merge$/))) {
      const pull = this.pulls.find(({ number }) => number === Number(parts![0]))!;
      if (pull.head.sha !== input['sha']) return { status: 409 };
      if (!pull.mergeable) return { status: 405 };
      const main = this.refs.get('main')!;
      const changes = Object.fromEntries(this.#compare(main, pull.head.sha).files.map(({ filename }) => [filename, this.files(pull.head.sha).get(filename) ?? null]));
      const sha = this.commit([main, pull.head.sha], changes, 'merge');
      this.refs.set('main', sha);
      Object.assign(pull, { state: 'closed', merged_at: new Date().toISOString(), merge_commit_sha: sha });
      return ok({ merged: true, sha });
    }
    return none;
  }

  /** As `git log -- <file>`: the commits that changed it, the newest first */
  #history(head: string, file: string): { sha: string; commit: { message: string } }[] {
    const found: { sha: string; commit: { message: string } }[] = [];
    for (let sha: string | undefined = head; sha !== undefined; ) {
      const { parents, message }: Commit = this.commits.get(sha)!;
      const now: string | undefined = this.files(sha).get(file)?.sha;
      const same: string | undefined = parents.find((parent) => this.files(parent).get(file)?.sha === now);
      if (same === undefined && now !== undefined) found.push({ sha, commit: { message } });
      sha = same ?? parents[0];
    }
    return found;
  }

  #compare(base: string, head: string): { merge_base_commit: { sha: string }; files: { filename: string; status: string }[] } {
    const known = this.#ancestors(base);
    const queue = [head];
    while (!known.has(queue[0]!)) queue.push(...this.commits.get(queue.shift()!)!.parents);
    const fork = queue[0]!;
    const [before, after] = [this.files(fork), this.files(head)];
    const files = [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name)?.sha !== after.get(name)?.sha || before.get(name)?.mode !== after.get(name)?.mode)
      .map((filename) => ({ filename, status: !before.has(filename) ? 'added' : !after.has(filename) ? 'removed' : 'modified' }));
    return { merge_base_commit: { sha: fork }, files };
  }
}

// ---- Cloudflare Access ----

interface Key {
  kid: string;
  secret: KeyObject;
  jwk: object;
}
export function newKey(kid: string): Key {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, secret: privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}
const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
export function accessToken(key: Key, claims: object = {}, header: object = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const text = `${part({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header })}.${part({
    iss: `https://${TEAM}`, aud: [AUDIENCE], type: 'app', email: 'owner@example.com', sub: 'x', iat: now - 10, nbf: now - 10, exp: now + 3600, ...claims,
  })}`;
  return `${text}.${createSign('RSA-SHA256').update(text).sign(key.secret, 'base64url')}`;
}

// ---- The admin and its browser ----

export interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  /** The parsed body, whatever it is */
  json: any;
}
export interface Ask {
  method?: string;
  headers?: Record<string, string | undefined>;
  body?: unknown;
  /** Sent as it is, instead of `body` */
  raw?: string | Buffer;
}

export class Browser {
  readonly cookies = new Map<string, string>();
  csrf = '';
  readonly #port: number;
  readonly #access: () => string;

  constructor(port: number, access: () => string) {
    this.#port = port;
    this.#access = access;
  }

  ask(address: string, { method = 'GET', headers = {}, body: content, raw }: Ask = {}): Promise<Reply> {
    const data = raw ?? (content === undefined ? undefined : JSON.stringify(content));
    const all: Record<string, string | undefined> = {
      Host: HOST,
      'Cf-Access-Jwt-Assertion': this.#access(),
      ...(this.cookies.size && { Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }),
      ...(method !== 'GET' && { Origin: ORIGIN, 'X-CSRF-Token': this.csrf, 'Content-Type': 'application/json' }),
      ...(data !== undefined && { 'Content-Length': String(Buffer.byteLength(data)) }),
      ...headers,
    };
    const sent = Object.fromEntries(Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined));
    return new Promise((resolve, reject) => {
      const request = http.request({ port: this.#port, host: '127.0.0.1', path: address, method, headers: sent, agent: false }, (response) => {
        const parts: Buffer[] = [];
        response.on('data', (one: Buffer) => parts.push(one));
        response.on('end', () => {
          const text = Buffer.concat(parts).toString('utf8');
          for (const line of response.headers['set-cookie'] ?? []) {
            const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
            if (value) this.cookies.set(name, value);
            else this.cookies.delete(name);
          }
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            // not JSON
          }
          resolve({ status: response.statusCode!, headers: response.headers, text, json });
        });
      });
      // The server may answer and hang up before a large body is through.
      request.on('error', (error) => void setTimeout(() => reject(error), 50));
      request.end(data);
    });
  }

  post(address: string, content: unknown = {}, more: Ask = {}): Promise<Reply> {
    return this.ask(address, { method: 'POST', body: content, ...more });
  }
}

export interface World {
  github: FakeGitHub;
  app: App;
  logs: LogEntry[];
  /** Not logged in yet */
  browser: () => Browser;
  /** Goes through the whole login. Gives the answer of the callback. */
  login: (browser: Browser) => Promise<Reply>;
  /** A browser of the owner */
  owner: () => Promise<Browser>;
  /** A valid token of Cloudflare Access */
  token: () => string;
  close: () => Promise<void>;
}

export const LONG = '커밋하지 않은 변경을 잠시 치워 두고 다른 브랜치에서 일하는 방법이다. 저장하고 다시 가져오는 명령과 주의할 점을 예시와 함께 적었다.';
const OLD = new Date('2024-03-01T00:00:00.000Z');
export const post = (title: string, text: string, tags = ['git']): string =>
  `${frontmatterOf({ title, description: LONG, createdAt: OLD, updatedAt: OLD, tags })}\n${text}`;
export const STASH = 'src/content/posts/ko/dev/Git/git-stash.md';
export const STASH_BODY = '첫 문단이다.\n\n```\nold code without a language\n```\n\n마지막 문단이다.\n';

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  return port;
}

export async function world({ timeout = 1500, changes = 1000, model }: { timeout?: number; changes?: number; model?: Model } = {}): Promise<World> {
  const github = new FakeGitHub();
  await github.start();
  github.refs.set(
    'main',
    github.commit([], {
      'package.json': '{}',
      '.github/workflows/ci.yml': 'name: Checks\n',
      [STASH]: post('Git stash 사용법', STASH_BODY),
      'src/content/posts/en/dev/Git/git-stash.md': post('How to use git stash', 'The first paragraph.\n'),
      'src/content/posts/ko/dev/Git/git-rebase.md': post('Git rebase 사용법', '본문이다.\n'),
      'public/files/used.webp': Buffer.from('an image'),
      'public/logo-mark.svg': '<svg/>',
    }),
  );
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-dist-'));
  for (const [name, content] of Object.entries({
    'index.html': '<!doctype html><title>screens</title>', 'assets/app-1.js': 'app', 'assets/worker-1.js': 'worker', 'wiki.json': '{"posts":[]}', 'preview-frame.js': 'frame', 'wiki/files/a.webp': 'x',
  })) {
    fs.mkdirSync(path.dirname(path.join(dist, name)), { recursive: true });
    fs.writeFileSync(path.join(dist, name), content);
  }
  fs.symlinkSync('/etc/passwd', path.join(dist, 'link.txt'));
  const logs: LogEntry[] = [];
  const app = new App({
    config: { host: '127.0.0.1', port: 0, origin: ORIGIN, client: CLIENT, access: { team: TEAM, audience: AUDIENCE } },
    dist,
    log: (entry) => void logs.push(entry),
    urls: { web: github.url, api: github.url },
    certs: `${github.url}/certs`,
    timeout,
    changes,
    ...(model && { model }),
  });
  const port = await app.listen();
  const token = (): string => accessToken(github.keys[0]!);
  const browser = (): Browser => new Browser(port, token);
  const login = async (who: Browser): Promise<Reply> => {
    const away = await who.ask('/auth/login');
    const { code, state } = github.authorize(away.headers.location!);
    return who.ask(`/auth/callback?code=${code}&state=${state}`);
  };
  return {
    github, app, logs, browser, login, token,
    async owner() {
      const who = browser();
      await login(who);
      who.csrf = (await who.ask('/api/session')).json.csrf;
      return who;
    },
    async close() {
      github.faults = [];
      await app.close();
      app.server.closeAllConnections();
      github.stop();
      fs.rmSync(dist, { recursive: true, force: true });
    },
  };
}
