// What every request meets before any work is done, and what nobody gets to see.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { POLICY } from '../../server/app.ts';
import { WORKER_POLICY } from '../../server/static.ts';
import { RateLimit } from '../../server/limits.ts';
import { ORIGIN, world, type Browser, type World } from './fake.ts';

let w: World;
let owner: Browser;
before(async () => {
  w = await world();
  owner = await w.owner();
});
after(() => w.close());

describe('without a login', () => {
  it('there is a login page and nothing else', async () => {
    const who = w.browser();
    const page = await who.ask('/');
    assert.equal(page.status, 200);
    assert.ok(page.text.includes('/auth/login') && !page.text.includes('screens'));
    const answers = new Set<string>();
    for (const address of ['/index.html', '/assets/app-1.js', '/wiki.json', '/nothing', '/api/posts', '/api/nothing', '/api/pulls/1', '/auth/logout', '/link.txt', '/server/main.ts', '/.env']) {
      const { status, text } = await who.ask(address);
      assert.equal(status, 401, address);
      answers.add(text);
    }
    assert.deepEqual([...answers], ['{"error":{"code":"not_logged_in"}}'], 'the answer tells what exists');
    for (const address of ['/preview-frame.js', '/wiki/files/a.webp']) assert.equal((await who.ask(address)).status, 200, address);
  });
});

describe('the address of a request', () => {
  it('must name this server', async () => {
    for (const host of ['evil.test', 'admin.test.evil.test', 'admin.test:81', '127.0.0.1']) assert.equal((await owner.ask('/api/session', { headers: { Host: host } })).status, 403, host);
  });
  it('leads only to the files of the build', async () => {
    assert.match((await owner.ask('/')).text, /screens/);
    assert.equal((await owner.ask('/assets/app-1.js')).text, 'app');
    for (const address of ['/../package.json', '/assets/../../package.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json', '/assets\\app-1.js', '/link.txt', '/assets', '//evil.test/', '/assets/app-1.js%00']) {
      assert.equal((await owner.ask(address)).status, 404, address);
    }
  });
});

describe('a request that changes something', () => {
  const head = 'a'.repeat(40);
  it('needs the origin and the value of the session', async () => {
    const stranger = await w.owner();
    const headers: Record<string, Record<string, string | undefined>> = {
      'no origin': { Origin: undefined },
      'null origin': { Origin: 'null' },
      'another origin': { Origin: 'https://evil.test' },
      'an origin that only begins the same': { Origin: `${ORIGIN}.evil.test` },
      'plain http': { Origin: 'http://admin.test' },
      'no token': { 'X-CSRF-Token': undefined },
      'a wrong token': { 'X-CSRF-Token': 'x'.repeat(43) },
      'the token of another session': { 'X-CSRF-Token': stranger.csrf },
      'another site, as the browser says': { 'Sec-Fetch-Site': 'cross-site' },
      'another page of the domain': { 'Sec-Fetch-Site': 'same-site' },
    };
    w.github.requests.length = 0;
    for (const address of ['/api/saves', '/api/pulls/50/publish', '/auth/logout']) {
      for (const [name, more] of Object.entries(headers)) {
        const { status, json } = await owner.post(address, { head }, { headers: more });
        assert.deepEqual([status, json.error.code], [403, 'forbidden'], `${address}: ${name}`);
      }
    }
    assert.equal(w.github.requests.length, 0);
    assert.equal((await owner.ask('/api/session')).status, 200);
  });
  it('must be JSON of a sensible size', async () => {
    const raw = (body: string | Buffer, headers = {}): Promise<number> => owner.post('/api/saves', undefined, { raw: body, headers }).then(({ status }) => status);
    assert.equal(await raw('{"head":1}', { 'Content-Type': 'text/plain' }), 415);
    assert.equal(await raw('a=b', { 'Content-Type': 'application/x-www-form-urlencoded' }), 415);
    assert.equal(await raw('{}', { 'Content-Encoding': 'gzip' }), 415);
    assert.equal(await raw('{"a":'), 400);
    assert.equal(await raw(Buffer.from([0x22, 0xff, 0x22])), 400);
    assert.equal(await raw('null'), 400);
    assert.equal((await owner.post('/api/pulls/50/publish', { head, more: 'x'.repeat(11_000) })).status, 413);
  });
  it('is stopped when its body is too large, whatever length it names', async () => {
    const status = await new Promise((resolve, reject) => {
      const { port } = w.app.server.address() as { port: number };
      const cookies = [...owner.cookies].map((pair) => pair.join('=')).join('; ');
      const request = http.request(
        { port, host: '127.0.0.1', path: '/api/pulls/50/publish', method: 'POST', agent: false, headers: { Host: 'admin.test', 'Cf-Access-Jwt-Assertion': w.token(), Cookie: cookies, Origin: ORIGIN, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' } },
        (response) => resolve(response.statusCode),
      );
      request.on('error', (error) => setTimeout(() => reject(error), 100));
      // Without a length, in pieces
      for (let i = 0; i < 20; i++) request.write(' '.repeat(1024));
    });
    assert.equal(status, 413);
  });
  it('is only answered at its own address and method', async () => {
    assert.equal((await owner.ask('/api/saves')).status, 405);
    assert.equal((await owner.post('/api/posts')).status, 405);
    assert.equal((await owner.ask('/api/posts', { method: 'DELETE' })).status, 405);
    assert.equal((await owner.ask('/api/nothing')).status, 404);
  });
});

describe('every answer', () => {
  it('carries the headers that protect the page', async () => {
    for (const address of ['/', '/api/session', '/api/nothing', '/assets/app-1.js', '/healthz']) {
      const { headers } = await owner.ask(address);
      assert.equal(headers['content-security-policy'], POLICY, address);
      assert.match(headers['strict-transport-security'] ?? '', /max-age=\d{8}/);
      assert.equal(headers['x-content-type-options'], 'nosniff');
      assert.equal(headers['referrer-policy'], 'no-referrer');
      assert.match(String(headers['permissions-policy']), /camera=\(\)/);
      assert.equal(headers['x-powered-by'], undefined);
    }
    for (const address of ['/api/session', '/api/posts', '/api/nothing']) assert.equal((await owner.ask(address)).headers['cache-control'], 'no-store', address);
    assert.match((await owner.ask('/assets/app-1.js')).headers['cache-control'] ?? '', /^private/);
  });
  it('allows WebAssembly to the worker of the preview, and to nothing else', async () => {
    assert.equal((await owner.ask('/assets/worker-1.js')).headers['content-security-policy'], WORKER_POLICY);
    assert.ok(WORKER_POLICY.includes("'wasm-unsafe-eval'") && !WORKER_POLICY.includes("'unsafe-eval'") && !POLICY.includes('wasm'));
  });
  it('has the policy of the page itself', () => {
    const page = fs.readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8');
    assert.equal(POLICY, `${/content="(default-src[^"]+)"/.exec(page)?.[1]}; frame-ancestors 'none'`);
  });
  it('has fixed words: nothing of what GitHub said', async () => {
    const cases: [object, number, string][] = [
      [{ status: 403 }, 503, 'github_forbidden'],
      [{ status: 403, headers: { 'retry-after': '30' } }, 503, 'github_rate_limited'],
      [{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 60) } }, 503, 'github_rate_limited'],
      [{ status: 429 }, 503, 'github_rate_limited'],
      [{ status: 409 }, 503, 'github_rejected'],
      [{ status: 422 }, 503, 'github_rejected'],
      [{ status: 500 }, 503, 'github_unavailable'],
      [{ status: 503 }, 503, 'github_unavailable'],
      [{ status: 200, hangs: true }, 503, 'github_timeout'],
    ];
    for (const [fault, status, code] of cases) {
      w.github.faults = [];
      w.github.fail('GET', /git\/ref/, { status: 0, ...fault }, 2);
      const reply = await owner.ask('/api/posts');
      assert.deepEqual([reply.status, reply.json.error.code], [status, code]);
      assert.ok(!reply.text.includes('SECRET-DETAIL') && !reply.text.includes('Raw words'));
    }
    w.github.faults = [];
    // One stumble is not even noticed.
    w.github.fail('GET', /git\/ref/, { status: 502 });
    assert.equal((await owner.ask('/api/posts')).status, 200);
  });
});

