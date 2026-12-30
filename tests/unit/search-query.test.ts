import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bestSections,
  foldText,
  foundPart,
  highlight,
  joinedQuery,
  nearestTag,
  queryWords,
  searchTerms,
  stripParticle,
  typos,
  withoutHeading,
} from '../../src/lib/search-query.ts';

describe('Korean particles', () => {
  const cases: [string, string][] = [
    ['코루틴을', '코루틴'],
    ['코루틴으로부터', '코루틴'],
    ['코루틴에서는', '코루틴'],
    ['샤드키를', '샤드키'],
    ['샤드키로', '샤드키'],
    ['서버와의', '서버'],
    ['락을', '락'],
    ['터널로', '터널'],
    ['MongoDB는', 'MongoDB'],
    ['nginx에서', 'nginx'],
  ];
  for (const [word, stem] of cases) it(`${word} -> ${stem}`, () => assert.equal(stripParticle(word), stem));
  for (const word of ['코루틴', '전문가', '회의', '평가', '결과', '정도', '마을', '바로', 'nginx', '페이지', '을', '락']) {
    it(`keeps ${word}`, () => assert.equal(stripParticle(word), word));
  }
});

describe('query', () => {
  it('splits, drops half-typed syllables, hashes and lone punctuation', () => {
    assert.deepEqual(queryWords('  코루ㅌ   #kotlin - c# '), ['코루', 'kotlin', 'c#']);
    assert.deepEqual(queryWords('ㅋ'), []);
    assert.deepEqual(queryWords(' '), []);
  });
  it('composes decomposed Korean', () => assert.deepEqual(queryWords('\u1100\u1161\u1102\u1161'), ['가나']));
  it('joins two Korean words only', () => {
    assert.equal(joinedQuery(['샤드', '키']), '샤드키');
    assert.equal(joinedQuery(['kotlin', '재시도']), undefined);
    assert.equal(joinedQuery(['가', '나', '다']), undefined);
  });
  it('cuts Chinese and Japanese into words', () => {
    assert.ok(searchTerms(['分片集群写入'], 'zh').length > 1);
    assert.deepEqual(searchTerms(['a b'], 'ko'), ['a b']);
  });
  it('folds like Pagefind', () => assert.equal(foldText('Configuración, C# node.js (한글)'), 'configuracion c# nodejs 한글'));
});

describe('what was really found', () => {
  it('accepts the word, also inside another one or with punctuation', () => {
    assert.equal(foundPart('샤드키', '해시드 샤드키는 고르다', 'ko'), '샤드키');
    assert.equal(foundPart('Node.js', 'node.js를 쓴다', 'ko'), 'Node.js');
  });
  it('rejects a tiny common beginning', () => {
    assert.equal(foundPart('corutine', 'AI Story Co-Creation', 'ko'), undefined);
    assert.equal(foundPart('corutine', 'co creation', 'en'), undefined);
    assert.equal(foundPart('zzqx', 'z', 'ko'), undefined);
    assert.equal(foundPart('없는말zz', '없는 것', 'ko'), undefined);
  });
  it('names a shorter word that is a fair answer', () => {
    assert.equal(foundPart('histogram_quantile', 'histogram 메트릭', 'ko'), 'histogram');
    assert.equal(foundPart('분산락', '분산 락', 'ko'), '분산');
  });
  it('knows that English and Spanish are stemmed', () => {
    assert.equal(foundPart('retries', 'one retry', 'en'), 'retries');
    assert.equal(foundPart('running', 'it runs', 'en'), 'running');
    assert.equal(foundPart('running', 'it runs', 'ko'), undefined);
  });
});

describe('typing mistakes', () => {
  it('counts them', () => {
    assert.equal(typos('corutine', 'coroutine'), 1);
    assert.equal(typos('kuberentes', 'kubernetes'), 1);
    assert.equal(typos('abc', 'abc'), 0);
    assert.equal(typos('', 'ab'), 2);
  });
  it('suggests the nearest tag, and nothing far away or for short words', () => {
    const tags = ['coroutine', 'coroutines', 'kotlin', 'aws', 'java'];
    assert.equal(nearestTag('corutine', tags), 'coroutine');
    assert.equal(nearestTag('kotiln', tags), 'kotlin');
    assert.equal(nearestTag('kotlin', tags), undefined);
    assert.equal(nearestTag('aww', tags), undefined);
    assert.equal(nearestTag('prometheus', tags), undefined);
  });
});

describe('result', () => {
  it('marks words and escapes everything else', () => {
    assert.equal(highlight('<b> Kotlin & kotlin', ['kotlin']), '&lt;b&gt; <mark>Kotlin</mark> &amp; <mark>kotlin</mark>');
    assert.equal(highlight('C++ (a.b)', ['a.b', 'c+']), '<mark>C+</mark>+ (<mark>a.b</mark>)');
    assert.equal(highlight('a<b', []), 'a&lt;b');
  });
  it('does not repeat the heading in the excerpt of a section', () => {
    assert.equal(withoutHeading('요약. ORDERED <mark>bulk</mark>', '요약'), 'ORDERED <mark>bulk</mark>');
    assert.equal(withoutHeading('오디오 <mark>덕킹.</mark> 볼륨을', '오디오 덕킹'), '볼륨을');
    assert.equal(withoutHeading('A &lt;T&gt;. b', 'A <T>'), 'b');
    assert.equal(withoutHeading('요약을 <mark>본다</mark>', '배경'), '요약을 <mark>본다</mark>');
    assert.equal(withoutHeading('요약.', '요약'), '');
  });
  it('takes the 3 best sections in the order of the post', () => {
    const section = (id: string, title: string, text = '') => ({ title, url: id, excerpt: text, plain_excerpt: text });
    const found = bestSections(
      [
        section('/p', 'kotlin'),
        section('/p#1', 'x', 'kotlin'),
        section('/p#2', 'x', 'y'),
        section('/p#3', 'kotlin retry'),
        section('/p#4', 'x', 'kotlin retry'),
      ],
      ['Kotlin', 'retry'],
    );
    assert.deepEqual(found.map((s) => s.url), ['/p#1', '/p#3', '/p#4']);
  });
});
