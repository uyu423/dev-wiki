import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Lang } from '../../src/i18n/langs.ts';
import { MAX_RELATED, postLinks, RelatedPosts } from '../../src/lib/related.ts';
import { SiteIndex, type Post } from '../../src/lib/site-index.ts';

const post = (path: string, more: Partial<Post> = {}, lang: Lang = 'ko'): Post => ({
  lang,
  path,
  title: path,
  description: '',
  createdAt: new Date('2024-01-01T00:00:00Z'),
  updatedAt: new Date('2024-01-01T00:00:00Z'),
  tags: [],
  ...more,
});
/** Posts without any connection, so that tags and folders can be rare. */
const others = Array.from({ length: 40 }, (_, i) => post(`x${i}/y${i}/z${i}`, { tags: ['common'] }));
const paths = (posts: Post[]) => posts.map((p) => p.path);

function setup(posts: Post[], bodies: Record<string, string> = {}) {
  const all = [...posts, ...others];
  const related = new RelatedPosts(new SiteIndex(all), (p) => bodies[`${p.lang}/${p.path}`] ?? '');
  return (path: string, lang: Lang = 'ko') => {
    const found = related.of(all.find((p) => p.path === path && p.lang === lang) ?? post('none'));
    return { backlinks: paths(found.backlinks), related: paths(found.related) };
  };
}

describe('links of a post', () => {
  const all = (text: string) => [...postLinks(text).all];
  const listed = (text: string) => [...postLinks(text).listed];

  it('reads markdown, HTML, encoded and old absolute links', () => {
    assert.deepEqual(
      all('[a](/ko/dev/a) [b](/en/dev/b#part "t") <a href="/ko/dev/c?x">c</a> [d](https://wiki.yowu.dev/ko/dev/%EB%9E%8C%EB%8B%A4)'),
      ['dev/a', 'dev/b', 'dev/c', 'dev/람다'],
    );
  });
  it('ignores other sites, files and code blocks', () => {
    assert.deepEqual(all('[a](https://example.com/ko/a) ![b](/files/b.png)\n```md\n[c](/ko/c)\n```\n[d](/ko/d)'), ['d']);
  });
  it('knows the list of related documents in every language', () => {
    const headings = [
      '관련 문서', '관련 링크', 'Related documents', '7. Related Documents', 'Related', 'See also',
      '関連ドキュメント', '関連文書', '関連', '相关文档', 'Documentos Relacionados', 'Artículos relacionados:',
    ];
    for (const heading of headings) assert.deepEqual(listed(`## ${heading}\n\n- [a](/ko/a)`), ['a'], heading);
    for (const heading of ['2. Background and Related Work', '관련 기능 구성하기', '참고 자료']) {
      assert.deepEqual(listed(`## ${heading}\n\n- [a](/ko/a)`), [], heading);
    }
  });
  it('ends the list at the next heading of the same level', () => {
    assert.deepEqual(listed('## 관련 문서\n### 내부\n[a](/ko/a)\n## 끝\n[b](/ko/b)'), ['a']);
  });
});

describe('backlinks', () => {
  it('are posts of the same language, also when they link to another version', () => {
    const of = setup([post('a'), post('a', {}, 'en'), post('b'), post('b', {}, 'en')], {
      'ko/b': '[a](/ko/a)',
      'en/b': '[a](/ko/a)',
    });
    assert.deepEqual(of('a').backlinks, ['b']);
    assert.deepEqual(of('a', 'en').backlinks, ['b']);
  });
  it('do not contain the post itself or its translation', () => {
    const of = setup([post('a'), post('a', {}, 'en')], { 'en/a': '[한국어](/ko/a) [self](/en/a)' });
    assert.deepEqual(of('a', 'en'), { backlinks: [], related: [] });
  });
  it('are not repeated as related posts', () => {
    const of = setup([post('a', { tags: ['rare'] }), post('b', { tags: ['rare'] })], { 'ko/b': '[a](/ko/a)' });
    assert.deepEqual(of('a'), { backlinks: ['b'], related: [] });
  });
});

describe('related posts', () => {
  it('prefer rare tags and ignore a tag that everything has', () => {
    const of = setup([
      post('a', { tags: ['rare', 'medium', 'common'] }),
      post('b', { tags: ['medium', 'common'] }),
      post('c', { tags: ['rare'] }),
      post('d', { tags: ['medium'] }),
      post('e', { tags: ['common'] }),
    ]);
    assert.deepEqual(of('a').related, ['c', 'b', 'd']);
  });
  it('count a link of the post itself', () => {
    const of = setup([post('a'), post('b')], { 'ko/a': '본문의 [b](/ko/b) 링크' });
    assert.deepEqual(of('a').related, ['b']);
  });
  it('use the folder only when it is small and below a top category', () => {
    const small = setup([post('dev/Kafka/a'), post('dev/Kafka/b')]);
    assert.deepEqual(small('dev/Kafka/a').related, []);
    const tags = ['t', 'u'];
    const tagged = setup([post('dev/Kafka/a', { tags }), post('dev/Kafka/b', { tags }), post('dev/Other/c', { tags })]);
    assert.deepEqual(tagged('dev/Kafka/a').related, ['dev/Kafka/b', 'dev/Other/c']);
  });
  it('do not trust a tag that is spread over many folders', () => {
    const at = (folder: string) => post(`dev/${folder}/p`, { tags: ['troubleshooting'] });
    const spread = setup(['a', 'b', 'c', 'd'].map(at));
    assert.deepEqual(spread('dev/a/p').related, []);
    const together = setup([1, 2, 3, 4].map((n) => post(`dev/a/p${n}`, { tags: ['kafka'] })));
    assert.equal(together('dev/a/p1').related.length, 3);
  });
  it('leave out what the page shows already', () => {
    const series = { id: 's', order: 1 };
    const tags = ['t', 'u'];
    const of = setup(
      [
        post('a', { tags, series }),
        post('part', { tags, series: { id: 's', order: 2 } }),
        post('listed', { tags }),
        post('a/below', { tags }),
        post('b', { tags }),
      ],
      { 'ko/a': '## 관련 문서\n- [x](/ko/listed)', 'ko/part': '[a](/ko/a)', 'ko/listed': '[a](/ko/a)' },
    );
    assert.deepEqual(of('a'), { backlinks: [], related: ['b'] });
  });
  it('stop at the limit', () => {
    const many = Array.from({ length: 8 }, (_, i) => post(`m${i}`, { tags: ['t'] }));
    assert.equal(setup([post('a', { tags: ['t'] }), ...many])('a').related.length, 0);
    const rarer = Array.from({ length: 4 }, (_, i) => post(`m${i}`, { tags: ['t', 'u'] }));
    assert.equal(setup([post('a', { tags: ['t', 'u'] }), ...rarer])('a').related.length, 4);
    const strong = Array.from({ length: 8 }, (_, i) => post(`m${i}`, { tags: ['t', 'u', 'v'] }));
    assert.equal(setup([post('a', { tags: ['t', 'u', 'v'] }), ...strong])('a').related.length, MAX_RELATED);
  });
  it('are empty when nothing fits', () => {
    assert.deepEqual(setup([post('a', { tags: ['common'] })])('a'), { backlinks: [], related: [] });
  });
});