describe('limits', () => {
  it('count, and begin again', () => {
    const limit = new RateLimit(2, 60);
    limit.take(0);
    limit.take(1);
    assert.throws(() => limit.take(30_000), (error: { code: string; details: object }) => error.code === 'too_many_requests' && 'retryAfter' in error.details);
    limit.take(60_000);
  });
  it('hold back a flood of logins', async () => {
    const other = await world();
    try {
      const replies = await Promise.all(Array.from({ length: 25 }, () => other.browser().ask('/auth/login')));
      assert.equal(replies.filter(({ status }) => status === 303).length, 20);
      const refused = replies.find(({ status }) => status === 429)!;
      assert.ok(Number(refused.headers['retry-after']) > 0);
    } finally {
      await other.close();
    }
  });
  it('let the files of many posts through, and keep the API usable after them', async () => {
    const other = await world();
    try {
      const who = await other.owner();
      for (let i = 0; i < 20; i++) {
        const replies = await Promise.all(Array.from({ length: 20 }, () => who.ask('/preview-frame.js')));
        assert.ok(replies.every(({ status }) => status === 200));
      }
      assert.equal((await who.ask('/api/posts')).status, 200);
      const replies = await Promise.all(Array.from({ length: 320 }, () => who.ask('/api/session')));
      assert.ok(replies.some(({ status }) => status === 429));
      assert.equal((await who.ask('/preview-frame.js')).status, 200);
    } finally {
      await other.close();
    }
  });
  it('hold back a flood of changes', async () => {
    const other = await world({ changes: 3 });
    try {
      const who = await other.owner();
      const replies = await Promise.all([1, 2, 3, 4, 5].map(() => who.post('/api/saves')));
      assert.deepEqual(replies.map(({ status }) => status).sort(), [400, 400, 400, 429, 429]);
    } finally {
      await other.close();
    }
  });
  it('end a connection that says nothing useful', async () => {
    const { port } = w.app.server.address() as { port: number };
    const answer = await new Promise<string>((resolve) => {
      const socket = net.connect(port, '127.0.0.1', () => socket.write('NONSENSE\r\n\r\n'));
      socket.on('data', (data) => resolve(data.toString()));
      socket.on('error', () => resolve(''));
    });
    assert.match(answer, /^HTTP\/1\.1 400/);
    assert.ok(w.app.server.headersTimeout <= 10_000 && w.app.server.requestTimeout <= 60_000);
  });
});

it('writes nothing to the log that should stay here', async () => {
  const text = JSON.stringify(w.logs);
  const secrets = [...w.github.access.keys(), ...w.github.refresh.keys(), ...owner.cookies.values(), owner.csrf, 'client-secret', 'SECRET-DETAIL', 'owner@example.com', 'evil.test', 'code='];
  for (const secret of secrets) assert.ok(!text.includes(secret), secret.slice(0, 6));
  assert.ok(w.logs.some(({ route }) => route === '/api/posts'));
});
