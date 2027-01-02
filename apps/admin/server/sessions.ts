// Who is logged in. Only in memory: a restart logs out. The browser knows the id, and GitHub's tokens never leave here.
import { ApiError } from './errors.ts';
import type { TokenSource } from './github.ts';
import { random, Refused, sha256, type GitHubLogin, type Tokens } from './login.ts';

const MINUTE = 60_000;
/** Without a request for this long, a session ends. */
export const IDLE = 4 * 60 * MINUTE;
/** And in any case after this long */
export const WHOLE = 24 * 60 * MINUTE;
export const LOGIN_TIME = 10 * MINUTE;
/** Renewed this long before the end, so that it does not end during a request */
const MARGIN = 5 * MINUTE;
const MAX_SESSIONS = 5;
const MAX_LOGINS = 50;

export class Session implements TokenSource {
  readonly login: string;
  readonly csrf = random();
  readonly since: number;
  seen: number;
  #tokens: Tokens;
  #isClosed = false;
  #renewing: Promise<string> | undefined;
  readonly #github: GitHubLogin;
  readonly #onEnd: () => void;

  constructor(login: string, tokens: Tokens, github: GitHubLogin, now: number, onEnd: () => void) {
    this.login = login;
    this.#tokens = tokens;
    this.#github = github;
    this.#onEnd = onEnd;
    this.since = this.seen = now;
  }

  isOver(now: number): boolean {
    return this.#isClosed || now - this.seen > IDLE || now - this.since > WHOLE;
  }

  async token(): Promise<string> {
    if (this.#isClosed) throw new ApiError('not_logged_in');
    if (this.#tokens.until - MARGIN > Date.now()) return this.#tokens.access;
    return this.#renew();
  }

  async renew(old: string): Promise<string> {
    // Another request was faster
    if (old !== this.#tokens.access) return this.token();
    return this.#renew(true);
  }

  /** A refresh token works once, so all requests wait for the same renewal. */
  #renew(isRefused = false): Promise<string> {
    return (this.#renewing ??= this.#refresh(isRefused).finally(() => (this.#renewing = undefined)));
  }

  async #refresh(isRefused: boolean): Promise<string> {
    let tokens: Tokens;
    try {
      tokens = await this.#github.refresh(this.#tokens.refresh);
    } catch (error) {
      if (error instanceof Refused) {
        this.#onEnd();
        throw new ApiError('not_logged_in');
      }
      // GitHub stumbled, but the old token is good for some minutes more.
      if (!isRefused && this.#tokens.until > Date.now() + 30_000) return this.#tokens.access;
      throw error;
    }
    this.#tokens = tokens;
    if (this.#isClosed) {
      // Logged out in the meantime
      await this.#github.revoke(tokens.access);
      throw new ApiError('not_logged_in');
    }
    return tokens.access;
  }

  end(): void {
    this.#onEnd();
    void this.close();
  }

  async close(): Promise<void> {
    if (this.#isClosed) return;
    this.#isClosed = true;
    await this.#github.revoke(this.#tokens.access);
  }
}

interface Login {
  state: string;
  verifier: string;
  until: number;
}

export class Sessions {
  /** By the hash of the id: a look at the memory of the Map gives no usable cookie. */
  readonly #sessions = new Map<string, Session>();
  readonly #logins = new Map<string, Login>();
  readonly #github: GitHubLogin;

  readonly #ended: (session: Session) => void;

  /** `ended` hears of every session that is over, however it came to its end. */
  constructor(github: GitHubLogin, ended: (session: Session) => void = () => undefined) {
    this.#github = github;
    this.#ended = ended;
  }

  // ---- On the way to GitHub and back ----

  begin(): { id: string; state: string; verifier: string } {
    const login = { state: random(), verifier: random() };
    const id = random();
    if (this.#logins.size >= MAX_LOGINS) this.#logins.delete(this.#logins.keys().next().value!);
    this.#logins.set(sha256(id), { ...login, until: Date.now() + LOGIN_TIME });
    return { id, ...login };
  }

  /** Gives the verifier once. The attempt is over, whether the state is right or not. */
  finish(id: string | undefined, state: string | null): string | undefined {
    if (!id) return undefined;
    const key = sha256(id);
    const login = this.#logins.get(key);
    this.#logins.delete(key);
    // Hashes, so that the time of the comparison says nothing
    return login && state && login.until > Date.now() && sha256(login.state) === sha256(state) ? login.verifier : undefined;
  }

  // ---- Logged in ----

  open(login: string, tokens: Tokens): string {
    const id = random();
    const key = sha256(id);
    const oldest = this.#sessions.keys().next().value;
    if (this.#sessions.size >= MAX_SESSIONS && oldest !== undefined) void this.#end(oldest);
    const session: Session = new Session(login, tokens, this.#github, Date.now(), () => {
      this.#sessions.delete(key);
      this.#ended(session);
    });
    this.#sessions.set(key, session);
    return id;
  }

  find(id: string | undefined): Session | undefined {
    if (!id) return undefined;
    const key = sha256(id);
    const session = this.#sessions.get(key);
    if (!session) return undefined;
    const now = Date.now();
    if (session.isOver(now)) {
      void this.#end(key);
      return undefined;
    }
    session.seen = now;
    return session;
  }

  async #end(key: string): Promise<void> {
    const session = this.#sessions.get(key);
    if (!session) return;
    this.#sessions.delete(key);
    this.#ended(session);
    await session.close();
  }

  close(id: string | undefined): Promise<void> {
    return id ? this.#end(sha256(id)) : Promise.resolve();
  }

  /** Takes back the tokens of sessions that nobody will use again. */
  async sweep(now = Date.now()): Promise<void> {
    for (const [key, { until }] of this.#logins) if (until <= now) this.#logins.delete(key);
    await Promise.all([...this.#sessions].filter(([, session]) => session.isOver(now)).map(([key]) => this.#end(key)));
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.#sessions.keys()].map((key) => this.#end(key)));
  }
}
