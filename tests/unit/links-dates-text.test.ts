import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSiteUrl } from '../../site.config.ts';
import { fill } from '../../src/i18n/ui.ts';
import { formatDate, isLaterDay } from '../../src/lib/dates.ts';
import { findAddress } from '../../src/lib/old-address.ts';
import { postSchema } from '../../src/lib/post-schema.ts';
import { cutText, readingMinutes } from '../../src/lib/text.ts';
import { categoryPath, homePath, postPath, tagPath, withBase } from '../../src/lib/urls.ts';

describe('site address', () => {
  it('falls back to the preview when the variable is unset or empty', () => {
    const preview = { origin: 'https://uyu423.github.io', base: '/dev-wiki', isProduction: false };
    assert.deepEqual(parseSiteUrl(undefined), preview);
    assert.deepEqual(parseSiteUrl(''), preview);
  });
  it('knows the real domain', () => {
    const real = { origin: 'https://wiki.yowu.dev', base: '', isProduction: true };
    assert.deepEqual(parseSiteUrl('https://wiki.yowu.dev'), real);
    assert.deepEqual(parseSiteUrl('https://wiki.yowu.dev/'), real);
    assert.equal(parseSiteUrl('https://wiki.yowu.dev.example.com').isProduction, false);
  });
});

describe('addresses', () => {
  it('puts the Korean home at / and its further pages below /ko', () => {
    assert.equal(homePath('ko'), '/');
    assert.equal(homePath('en'), '/en');
    assert.equal(homePath('ko', 2), '/ko/page/2');
  });
  it('encodes Korean and keeps the case', () => {
    assert.equal(postPath('ko', 'dev/MongoDB/가'), '/ko/dev/MongoDB/%EA%B0%80');
    assert.equal(categoryPath('ko', 'dev', 1), '/ko/dev');
    assert.equal(categoryPath('ko', 'dev', 2), '/ko/dev/page/2');
    assert.equal(tagPath('ko', 'c#'), '/ko/tags/c-sharp');
  });
  it('adds the base only to root-absolute addresses, once', () => {
    assert.equal(withBase('/ko/a#b', '/dev-wiki'), '/dev-wiki/ko/a#b');
    assert.equal(withBase('/', '/dev-wiki'), '/dev-wiki/');
    assert.equal(withBase('/ko/a', ''), '/ko/a');
    assert.equal(withBase('/dev-wiki/ko/a', '/dev-wiki'), '/dev-wiki/ko/a');
    assert.equal(withBase('/dev-wiki-2/a', '/dev-wiki'), '/dev-wiki/dev-wiki-2/a');
    for (const same of ['https://x.dev/a', '//x.dev/a', '#a', 'a/b', 'mailto:a@b.c']) {
      assert.equal(withBase(same, '/dev-wiki'), same);
    }
  });
});

describe('old addresses', () => {
  const all = ['/', '/en', '/ko/tags/c-sharp', '/ko/dev/MongoDB/a', '/en/dev/MongoDB/a', '/ko/dev/MongoDB', '/ko/tags/mongodb', '/ko/tags/%ED%83%9C%EA%B7%B8', '/ko/dev/%EA%B0%80'];
  const cases: [string, string | undefined][] = [
    ['/dev-wiki/dev/MongoDB/a', '/ko/dev/MongoDB/a'],
    ['/dev-wiki/t/mongodb', '/ko/tags/mongodb'],
    ['/dev-wiki/t/c%23', '/ko/tags/c-sharp'],
    ['/dev-wiki/t/%ED%83%9C%EA%B7%B8', '/ko/tags/%ED%83%9C%EA%B7%B8'],
    ['/dev-wiki/ko/DEV/mongodb/A', '/ko/dev/MongoDB/a'],
    ['/dev-wiki/dev/mongodb', '/ko/dev/MongoDB'],
    ['/dev-wiki/ko/dev/MongoDB/a/', '/ko/dev/MongoDB/a'],
    ['/dev-wiki/ko/dev/%E1%84%80%E1%85%A1', '/ko/dev/%EA%B0%80'], // decomposed
    ['/dev-wiki/home', '/'],
    ['/dev-wiki/en/home', '/en'],
    ['/dev-wiki/ko/', '/'],
    ['/dev-wiki/ko/nothing', undefined],
    ['/dev-wiki/ko/dev/MongoDB/a', undefined], // already there: no loop
    ['/dev-wiki/%E0%A4%A', undefined], // broken encoding
  ];
  for (const [from, to] of cases) it(from, () => assert.equal(findAddress(from, '/dev-wiki', all), to));
  it('works without a base', () => assert.equal(findAddress('/dev/MongoDB/a', '', all), '/ko/dev/MongoDB/a'));
});

