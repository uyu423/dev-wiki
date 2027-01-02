// The help of the model, and the jobs that it runs in.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { ChooseRequest, DraftJob, Job, PlaceJob, RefineJob, TitlesJob, TranslationJob } from '../../server/api.ts';
import { readConfig } from '../../server/config.ts';
import { findRecord } from '../../server/ai/index.ts';
import { fakeModel, type Fake, type Question, type Reply as Said } from '../unit/fake-model.ts';
import { LONG, ORIGIN, world, type Browser, type Reply, type World } from './fake.ts';
import { langOf, taskOf, TITLES, wellSaid } from './writer.ts';

const NOTES = '- git worktree를 쓰면 하던 일을 치우지 않고 다른 브랜치를 새 폴더에 연다\n- git worktree add ../hotfix main\n- 같은 브랜치를 두 폴더에서 열 수 없다';
const WORKTREE = 'dev/Git/git-worktree';
const BODY = '첫 문단이다.\n\n## 여는 방법\n\n폴더를 만든다.\n\n## 지우는 방법\n\n폴더를 지운다.\n';

let model: Fake;
let w: World;
let owner: Browser;
let main = '';
/** What the model says now */
let say: (question: Question) => Said | Promise<Said> = wellSaid;
before(async () => {
  model = await fakeModel((question) => say(question));
  w = await world({ model: model.model });
  owner = await w.owner();
  main = w.github.refs.get('main')!;
});
after(async () => {
  await w.close();
  await model.close();
});
beforeEach(() => {
  say = wellSaid;
  model.questions.length = 0;
  w.github.faults = [];
  w.github.pulls.length = 0;
  for (const ref of [...w.github.refs.keys()]) if (ref !== 'main') w.github.refs.delete(ref);
  w.github.refs.set('main', main);
});

/** Follows a job as the screens do, until it stops by itself */
async function follow<J extends Job>(job: Job, who = owner): Promise<J> {
  let now = job;
  for (let i = 0; now.state === 'run'; i++) {
    assert.ok(i < 200, 'the job does not end');
    const { status, json } = await who.ask(`/api/jobs/${now.id}?after=${now.version}`);
    assert.equal(status, 200);
    now = json as Job;
  }
  return now as J;
}
const begin = async (address: string, body: object, who = owner): Promise<Job> => {
  const { status, json } = await who.post(address, body);
  assert.equal(status, 200, JSON.stringify(json));
  return json as Job;
};
const korean = { lang: 'ko', path: WORKTREE, title: 'git worktree로 브랜치 두 개 열기', description: LONG, tags: ['git', 'branch'], body: BODY };
/** A pull request with the Korean post */
async function opened(posts: object[] = [korean]): Promise<{ pull: number; commit: string }> {
  const { status, json } = await owner.post('/api/saves', { base: main, posts });
  assert.equal(status, 200, JSON.stringify(json));
  return json as { pull: number; commit: string };
}
const translate = (pull: number, langs: string[], more: object = {}): Promise<Job> => begin('/api/translations', { pull, path: WORKTREE, langs, ...more });
const choose = (id: string, request: ChooseRequest): Promise<Reply> => owner.post(`/api/jobs/${id}/choose`, request);
const fileOf = (lang: string): string => `src/content/posts/${lang}/${WORKTREE}.md`;

