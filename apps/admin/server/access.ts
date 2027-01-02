// Checks that a request came through Cloudflare Access: the signed token that it adds to every request.
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';

/** Keys change every 6 weeks, and the old one is valid for 7 more days. */
const FRESH = 60 * 60 * 1000;
/** How long the known keys do when Cloudflare does not answer */
const STALE = 24 * 60 * 60 * 1000;
/** An unknown key asks again, but a flood of forged tokens must not. */
const PAUSE = 30 * 1000;
/** Clocks are not exactly the same. */
const SKEW = 30;

const decode = (part: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

export class AccessCheck {
  readonly #issuer: string;
  readonly #audience: string;
  readonly #certs: string;
  #keys = new Map<string, KeyObject>();
  #loadedAt = -Infinity;
  #askedAt = -Infinity;
  #loading: Promise<void> | undefined;

  constructor({ team, audience }: { team: string; audience: string }, certs = `https://${team}/cdn-cgi/access/certs`) {
    this.#issuer = `https://${team}`;
    this.#audience = audience;
    this.#certs = certs;
  }

  async #load(): Promise<void> {
    const response = await fetch(this.#certs, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) throw new Error('no keys');
    const { keys } = (await response.json()) as { keys?: unknown };
    const found = new Map<string, KeyObject>();
    for (const jwk of Array.isArray(keys) ? (keys as (JsonWebKey & { kid?: unknown })[]) : []) {
      if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
      found.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    }
    if (!found.size) throw new Error('no keys');
    this.#keys = found;
    this.#loadedAt = Date.now();
  }

  /** One request for all that wait. A failure leaves the known keys. */
  async #refresh(now: number): Promise<void> {
    if (!this.#loading && now - this.#askedAt < PAUSE) return;
    this.#askedAt = this.#loading ? this.#askedAt : now;
    await (this.#loading ??= this.#load()
      .catch(() => undefined)
      .finally(() => (this.#loading = undefined)));
  }

  async #key(kid: string): Promise<KeyObject | undefined> {
    const now = Date.now();
    if (!this.#keys.has(kid) || now - this.#loadedAt > FRESH) await this.#refresh(now);
    return now - this.#loadedAt > STALE ? undefined : this.#keys.get(kid);
  }

  async isValid(token: string | string[] | undefined): Promise<boolean> {
    if (typeof token !== 'string' || token.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return false;
    const [head = '', body = '', signature = ''] = token.split('.');
    const header = decode(head);
    // The algorithm is ours to choose, not the token's.
    if (header?.['alg'] !== 'RS256' || typeof header['kid'] !== 'string') return false;
    const key = await this.#key(header['kid']);
    if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return false;

    const claims = decode(body);
    if (!claims) return false;
    const { iss, aud, exp, nbf, iat, type } = claims;
    const now = Date.now() / 1000;
    return (
      iss === this.#issuer &&
      (Array.isArray(aud) ? aud.includes(this.#audience) : aud === this.#audience) &&
      type === 'app' &&
      typeof exp === 'number' && exp > now - SKEW &&
      typeof iat === 'number' && iat < now + SKEW &&
      (nbf === undefined || (typeof nbf === 'number' && nbf < now + SKEW))
    );
  }
}
