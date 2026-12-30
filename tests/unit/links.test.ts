import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { isPublicAddress, target } from '../../scripts/authoring/links-address.ts';
import { archived, ask, classify, classifyError, collect, isHome, markCollapsed, retryAfter,type Report, type Result } from '../../scripts/authoring/links-check.ts';
import { MARKER, syncIssue } from '../../scripts/authoring/links-issue.ts';
import { code, markdown } from '../../scripts/authoring/links-report.ts';
import { createRequester, type Network } from '../../scripts/authoring/links-request.ts';
import { parsePost } from '../../scripts/authoring/repo.ts';

// ---- A server on loopback that answers for made-up public names ----

const seen: { method: string; path: string; host: string; agent: string }[] = [];
let active = 0;
let peak = 0;
let port = 0;

const server = http.createServer((request, response) => {
  const path = request.url ?? '/';
  seen.push({ method: request.method ?? '', path, host: request.headers.host ?? '', agent: request.headers['user-agent'] ?? '' });
  const send = (status: number, headers: Record<string, string> = {}, body = '') => response.writeHead(status, headers).end(body);
  const count = seen.filter((s) => s.path === path).length;
  if (path === '/ok' || path === '/' || path === '/new') return send(200);
  if (path === '/gone') return send(410);
  if (path === '/no-head') return send(request.method === 'HEAD' ? 405 : 200);
  if (path === '/flaky') return send(count < 3 ? 404 : 200);
  if (path === '/limited') return send(count < 3 ? 429 : 200, { 'retry-after': '0' });
  if (path === '/later') return send(429, { 'retry-after': '3600' });
  if (path === '/forbidden') return send(403);
  if (path === '/wall') return send(503, { 'cf-mitigated': 'challenge' });
  if (path === '/broken') return send(500);
  if (path === '/moved/deep') return send(301, { location: '/new' });
  if (path === '/temporary') return send(302, { location: '/new' });
  if (path === '/to-home/deep') return send(302, { location: '/' });
  if (path === '/to-private') return send(302, { location: `http://127.0.0.2:${port}/secret` });
  if (path === '/to-inner-name') return send(302, { location: `http://inner.site.dev:${port}/secret` });
  if (path === '/loop') return send(302, { location: '/loop' });
  if (path === '/cookie') return request.headers.cookie ? send(200) : send(302, { location: '/cookie', 'set-cookie': 'a=1; Path=/' });
  if (path === '/slow') return void setTimeout(() => send(200), 500);
  if (path.startsWith('/busy')) {
    peak = Math.max(peak, ++active);
    return void setTimeout(() => {
      active--;
      send(200);
    }, 40);
  }
  if (path.startsWith('/wayback')) {
    const url = new URL(path, 'http://x.invalid').searchParams.get('url');
    const closest = { available: true, status: '200', url: `http://web.archive.org/web/2023/${url}` };
    return send(200, {}, JSON.stringify({ archived_snapshots: url?.endsWith('/gone') ? { closest } : {} }));
  }
  return send(404);
});

before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});
after(() => server.close());

const network: Network = {
  resolve: async (host) => {
    if (host === 'nowhere.dev' || host === 'www.nowhere.dev' || host === 'apex.dev') throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
    return [{ address: host === 'inner.site.dev' ? '10.0.0.1' : '127.0.0.1', family: 4 }];
  },
  allows: (address) => address === '127.0.0.1',
  spacing: 0,
  timeout: 200,
};
const at = (path: string, host = 'site.dev') => new URL(`http://${host}:${port}${path}`);
const askPath = (path: string, host?: string) => ask(createRequester(network), at(path, host), { pause: 1 });
const requests = (path: string) => seen.filter((s) => s.path === path);