describe('dates', () => {
  // 15:00 UTC is midnight in Seoul.
  const before = new Date('2022-12-24T14:59:59Z');
  const after = new Date('2022-12-24T15:00:00Z');
  it('shows the day in Korea', () => {
    assert.equal(formatDate(before, 'ko'), '2022년 12월 24일');
    assert.equal(formatDate(after, 'ko'), '2022년 12월 25일');
    assert.equal(formatDate(after, 'en'), 'December 25, 2022');
    assert.equal(formatDate(after, 'es'), '25 de diciembre de 2022');
  });
  it('shows an update only on a later day', () => {
    assert.equal(isLaterDay(after, before), true);
    assert.equal(isLaterDay(before, new Date('2022-12-24T01:00:00Z')), false);
    assert.equal(isLaterDay(before, after), false);
  });
});

describe('text', () => {
  it('cuts at a space', () => assert.equal(cutText('one two three four', 11, 'en'), 'one two…'));
  it('keeps short text', () => assert.equal(cutText(' a\n b ', 10, 'ko'), 'a b'));
  it('cuts Chinese between words and within the limit', () => {
    const text = '数据库性能优化是一个复杂的问题'.repeat(4);
    const cut = cutText(text, 20, 'zh');
    assert.ok(cut.length <= 20 && cut.endsWith('…') && text.startsWith(cut.slice(0, -1)));
  });
  it('counts reading time and ignores diagrams', () => {
    assert.equal(readingMinutes('가'.repeat(900)), 2);
    assert.equal(readingMinutes('word '.repeat(660)), 3);
    assert.equal(readingMinutes(`a\n\`\`\`mermaid\n${'word '.repeat(2000)}\n\`\`\``), 1);
  });
  it('fills texts', () => {
    assert.equal(fill('$편', 3), '3편');
    assert.equal(fill('$ {post|posts}', 1), '1 post');
    assert.equal(fill('$ {post|posts}', 0), '0 posts');
    assert.equal(fill('$2편 중 $1편', 1, 6), '6편 중 1편');
  });
});

describe('frontmatter', () => {
  const good = { title: 'a', description: '', createdAt: '2022-12-24T05:11:02.000Z', updatedAt: '2022-12-24T05:11:02.000Z', tags: [] };
  const problems = (change: object) => postSchema.safeParse({ ...good, ...change }).error?.issues.map((i) => i.path.join('.') || i.code);
  it('accepts the contract', () => {
    assert.equal(problems({ tags: ['c#'], series: { id: 's', order: 1 }, draft: true }), undefined);
    assert.equal(problems({ createdAt: new Date(0) }), undefined);
  });
  it('names the wrong field', () => {
    assert.deepEqual(problems({ title: '' }), ['title']);
    assert.deepEqual(problems({ description: undefined }), ['description']);
    assert.deepEqual(problems({ createdAt: '2022-12-24' }), ['createdAt']);
    assert.deepEqual(problems({ createdAt: null }), ['createdAt']);
    assert.deepEqual(problems({ updatedAt: '2021-01-01T00:00:00.000Z' }), ['updatedAt']);
    assert.deepEqual(problems({ tags: ['MongoDB'] }), ['tags.0']);
    assert.deepEqual(problems({ category: 'dev' }), ['unrecognized_keys']);
  });
});