describe('help while writing', () => {
  it('suggests titles, a path and tags', async () => {
    const titles = await follow<TitlesJob>(await begin('/api/ai/titles', { lang: 'ko', body: BODY }));
    assert.deepEqual([titles.state, titles.result?.titles.map(({ text }) => text)], ['done', TITLES]);
    const place = await follow<PlaceJob>(await begin('/api/ai/place', { title: korean.title, description: LONG }));
    assert.equal(place.result?.paths[0]?.path, WORKTREE);
    assert.deepEqual(place.result?.tags[0], { tag: 'git', posts: 2, isNew: false });
  });

  it('writes a draft piece by piece, and says what the notes do not have', async () => {
    let release = (): void => undefined;
    say = async (question) => {
      if (taskOf(question) === 'check') await new Promise<void>((resolve) => (release = resolve));
      return wellSaid(question);
    };
    const job = await begin('/api/ai/draft', { memo: NOTES, kind: 'wiki' });
    let now = job as DraftJob;
    while (now.step !== 'checking') now = (await owner.ask(`/api/jobs/${job.id}?after=${now.version}`)).json as DraftJob;
    assert.match(now.text, /git worktree/);
    assert.equal(now.result, undefined);
    while (model.open === 0) await wait(5);
    release();
    const { state, result } = await follow<DraftJob>(now);
    assert.deepEqual([state, result?.isChecked, result?.unknownNumbers, result?.questions.length], ['done', true, ['30'], 2]);
    assert.ok(result?.unsupported.some(({ text }) => text.includes('디스크')));
  });

  it('refines a part', async () => {
    const job = await follow<RefineJob>(await begin('/api/ai/refine', { text: '폴더를 지우는 것이 가능하고 다시 여는 것이 매우 쉽다.', wish: '짧게', kind: 'wiki' }));
    assert.equal(job.state, 'done');
    assert.ok(job.result && job.result.state !== 'rejected' && !job.result.text.includes('매우'));
    assert.ok(model.questions[0]?.user.includes('짧게') || model.questions[0]?.system.includes('짧게'));
  });

  it('ends with a reason when the model does not answer', async () => {
    say = () => ({ status: 500, body: 'words of the model SECRET-PROMPT' });
    const { json } = await owner.post('/api/ai/titles', { lang: 'ko', body: BODY });
    const job = await follow<TitlesJob>(json as Job);
    assert.equal(job.state, 'failed');
    assert.ok(job.error?.message && !JSON.stringify(job).includes('SECRET-PROMPT'));
  });

  it('refuses what is no question', async () => {
    const wrong: [string, object][] = [
      ['/api/ai/titles', { lang: 'xx', body: BODY }], ['/api/ai/titles', { lang: 'ko' }], ['/api/ai/titles', { lang: 'ko', body: '\ud800' }],
      ['/api/ai/place', { title: 'a\nb', description: '' }], ['/api/ai/draft', { memo: NOTES, kind: 'poem' }], ['/api/ai/draft', { memo: 'x'.repeat(20_001), kind: 'wiki' }],
      ['/api/ai/refine', { text: 1, kind: 'wiki' }], ['/api/ai/refine', { text: '글', wish: 'x'.repeat(301), kind: 'wiki' }],
      ['/api/translations', { pull: 50, path: WORKTREE, langs: ['ko'] }], ['/api/translations', { pull: 50, path: WORKTREE, langs: ['en', 'en'] }],
      ['/api/translations', { pull: 50, path: WORKTREE, langs: [] }], ['/api/translations', { pull: '50', path: WORKTREE, langs: ['en'] }],
    ];
    for (const [address, body] of wrong) assert.equal((await owner.post(address, body)).status, 400, `${address} ${JSON.stringify(body).slice(0, 80)}`);
    assert.equal((await owner.post('/api/translations', { pull: 50, path: '../../x', langs: ['en'] })).status, 422);
    assert.equal(model.questions.length, 0);
  });
});

