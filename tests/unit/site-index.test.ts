import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { categoryName, categoryNames, lacksName } from '../../src/data/categories.ts';
import type { Lang } from '../../src/i18n/langs.ts';
import {
  ancestry,
  folderOf,
  inFolder,
  pageNumbers,
  paginate,
  parseEntryPath,
  SiteIndex,
  withTag,
  type Post,
} from '../../src/lib/site-index.ts';

const post = (lang: Lang, path: string, day: string, more: Partial<Post> = {}): Post => ({
  lang,
  path,
  title: path,
  description: '',
  createdAt: new Date(`${day}T00:00:00Z`),
  updatedAt: new Date(`${day}T00:00:00Z`),
  tags: [],
  ...more,
});

const index = new SiteIndex([
  post('ko', 'dev/MongoDB/a', '2024-01-01', { tags: ['mongodb'], series: { id: 's', order: 2 } }),
  post('en', 'dev/MongoDB/a', '2024-01-01', { series: { id: 's', order: 2 } }),
  post('es', 'dev/MongoDB/a', '2024-01-01'),
  post('ko', 'dev/MongoDB/b', '2024-03-01', { series: { id: 's', order: 1 } }),
  post('ko', 'dev/ai-agent/papers/x/y', '2024-02-01'),
  post('ko', 'dev/npm/n', '2020-01-01'),
  post('ko', 'dev/Prometheus', '2022-01-01', { tags: ['c#'] }),
  post('ko', 'dev/Prometheus/q', '2022-02-01'),
  post('ko', 'study/s', '2021-01-01'),
  post('ko', 'tips/t', '2021-01-02'),
  post('ko', 'zzz/unknown', '2019-01-01'),
  post('ko', 'projects', '2018-01-01'),
]);

describe('paths', () => {
  it('keeps the case and splits off the language', () => {
    assert.deepEqual(parseEntryPath('ko/dev/MongoDB/Primary-Alive.md'), { lang: 'ko', path: 'dev/MongoDB/Primary-Alive' });
  });
  it('keeps dots inside a name', () => {
    assert.equal(parseEntryPath('ko/dev/java-1.8.md').path, 'dev/java-1.8');
  });
  it('turns decomposed Korean into NFC', () => {
    const decomposed = '\u1100\u1161'; // ㄱ + ㅏ
    assert.equal(parseEntryPath(`ko/${decomposed}.md`).path, '\uac00');
  });
  it('names the file when the language folder is wrong', () => {
    assert.throws(() => parseEntryPath('fr/dev/a.md'), /fr\/dev\/a\.md/);
    assert.throws(() => parseEntryPath('a.md'), /a\.md/);
  });
  it('knows the folder and the folders above', () => {
    assert.equal(folderOf('dev/MongoDB/a'), 'dev/MongoDB');
    assert.equal(folderOf('projects'), '');
    assert.deepEqual(ancestry('dev/Kotlin/Coroutine'), ['dev', 'dev/Kotlin', 'dev/Kotlin/Coroutine']);
    assert.deepEqual(ancestry(''), []);
  });
  it('rejects posts on addresses that the site needs', () => {
    for (const path of ['home', 'tags/x', 'page/2', 'dev/page/3']) {
      assert.throws(() => new SiteIndex([post('ko', path, '2024-01-01')]), /reserved/, path);
    }
    assert.doesNotThrow(() => new SiteIndex([post('ko', 'dev/page/about', '2024-01-01')]));
  });
});

describe('order', () => {
  it('is newest first by creation date', () => {
    assert.deepEqual(
      index.posts('ko').slice(0, 4).map((p) => p.path),
      ['dev/MongoDB/b', 'dev/ai-agent/papers/x/y', 'dev/MongoDB/a', 'dev/Prometheus/q'],
    );
  });
});