describe('addresses', () => {
  it('tells private addresses from public ones', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::']) {
      assert.equal(isPublicAddress(address), false, address);
    }
    for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(address), true, address);
  });

  it('skips examples, placeholders and private hosts', () => {
    const skipped = [
      'http://localhost:8080/a', 'http://127.1/a', 'http://[::1]/', 'http://0x7f000001/', 'https://example.com/x', 'https://api.example.org/', 'http://my-server:3000',
      'https://example.com의', 'https://<your-domain>/x','https://${HOST}/x', 'https://your-domain.com/', 'http://printer.local/', 'https://user:pw@site.dev/',
    ];
    for (const url of skipped) assert.ok('skip' in target(url)!, url);
  });

  it('takes outside links without their fragment', () => {
    assert.deepEqual(target('//cdn.site.dev/a#b'), { url: new URL('https://cdn.site.dev/a') });
    for (const url of ['/ko/dev/x', '#a', 'mailto:a@site.dev', 'https://wiki.yowu.dev/ko/dev/x']) assert.equal(target(url), undefined, url);
  });

  it('collects links and images, not code, once per address', () => {
    const source = ['---', 'title: T', '---', '[a](https://a.dev/x#1) <https://a.dev/x#2>', '![i](https://a.dev/i.png)', '`https://a.dev/inline`', '```', 'https://a.dev/block', '```'].join('\n');
    const { addresses } = collect([parsePost('p.md', 'ko/p.md', source)]);
    assert.deepEqual([...addresses.keys()], ['https://a.dev/x', 'https://a.dev/i.png']);
    assert.deepEqual(addresses.get('https://a.dev/x')!.map((u) => u.line), [4, 4]);
  });
});