describe('a job', () => {
  it('belongs to its session alone', async () => {
    say = () => 'never';
    const other = await w.owner();
    const job = await begin('/api/ai/titles', { lang: 'ko', body: BODY });
    for (const reply of [await other.ask(`/api/jobs/${job.id}`), await other.post(`/api/jobs/${job.id}/cancel`), await other.post(`/api/jobs/${job.id}/choose`, { choice: 'save' }), await owner.ask(`/api/jobs/${'0'.repeat(32)}`)]) {
      assert.deepEqual([reply.status, reply.text], [404, '{"error":{"code":"not_found"}}']);
    }
    assert.equal((await owner.ask(`/api/jobs/${job.id}`)).json.state, 'run');
    await owner.post(`/api/jobs/${job.id}/cancel`);
  });

  it('can be cancelled, and the model hears of it', async () => {
    say = () => 'never';
    const job = await begin('/api/ai/draft', { memo: NOTES, kind: 'blog' });
    while (!model.open) await wait(5);
    const waiting = owner.ask(`/api/jobs/${job.id}?after=99`);
    const { json } = await owner.post(`/api/jobs/${job.id}/cancel`);
    assert.equal(json.state, 'cancelled');
    assert.equal((await waiting).json.state, 'cancelled', 'who waits for news gets it');
    while (model.open) await wait(5);
    // The end of the work changes nothing any more.
    await wait(20);
    assert.equal((await owner.ask(`/api/jobs/${job.id}`)).json.state, 'cancelled');
    assert.equal((await owner.post(`/api/jobs/${job.id}/cancel`)).json.state, 'cancelled');
  });

  it('ends with the session', async () => {
    say = () => 'never';
    const other = await w.owner();
    await begin('/api/ai/titles', { lang: 'ko', body: BODY }, other);
    while (!model.open) await wait(5);
    await other.post('/auth/logout');
    while (model.open) await wait(5);
  });

  it('is refused when too many run', async () => {
    say = () => 'never';
    const jobs = await Promise.all(Array.from({ length: 6 }, () => begin('/api/ai/titles', { lang: 'ko', body: BODY })));
    const refused = await owner.post('/api/ai/titles', { lang: 'ko', body: BODY });
    assert.deepEqual([refused.status, refused.json.error.code], [503, 'busy']);
    for (const { id } of jobs) await owner.post(`/api/jobs/${id}/cancel`);
    say = wellSaid;
    assert.equal((await follow(await begin('/api/ai/titles', { lang: 'ko', body: BODY }))).state, 'done');
  });

  it('only takes sensible questions about itself', async () => {
    const job = await follow(await begin('/api/ai/titles', { lang: 'ko', body: BODY }));
    for (const after of ['-1', 'x', '1e9', '9999999999']) assert.equal((await owner.ask(`/api/jobs/${job.id}?after=${after}`)).status, 400, after);
    assert.equal((await owner.ask('/api/jobs/ABC')).status, 404);
    assert.equal((await choose(job.id, { choice: 'save' })).status, 400, 'there is nothing to choose');
  });
});

