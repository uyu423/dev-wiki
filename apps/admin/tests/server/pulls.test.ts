// The list of posts, the open pull requests, publishing and the deployment.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Deployment, PostList, PullDetail, PullList } from '../../server/api.ts';
import { post, STASH, world, type Browser, type FakePull, type World } from './fake.ts';

let w: World;
let owner: Browser;
let main = '';
before(async () => {
  w = await world();
  owner = await w.owner();
});
after(() => w.close());
beforeEach(() => {
  w.github.faults = [];
  w.github.pulls.length = 0;
  w.github.runs.clear();
  main = w.github.refs.get('main')!;
});

let n = 0;
/** An open pull request with a changed post */
function open(files: Parameters<World['github']['commit']>[1] = {}, more: Partial<FakePull> = {}): FakePull {
  const text = `고친 본문 ${++n}이다.\n`;
  const source = post('Git stash 사용법', text).replace('updatedAt: 2024-03-01', 'updatedAt: 2024-03-02');
  return w.github.addPull(`admin/git-stash-${n}`, w.github.commit([main], { [STASH]: source, ...files }), more);
}
const detail = async (number: number): Promise<PullDetail> => (await owner.ask(`/api/pulls/${number}`)).json;
const publish = (number: number, head: string) => owner.post(`/api/pulls/${number}/publish`, { head });

describe('the posts', () => {
  it('are listed with their languages and what is missing', async () => {
    const list: PostList = (await owner.ask('/api/posts')).json;
    assert.equal(list.commit, main);
    const stash = list.posts.find(({ path }) => path === 'dev/Git/git-stash')!;
    assert.deepEqual([stash.langs.ko?.title, stash.langs.ko?.tags, stash.langs.ko?.updatedAt, stash.missing], ['Git stash 사용법', ['git'], '2024-03-01T00:00:00.000Z', ['ja', 'zh', 'es']]);
  });
  it('are asked for once, then only what is new', async () => {
    const files = Object.fromEntries(Array.from({ length: 380 }, (_, i) => [`src/content/posts/ko/notes/post-${i}.md`, post(`글 ${i}`, `본문 ${i}\n`)]));
    w.github.push('main', files);
    const count = async (): Promise<number> => {
      w.github.requests.length = 0;
      assert.ok((await owner.ask('/api/posts')).json.posts.length > 380);
      return w.github.requests.length;
    };
    const first = await count();
    assert.ok(first <= 12, `${first} requests`);
    assert.equal(await count(), 1);
    w.github.push('main', { 'src/content/posts/ko/notes/post-1.md': post('새 제목', '본문\n') });
    assert.equal(await count(), 4);
    w.github.push('main', Object.fromEntries(Object.keys(files).map((file) => [file, null])));
  });
  it('come with the commit that they were read from', async () => {
    const { json } = await owner.ask('/api/post?path=dev%2FGit%2Fgit-stash');
    assert.equal(json.commit, main);
    assert.deepEqual(Object.keys(json.sources), ['ko', 'en']);
    assert.equal(json.sources.ko, w.github.text('main', STASH));
    const pull = open();
    const changed = (await owner.ask(`/api/post?path=dev/Git/git-stash&pull=${pull.number}`)).json;
    assert.deepEqual([changed.commit, changed.sources.ko], [pull.head.sha, w.github.text(pull.head.ref, STASH)]);
    assert.equal((await owner.ask('/api/post?path=dev/Git/none')).status, 404);
    for (const path of ['..%2F..%2Fpackage', 'dev%5CGit', 'dev%00', '']) assert.equal((await owner.ask(`/api/post?path=${path}`)).status, 422, path);
  });
  it('are never half a list', async () => {
    w.github.push('main', { 'src/content/posts/ko/notes/one.md': post('하나', '본문\n') });
    w.github.fail('GET', /git\/trees/, { status: 200, body: { truncated: true, tree: [] } });
    assert.equal((await owner.ask('/api/posts')).status, 503);
    w.github.push('main', { 'src/content/posts/ko/notes/one.md': null });
  });
  it('are read from the file when the question cuts them off', async () => {
    w.github.push('main', { 'src/content/posts/ko/notes/cut.md': post('잘린 글', '본문\n') });
    w.github.fail('POST', /graphql/, { status: 200, body: { data: { repository: { b0: { text: '---\ntitle: "잘' } } } } });
    const { posts }: PostList = (await owner.ask('/api/posts')).json;
    assert.equal(posts.find(({ path }) => path === 'notes/cut')?.langs.ko?.title, '잘린 글');
    w.github.push('main', { 'src/content/posts/ko/notes/cut.md': null });
  });
});