describe('rules', () => {
  const end = (status: number, url: string) => ({ status, url: new URL(url), headers: {}, body: '' });

  it('knows a home page', () => {
    for (const path of ['/', '/ko/', '/en-us', '/index.html']) assert.ok(isHome(new URL(path, 'https://a.dev')), path);
    for (const path of ['/a', '/?p=1', '/ko/docs']) assert.ok(!isHome(new URL(path, 'https://a.dev')), path);
  });

  it('does not report a redirect that only adds https or a slash', () => {
    const start = new URL('http://a.dev/x');
    assert.equal(classify(start, [{ status: 301, url: start }], end(200, 'https://a.dev/x/')).class, 'ok');
  });

  it('reports only the permanent part of a chain', () => {
    const start = new URL('https://a.dev/x');
    const hops = [
      { status: 301, url: start },
      { status: 302, url: new URL('https://a.dev/y') },
    ];
    assert.equal(classify(start, hops, end(200, 'https://a.dev/z')).final, 'https://a.dev/y');
  });

  it('takes a redirect to a login page as blocked', () => {
    const start = new URL('https://a.dev/x');
    assert.equal(classify(start, [{ status: 302, url: start }], end(200, 'https://a.dev/login?next=x')).class, 'blocked');
  });

  it('ignores www, an added language folder and an added query', () => {
    const of = (from: string, to: string) => classify(new URL(from), [{ status: 301, url: new URL(from) }], end(200, to)).class;
    assert.equal(of('http://a.dev/', 'https://www.a.dev/'), 'ok');
    assert.equal(of('https://a.dev/app/x', 'https://a.dev/us/app/x?mt=12'), 'ok');
    assert.equal(of('https://a.dev/x?id=1', 'https://a.dev/x?id=2'), 'moved');
    assert.equal(of('https://a.dev/ko/post/x', 'https://a.dev/posts/x'), 'moved');
  });

  it('suspects several addresses that move to one page', () => {
    const results = [1, 2, 3].map((n) => result('moved', `https://a.dev/post/${n}`, { final: 'https://b.dev/product' }));
    const single = result('moved', 'https://a.dev/y', { final: 'https://a.dev/z' });
    markCollapsed([...results, single]);
    assert.deepEqual([...results, single].map((r) => !!r.suspicious), [true, true, true, false]);
  });

  it('classes errors', () => {
    const of = (code: string) => classifyError(Object.assign(new Error(code), { code })).class;
    assert.equal(of('ENOTFOUND'), 'dead');
    for (const code of ['EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'CERT_HAS_EXPIRED']) assert.equal(of(code), 'unsure', code);
  });

  it('reads Retry-After', () => {
    assert.equal(retryAfter('2'), 2000);
    assert.equal(retryAfter('Thu, 01 Jan 2026 00:00:10 GMT', Date.parse('2026-01-01T00:00:00Z')), 10_000);
    assert.equal(retryAfter('soon'), undefined);
  });
});

describe('asking a server', () => {
  it('uses HEAD with a clear User-Agent', async () => {
    assert.equal((await askPath('/ok')).class, 'ok');
    assert.deepEqual(requests('/ok').map((s) => s.method), ['HEAD']);
    assert.match(requests('/ok')[0]!.agent, /^dev-wiki-link-check\//);
  });

  it('falls back to GET', async () => {
    assert.equal((await askPath('/no-head')).class, 'ok');
    assert.deepEqual(requests('/no-head').map((s) => s.method), ['HEAD', 'GET']);
  });

  it('calls a link dead only after repeated tries', async () => {
    assert.equal((await askPath('/gone')).class, 'dead');
    assert.equal(requests('/gone').length, 6);
    assert.equal((await askPath('/flaky')).class, 'ok');
    assert.equal((await askPath('/', 'nowhere.dev')).class, 'dead');
    assert.match((await askPath('/', 'apex.dev')).reason, /with www/);
  });

  it('retries after 429, but does not wait for a long pause', async () => {
    assert.equal((await askPath('/limited')).class, 'ok');
    assert.equal((await askPath('/later')).class, 'blocked');
    assert.equal(requests('/later').length, 2);
  });

  it('classes what is not proof of a dead link', async () => {
    assert.equal((await askPath('/forbidden')).class, 'blocked');
    assert.equal((await askPath('/wall')).reason, 'bot wall');
    assert.equal((await askPath('/broken')).class, 'unsure');
    assert.equal((await askPath('/slow')).reason, 'timeout');
    assert.equal((await askPath('/loop')).reason, 'too many redirects');
    assert.equal((await askPath('/cookie')).class, 'ok');
  });

  it('reports moves', async () => {
    assert.deepEqual(await askPath('/moved/deep'), { class: 'moved', reason: 'permanent redirect', status: 200, final: at('/new').href });
    assert.equal((await askPath('/temporary')).class, 'ok');
    assert.equal((await askPath('/to-home/deep')).suspicious, true);
  });

  it('requests no private address, also not after a redirect', async () => {
    assert.match((await askPath('/to-private')).reason, /private address/);
    assert.match((await askPath('/to-inner-name')).reason, /private address/);
    assert.equal(requests('/secret').length, 0);
    // Without the permission of the tests, loopback is private too.
    const strict = createRequester({ resolve: network.resolve });
    const before = seen.length;
    await assert.rejects(strict.request(at('/ok'), { method: 'HEAD' }), { code: 'EFORBIDDEN' });
    await assert.rejects(strict.request(new URL(`http://127.0.0.1:${port}/ok`), { method: 'HEAD' }), { code: 'EFORBIDDEN' });
    assert.equal(seen.length, before);
  });

  it('keeps to 2 requests per host', async () => {
    const requester = createRequester(network);
    await Promise.all([1, 2, 3, 4, 5, 6].map((n) => requester.request(at(`/busy${n}`), { method: 'HEAD' })));
    assert.equal(peak, 2);
  });

  it('keeps to the total limit over hosts', async () => {
    peak = 0;
    const requester = createRequester({ ...network, total: 3 });
    await Promise.all([1, 2, 3, 4, 5, 6].map((n) => requester.request(at(`/busy-total${n}`, `h${n}.dev`), { method: 'HEAD' })));
    assert.equal(peak, 3);
  });

  it('looks up an archived copy', async () => {
    const requester = createRequester(network);
    const api = at('/wayback').href;
    assert.equal(await archived(requester, 'https://a.dev/gone', api, 1), 'https://web.archive.org/web/2023/https://a.dev/gone');
    assert.equal(await archived(requester, 'https://a.dev/other', api, 1), null);
    assert.equal(await archived(requester, 'https://a.dev/x', at('/broken').href, 1), undefined);
  });
});

// ---- Report and issue ----

const result = (kind: Result['class'], url: string, extra: Partial<Result> = {}): Result => ({
  url,
  class: kind,
  reason: 'HTTP 404',
  uses: [{ file: 'src/content/posts/ko/a.md', line: 3, title: 'Title', text: '@someone fixes #1', image: false, url }],
  ...extra,
});
const report = (results: Result[], partial = false): Report => ({
  createdAt: '2026-01-02T00:00:00.000Z',
  partial,
  posts: 1,
  skipped: [],
  results,
  counts: Object.fromEntries(['dead', 'moved', 'unsure', 'blocked', 'ok'].map((c) => [c, results.filter((r) => r.class === c).length])) as Report['counts'],
});

describe('report', () => {
  it('puts text from posts into code spans', () => {
    assert.equal(code('a`b'), '``a`b``');
    assert.equal(code('`x`'), '`` `x` ``');
    assert.equal(code('a\n\n@b'), '`a @b`');
  });

  it('leaves no mention or issue address outside a code span', () => {
    const text = markdown(report([result('dead', 'https://github.com/o/r/issues/1', { archive: null })]));
    const outside = text.replace(/(`+)[\s\S]*?\1/g, '');
    assert.doesNotMatch(outside, /@someone|#1\b|github\.com/);
    assert.match(text, /3행/);
  });

  it('lists dead links first and stays under the limit', () => {
    const many = Array.from({ length: 50 }, (_, i) => result('blocked', `https://a.dev/${i}`, { uses: [{ ...result('ok', '').uses[0]!, file: `f${i}.md` }] }));
    const text = markdown(report([...many, result('dead', 'https://a.dev/dead')]), 3000);
    assert.ok(text.length <= 3000);
    assert.ok(text.indexOf('## 죽은 링크') < text.indexOf('## 접근이 차단된'));
    assert.match(text, /생략했습니다/);
  });
});

describe('issue', () => {
  interface Call {
    method: string;
    url: string;
    body: Record<string, string> | undefined;
  }
  const fake = (issues: object[]) => {
    const calls: Call[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(method === 'GET' ? issues : { number: 7 });
    }) as typeof globalThis.fetch;
    return { calls, github: { repository: 'o/r', token: 't', fetch } };
  };
  const dead = report([result('dead', 'https://a.dev/x')]);
  const clean = report([result('ok', 'https://a.dev/x')]);
  const issue = (state: string, number = 5) => ({ number, state, body: `${MARKER}\nold` });

  it('creates the issue only when there is a dead link', async () => {
    const { calls, github } = fake([{ number: 1, state: 'open', body: 'another issue' }]);
    assert.deepEqual(await syncIssue(dead, github), { action: 'created', number: 7 });
    assert.ok(calls[1]!.body!['body']!.startsWith(MARKER));
    assert.match(calls[0]!.url, /creator=github-actions%5Bbot%5D/);
    assert.equal((await syncIssue(clean, fake([]).github)).action, 'nothing');
  });

  it('updates, reopens and closes the same issue', async () => {
    const open = fake([issue('open')]);
    assert.equal((await syncIssue(dead, open.github)).action, 'updated');
    assert.match(open.calls[1]!.url, /\/issues\/5$/);
    assert.equal((await syncIssue(dead, fake([issue('closed')]).github)).action, 'reopened');
    const closing = fake([issue('open')]);
    assert.equal((await syncIssue(clean, closing.github)).action, 'closed');
    assert.equal(closing.calls[1]!.body!['state'], 'closed');
    assert.equal((await syncIssue(clean, fake([issue('closed')]).github)).action, 'nothing');
  });

  it('refuses a partial report and fails on an error of GitHub', async () => {
    await assert.rejects(syncIssue(report([], true), fake([]).github), /part/);
    const fetch = (async () => new Response('', { status: 403 })) as typeof globalThis.fetch;
    await assert.rejects(syncIssue(dead, { repository: 'o/r', token: 't', fetch }), /403/);
  });
});
