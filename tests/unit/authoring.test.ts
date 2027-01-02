import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { checkPosts, type CheckOptions } from '../../scripts/authoring/check.ts';
import { findPosts, relatedCandidates } from '../../scripts/authoring/find.ts';
import { analyze } from '../../scripts/authoring/markdown.ts';
import { createPost, frontmatterOf } from '../../scripts/authoring/new.ts';
import { address, findPost, loadPosts, openRepo, parseRef, type Repo } from '../../scripts/authoring/repo.ts';
import { findLeaks } from '../../scripts/authoring/secrets.ts';
import { similarTag, titleWarnings } from '../../scripts/authoring/text-rules.ts';
import { touchPosts } from '../../scripts/authoring/touch.ts';
import { bareCode, checkTranslations } from '../../scripts/authoring/translations.ts';

const OLD = new Date('2024-03-01T00:00:00.000Z');
const NOW = new Date('2025-01-01T00:00:00.000Z');
const folders: string[] = [];
after(() => folders.forEach((f) => fs.rmSync(f, { recursive: true, force: true })));

interface Fields {
  title?: string;
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
  tags?: string[];
  draft?: boolean;
}
const source = (body = 'Text.\n', fields: Fields = {}) =>
  frontmatterOf({ title: 'A title', description: '설명'.repeat(35), createdAt: OLD, updatedAt: OLD, tags: [], ...fields }) + `\n${body}`;

function write(repo: Repo, file: string, content: string | Buffer): void {
  const absolute = path.join(repo.root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, content);
}
const post = (name: string) => `src/content/posts/${name}.md`;

/** A repository of its own, with the files committed as `origin/main` */
function setup(files: Record<string, string> = {}): Repo {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-authoring-'));
  folders.push(root);
  const repo = openRepo(root, undefined);
  for (const [file, content] of Object.entries(files)) write(repo, file, content);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return repo;
}

async function check(repo: Repo, options: CheckOptions = {}) {
  const report = await checkPosts(repo, { now: NOW, ...options });
  const of = (severity: string) => report.findings.filter((f) => f.severity === severity).map((f) => `${f.rule}:${f.line}`);
  return { ...report, errors: of('error'), warnings: of('warning') };
}
/** The errors and warnings of one new post with this body. Its frontmatter has 7 lines and a blank one. */
async function body(text: string, files: Record<string, string> = {}) {
  const repo = setup(files);
  write(repo, post('ko/dev/new'), source(text, { updatedAt: OLD }));
  return check(repo);
}
const rules = (list: string[]) => list.map((e) => e.split(':')[0]);

