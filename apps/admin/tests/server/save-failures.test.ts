// Saving while GitHub stumbles: nothing half done stays behind, and nothing that was done is forgotten.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import type { ErrorBody, PostToSave, SaveRequest, SaveResult } from '../../server/api.ts';
import { LONG, STASH_BODY, world, type Browser, type World } from './fake.ts';

let w: World;
let owner: Browser;
let main = '';
before(async () => {
  w = await world();
  owner = await w.owner();
  main = w.github.refs.get('main')!;
});
after(() => w.close());
beforeEach(() => {
  w.github.faults = [];
  w.github.pulls.length = 0;
  w.github.requests.length = 0;
  for (const ref of [...w.github.refs.keys()]) if (ref !== 'main') w.github.refs.delete(ref);
  w.github.refs.set('main', main);
});

const draft = (change: Partial<PostToSave> = {}): PostToSave => ({
  lang: 'ko', path: 'dev/Git/git-worktree', title: 'git worktree로 브랜치 두 개 열기', description: LONG, tags: ['git', 'branch'], body: '본문이다. [stash](/ko/dev/Git/git-stash)와 다르다.\n', ...change,
});
const stash = (change: Partial<PostToSave> = {}): PostToSave => draft({ path: 'dev/Git/git-stash', title: 'Git stash 사용법', tags: ['git'], body: STASH_BODY.replace('첫 문단', '고친 첫 문단'), ...change });
/** Each answer with its status, as the screens see it */
async function save(request: Partial<SaveRequest>, who = owner): Promise<{ status: number; result: SaveResult; error: ErrorBody['error']; text: string }> {
  const { status, json, text } = await who.post('/api/saves', { base: main, posts: [draft()], ...request });
  return { status, result: json, error: json?.error, text };
}
const picture = (width = 20, height = 10): Promise<Buffer> => sharp({ create: { width, height, channels: 3, background: '#48f' } }).jpeg().toBuffer();
const image = async (name = 'worktree-list'): Promise<{ name: string; data: string }> => ({ name, data: (await picture()).toString('base64') });

describe('when GitHub fails', () => {
  const codes: [number, string][] = [[403, 'github_forbidden'], [409, 'github_rejected'], [422, 'github_rejected'], [429, 'github_rate_limited'], [500, 'github_unavailable'], [503, 'github_unavailable']];
  for (const [address, name] of [[/git\/blobs/, 'an image'], [/git\/trees/, 'the files'], [/git\/commits/, 'the commit'], [/git\/refs/, 'the branch'], [/\/pulls$/, 'the pull request']] as const) {
    it(`at ${name}, nothing half done is left behind`, async () => {
      const images = [await image()];
      for (const [status, code] of codes) {
        w.github.fail('POST', address, { status });
        const reply = await save({ images });
        assert.deepEqual([reply.status, reply.error.code], [503, code], String(status));
        assert.ok(!reply.text.includes('SECRET-DETAIL'));
        assert.equal(w.github.pulls.length, 0);
        if (status < 500) assert.deepEqual([...w.github.refs.keys()], ['main']);
      }
      assert.equal((await save({ images })).status, 200);
    });
  }
  it('to answer although it did the work, the save still counts', async () => {
    w.github.fail('POST', /git\/refs/, { status: 502, isLost: true });
    w.github.fail('POST', /\/pulls$/, { status: 200, isLost: true, hangs: true });
    const { status, result } = await save({ posts: [stash()] });
    assert.deepEqual([status, w.github.pulls.length], [200, 1]);
    w.github.fail('PATCH', /git\/refs/, { status: 500, isLost: true });
    const again = await save({ base: result.commit, pull: result.pull, posts: [stash({ body: '더.\n' })] });
    assert.deepEqual([again.status, again.result.commit], [200, w.github.pulls[0]!.head.sha]);
  });
  it('to know the token, it is renewed and the save goes on', async () => {
    w.github.fail('POST', /git\/trees/, { status: 401 });
    assert.equal((await save({})).status, 200);
  });
  it('to answer at all, the owner hears of it in time', async () => {
    w.github.fail('POST', /git\/trees/, { status: 200, hangs: true });
    assert.equal((await save({})).error.code, 'github_timeout');
  });
});
