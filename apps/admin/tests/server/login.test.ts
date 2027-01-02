// Who gets in: Cloudflare Access, the login with GitHub, sessions and tokens.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { AccessCheck } from '../../server/access.ts';
import { readConfig } from '../../server/config.ts';
import { IDLE, WHOLE } from '../../server/sessions.ts';
import { accessToken, AUDIENCE, Browser, CLIENT, newKey, TEAM, world, type World } from './fake.ts';

let w: World;
before(async () => void (w = await world()));
after(() => w.close());
beforeEach(() => {
  w.github.account = { id: 8033320, login: 'uyu423' };
  w.github.lifetime = 28_800;
  w.github.faults = [];
});
const portOf = (): number => (w.app.server.address() as { port: number }).port;
const withAccess = (token: string | undefined): Promise<{ status: number; text: string }> =>
  w.browser().ask('/', { headers: { 'Cf-Access-Jwt-Assertion': token } });

describe('Cloudflare Access', () => {
  it('lets a valid token through', async () => assert.equal((await withAccess(accessToken(w.github.keys[0]!))).status, 200));

  it('refuses every other token, also for the login and for files', async () => {
    const [key] = w.github.keys as [ReturnType<typeof newKey>];
    const now = Math.floor(Date.now() / 1000);
    const good = accessToken(key);
    const [head = '', claims = '', signature = ''] = good.split('.');
    const unsigned = `${Buffer.from('{"alg":"none","kid":"one"}').toString('base64url')}.${claims}.`;
    // The public key as the secret of a symmetric signature, the oldest trick
    const symmetric = accessToken(key, {}, { alg: 'HS256' });
    const changed = `${head}.${Buffer.from(JSON.stringify({ iss: `https://${TEAM}`, aud: [AUDIENCE], type: 'app', iat: now, exp: now + 9999 })).toString('base64url')}.${signature}`;
    const bad: Record<string, string | undefined> = {
      missing: undefined,
      empty: '',
      nonsense: 'a.b.c',
      expired: accessToken(key, { exp: now - 60 }),
      future: accessToken(key, { nbf: now + 600 }),
      'without an end': accessToken(key, { exp: undefined }),
      'of another application': accessToken(key, { aud: ['b'.repeat(64)] }),
      'of another team': accessToken(key, { iss: 'https://evil.cloudflareaccess.com' }),
      'of the whole account': accessToken(key, { type: 'org' }),
      'signed by somebody else': accessToken({ ...newKey('one') }),
      'with an unknown key': accessToken(newKey('nobody')),
      unsigned, symmetric, changed,
      'sent twice': `${good}, ${good}`,
    };
    for (const [name, token] of Object.entries(bad)) {
      const { status, text } = await withAccess(token);
      assert.equal(status, 403, name);
      assert.equal(text, '{"error":{"code":"access_denied"}}', name);
    }
    for (const address of ['/auth/login', '/auth/callback', '/api/session', '/healthz-x', '/preview-frame.js', '/nothing']) {
      const { status } = await w.browser().ask(address, { headers: { 'Cf-Access-Jwt-Assertion': undefined } });
      assert.equal(status, 403, address);
    }
  });

  it('fetches new keys when Cloudflare changes them, and not for every forged token', async () => {
    const [first, second] = [newKey('first'), newKey('second')];
    const access = new AccessCheck({ team: TEAM, audience: AUDIENCE }, `${w.github.url}/certs`);
    const keys = w.github.keys;
    const realNow = Date.now;
    try {
      w.github.keys = [first];
      const from = w.github.certRequests;
      assert.deepEqual(await Promise.all([1, 2, 3].map(() => access.isValid(accessToken(first)))), [true, true, true]);
      assert.equal(w.github.certRequests, from + 1, 'asked once for all');
      w.github.keys = [second, first];
      for (let i = 0; i < 20; i++) await access.isValid(accessToken(newKey('forged')));
      assert.equal(w.github.certRequests, from + 1, 'a flood does not reach Cloudflare');
      Date.now = () => realNow() + 31_000;
      assert.equal(await access.isValid(accessToken(second)), true);
      // A key that Cloudflare has taken back is forgotten.
      w.github.keys = [second];
      Date.now = () => realNow() + 2 * 3_600_000;
      assert.equal(await access.isValid(accessToken(first)), false);
      // Cloudflare does not answer: the known keys do for a day.
      w.github.isCertsDown = true;
      Date.now = () => realNow() + 5 * 3_600_000;
      assert.equal(await access.isValid(accessToken(second)), true);
      Date.now = () => realNow() + 40 * 3_600_000;
      assert.equal(await access.isValid(accessToken(second)), false);
    } finally {
      Date.now = realNow;
      w.github.isCertsDown = false;
      w.github.keys = keys;
    }
  });

  it('answers the check of the container without a token, and only that', async () => {
    const own = await new Browser(portOf(), () => '').ask('/healthz', { headers: { 'Cf-Access-Jwt-Assertion': undefined, Host: '127.0.0.1' } });
    assert.deepEqual([own.status, own.text], [200, 'ok']);
  });
});