describe('post:check', () => {
  it('passes a good post', async () => {
    const found = await body('## Part\n\n[self](#part) [other](/ko/dev/a#%EC%A0%9C%EB%AA%A9) ![A diagram of the flow](/files/a.png)\n\n```sh\nls\n```\n', {
      [post('ko/dev/a')]: source('## 제목\n'),
      'public/files/a.png': 'x',
    });
    assert.deepEqual([found.errors, found.warnings, found.checked], [[], [], 1]);
  });

  it('takes the changes from a caller instead of git', async () => {
    const file = post('ko/dev/a');
    const text = source('[a](/ko/dev/nothing)\n');
    // For git there is nothing new here.
    const repo = setup({ [file]: text, [post('ko/dev/b')]: text });
    assert.equal((await check(repo)).checked, 0);
    const found = await check(repo, { changes: new Map([[file, { status: 'added', before: undefined, lines: 'all', base: undefined }]]) });
    assert.deepEqual([found.errors, found.checked], [['broken-link:9'], 1]);
  });

  it('names file and line of broken links, anchors and images', async () => {
    const found = await body('[a](/ko/dev/nothing)\n[b](/ko/dev/a#nope)\n[c](other.md)\n![A picture of it](/files/none.png)\n<a href="/ko/dev/A">x</a>\n', {
      [post('ko/dev/a')]: source(),
    });
    assert.deepEqual(found.errors, ['broken-link:9', 'broken-anchor:10', 'broken-link:11', 'missing-image:12', 'broken-link:13']);
    assert.equal(found.findings[0]?.file, post('ko/dev/new'));
    assert.match(found.findings[4]?.message ?? '', /did you mean \/ko\/dev\/a\?/);
  });

  it('knows categories, tags, redirects and footnotes, but not drafts', async () => {
    const found = await body('[a](/ko/dev) [b](/ko/tags/t) [c](/en/book) [d](#fn-1) x[^1]\n[e](/ko/dev/draft)\n\n[^1]: note\n', {
      [post('ko/dev/a')]: source('', { tags: ['t'] }),
      [post('ko/dev/draft')]: source('', { draft: true }),
    });
    assert.deepEqual(found.errors, ['broken-link:10']);
    assert.match(found.findings.find((f) => f.severity === 'error')?.message ?? '', /draft/);
  });

  it('finds h1, Wiki.js syntax, fences and alt text', async () => {
    const found = await body('# Title\n\n> note\n{.is-info}\n\n```\nx\n```\n\n![image](/files/a.png)\n\n`{.is-info}`\n\n```js\nopen\n', {
      'public/files/a.png': 'x',
    });
    assert.deepEqual(found.errors, ['h1:9', 'wiki-syntax:12', 'code-language:14', 'image-alt:18', 'code-fence:22']);
  });

  it('knows {.links-list} below a list of links only', async () => {
    assert.deepEqual((await body('- [Title*note*](https://x.dev)\n{.links-list}\n')).errors, []);
    assert.deepEqual((await body('Text\n{.links-list}\n')).errors, ['wiki-syntax:10']);
  });

  it('wants a display name for a new category', async () => {
    const files = { [post('ko/dev/Kotlin/a')]: source(), [post('ko/dev/some-tool/a')]: source(), [post('ja/study/etc/a')]: source() };
    const repo = setup();
    for (const [file, content] of Object.entries(files)) write(repo, file, content);
    const { findings } = await check(repo);
    assert.deepEqual(findings.filter((f) => f.rule === 'category-name').map((f) => /"([^"]+)"/.exec(f.message)?.[1]).sort(), ['dev/some-tool', 'study/etc']);
  });

  it('parses diagrams', async () => {
    const found = await body('```mermaid\nflowchart TD\n  A -->\n```\n');
    assert.deepEqual(rules(found.errors), ['mermaid']);
  });

  it('wants small images with ASCII names, also unused ones', async () => {
    const repo = setup();
    write(repo, 'public/files/big.png', Buffer.alloc(501 * 1024));
    write(repo, 'public/files/그림.png', 'x');
    write(repo, post('ko/dev/new'), source('![A picture of it](/files/그림.png)\n'));
    assert.deepEqual(rules((await check(repo)).errors).sort(), ['image-name', 'image-size']);
  });

  it('checks frontmatter and dates', async () => {
    const repo = setup();
    write(repo, post('ko/a'), source('', { createdAt: NOW, updatedAt: OLD }));
    write(repo, post('ko/b'), source('', { updatedAt: new Date('2026-01-01T00:00:00Z') }));
    write(repo, post('ko/c'), source().replace('tags: []', 'tags: [Java]\ncategory: x'));
    write(repo, post('ko/d'), 'no frontmatter\n');
    write(repo, post('ko/tags/e'), source());
    write(repo, 'src/content/posts/readme.md', 'x');
    const found = await check(repo);
    assert.deepEqual(
      found.findings.filter((f) => f.severity === 'error').map((f) => `${f.file.replace('src/content/posts/', '')} ${f.rule}`),
      ['ko/a.md frontmatter', 'ko/b.md date', 'ko/c.md frontmatter', 'ko/c.md frontmatter', 'ko/d.md frontmatter', 'ko/tags/e.md place', 'readme.md place'],
    );
  });

  it('does not quote a broken frontmatter', async () => {
    const found = await body('', { [post('ko/x')]: '---\ntitle: "open\npassword: hunter2hunter\n---\n' });
    assert.ok(!JSON.stringify((await check(setup({ [post('ko/x')]: '---\ntitle: a: hunter2hunter\n---\n' }), { all: true })).findings).includes('hunter2'));
    assert.deepEqual(found.errors, []);
  });

  it('does not want a new updatedAt when only the language of a code block is named', async () => {
    const fence = (info: string, code: string) => source('```' + info + '\n' + code + '\n```\n');
    const repo = setup({ [post('ko/a')]: fence('', 'ls'), [post('ko/b')]: fence('', 'ls') });
    write(repo, post('ko/a'), fence('sh', 'ls'));
    write(repo, post('ko/b'), fence('sh', 'ls -l'));
    const found = await check(repo);
    assert.deepEqual(found.errors, ['updated-missing:5']);
    assert.ok(found.findings.find((x) => x.rule === 'updated-missing')?.file.endsWith('ko/b.md'));
  });

  it('lets updatedAt stay for a minor repair, but never a changed createdAt', async () => {
    const repo = setup({ [post('ko/a')]: source('Txet.\n'), [post('ko/b')]: source() });
    write(repo, post('ko/a'), source('Text.\n'));
    write(repo, post('ko/b'), source('Text.\n', { createdAt: new Date('2024-02-01T00:00:00Z') }));
    assert.deepEqual((await check(repo, { minor: true })).errors, ['created-changed:4']);
  });

  it('keeps createdAt and wants a new updatedAt for a changed body', async () => {
    const repo = setup({ [post('ko/a')]: source(), [post('ko/b')]: source(), [post('ko/c')]: source('[x](/ko/a)\n') });
    write(repo, post('ko/a'), source('Other text.\n'));
    write(repo, post('ko/b'), source('Text.\n', { createdAt: new Date('2024-02-01T00:00:00Z') }));
    write(repo, post('ko/c'), source('[x](/ko/b)\n'));
    const found = await check(repo);
    assert.deepEqual(found.errors, ['updated-missing:5', 'created-changed:4']);
    assert.equal(found.checked, 3);
    touchPosts(repo, ['a'], NOW);
    assert.deepEqual((await check(repo)).errors, ['created-changed:4']);
  });

  it('does not block old content that nobody touched', async () => {
    const old = '# Old\n\n```\nx\n```\n![](/files/a.png)\n';
    const repo = setup({ [post('ko/a')]: source(old), 'public/files/a.png': 'x' });
    assert.deepEqual((await check(repo, { all: true })).errors, []);
    write(repo, post('ko/a'), source(`${old}\n\`\`\`\nnew\n\`\`\`\n`, { updatedAt: NOW }));
    const found = await check(repo);
    assert.deepEqual(found.errors, ['code-language:16']);
    assert.deepEqual(rules(found.warnings), ['h1', 'code-language', 'image-alt']);
  });

  it('reports links that a removed or renamed post leaves behind', async () => {
    const repo = setup({ [post('ko/a')]: source('A post that moves.\n'), [post('ko/b')]: source('[a](/ko/a)\n') });
    fs.renameSync(path.join(repo.root, post('ko/a')), path.join(repo.root, post('ko/z')));
    const found = await check(repo);
    assert.ok(found.findings.some((f) => f.file === post('ko/b') && f.rule === 'broken-link' && f.severity === 'error'));
    assert.ok(found.warnings.includes('removed-address:1'));
  });

  it('takes paths, and needs the base only without them', async () => {
    const repo = setup({ [post('ko/dev/a')]: source(), [post('en/dev/a')]: source() });
    assert.equal((await check(repo, { paths: ['dev/a'] })).checked, 2);
    assert.equal((await check(repo, { paths: ['ko/dev/a'] })).checked, 1);
    assert.equal((await check(repo, { paths: ['src/content/posts/en'] })).checked, 1);
    await assert.rejects(check(repo, { paths: ['dev/x'] }), /no such post/);
    await assert.rejects(check(repo, { base: 'origin/nothing' }), /git fetch/);
    assert.match((await check(repo, { base: 'origin/nothing', all: true })).note ?? '', /not checked/);
  });

  it('reports secrets without printing them, unless a comment allows the block', async () => {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    const found = await body(`token ${token}\n\n<!-- post-check-allow: secret -->\n\`\`\`sh\nexport T=${token}\n\`\`\`\n\nhttps://git.navercorp.com/x\n`);
    assert.deepEqual(found.errors, ['secret:9', 'internal:16']);
    const all = JSON.stringify(found.findings);
    assert.ok(!all.includes('a1B2') && !all.includes('navercorp.com'));
  });

  it('warns about length, tags, first mention and language of links', async () => {
    const repo = setup({
      [post('ko/dev/a')]: source('', { tags: ['claude-code'] }),
      [post('en/dev/a')]: source(),
      [post('en/dev/b')]: source(),
    });
    write(repo, post('ko/dev/new'), source('Kafka lag is here.\n\nSee [Kafka lag](/ko/dev/a).\n', { title: '가'.repeat(46), tags: ['claudecode'] }));
    write(repo, post('en/dev/b'), source('[a](/ko/dev/a)\n', { updatedAt: NOW, description: 'x'.repeat(120) }));
    const found = await check(repo);
    assert.deepEqual(found.errors, []);
    assert.deepEqual(rules(found.warnings), ['link-language', 'length', 'similar-tag', 'first-mention']);
  });
});

