// Requests to the API of GitHub. Its answers to mistakes never leave this file: only the kind of the error does.
import type { ErrorCode } from './api.ts';
import { ApiError } from './errors.ts';
import type { Log } from './log.ts';

export interface GitHubUrls {
  /** Login pages and tokens */
  web: string;
  api: string;
}
export const GITHUB: GitHubUrls = { web: 'https://github.com', api: 'https://api.github.com' };
export const TIMEOUT = 15_000;
export const AGENT = 'dev-wiki-admin';

/** An `ApiError` that still knows what GitHub answered, for the callers that expect it */
export class GitHubError extends ApiError {
  /** 0 when there was no answer */
  readonly answer: number;

  constructor(code: ErrorCode, answer: number, retryAfter?: number) {
    super(code, retryAfter === undefined ? {} : { retryAfter });
    this.answer = answer;
  }

  /** The request may have been carried out all the same. */
  get isUncertain(): boolean {
    return this.answer === 0 || this.answer >= 500;
  }
}

/** What a session lends to the requests made for it */
export interface TokenSource {
  token(): Promise<string>;
  /** GitHub has refused `old`. Gives a newer one, or ends the session. */
  renew(old: string): Promise<string>;
  /** GitHub refuses new tokens as well. */
  end(): void;
}

const retryAfter = (headers: Headers): number | undefined => {
  const after = Number(headers.get('retry-after'));
  if (after > 0) return after;
  const reset = Number(headers.get('x-ratelimit-reset'));
  return headers.get('x-ratelimit-remaining') === '0' && reset > 0 ? Math.max(1, Math.ceil(reset - Date.now() / 1000)) : undefined;
};

function errorOf(response: Response): GitHubError {
  const { status, headers } = response;
  const wait = retryAfter(headers);
  if (status === 429 || (status === 403 && wait !== undefined)) return new GitHubError('github_rate_limited', status, wait ?? 60);
  if (status === 403) return new GitHubError('github_forbidden', status);
  if (status >= 500) return new GitHubError('github_unavailable', status);
  return new GitHubError('github_rejected', status);
}

export class GitHub {
  readonly #urls: GitHubUrls;
  readonly #tokens: TokenSource;
  readonly #log: Log;
  readonly #timeout: number;

  constructor(urls: GitHubUrls, tokens: TokenSource, log: Log, timeout = TIMEOUT) {
    this.#urls = urls;
    this.#tokens = tokens;
    this.#log = log;
    this.#timeout = timeout;
  }

  async #once(method: string, path: string, token: string, body: unknown): Promise<Response> {
    try {
      const response = await fetch(this.#urls.api + path, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': AGENT,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        // A redirect could carry the token to another host.
        redirect: 'error',
        signal: AbortSignal.timeout(this.#timeout),
      });
      return response;
    } catch (error) {
      throw new GitHubError((error as Error).name === 'TimeoutError' ? 'github_timeout' : 'github_unavailable', 0);
    }
  }

  async #request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let token = await this.#tokens.token();
    let response = await this.#once(method, path, token, body);
    if (response.status === 401) {
      token = await this.#tokens.renew(token);
      response = await this.#once(method, path, token, body);
      // A new token that is refused as well: the owner has taken the access back.
      if (response.status === 401) {
        this.#tokens.end();
        throw new ApiError('not_logged_in');
      }
    }
    if (!response.ok) {
      const error = errorOf(response);
      await response.body?.cancel().catch(() => undefined);
      this.#log({ event: 'github', method, status: response.status, code: error.code });
      throw error;
    }
    try {
      return (response.status === 204 ? undefined : await response.json()) as T;
    } catch {
      // Cut off, too slow or no JSON
      throw new GitHubError('github_unavailable', 0);
    }
  }

  /** Reading changes nothing, so it is tried twice when GitHub stumbles. */
  async get<T>(path: string): Promise<T> {
    try {
      return await this.#request<T>('GET', path);
    } catch (error) {
      if (!(error instanceof GitHubError) || error.code !== 'github_unavailable') throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return this.#request<T>('GET', path);
    }
  }

  /** Undefined when there is nothing at this address */
  async find<T>(path: string): Promise<T | undefined> {
    try {
      return await this.get<T>(path);
    } catch (error) {
      if (error instanceof GitHubError && error.answer === 404) return undefined;
      throw error;
    }
  }

  send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
    return this.#request<T>(method, path, body);
  }

  async query<T>(query: string): Promise<T> {
    const ask = (): Promise<{ data?: T; errors?: { type?: string }[] }> => this.#request('POST', '/graphql', { query });
    const { data, errors } = await ask();
    // GraphQL answers 200 to everything.
    if (errors?.some(({ type }) => type === 'RATE_LIMITED')) throw new GitHubError('github_rate_limited', 200, 60);
    if (!data) throw new GitHubError('github_unavailable', 200);
    return data;
  }
}