describe('the settings', () => {
  const good = { HOST: '0.0.0.0', ADMIN_ORIGIN: 'https://admin.example.com', GITHUB_CLIENT_ID: CLIENT.id, GITHUB_CLIENT_SECRET: CLIENT.secret, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUDIENCE };
  it('are all needed', () => {
    assert.equal(readConfig(good).port, 8080);
    for (const name of ['ADMIN_ORIGIN', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD']) {
      assert.throws(() => readConfig({ ...good, [name]: undefined }), new RegExp(name), name);
      assert.throws(() => readConfig({ ...good, [name]: 'x y' }), (error: Error) => error.message.includes(name) && !error.message.includes('x y'), name);
    }
    assert.throws(() => readConfig({ ...good, ADMIN_ORIGIN: 'http://admin.example.com' }), /ADMIN_ORIGIN/);
  });
  it('let Access be left out on 127.0.0.1 only', () => {
    const open = { ...good, ACCESS_DISABLED: '1', HOST: '127.0.0.1', ADMIN_ORIGIN: 'http://127.0.0.1:8080' };
    assert.equal(readConfig(open).access, undefined);
    for (const change of [{ HOST: '0.0.0.0' }, { ADMIN_ORIGIN: 'https://admin.example.com' }]) assert.throws(() => readConfig({ ...open, ...change }));
    assert.notEqual(readConfig({ ...good, ACCESS_DISABLED: 'true' }).access, undefined);
  });
});

describe('the login', () => {
  it('uses state and PKCE, and a cookie that scripts cannot read', async () => {
    const who = w.browser();
    const away = await who.ask('/auth/login');
    const query = new URL(away.headers.location!).searchParams;
    assert.equal(query.get('redirect_uri'), 'https://admin.test/auth/callback');
    assert.equal(query.get('code_challenge_method'), 'S256');
    assert.match(query.get('code_challenge') ?? '', /^[\w-]{43}$/);
    assert.match(query.get('state') ?? '', /^[\w-]{43}$/);
    const { code, state } = w.github.authorize(away.headers.location!);
    const back = await who.ask(`/auth/callback?code=${code}&state=${state}`);
    assert.deepEqual([back.status, back.headers.location], [303, '/']);
    const cookie = back.headers['set-cookie']!.find((line) => line.startsWith('__Host-session='))!;
    for (const part of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(cookie.includes(part), part);
    assert.ok(!/Domain/i.test(cookie));
    assert.match((await who.ask('/')).text, /screens/);
    const session = await who.ask('/api/session');
    assert.equal(session.json.login, 'uyu423');
    for (const token of [...w.github.access.keys(), ...w.github.refresh.keys()]) {
      assert.ok(![session.text, JSON.stringify(back.headers), JSON.stringify(w.logs)].some((text) => text.includes(token)), 'a token left the server');
    }
  });

  it('refuses another account, also one with the same name', async () => {
    for (const account of [{ id: 1, login: 'another-user' }, { id: 80333200, login: 'uyu423' }]) {
      w.github.account = account;
      const who = w.browser();
      const back = await w.login(who);
      assert.equal(back.status, 403);
      assert.ok(back.text.includes(account.login) && back.text.includes('/auth/login?other'));
      assert.equal(who.cookies.size, 0);
      assert.equal((await who.ask('/api/session')).status, 401);
      assert.ok(![...w.github.access.values()].some(({ id }) => id === account.id), 'its token was taken back');
    }
  });

  it('takes a state once, and only from the browser that began', async () => {
    const who = w.browser();
    const away = await who.ask('/auth/login');
    const { code, state } = w.github.authorize(away.headers.location!);
    const cookies = new Map(who.cookies);
    const address = `/auth/callback?code=${code}&state=${state}`;
    const failed = (reply: { headers: { location?: string | undefined } }): void => assert.equal(reply.headers.location, '/?login=failed');
    failed(await w.browser().ask(address));
    assert.equal((await who.ask(address)).headers.location, '/');
    const again = w.browser();
    for (const [name, value] of cookies) again.cookies.set(name, value);
    failed(await again.ask(address));
    assert.equal(again.cookies.has('__Host-session'), false);
  });

  it('ends an attempt with a wrong state, and one without a code', async () => {
    const who = w.browser();
    const { code, state } = w.github.authorize((await who.ask('/auth/login')).headers.location!);
    assert.equal((await who.ask(`/auth/callback?code=${code}&state=${state}x`, { headers: { Cookie: [...who.cookies].map((pair) => pair.join('=')).join(';') } })).headers.location, '/?login=failed');
    assert.equal((await who.ask(`/auth/callback?code=${code}&state=${state}`)).headers.location, '/?login=failed');
    const other = w.browser();
    const { state: second } = w.github.authorize((await other.ask('/auth/login')).headers.location!);
    assert.equal((await other.ask(`/auth/callback?error=access_denied&state=${second}`)).headers.location, '/?login=denied');
  });

  it('gives a new id each time and forgets the old one (session fixation)', async () => {
    const who = w.browser();
    who.cookies.set('__Host-session', 'chosen-by-somebody-else');
    await w.login(who);
    const first = who.cookies.get('__Host-session')!;
    assert.notEqual(first, 'chosen-by-somebody-else');
    await w.login(who);
    assert.notEqual(who.cookies.get('__Host-session'), first);
    const thief = w.browser();
    thief.cookies.set('__Host-session', first);
    assert.equal((await thief.ask('/api/session')).status, 401);
  });

  it('says that GitHub does not answer, without its words', async () => {
    for (const fault of [{ status: 500 }, { status: 200, hangs: true }]) {
      w.github.fail('POST', /access_token/, fault);
      const back = await w.login(w.browser());
      assert.equal(back.headers.location, '/?login=github');
    }
    const page = await w.browser().ask('/?login=<script>');
    assert.ok(!page.text.includes('<script>'));
  });
});

describe('sessions and tokens', () => {
  it('end after a pause, and at the latest after a day', async () => {
    const realNow = Date.now;
    try {
      const idle = await w.owner();
      const busy = await w.owner();
      const token = [...w.github.access.keys()].at(-2)!;
      Date.now = () => realNow() + IDLE + 1000;
      assert.equal((await idle.ask('/api/session')).status, 401);
      // Nobody waits for GitHub here, so the answer may be a moment faster.
      for (let i = 0; i < 50 && !w.github.revoked.includes(token); i++) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(w.github.revoked.includes(token));
      Date.now = realNow;
      for (let time = 0; time < WHOLE; time += IDLE / 2) {
        Date.now = () => realNow() + time;
        assert.equal((await busy.ask('/api/session')).status, 200);
      }
      Date.now = () => realNow() + WHOLE + 1000;
      assert.equal((await busy.ask('/api/session')).status, 401);
    } finally {
      Date.now = realNow;
    }
  });

  it('logging out takes the token back', async () => {
    const who = await w.owner();
    const id = who.cookies.get('__Host-session')!;
    const token = [...w.github.access.keys()].at(-1)!;
    assert.equal((await who.ask('/auth/logout')).status, 405);
    assert.equal((await who.post('/auth/logout')).status, 200);
    assert.ok(w.github.revoked.includes(token) && !w.github.access.has(token));
    who.cookies.set('__Host-session', id);
    assert.equal((await who.ask('/api/session')).status, 401);
  });

  it('renews a token once, however many requests need it', async () => {
    w.github.lifetime = 60;
    const who = await w.owner();
    w.github.lifetime = 28_800;
    w.github.refreshTime = 100;
    w.github.requests.length = 0;
    const replies = await Promise.all(Array.from({ length: 12 }, () => who.ask('/api/pulls')));
    w.github.refreshTime = 0;
    assert.deepEqual([...new Set(replies.map(({ status }) => status))], [200]);
    assert.equal(w.github.requests.filter(({ path }) => path === '/login/oauth/access_token').length, 1);
  });

  it('renews a token that GitHub refuses before its time, once for all', async () => {
    const who = await w.owner();
    w.github.access.delete([...w.github.access.keys()].at(-1)!);
    w.github.requests.length = 0;
    const replies = await Promise.all(Array.from({ length: 6 }, () => who.ask('/api/pulls')));
    assert.deepEqual([...new Set(replies.map(({ status }) => status))], [200]);
    assert.equal(w.github.requests.filter(({ path }) => path === '/login/oauth/access_token').length, 1);
  });

  it('ends the session when GitHub takes the access back', async () => {
    const who = await w.owner();
    w.github.access.clear();
    w.github.refresh.clear();
    const reply = await who.ask('/api/posts');
    assert.deepEqual([reply.status, reply.json], [401, { error: { code: 'not_logged_in' } }]);
    assert.equal((await who.ask('/api/session')).status, 401);
    const other = await w.owner();
    w.github.fail('GET', /git\/ref/, { status: 401 }, 2);
    assert.equal((await other.ask('/api/posts')).status, 401);
    assert.equal((await other.ask('/api/session')).status, 401);
  });

  it('takes back a token that arrives after the logout', async () => {
    w.github.lifetime = 60;
    const who = await w.owner();
    w.github.refreshTime = 200;
    const slow = who.ask('/api/pulls');
    await new Promise((resolve) => setTimeout(resolve, 60));
    await who.post('/auth/logout');
    assert.equal((await slow).status, 401);
    w.github.refreshTime = 0;
    assert.ok(w.github.revoked.includes([...w.github.refresh.values()].at(-1)!.access));
  });

  it('works on with the old token while GitHub cannot renew it', async () => {
    w.github.lifetime = 200;
    const who = await w.owner();
    w.github.fail('POST', /access_token/, { status: 503 });
    assert.equal((await who.ask('/api/pulls')).status, 200);
  });
});