describe('categories', () => {
  it('has a fixed order at the top and puts unknown folders last', () => {
    assert.deepEqual(index.subfolders('ko', ''), ['dev', 'tips', 'study', 'zzz']);
  });
  it('sorts subfolders by display name without regard to case', () => {
    assert.deepEqual(index.subfolders('ko', 'dev'), ['dev/ai-agent', 'dev/MongoDB', 'dev/npm', 'dev/Prometheus']);
  });
  it('puts Latin names before Korean ones and "Other" last', () => {
    const some = new SiteIndex(['dev/Etc/a', 'dev/Summary/a', 'dev/ai-agent/a', 'dev/WAS/a'].map((p) => post('ko', p, '2024-01-01')));
    assert.deepEqual(some.subfolders('ko', 'dev'), ['dev/ai-agent', 'dev/WAS', 'dev/Summary', 'dev/Etc']);
  });
  it('have a name in the language of the reader', () => {
    assert.equal(categoryName('study/digging-deep-into-jvm', 'ko'), 'JVM 밑바닥까지 파헤치기');
    assert.equal(categoryName('study/digging-deep-into-jvm', 'es'), 'Digging deep into the JVM');
    assert.equal(categoryName('dev/Kotlin', 'ja'), 'Kotlin');
    assert.equal(categoryNames(ancestry('dev/github-actions'), 'ko'), 'Dev / GitHub Actions');
    assert.deepEqual(['dev/Kotlin', 'dev/WAS', 'dev/npm', 'x/some-tool', 'x/etc'].map((f) => lacksName(f, 'ko')), [false, false, false, true, true]);
  });
  it('contains folders that hold only folders', () => {
    assert.deepEqual(index.subfolders('ko', 'dev/ai-agent'), ['dev/ai-agent/papers']);
    assert.ok(index.hasFolder('ko', 'dev/ai-agent/papers/x'));
  });
  it('exists only in languages with posts, and links to Korean otherwise', () => {
    assert.deepEqual(index.subfolders('en', 'dev'), ['dev/MongoDB']);
    assert.equal(index.categoryHref('en', 'dev/MongoDB'), '/en/dev/MongoDB');
    assert.equal(index.categoryHref('en', 'tips'), '/ko/tips');
  });
  it('selects the posts below a folder, not beside it', () => {
    const paths = inFolder(index.posts('ko'), 'dev/Prometheus').map((p) => p.path);
    assert.deepEqual(paths, ['dev/Prometheus/q']);
  });
});

describe('translations', () => {
  it('lists existing languages in the fixed order', () => {
    assert.deepEqual(index.translations('dev/MongoDB/a'), ['ko', 'en', 'es']);
    assert.deepEqual(index.translations('dev/MongoDB/b'), ['ko']);
    assert.deepEqual(index.translations('nothing'), []);
  });
  it('knows the posts that exist only in Korean', () => {
    assert.equal(index.koreanOnly('en').length, 9);
    assert.ok(!index.koreanOnly('en').some((p) => p.path === 'dev/MongoDB/a'));
    assert.deepEqual(index.koreanOnly('ko'), []);
  });
});

describe('series and tags', () => {
  it('sorts a series by its order, within one language', () => {
    assert.deepEqual(index.series('ko', 's').map((p) => p.path), ['dev/MongoDB/b', 'dev/MongoDB/a']);
    assert.equal(index.series('en', 's').length, 1);
  });
  it('finds posts by tag', () => {
    assert.deepEqual(index.tags('ko'), ['c#', 'mongodb']);
    assert.equal(withTag(index.posts('ko'), 'mongodb').length, 1);
  });
  it('knows the most used tags, without those of a single post', () => {
    const tagged = new SiteIndex(
      [['a', 'b'], ['b', 'c', 'b'], ['b', 'a'], ['d', 'd'], ['c']].map((tags, i) => post('ko', `p${i}`, '2024-01-01', { tags })),
    );
    assert.deepEqual(tagged.commonTags('ko', 9), ['b', 'a', 'c']);
    assert.deepEqual(tagged.commonTags('ko', 1), ['b']);
    assert.deepEqual(tagged.commonTags('en', 9), []);
  });
});

describe('pages', () => {
  const items = Array.from({ length: 61 }, (_, i) => i);
  it('cuts lists into 30', () => {
    assert.deepEqual([1, 2, 3].map((n) => paginate(items, n).items.length), [30, 30, 1]);
    assert.equal(paginate(items, 2).items[0], 30);
    assert.equal(paginate(items, 1).pages, 3);
    assert.equal(paginate(items.slice(0, 30), 1).pages, 1);
    assert.equal(paginate([], 1).pages, 1);
  });
  it('shows the ends and the neighbours, and never hides a single page', () => {
    assert.deepEqual(pageNumbers(1, 9), [1, 2, 0, 9]);
    assert.deepEqual(pageNumbers(4, 9), [1, 2, 3, 4, 5, 0, 9]);
    assert.deepEqual(pageNumbers(5, 9), [1, 0, 4, 5, 6, 0, 9]);
    assert.deepEqual(pageNumbers(9, 9), [1, 0, 8, 9]);
    assert.deepEqual(pageNumbers(1, 2), [1, 2]);
  });
});

it('lists every address once', () => {
  const all = index.addresses();
  assert.equal(new Set(all).size, all.length);
  for (const a of ['/', '/en', '/ko/dev/Prometheus', '/ko/dev/ai-agent/papers', '/ko/tags/c-sharp', '/en/dev/MongoDB/a']) {
    assert.ok(all.includes(a), a);
  }
  assert.ok(!all.includes('/en/tips'));
});