describe('leaks', () => {
  const found = (text: string) => findLeaks(text).map((l) => l.rule);
  it('are keys, tokens and passwords', () => {
    for (const text of [
      '-----BEGIN OPENSSH PRIVATE KEY-----',
      'AKIAQ3EGRIZ7K2M9XW1P',
      `github_pat_${'A1'.repeat(30)}`,
      `xoxb-1234567890-${'aB3'.repeat(5)}`,
      'mongodb://admin:S3cr9tPw0q@db.example.com/x',
      'password: "Zk39!qpLm2"',
      'API_KEY=9f8a7b6c5d4e3f2a',
      '"client_secret": "a8Fk2LpQ9sXc"',
    ]) {
      assert.deepEqual(found(text), ['secret'], text);
    }
  });
  it('are not examples, variables or code', () => {
    for (const text of [
      'AKIAIOSFODNN7EXAMPLE',
      'password: ${DB_PASSWORD}',
      'password=<your-password>',
      'mongodb://user:password@localhost:27017',
      'redis://:$REDIS_PASS@host',
      'const token = await getToken(user);',
      'token: config.auth.token2',
      'password: str',
      'secret: my-app-secret',
      'apiKey = process.env.API_KEY_V2',
      'token_endpoint: https://a.example.com/oauth2/token',
      'curl -H "Authorization: Bearer $TOKEN"',
      'max_tokens: 4096',
    ]) {
      assert.deepEqual(found(text), [], text);
    }
  });
  it('are internal hosts; private addresses are only a warning', () => {
    assert.deepEqual(found('http://jira.team.corp/x'), ['internal']);
    assert.deepEqual(found('api.yanolja.in'), ['internal']);
    assert.deepEqual(found('http://192.168.0.1:8080'), ['private-ip']);
    assert.deepEqual(found('10.0.0.0/8 http://a.svc.cluster.local http://host.docker.internal'), []);
  });
});

