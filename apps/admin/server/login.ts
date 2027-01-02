// The web flow of the GitHub App and the tokens that come out of it.
// https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
import { createHash, randomBytes } from 'node:crypto';
import type { Config } from './config.ts';
import { ApiError } from './errors.ts';
import { AGENT, TIMEOUT, type GitHubUrls } from './github.ts';

export interface Tokens {
  access: string;
  refresh: string;
  /** Time at which the access token ends */
  until: number;
}
export interface Account {
  id: number;
  login: string;
}

export const random = (): string => randomBytes(32).toString('base64url');
export const sha256 = (text: string): string => createHash('sha256').update(text).digest('base64url');

/** GitHub says that the code or the refresh token is not valid (any more). */
export class Refused extends Error {}

export class GitHubLogin {
  readonly #client: Config['client'];
  readonly #callback: string;
  readonly #urls: GitHubUrls;
  readonly #timeout: number;

  constructor({ client, origin }: Config, urls: GitHubUrls, timeout = TIMEOUT) {
    this.#client = client;
    this.#callback = `${origin}/auth/callback`;
    this.#urls = urls;
    this.#timeout = timeout;
  }

  address(state: string, verifier: string, isOther: boolean): string {
    const url = new URL('/login/oauth/authorize', this.#urls.web);
    url.search = new URLSearchParams({
      client_id: this.#client.id,
      redirect_uri: this.#callback,
      state,
      code_challenge: sha256(verifier),
      code_challenge_method: 'S256',
      // Asks for a token that expires, with a refresh token
      scope: 'offline_access',
      allow_signup: 'false',
      ...(isOther && { prompt: 'select_account' }),
    }).toString();
    return url.href;
  }

  async #fetch(url: string, options: RequestInit): Promise<Response> {
    try {
      return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(this.#timeout) });
    } catch (error) {
      throw new ApiError((error as Error).name === 'TimeoutError' ? 'github_timeout' : 'github_unavailable');
    }
  }

  async #tokens(fields: Record<string, string>): Promise<Tokens> {
    const response = await this.#fetch(`${this.#urls.web}/login/oauth/access_token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'User-Agent': AGENT },
      body: new URLSearchParams({ client_id: this.#client.id, client_secret: this.#client.secret, ...fields }),
    });
    if (response.status === 429 || response.status >= 500) throw new ApiError('github_unavailable');
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const { access_token: access, refresh_token: refresh, expires_in: seconds } = answer;
    // Mistakes are answered with 200 and `error`.
    if (typeof access !== 'string' || !access) throw new Refused();
    if (typeof refresh !== 'string' || typeof seconds !== 'number') {
      // A token without an end is more than the admin should hold: the App must expire its user tokens.
      await this.revoke(access);
      throw new Refused();
    }
    return { access, refresh, until: Date.now() + seconds * 1000 };
  }

  exchange(code: string, verifier: string): Promise<Tokens> {
    return this.#tokens({ code, code_verifier: verifier, redirect_uri: this.#callback });
  }

  refresh(refresh: string): Promise<Tokens> {
    return this.#tokens({ grant_type: 'refresh_token', refresh_token: refresh });
  }

  async account(token: string): Promise<Account> {
    const response = await this.#fetch(`${this.#urls.api}/user`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': AGENT, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (!response.ok) throw new ApiError('github_unavailable');
    const { id, login } = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof id !== 'number' || typeof login !== 'string') throw new ApiError('github_unavailable');
    return { id, login };
  }

  /** Never fails: the session ends here whether GitHub answers or not. */
  async revoke(token: string): Promise<boolean> {
    const { id, secret } = this.#client;
    try {
      const response = await this.#fetch(`${this.#urls.api}/applications/${encodeURIComponent(id)}/token`, {
        method: 'DELETE',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
          'Content-Type': 'application/json',
          'User-Agent': AGENT,
        },
        body: JSON.stringify({ access_token: token }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
