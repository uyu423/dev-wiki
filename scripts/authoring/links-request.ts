// One HTTP request at a time, politely: limits per host and in total, a time limit, and a connection
// only to a public address. Redirects are not followed here.
import dns from 'node:dns';
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { hostOf, isPublicAddress } from './links-address.ts';

export const USER_AGENT = 'dev-wiki-link-check/1.0 (monthly link check of a personal wiki)';

export class ForbiddenAddress extends Error {
  code = 'EFORBIDDEN';
}

export type Resolve = (host: string) => Promise<{ address: string; family: number }[]>;

export interface Network {
  resolve?: Resolve | undefined;
  /** Replaced only by tests, which serve on loopback */
  allows?: ((address: string) => boolean) | undefined;
  timeout?: number | undefined;
  total?: number | undefined;
  perHost?: number | undefined;
  /** Pause between the starts of two requests to one host, in ms */
  spacing?: number | undefined;
}

export interface Response {
  status: number;
  headers: IncomingHttpHeaders;
  /** Only when asked for, and only the start of it */
  body: string;
  /** The same as bytes */
  data?: Buffer;
}

export interface Options {
  method: 'HEAD' | 'GET';
  headers?: Record<string, string> | undefined;
  /** How many bytes of the body to read. 0: none. */
  read?: number | undefined;
}

export const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

interface Host {
  active: number;
  /** No request starts before this time */
  next: number;
}

export function createRequester(network: Network = {}) {
  const resolve: Resolve = network.resolve ?? ((host) => dns.promises.lookup(host, { all: true }));
  const allows = network.allows ?? isPublicAddress;
  const { timeout = 15_000, total = 10, perHost = 2, spacing = 250 } = network;

  const hosts = new Map<string, Host>();
  const hostState = (name: string): Host => {
    const known = hosts.get(name) ?? { active: 0, next: 0 };
    hosts.set(name, known);
    return known;
  };
  let active = 0;
  const waiting: { host: Host; start: () => void }[] = [];
  let timer: NodeJS.Timeout | undefined;

  const pump = (): void => {
    clearTimeout(timer);
    let soonest = Infinity;
    for (let i = 0; i < waiting.length && active < total; ) {
      const { host, start } = waiting[i]!;
      const now = Date.now();
      if (host.active >= perHost) i++;
      else if (host.next > now) {
        soonest = Math.min(soonest, host.next - now);
        i++;
      } else {
        waiting.splice(i, 1);
        active++;
        host.active++;
        host.next = now + spacing;
        start();
      }
    }
    if (soonest < Infinity) timer = setTimeout(pump, soonest);
  };

  // The socket connects to what this returns, so a name cannot change its address after the check.
  const lookup: LookupFunction = (hostname, options, callback) => {
    resolve(hostname).then(
      (found) => {
        if (!found.length) return callback(Object.assign(new Error(`no address for ${hostname}`), { code: 'ENOTFOUND' }), '');
        if (!found.every((a) => allows(a.address))) return callback(new ForbiddenAddress(`${hostname} has a private address`), '');
        if (options.all) return callback(null, found);
        callback(null, found[0]!.address, found[0]!.family);
      },
      (error: NodeJS.ErrnoException) => callback(error, ''),
    );
  };

  const send = (url: URL, { method, headers, read = 0 }: Options): Promise<Response> =>
    new Promise((done, fail) => {
      const name = hostOf(url);
      // An address written as numbers is not looked up, so it is checked here.
      if (isIP(name) && !allows(name)) return fail(new ForbiddenAddress(`${name} is a private address`));
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail(new ForbiddenAddress(`${url.protocol} is not requested`));
      const signal = AbortSignal.timeout(timeout);
      const request = (url.protocol === 'https:' ? https : http).request(url, {
        method,
        // A connection of its own: no proxy of the environment, which would resolve names itself.
        agent: false,
        lookup,
        // The default of 250 ms per address times out on servers that are far away.
        // Passed on to the socket; missing in the types of `http`.
        ...({ autoSelectFamilyAttemptTimeout: 3_000 } as object),
        signal,
        maxHeaderSize: 64 * 1024,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'en,ko;q=0.8', ...headers },
      });
      request.on('error', (error) => fail(signal.aborted ? Object.assign(new Error('time limit'), { code: 'ETIMEDOUT' }) : error));
      request.on('response', (response) => {
        const result = { status: response.statusCode ?? 0, headers: response.headers, body: '' } as Response;
        const finish = () => {
          done(result);
          request.destroy();
        };
        response.on('error', finish);
        if (!read || method === 'HEAD') return finish();
        const chunks: Buffer[] = [];
        let size = 0;
        const end = () => {
          result.data = Buffer.concat(chunks);
          result.body = result.data.toString('utf8');
          finish();
        };
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= read) end();
        });
        response.on('end', end);
      });
      request.end();
    });

  return {
    async resolves(name: string): Promise<boolean> {
      return (await resolve(name).catch(() => [])).length > 0;
    },
    async request(url: URL, options: Options): Promise<Response> {
      const host = hostState(url.host);
      await new Promise<void>((start) => {
        waiting.push({ host, start });
        pump();
      });
      try {
        return await send(url, options);
      } finally {
        active--;
        host.active--;
        pump();
      }
    },
    /** A server asked for a pause: nothing goes to this host for that long. */
    pause(url: URL, ms: number): void {
      const host = hostState(url.host);
      host.next = Math.max(host.next, Date.now() + ms);
    },
  };
}

export type Requester = ReturnType<typeof createRequester>;