describe('the checks', () => {
  it('are those of the job in this repository', async () => {
    const pull = open({ 'public/files/new.webp': 'x' });
    const state = async (): Promise<string> => ((await owner.ask('/api/pulls')).json as PullList).pulls[0]!.checks.state;
    assert.equal(await state(), 'wait');
    w.github.check(pull.head.sha, 'checks', 'completed', 'success', 'another-app');
    assert.equal(await state(), 'wait', 'another App may not say that they passed');
    for (const [status, conclusion, expected] of [['queued', null, 'wait'], ['in_progress', null, 'run'], ['completed', 'success', 'pass'], ['completed', 'cancelled', 'fail'], ['completed', 'skipped', 'fail'], ['completed', 'failure', 'fail']] as const) {
      w.github.check(pull.head.sha, 'checks', status, conclusion);
      assert.equal(await state(), expected, `${status} ${conclusion}`);
    }
    const [brief] = ((await owner.ask('/api/pulls')).json as PullList).pulls;
    assert.deepEqual([brief!.posts, brief!.images, brief!.foreign], [[{ lang: 'ko', path: 'dev/Git/git-stash', isNew: false }], ['/files/new.webp'], []]);
  });
  it('say why they failed', async () => {
    const source = post('Git stash 사용법', '[없음](/ko/dev/Git/git-rebse)\n').replace('updatedAt: 2024-03-01', 'updatedAt: 2024-03-02');
    const pull = open({ [STASH]: source });
    w.github.check(pull.head.sha, 'checks', 'completed', 'failure');
    const { failures, checks } = await detail(pull.number);
    assert.deepEqual(failures.map(({ rule, lang, path, bodyLine }) => [rule, lang, path, bodyLine]), [['broken-link', 'ko', 'dev/Git/git-stash', 1]]);
    assert.ok(checks.url?.startsWith('https://github.com/'));
    // Another step failed: there is nothing to say about the posts.
    const fine = open();
    w.github.check(fine.head.sha, 'checks', 'completed', 'failure');
    assert.deepEqual((await detail(fine.number)).failures, []);
  });
});