describe('markdown', () => {
  it('has the heading ids of the site and counts lines from the file', () => {
    const md = analyze('## 1. `uri()` 설정, **A**\n## A\n## A\n<div id="x"></div>\n', 10);
    assert.deepEqual([...md.anchors], ['1-uri-설정-a', 'a', 'a-1', 'x']);
    assert.equal(md.headings[0]?.line, 11);
  });
});

describe('text rules', () => {
  it('measures by language', () => {
    assert.equal(titleWarnings('a'.repeat(60), 'b'.repeat(130), 'en').length, 0);
    assert.equal(titleWarnings('가'.repeat(60), '가'.repeat(130), 'ko').length, 2);
  });
  it('finds the tag that was meant', () => {
    const tags = new Map([['claude-code', 9], ['context', 3], ['java', 5], ['coroutine', 4]]);
    assert.equal(similarTag('claudecode', 0, tags), 'claude-code');
    assert.equal(similarTag('coroutines', 2, tags), 'coroutine');
    assert.equal(similarTag('context7', 0, tags), undefined);
    assert.equal(similarTag('lava', 0, tags), undefined);
  });
});

describe('post:new and post:touch', () => {
  const files = { [post('ko/dev/Nodejs/a')]: source('', { tags: ['nodejs'] }) };
  const wanted = { lang: 'ko' as const, title: 'T "quoted"', description: 'D: #', now: NOW };

  it('writes a post that passes the check, and its translation', async () => {
    const repo = setup(files);
    const made = createPost(repo, { ...wanted, path: 'dev/Nodejs/b', tags: ['node-js'] });
    assert.equal(made.file, post('ko/dev/Nodejs/b'));
    assert.ok(made.warnings.some((w) => w.includes('close to "nodejs"')));
    const en = createPost(repo, { ...wanted, path: 'dev/Nodejs/a', lang: 'en' });
    assert.deepEqual(en.tags, ['nodejs']);
    assert.equal(en.translationOf, post('ko/dev/Nodejs/a'));
    assert.deepEqual((await check(repo)).errors, []);
    assert.equal(findPost(repo, loadPosts(repo), 'dev/Nodejs/b').post.title, 'T "quoted"');
  });

  it('refuses a taken, reserved or differently spelled address', () => {
    const repo = setup(files);
    for (const [name, why] of [
      ['dev/Nodejs/a', /exists already/],
      ['dev/nodejs/b', /write it as dev\/Nodejs/],
      ['dev/Nodejs/A', /write it as dev\/Nodejs\/a/],
      ['tags/x', /reserved/],
      ['home', /reserved/],
      ['projects', /redirected/],
      ['dev/a b', /not a usable path/],
      ['../x', /not a usable path/],
    ] as const) {
      assert.throws(() => createPost(repo, { ...wanted, path: name }), why, name);
    }
  });

  it('warns about a new category and names similar ones', () => {
    const made = createPost(setup(files), { ...wanted, path: 'dev/node/x' });
    assert.ok(made.warnings.some((w) => w.includes('new category "dev/node"') && w.includes('dev/Nodejs')));
  });

  it('changes only updatedAt, and nothing when one path is wrong', () => {
    const repo = setup(files);
    const read = () => fs.readFileSync(path.join(repo.root, post('ko/dev/Nodejs/a')), 'utf8');
    const before = read();
    assert.throws(() => touchPosts(repo, ['dev/Nodejs/a', 'dev/x'], NOW), /no such post/);
    assert.equal(read(), before);
    touchPosts(repo, [post('ko/dev/Nodejs/a')], NOW);
    assert.equal(read(), before.replace(`updatedAt: ${OLD.toISOString()}`, `updatedAt: ${NOW.toISOString()}`));
  });
});

