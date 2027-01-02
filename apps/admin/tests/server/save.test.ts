// Saving: what may be written, the rules, the one commit, and what happens when somebody else was there.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import type { ErrorBody, PostToSave, SaveRequest, SaveResult } from '../../server/api.ts';
import { changedLines } from '../../server/lines.ts';
import { isPostPath, isWritable, lookalike } from '../../server/paths.ts';
import { LONG, post, STASH, STASH_BODY, world, type Browser, type World } from './fake.ts';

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
const picture = (width = 20, height = 10): Promise<Buffer> => sharp({ create: { width, height, channels: 3, background: '#48f' } }).withExif({ IFD0: { Make: 'SecretCamera' } }).jpeg().toBuffer();
const image = async (name = 'worktree-list'): Promise<{ name: string; data: string }> => ({ name, data: (await picture()).toString('base64') });

describe('a new post', () => {
  it('becomes one commit, one branch and one pull request', async () => {
    const before = Date.now();
    const { status, result } = await save({ posts: [draft({ body: '![목록](/files/worktree-list.webp)\n' })], images: [await image()] });
    assert.equal(status, 200);
    const pull = w.github.pulls[0]!;
    assert.match(pull.head.ref, /^admin\/git-worktree-[0-9a-f]{8}$/);
    assert.deepEqual([result.pull, result.commit, result.images], [pull.number, pull.head.sha, ['/files/worktree-list.webp']]);
    assert.deepEqual(w.github.commits.get(result.commit)?.parents, [main]);
    assert.deepEqual(w.github.writes(), ['POST /git/blobs', 'POST /git/trees', 'POST /git/commits', 'POST /git/refs', 'POST /pulls']);
    assert.equal(w.github.refs.get('main'), main);
    // The dates are those of the server, in the form of `post:new`.
    const source = w.github.text(result.commit, 'src/content/posts/ko/dev/Git/git-worktree.md')!;
    assert.equal(source, result.posts[0]!.source);
    const [, created = '', updated = ''] = /createdAt: (\S+)\nupdatedAt: (\S+)\n/.exec(source)!;
    assert.equal(created, updated);
    assert.ok(Date.parse(created) >= before && Date.parse(created) <= Date.now());
    assert.ok(source.endsWith('---\n\n![목록](/files/worktree-list.webp)\n'));
    // Everything else is as it was.
    assert.equal(w.github.files(result.commit).size, w.github.files(main).size + 2);
  });

  it('is saved with its translations, which take the tags of the Korean post', async () => {
    const { status, result } = await save({ posts: [draft({ lang: 'en', title: 'Two branches with git worktree', description: 'x '.repeat(60), tags: ['wrong'], body: 'Text.\n' }), draft()] });
    assert.equal(status, 200);
    assert.match(result.posts.find(({ lang }) => lang === 'en')!.source, /tags: \["git", "branch"\]/);
    assert.equal(w.github.pulls[0]!.title, 'docs(post): add dev/Git/git-worktree (ko, en)');
  });

  it('can only be written where posts are', async () => {
    const bad = [
      '../../../package', 'dev/../../x', 'dev/Git/..', './x', '/etc/passwd', 'dev//x', 'dev/Git/', 'dev\\Git\\x', 'dev/Git/x\u0000', 'dev/Git/x\n', '.github/workflows/x', 'dev/.hidden', 'dev/a..b',
      'dev/Git/x.md', 'dev/Git/re\u0301sume', 'dev/\uff27it/x', 'dev/Git/a b', 'dev/Git/a%2e', 'dev/Git/\u202ex', 'dev/Git/\u200bx', 'x'.repeat(201), 'a/b/c/d/e/f/g/h/i', '',
    ];
    for (const path of bad) {
      const { status, error } = await save({ posts: [draft({ path })] });
      assert.deepEqual([status, error.code], [422, 'path_not_allowed'], JSON.stringify(path));
    }
    // Only in case different from what is there: the same file on many computers
    for (const path of ['dev/git/git-worktree', 'Dev/Git/git-worktree', 'dev/Git/Git-Stash']) assert.equal((await save({ posts: [draft({ path })] })).status, 422, path);
    for (const lang of ['../ko', 'fr', 'KO', '']) assert.equal((await save({ posts: [draft({ lang: lang as 'ko' })] })).status, 422, lang);
    for (const name of ['../x', 'A', 'a.webp', 'a/b', 'a\u0000', '', 'a--b']) assert.equal((await save({ images: [{ name, data: 'AAAA' }] })).status, 422, name);
    // Reserved by the wiki itself
    assert.equal((await save({ posts: [draft({ path: 'tags/x' })] })).error.findings?.[0]?.rule, 'place');
    assert.deepEqual(w.github.writes(), []);
  });

  it('must be whole', async () => {
    for (const change of [{ title: '' }, { title: 'a\nb: c' }, { description: ' ' }, { body: ' \n' }, { body: 'a\u0000b' }, { body: 'x'.repeat(400_001) }, { tags: 'git' }, { tags: ['a\nb'] }, { body: 5 }]) {
      assert.equal((await save({ posts: [draft(change as object)] })).status, 400, JSON.stringify(change).slice(0, 40));
    }
    for (const request of [{ posts: [] }, { posts: [draft(), draft()] }, { base: 'main' }, { pull: -1 }, { base: '0'.repeat(40) }]) assert.equal((await save(request)).status, 400, JSON.stringify(request).slice(0, 40));
  });
});