describe('publishing', () => {
  const ready = (files?: Parameters<typeof open>[0], more?: Partial<FakePull>): FakePull => {
    const pull = open(files, more);
    w.github.check(pull.head.sha, 'checks', 'completed', 'success');
    return pull;
  };
  it('merges the commit that was checked', async () => {
    const pull = ready();
    const { status, json } = await publish(pull.number, pull.head.sha);
    assert.deepEqual([status, json.state, json.deployment.state], [200, 'merged', 'wait']);
    assert.deepEqual(json.posts, [{ lang: 'ko', path: 'dev/Git/git-stash', isNew: false }]);
    assert.match(w.github.text('main', STASH)!, new RegExp(`고친 본문 ${n}`));
    const { body } = w.github.requests.findLast(({ method }) => method === 'PUT')!;
    assert.equal(JSON.parse(body).sha, pull.head.sha);
    assert.equal((await publish(pull.number, pull.head.sha)).status, 200, 'a second press does no harm');
  });
  it('needs checks that passed for just this commit', async () => {
    const pull = open();
    for (const [status, conclusion] of [['queued', null], ['in_progress', null], ['completed', 'failure']] as const) {
      w.github.check(pull.head.sha, 'checks', status, conclusion);
      assert.equal((await publish(pull.number, pull.head.sha)).json.error.code, 'checks_not_passed');
    }
    w.github.check(pull.head.sha, 'checks', 'completed', 'success');
    const old = pull.head.sha;
    w.github.push(pull.head.ref, { [STASH]: post('Git stash 사용법', '몰래 더했다.\n') });
    assert.equal((await publish(pull.number, old)).json.error.code, 'pull_changed');
    assert.equal((await publish(pull.number, pull.head.sha)).json.error.code, 'checks_not_passed');
    assert.equal((await publish(pull.number, 'main')).status, 400);
    assert.equal(w.github.refs.get('main'), main);
  });
  it('is only for posts and images', async () => {
    const cases: NonNullable<Parameters<typeof open>[0]>[] = [
      { '.github/workflows/ci.yml': 'name: Evil\n' },
      { 'src/data/redirects.ts': 'export {}' },
      { 'public/files/a.svg': '<svg/>' },
      { 'src/content/posts/ko/dev/Git/git-rebase.md': null },
      { 'src/content/posts/ko/dev/link.md': { sha: w.github.blob('/etc/passwd'), mode: '120000' } },
    ];
    for (const files of cases) {
      const pull = ready(files);
      assert.equal((await publish(pull.number, pull.head.sha)).json.error.code, 'not_publishable', Object.keys(files)[0]);
      assert.deepEqual((await detail(pull.number)).foreign, Object.keys(files));
    }
    assert.equal(w.github.refs.get('main'), main);
  });
  it('says why GitHub does not merge', async () => {
    const conflict = ready({}, { mergeable: false });
    assert.equal((await publish(conflict.number, conflict.head.sha)).json.error.code, 'not_mergeable');
    assert.equal((await detail(conflict.number)).merge, 'conflict');
    for (const [status, code] of [[405, 'not_mergeable'], [409, 'pull_changed'], [422, 'not_mergeable'], [403, 'github_forbidden'], [429, 'github_rate_limited'], [500, 'github_unavailable']] as const) {
      const pull = ready();
      w.github.fail('PUT', /merge$/, { status });
      const reply = await publish(pull.number, pull.head.sha);
      assert.equal(reply.json.error.code, code);
      assert.ok(!reply.text.includes('SECRET-DETAIL'));
    }
    const closed = ready({}, { state: 'closed' });
    assert.equal((await publish(closed.number, closed.head.sha)).json.error.code, 'pull_closed');
  });
  it('counts when GitHub merged and the answer was lost', async () => {
    const pull = ready();
    w.github.fail('PUT', /merge$/, { status: 502, isLost: true });
    const { status, json } = await publish(pull.number, pull.head.sha);
    assert.deepEqual([status, json.state], [200, 'merged']);
  });
});

describe('the deployment', () => {
  const merged = (at = new Date()): FakePull => {
    const pull = open();
    const sha = w.github.commit([main, pull.head.sha], { [STASH]: w.github.text(pull.head.ref, STASH)! });
    w.github.refs.set('main', sha);
    return Object.assign(pull, { state: 'closed', merged_at: at.toISOString(), merge_commit_sha: sha });
  };
  const state = async (pull: FakePull): Promise<Deployment['state'] | undefined> => (await detail(pull.number)).deployment?.state;

  it('follows the jobs of the merged commit', async () => {
    const pull = merged();
    const sha = pull.merge_commit_sha!;
    assert.equal(await state(pull), 'wait');
    w.github.check(sha, 'scope', 'in_progress');
    assert.equal(await state(pull), 'run');
    w.github.check(sha, 'scope', 'completed', 'success');
    w.github.check(sha, 'approve', 'waiting');
    assert.equal(await state(pull), 'approval');
    w.github.check(sha, 'approve', 'completed', 'skipped');
    w.github.check(sha, 'build', 'in_progress');
    assert.equal(await state(pull), 'run');
    w.github.check(sha, 'build', 'completed', 'success');
    w.github.check(sha, 'deploy', 'completed', 'failure');
    assert.equal(await state(pull), 'failed');
    w.github.check(sha, 'deploy', 'completed', 'success');
    assert.equal(await state(pull), 'live');
  });
  it('is done when a later commit was deployed instead', async () => {
    const pull = merged();
    w.github.check(pull.merge_commit_sha!, 'scope', 'completed', 'cancelled');
    const later = w.github.push('main', { 'package.json': '{"a":1}' });
    w.github.check(later, 'build', 'in_progress');
    assert.equal(await state(pull), 'run');
    w.github.check(later, 'deploy', 'completed', 'success');
    assert.equal(await state(pull), 'live');
  });
  it('is unknown when there should be one and there is none', async () => assert.equal(await state(merged(new Date(Date.now() - 3_600_000))), 'unknown'));
});