describe('translations', () => {
  it('come in one commit with their record', async () => {
    const { pull, commit } = await opened();
    w.github.requests.length = 0;
    const job = await follow<TranslationJob>(await translate(pull, ['en', 'ja']));
    assert.deepEqual([job.state, job.error, job.parts.map(({ lang, state, done, total }) => [lang, state, done === total])], ['done', undefined, [['en', 'done', true], ['ja', 'done', true]]]);
    assert.deepEqual(w.github.writes().filter((write) => write.startsWith('POST /git/commits')).length, 1);
    const head = w.github.pulls[0]!.head.sha;
    assert.equal(job.commit, head);
    const { parents, message } = w.github.commits.get(head)!;
    assert.deepEqual(parents, [commit]);
    for (const lang of ['en', 'ja'] as const) assert.ok(findRecord([message], lang, WORKTREE)!.length >= 3, lang);
    assert.match(w.github.text(head, fileOf('en'))!, /tags: \["git", "branch"\]/);
    assert.match(w.github.text(head, fileOf('ja'))!, /かな/);
    // The list leaves the texts out.
    const list = (await owner.ask('/api/jobs')).json.jobs as TranslationJob[];
    assert.ok(list.some(({ id, parts }) => id === job.id && parts.every((part) => !part.text)));
  });

  it('wait for a decision when one language failed', async () => {
    const { pull } = await opened();
    say = (question) => (langOf(question) === 'Japanese' ? { status: 500 } : wellSaid(question));
    const first = await follow<TranslationJob>(await translate(pull, ['en', 'ja']));
    assert.deepEqual([first.state, first.parts.map(({ state }) => state)], ['wait', ['done', 'failed']]);
    assert.ok(first.parts[1]?.message);
    assert.equal(w.github.text(w.github.pulls[0]!.head.sha, fileOf('en')), undefined, 'nothing is committed yet');
    // A second one for the same post is refused, and says where the first is.
    const second = await owner.post('/api/translations', { pull, path: WORKTREE, langs: ['es'] });
    assert.deepEqual([second.status, second.json.error], [409, { code: 'job_exists', job: first.id }]);
    say = wellSaid;
    model.questions.length = 0;
    const again = await follow<TranslationJob>((await choose(first.id, { lang: 'ja', choice: 'retry' })).json);
    assert.equal(again.state, 'done');
    assert.ok(model.questions.every((question) => langOf(question) === 'Japanese'), 'only that language is asked for again');
    for (const lang of ['en', 'ja']) assert.ok(w.github.text(again.commit!, fileOf(lang)), lang);
  });

  it('are saved without the language that is given up', async () => {
    const { pull } = await opened();
    say = (question) => (langOf(question) === 'Japanese' ? '번역하지 않겠습니다.' : wellSaid(question));
    const first = await follow<TranslationJob>(await translate(pull, ['en', 'ja']));
    assert.equal(first.state, 'wait');
    assert.ok(['failed', 'rejected'].includes(first.parts[1]!.state));
    const last = await follow<TranslationJob>((await choose(first.id, { lang: 'ja', choice: 'drop' })).json);
    assert.equal(last.state, 'done');
    assert.ok(w.github.text(last.commit!, fileOf('en')) && !w.github.text(last.commit!, fileOf('ja')));
  });

  it('can be dropped altogether', async () => {
    const { pull, commit } = await opened();
    say = () => ({ status: 500 });
    const first = await follow<TranslationJob>(await translate(pull, ['en']));
    const last = await follow<TranslationJob>((await choose(first.id, { lang: 'en', choice: 'drop' })).json);
    assert.deepEqual([last.state, last.commit, w.github.pulls[0]!.head.sha], ['done', undefined, commit]);
  });

  it('never replace what a person wrote: the new text is proposed', async () => {
    const { pull } = await opened();
    await follow(await translate(pull, ['en']));
    // A person improves the section `여는 방법`, and the Korean text of it changes.
    const head = w.github.pulls[0]!.head.sha;
    const english = w.github.text(head, fileOf('en'))!;
    const own = 'Create a folder, by hand.';
    const sections = english.split(/(?=^## )/m);
    sections[1] = `${sections[1]!.split('\n')[0]}\n\n${own}\n\n`;
    w.github.push(w.github.pulls[0]!.head.ref, { [fileOf('en')]: sections.join('') });
    const base = w.github.pulls[0]!.head.sha;
    const { status } = await owner.post('/api/saves', { base, pull, posts: [{ ...korean, body: BODY.replace('폴더를 만든다.', '폴더와 브랜치를 함께 만든다.') }] });
    assert.equal(status, 200);
    const kept = w.github.pulls[0]!.head.sha;
    const job = await follow<TranslationJob>(await translate(pull, ['en']));
    assert.deepEqual([job.state, job.parts[0]?.state], ['wait', 'review']);
    const proposed = job.parts[0]!.proposed!;
    assert.equal(proposed.length, 1);
    assert.ok(proposed[0]!.text.includes(own) && proposed[0]!.proposal && proposed[0]!.source.includes('브랜치를 함께'));
    assert.equal(w.github.pulls[0]!.head.sha, kept);
    // Kept as it is
    const mine = await follow<TranslationJob>((await choose(job.id, { lang: 'en', choice: 'take', at: [] })).json);
    assert.equal(mine.state, 'done');
    assert.ok(w.github.text(w.github.pulls[0]!.head.sha, fileOf('en'))!.includes(own));
    // Or replaced, when the person says so
    const edited = BODY.replace('폴더를 만든다.', '폴더를 새로 만든다.');
    await owner.post('/api/saves', { base: w.github.pulls[0]!.head.sha, pull, posts: [{ ...korean, body: edited }] });
    const second = await follow<TranslationJob>(await translate(pull, ['en']));
    assert.equal(second.parts[0]?.state, 'review');
    const taken = await follow<TranslationJob>((await choose(second.id, { lang: 'en', choice: 'take', at: 'all' })).json);
    assert.equal(taken.state, 'done');
    assert.ok(!w.github.text(taken.commit!, fileOf('en'))!.includes(own));
  });

  it('say when the Korean post changed meanwhile', async () => {
    const { pull, commit } = await opened();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    say = async (question) => (await held, wellSaid(question));
    const job = await translate(pull, ['en']);
    const { status } = await owner.post('/api/saves', { base: commit, pull, posts: [{ ...korean, body: `${BODY}\n덧붙인 문단이다.\n` }] });
    assert.equal(status, 200);
    release();
    const last = await follow<TranslationJob>(job);
    assert.deepEqual([last.state, last.isOutdated], ['done', true]);
    assert.match(w.github.text(last.commit!, fileOf('ko'))!, /덧붙인/);
  });

  it('keep the texts when only the commit failed', async () => {
    const { pull } = await opened();
    w.github.fail('POST', /git\/trees/, { status: 500 }, 5);
    const first = await follow<TranslationJob>(await translate(pull, ['en']));
    assert.deepEqual([first.state, first.error?.code, first.parts[0]?.state], ['wait', 'github_unavailable', 'done']);
    w.github.faults = [];
    model.questions.length = 0;
    const last = await follow<TranslationJob>((await choose(first.id, { choice: 'save' })).json);
    assert.deepEqual([last.state, last.error, model.questions.length], ['done', undefined, 0]);
  });

  it('of a published post open a pull request of their own', async () => {
    const path = 'dev/Git/git-rebase';
    const job = await follow<TranslationJob>(await begin('/api/translations', { path, langs: ['en'] }));
    assert.deepEqual([job.state, job.pull, job.commit], ['done', w.github.pulls[0]!.number, w.github.pulls[0]!.head.sha]);
    assert.ok(w.github.text(job.commit!, `src/content/posts/en/${path}.md`));
    const { status, json } = await owner.post('/api/translations', { path, langs: ['ja'] });
    assert.deepEqual([status, json.error], [409, { code: 'pull_exists', pull: job.pull }]);
  });

  it('need an open pull request with the Korean post', async () => {
    const { pull } = await opened();
    assert.equal((await owner.post('/api/translations', { pull: 999, path: WORKTREE, langs: ['en'] })).status, 404);
    assert.equal((await owner.post('/api/translations', { pull, path: 'dev/Git/nothing-here', langs: ['en'] })).status, 404);
    w.github.pulls[0]!.state = 'closed';
    assert.equal((await owner.post('/api/translations', { pull, path: WORKTREE, langs: ['en'] })).json.error.code, 'pull_closed');
  });

  it('can be begun twice at once without becoming two', async () => {
    const { pull } = await opened();
    const replies = await Promise.all([1, 2].map(() => owner.post('/api/translations', { pull, path: WORKTREE, langs: ['en'] })));
    assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
    await follow(replies.find(({ status }) => status === 200)!.json);
  });
});

describe('each new address', () => {
  const id = '0'.repeat(32);
  const changing = ['/api/ai/titles', '/api/ai/place', '/api/ai/draft', '/api/ai/refine', '/api/translations', `/api/jobs/${id}/cancel`, `/api/jobs/${id}/choose`];
  const reading = ['/api/jobs', `/api/jobs/${id}`];

  it('needs a login', async () => {
    const who = w.browser();
    for (const address of changing) assert.deepEqual([(await who.post(address)).status, address], [401, address]);
    for (const address of reading) assert.deepEqual([(await who.ask(address)).status, address], [401, address]);
  });

  it('needs Cloudflare Access', async () => {
    const headers = { 'Cf-Access-Jwt-Assertion': undefined };
    for (const address of changing) assert.equal((await owner.post(address, {}, { headers })).status, 403, address);
    for (const address of reading) assert.equal((await owner.ask(address, { headers })).status, 403, address);
  });

  it('needs the own origin and the value of the session', async () => {
    const stranger = await w.owner();
    const wrong: Record<string, string | undefined>[] = [
      { Origin: undefined }, { Origin: 'null' }, { Origin: 'https://evil.test' }, { Origin: `${ORIGIN}.evil.test` },
      { 'X-CSRF-Token': undefined }, { 'X-CSRF-Token': 'x'.repeat(43) }, { 'X-CSRF-Token': stranger.csrf }, { 'Sec-Fetch-Site': 'cross-site' },
    ];
    for (const address of changing) {
      for (const headers of wrong) {
        const { status, json } = await owner.post(address, {}, { headers });
        assert.deepEqual([status, json.error.code], [403, 'forbidden'], `${address} ${JSON.stringify(headers)}`);
      }
    }
    for (const address of reading) assert.equal((await owner.ask(address, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403, address);
    assert.equal(model.questions.length, 0);
  });

  it('takes JSON of a sensible size', async () => {
    for (const address of changing) {
      const large = address === '/api/ai/titles' ? 1024 * 1024 : ['/api/ai/draft', '/api/ai/refine'].includes(address) ? 100 * 1024 : 10 * 1024;
      const { status } = await owner.post(address, undefined, { raw: JSON.stringify({ body: 'x'.repeat(large) }) });
      assert.equal(status, 413, address);
      assert.equal((await owner.post(address, undefined, { raw: '{}', headers: { 'Content-Type': 'text/plain' } })).status, 415, address);
    }
  });

  it('counts as a change', async () => {
    const other = await world({ changes: 2, model: model.model });
    try {
      const who = await other.owner();
      const replies = await Promise.all([1, 2, 3].map(() => who.post('/api/ai/titles', {})));
      assert.deepEqual(replies.map(({ status }) => status).sort(), [400, 400, 429]);
    } finally {
      await other.close();
    }
  });
});

describe('without a model', () => {
  it('everything else works', async () => {
    const other = await world();
    try {
      const who = await other.owner();
      assert.equal((await who.ask('/api/session')).json.ai, false);
      const { status, json } = await who.post('/api/ai/titles', { lang: 'ko', body: BODY });
      assert.deepEqual([status, json], [503, { error: { code: 'ai_off' } }]);
      assert.deepEqual((await who.ask('/api/jobs')).json, { jobs: [] });
      assert.equal((await who.ask('/api/posts')).status, 200);
    } finally {
      await other.close();
    }
    assert.equal((await owner.ask('/api/session')).json.ai, true);
  });

  it('a setting that is half there is an error, and the key is never shown', () => {
    const env = { ADMIN_ORIGIN: 'https://admin.test', GITHUB_CLIENT_ID: 'Iv23.testclient', GITHUB_CLIENT_SECRET: 'client-secret-0123456789', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'a'.repeat(64) };
    assert.equal(readConfig(env).model, undefined);
    assert.deepEqual(readConfig({ ...env, BASALT_URL: 'http://model:4000/v1', BASALT_API_KEY: 'key' }).model, { url: 'http://model:4000/v1', key: 'key' });
    const wrong: [Record<string, string>, RegExp][] = [
      [{ BASALT_URL: 'http://model' }, /BASALT_API_KEY is missing/], [{ BASALT_API_KEY: 'key' }, /BASALT_URL is missing/],
      [{ BASALT_URL: 'file:///etc', BASALT_API_KEY: 'key' }, /BASALT_URL is not valid/], [{ BASALT_URL: 'http://a:b@model', BASALT_API_KEY: 'key' }, /BASALT_URL is not valid/],
      [{ BASALT_URL: 'http://model', BASALT_API_KEY: 'SECRET\nKEY' }, /BASALT_API_KEY is not valid/],
      [{ BASALT_URL: 'http://model', BASALT_API_KEY_FILE: '/run/secrets/key' }, /BASALT_API_KEY is missing/],
    ];
    for (const [more, message] of wrong) assert.throws(() => readConfig({ ...env, ...more }), (error: Error) => message.test(error.message) && !error.message.includes('SECRET'));
  });
});

it('the log has no text and no prompt', () => {
  const text = JSON.stringify(w.logs);
  for (const secret of ['worktree', '폴더', 'test-key', model.url, 'git-stash']) assert.ok(!text.includes(secret), secret);
  assert.ok(w.logs.some(({ route }) => route === '/api/jobs/:id'));
});