describe('a published post', () => {
  it('keeps its creation date and gets a new date of change', async () => {
    const { result } = await save({ posts: [stash()] });
    const { source } = result.posts[0]!;
    assert.match(source, /createdAt: 2024-03-01T00:00:00.000Z/);
    assert.ok(Date.parse(/updatedAt: (\S+)/.exec(source)![1]!) > Date.now() - 60_000);
    assert.ok(result.warnings.some(({ rule, severity }) => rule === 'code-language' && severity === 'warning'), 'an old line is no error');
  });
  it('keeps the date when no reader would notice the change', async () => {
    const { result } = await save({ posts: [stash({ title: 'Git stash 쓰는 법', body: STASH_BODY })] });
    assert.match(result.posts[0]!.source, /title: "Git stash 쓰는 법"\n[\s\S]*updatedAt: 2024-03-01T00:00:00.000Z/);
  });
  it('is not saved without a change', async () => assert.equal((await save({ posts: [stash({ body: STASH_BODY })] })).error.code, 'nothing_changed'));
});

describe('the rules for posts', () => {
  const SECRET = 'hT7kq29Zbw';
  const leaky = draft({ body: `설정이다.\n\n\`\`\`yaml\nname: a\npassword: "${SECRET}"\n\`\`\`\n` });

  it('stop a secret before GitHub hears of it', async () => {
    const { status, error, text } = await save({ posts: [leaky], withErrors: true });
    assert.deepEqual([status, error.code], [422, 'check_failed']);
    const finding = error.findings!.find(({ rule }) => rule === 'secret')!;
    assert.deepEqual([finding.path, finding.lang, finding.bodyLine], [leaky.path, 'ko', 5]);
    assert.ok(finding.id && !text.includes(SECRET));
    assert.ok(!w.github.requests.some(({ body }) => body.includes(SECRET)), 'it was sent');
    assert.ok(!JSON.stringify(w.logs).includes(SECRET));
    assert.deepEqual(w.github.writes(), []);
  });
  it('let the owner say that it is none, for this line only', async () => {
    const id = (await save({ posts: [leaky] })).error.findings!.find(({ rule }) => rule === 'secret')!.id!;
    const other = draft({ body: leaky.body.replace(SECRET, 'another8Value7') });
    assert.equal((await save({ posts: [other], accepted: [id] })).status, 422);
    const { status, result } = await save({ posts: [leaky], accepted: [id] });
    assert.equal(status, 200);
    assert.match(result.posts[0]!.source, /\n\n<!-- post-check-allow: secret -->\n```yaml\n/);
  });
  it('do not let a secret through in the title', async () => {
    const posts = [draft({ title: `password: ${SECRET}` })];
    const { error } = await save({ posts });
    const finding = error.findings!.find(({ rule }) => rule === 'secret')!;
    assert.equal(finding.id, undefined, 'there is no place for a mark');
    assert.equal((await save({ posts, withErrors: true })).status, 422);
  });
  it('stop a broken link, unless the owner wants to go on later', async () => {
    const posts = [draft({ body: '[없는 글](/ko/dev/Git/git-rebse)\n' })];
    const { status, error } = await save({ posts });
    assert.equal(status, 422);
    assert.deepEqual(error.findings!.map(({ rule, bodyLine }) => [rule, bodyLine]), [['broken-link', 1]]);
    assert.equal((await save({ posts, withErrors: true })).status, 200);
  });
});

describe('images', () => {
  it('are made anew as WebP, without EXIF', async () => {
    const { result } = await save({ images: [await image('from-phone')] });
    const data = w.github.blobs.get(w.github.files(result.commit).get('public/files/from-phone.webp')!.sha)!;
    const meta = await sharp(data).metadata();
    assert.deepEqual([meta.format, meta.width, meta.exif], ['webp', 20, undefined]);
    assert.ok(!data.includes('SecretCamera'));
  });
  it('are judged by their content', async () => {
    const png = await sharp(await picture()).png().toBuffer();
    // Two pictures that differ: equal ones become a single frame.
    const frames = await sharp(Buffer.concat([Buffer.alloc(8 * 8 * 3, 7), Buffer.alloc(8 * 8 * 3, 200)]), { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } }).gif().toBuffer();
    // 30,000 x 30,000 pixels in a few bytes of header
    const bomb = Buffer.from(png);
    bomb.writeUInt32BE(30_000, 16);
    bomb.writeUInt32BE(30_000, 20);
    const large = await sharp({ create: { width: 8000, height: 6000, channels: 3, background: '#fff' } }).png().toBuffer();
    assert.equal((await sharp(frames).metadata()).pages, 2);
    const cases: [Buffer, string][] = [
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>'), 'type'],
      [Buffer.from('%PDF-1.7 something'), 'type'],
      [Buffer.from('<script>alert(1)</script>'), 'type'],
      [Buffer.concat([Buffer.from('RIFF\x10\0\0\0WEBP', 'latin1'), Buffer.from('<script>')]), 'broken'],
      [png.subarray(0, 60), 'broken'],
      [bomb, 'broken'],
      [large, 'pixels'],
      [frames, 'animated'],
    ];
    for (const [data, reason] of cases) {
      const { status, error } = await save({ images: [{ name: 'x', data: data.toString('base64') }] });
      assert.deepEqual([status, error?.code], [422, 'image_invalid'], `${reason}: ${data.length} bytes`);
      // Which of the two the library notices first does not matter.
      if (data !== bomb) assert.equal(error.reason, reason);
    }
    assert.deepEqual(w.github.writes(), []);
  });
  it('do not replace one that another post may show', async () => {
    assert.equal((await save({ images: [await image('used')] })).error.code, 'image_exists');
    const first = await save({ images: [await image('mine')] });
    const again = await save({ base: first.result.commit, pull: first.result.pull, posts: [draft({ body: '더 썼다.\n' })], images: [{ name: 'mine', data: (await picture(30)).toString('base64') }] });
    assert.equal(again.status, 200);
  });
});

describe('more for a pull request', () => {
  const open = async (): Promise<SaveResult> => (await save({ posts: [stash()] })).result;

  it('goes on top of its branch', async () => {
    const first = await open();
    const { status, result } = await save({ base: first.commit, pull: first.pull, posts: [stash({ body: `${STASH_BODY}더 썼다.\n` })] });
    assert.deepEqual([status, result.pull, w.github.pulls.length], [200, first.pull, 1]);
    assert.deepEqual(w.github.commits.get(result.commit)?.parents, [first.commit]);
    assert.equal(w.github.pulls[0]!.head.sha, result.commit);
  });
  it('is the only way while the post has one', async () => {
    const first = await open();
    const { error } = await save({ posts: [stash({ lang: 'en', title: 'How to use git stash', body: 'New.\n' })] });
    assert.deepEqual([error.code, error.pull], ['pull_exists', first.pull]);
  });
  it('is refused for pull requests that are not of the admin', async () => {
    const head = w.github.commit([main], { [STASH]: post('x', 'y\n') });
    const strangers = [
      w.github.addPull('feature/x', head),
      w.github.addPull('admin/from-a-fork', head, { head: { ref: 'admin/from-a-fork', sha: head, repo: { full_name: 'somebody/dev-wiki' } } }),
      w.github.addPull('admin/by-somebody', head, { user: { id: 5 } }),
      w.github.addPull('admin/to-another-branch', head, { base: { ref: 'release' } }),
    ];
    for (const { number } of strangers) {
      assert.equal((await save({ base: head, pull: number, posts: [stash()] })).status, 404);
      assert.equal((await owner.ask(`/api/pulls/${number}`)).status, 404);
    }
    assert.deepEqual((await owner.ask('/api/pulls')).json, { pulls: [] });
  });
  it('is refused when the branch holds something else than posts and images', async () => {
    const head = w.github.commit([main], { [STASH]: post('x', 'y\n'), '.github/workflows/ci.yml': 'name: Evil\n' });
    const { number } = w.github.addPull('admin/workflow', head);
    assert.equal((await save({ base: head, pull: number, posts: [stash()] })).error.code, 'not_publishable');
  });
  it('is refused after it was closed', async () => {
    const first = await open();
    w.github.pulls[0]!.state = 'closed';
    assert.equal((await save({ base: first.commit, pull: first.pull, posts: [stash({ body: 'x\n' })] })).error.code, 'pull_closed');
  });
});

describe('changes of somebody else', () => {
  it('on the main branch are not written over', async () => {
    const base = main;
    const theirs = post('Git stash 사용법', '다른 곳에서 고쳤다.\n');
    const now = w.github.push('main', { [STASH]: theirs });
    const { status, error } = await save({ base, posts: [stash()] });
    assert.deepEqual([status, error.code], [409, 'conflict']);
    assert.deepEqual(error.conflicts, [{ lang: 'ko', path: 'dev/Git/git-stash', where: 'main', commit: now, theirs }]);
    assert.deepEqual(w.github.writes(), []);
    assert.equal((await save({ base: now, posts: [stash({ body: '둘을 합쳤다.\n' })] })).status, 200);
  });
  it('to other posts are no conflict, and stay', async () => {
    const base = main;
    w.github.push('main', { 'src/content/posts/ko/dev/Git/git-rebase.md': post('Git rebase 사용법', '새 본문이다.\n') });
    const { status, result } = await save({ base, posts: [stash()] });
    assert.equal(status, 200);
    assert.match(w.github.text(result.commit, 'src/content/posts/ko/dev/Git/git-rebase.md')!, /새 본문/);
  });
  it('that took the same new name are a conflict', async () => {
    const base = main;
    const file = 'src/content/posts/ko/dev/Git/git-worktree.md';
    w.github.push('main', { [file]: post('a', 'b\n') });
    assert.equal((await save({ base })).error.code, 'conflict');
  });
  it('in the pull request are not written over', async () => {
    const first = (await save({ posts: [stash()] })).result;
    const now = w.github.push(w.github.pulls[0]!.head.ref, { [STASH]: post('Git stash 사용법', 'GitHub에서 고쳤다.\n') });
    const { error } = await save({ base: first.commit, pull: first.pull, posts: [stash({ body: 'x\n' })] });
    assert.deepEqual([error.conflicts?.[0]?.where, error.conflicts?.[0]?.commit], ['pull', now]);
  });
  it('on the main branch under a pull request are merged once they were seen', async () => {
    const posts = [stash(), stash({ lang: 'en', title: 'How to use git stash', description: 'x '.repeat(60), body: 'Mine in English.\n' })];
    const first = (await save({ posts })).result;
    const now = w.github.push('main', { [STASH]: post('Git stash 사용법', '메인에서 고쳤다.\n'), 'src/content/posts/ko/dev/Git/git-rebase.md': post('Git rebase 사용법', '또 고쳤다.\n') });
    const request = { base: first.commit, pull: first.pull, posts: [stash({ body: '둘을 합쳤다.\n' })] };
    const { error } = await save(request);
    assert.deepEqual([error.code, error.conflicts?.[0]?.where, error.conflicts?.[0]?.commit], ['conflict', 'main', now]);
    const { status, result } = await save({ ...request, merged: now });
    assert.equal(status, 200);
    assert.deepEqual(w.github.commits.get(result.commit)?.parents, [first.commit, now]);
    assert.match(w.github.text(result.commit, STASH)!, /둘을 합쳤다/);
    assert.match(w.github.text(result.commit, 'src/content/posts/en/dev/Git/git-stash.md')!, /Mine in English/);
    assert.match(w.github.text(result.commit, 'src/content/posts/ko/dev/Git/git-rebase.md')!, /또 고쳤다/);
  });
});

describe('at the same time', () => {
  it('one post is saved once', async () => {
    const replies = await Promise.all([save({}), save({}), save({})]);
    assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409, 409]);
    assert.deepEqual([...new Set(replies.flatMap(({ error }) => error?.code ?? []))], ['pull_exists']);
    assert.equal(w.github.pulls.length, 1);
  });
  it('one of two saves into a pull request wins, and the other hears of it', async () => {
    const first = (await save({ posts: [stash()] })).result;
    const again = (body: string): ReturnType<typeof save> => save({ base: first.commit, pull: first.pull, posts: [stash({ body })] });
    const replies = await Promise.all([again('하나다.\n'), again('둘이다.\n')]);
    assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(replies.find(({ status }) => status === 409)?.error.code, 'conflict');
  });
  it('a push from outside is never forced away', async () => {
    const first = (await save({ posts: [stash()] })).result;
    // GitHub has moved on between the look and the push.
    w.github.fail('PATCH', /git\/refs/, { status: 422 });
    const { error } = await save({ base: first.commit, pull: first.pull, posts: [stash({ body: 'x\n' })] });
    assert.equal(error.code, 'pull_changed');
    assert.ok(w.github.requests.filter(({ method }) => method === 'PATCH').every(({ body }) => body.includes('"force":false')));
  });
});

describe('the parts', () => {
  it('know what may be written', () => {
    for (const file of ['src/content/posts/ko/dev/Claude-Code-완전-가이드/java-1.8-람다.md', 'public/files/a-1.webp']) assert.equal(isWritable(file), true, file);
    for (const file of ['src/content/posts/ko.md', 'src/content/posts/ko/.md', 'src/content/posts/xx/a.md', 'src/content/posts/ko/a.mdx', 'public/files/a.png', 'public/files/b/a.webp', 'public/a.webp', 'src/content/posts/ko/../../../x.md', 'package.json']) {
      assert.equal(isWritable(file), false, file);
    }
    assert.equal(isPostPath('dev/Kafka/consumer-lag'), true);
    assert.equal(lookalike('a/B/c', ['a/b/x']), 'a/b');
    assert.equal(lookalike('a/b/c', ['a/b/x', 'a/b/c']), undefined);
  });
  it('find the lines that a change wrote', () => {
    const lines = (a: string, b: string): number[] => [...changedLines(a, b)];
    assert.deepEqual(lines('a\nb\nc', 'a\nb\nc'), []);
    assert.deepEqual(lines('a\nb\nc', 'a\nx\nc'), [2]);
    assert.deepEqual(lines('a\nb\nc\nd', 'a\nc\nnew\nd\nend'), [3, 5]);
    assert.deepEqual(lines('', 'a\nb'), [1, 2]);
    assert.deepEqual(lines('a\nb', ''), [1]);
    assert.equal(changedLines('x\n'.repeat(5000), 'y\n'.repeat(5000)).size, 5000);
  });
});