describe('post:find', () => {
  const repo = () =>
    setup({
      [post('ko/dev/a')]: source('nginx 설정\n', { title: 'Nginx rate limit', tags: ['nginx', 'rate'] }),
      [post('en/dev/a')]: source('', { title: 'Rate limiting' }),
      [post('ko/dev/b')]: source('About nginx.\n', { tags: ['nginx', 'rate'] }),
      [post('ko/tips/c')]: source('[a](/ko/dev/a)\n'),
      ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [post(`ko/x${i}/y`), source()])),
    });

  it('gives one hit per post, the best first, also with particles', () => {
    const hits = findPosts(loadPosts(repo()), 'nginx를 limit');
    assert.deepEqual(hits.map((h) => h.path), ['dev/a', 'dev/b']);
    assert.deepEqual(hits[0]?.languages, ['ko', 'en']);
    assert.equal(hits[0]?.lang, 'ko');
  });

  it('lists candidates for a post', () => {
    const at = repo();
    const posts = loadPosts(at);
    const found = relatedCandidates(posts, findPost(at, posts, 'dev/a'));
    assert.deepEqual(found.backlinks.map((p) => p.path), ['tips/c']);
    assert.deepEqual(found.related.map((p) => p.path), ['dev/b']);
  });

  it('names the address of the live site, whatever a local build uses', () => {
    assert.equal(address('ko', 'dev/a'), 'https://wiki.yowu.dev/ko/dev/a');
  });

  it('understands files, addresses and paths', () => {
    const at = repo();
    for (const value of [post('en/dev/a'), '/en/dev/a', 'en/dev/a', 'https://uyu423.github.io/dev-wiki/en/dev/a', 'https://wiki.yowu.dev/en/dev/a']) {
      assert.deepEqual(parseRef(at, value), { lang: 'en', path: 'dev/a' }, value);
    }
  });
});

describe('post:translations', () => {
  const at = (hours: number) => new Date(OLD.getTime() + hours * 36e5);
  const report = (files: Record<string, string>) => checkTranslations(loadPosts(setup(files)))[0];

  it('calls a translation older only after a day', () => {
    const of = (hours: number) =>
      report({ [post('ko/a')]: source('', { updatedAt: at(hours) }), [post('en/a')]: source() });
    assert.deepEqual(of(23)?.older, []);
    assert.equal(of(48)?.older[0]?.days, 2);
    assert.deepEqual(of(0)?.missing, ['ja', 'zh', 'es']);
  });

  it('compares code without comments and translated words, and tags', () => {
    const found = report({
      [post('ko/a')]: source('```js\nsay("안녕 하세요"); // 인사\nopen("/a")\n```\n', { tags: ['t'] }),
      [post('en/a')]: source('```js\nsay("hello there"); // greet\nopen("/a")\n```\n', { tags: ['t'] }),
      [post('ja/a')]: source('```js\nsay("x y");\nopen("/b")\n```\n'),
    });
    assert.deepEqual(found?.differs.map((d) => `${d.lang} ${d.what}`), ['ja code differs on line 9', 'ja tags [] instead of [t]']);
    assert.equal(bareCode('a # b\n/* c */ d'), 'ad');
  });
});
