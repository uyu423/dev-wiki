import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { checkOldAddresses } from '../../scripts/check-dist.ts';
import { redirectProblems, REDIRECTS } from '../../src/data/redirects.ts';
import type { Lang } from '../../src/i18n/langs.ts';
import { absoluteLinks, linkResolver } from '../../src/lib/markdown-export.ts';
import { isThinTag, listVersions, pageTitle, scriptJson } from '../../src/lib/seo.ts';
import { parseEntryPath, SiteIndex, type Post } from '../../src/lib/site-index.ts';
import { blogPosting } from '../../src/lib/structured-data.ts';

const post = (lang: Lang, at: string, tags: string[] = []): Post => ({
  lang,
  path: at,
  title: at,
  description: '',
  createdAt: new Date('2024-01-01T00:00:00Z'),
  updatedAt: new Date('2024-02-01T00:00:00Z'),
  tags,
});

describe('titles', () => {
  it('adds the site name only when both fit', () => {
    assert.equal(pageTitle('Git stash', 'YOWU DEV WIKI'), 'Git stash | YOWU DEV WIKI');
    const long = 'How to configure a load balancer in Elastic Beanstalk';
    assert.equal(pageTitle(long, 'YOWU DEV WIKI'), long);
  });
  it('counts Korean twice', () => {
    const korean = '가'.repeat(23);
    assert.equal(pageTitle(korean, '요우데브위키'), korean);
    assert.equal(pageTitle('a'.repeat(23), '요우데브위키'), `${'a'.repeat(23)} | 요우데브위키`);
  });
});

describe('versions and tags', () => {
  const index = new SiteIndex([
    post('ko', 'dev/a', ['x']),
    post('ko', 'dev/b', ['x']),
    post('ko', 'dev/c', ['x', 'y']),
    post('en', 'dev/a', ['x']),
    post('en', 'dev'),
  ]);
  it('leaves a folder that is a post out of the other lists', () => {
    assert.deepEqual(listVersions(index, 'ko', { folder: 'dev' }), [{ lang: 'ko', path: '/ko/dev' }]);
  });
  it('calls a tag with fewer than 3 posts thin', () => {
    assert.equal(isThinTag(index, 'ko', 'x'), false);
    assert.equal(isThinTag(index, 'ko', 'y'), true);
    assert.equal(isThinTag(index, 'en', 'x'), true);
  });
});

describe('structured data', () => {
  it('cannot end the script element', () => {
    const data = blogPosting(post('ko', 'a'), '</script><b>', 'https://x/og.png', (p) => `https://x${p}`);
    const json = scriptJson(data);
    assert.ok(!json.includes('<'));
    assert.equal(JSON.parse(json).description, '</script><b>');
    assert.equal(data.dateModified, '2024-02-01T00:00:00.000Z');
  });
});

describe('markdown for AI readers', () => {
  const page = 'https://wiki.yowu.dev/ko/dev/Git/git-stash';
  const convert = (text: string, base = '') => absoluteLinks(text, linkResolver(page, 'https://wiki.yowu.dev', base));
  it('makes links, images, definitions and HTML attributes absolute', () => {
    assert.equal(convert('[a](/ko/x) ![i](/files/a.png "t")'), '[a](https://wiki.yowu.dev/ko/x) ![i](https://wiki.yowu.dev/files/a.png "t")');
    assert.equal(convert('[b](git-rebase) [c](#use)'), `[b](https://wiki.yowu.dev/ko/dev/Git/git-rebase) [c](${page}#use)`);
    assert.equal(convert('[d]: /ko/y\n<img src="/files/b.png">'), '[d]: https://wiki.yowu.dev/ko/y\n<img src="https://wiki.yowu.dev/files/b.png">');
    assert.equal(convert('[e](https://example.com) <mailto:a@b.c>'), '[e](https://example.com) <mailto:a@b.c>');
  });
  it('adds the base of the preview', () => {
    assert.equal(convert('[a](/ko/x)', '/dev-wiki'), '[a](https://wiki.yowu.dev/dev-wiki/ko/x)');
  });
  it('leaves code alone', () => {
    const code = '```md\n[a](/x)\n```\n\n> ~~~~\n> [b](/y)\n> ~~~\n> ~~~~\n\nuse `[c](/z)` here';
    assert.equal(convert(code), code);
  });
});

describe('redirects', () => {
  const posts = fs
    .readdirSync('src/content/posts', { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const { lang, path: at } = parseEntryPath(f);
      return post(lang, at);
    });

  it('has no loops, missing targets or collisions with posts', () => {
    assert.deepEqual(redirectProblems(REDIRECTS, new SiteIndex(posts).addresses()), []);
  });
  it('finds each kind of mistake', () => {
    const pages = ['/', '/ko/a'];
    assert.match(redirectProblems({ '/ko/a': '/' }, pages)[0]!, /has this address already/);
    assert.match(redirectProblems({ '/b': '/nothing' }, pages)[0]!, /no page/);
    assert.equal(redirectProblems({ '/b': '/c', '/c': '/b' }, pages).length, 2);
  });
});

describe('old addresses', () => {
  it('reports a lost address, and a "?" that is no longer needed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'old-'));
    fs.mkdirSync(path.join(dir, 'ko'));
    fs.writeFileSync(path.join(dir, 'ko/a.html'), '');
    assert.deepEqual(checkOldAddresses(dir, '# c\n/ko/a\n?/ko/b\n'), []);
    assert.match(checkOldAddresses(dir, '/ko/b')[0]!, /is gone/);
    assert.match(checkOldAddresses(dir, '?/ko/a')[0]!, /remove the "\?"/);
    fs.rmSync(dir, { recursive: true });
  });
});
