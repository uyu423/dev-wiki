import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { block, INSERTS, link, linkTo, prefix, wrap, type Change } from '../../src/editor/inserts.ts';
import { letters, search } from '../../src/editor/search.ts';
import { findInserts, slashCommand } from '../../src/editor/slash.ts';

/** `[` and `]` of the selection are written as ‹ and ›; only ‹ is a cursor. */
function stateOf(text: string): EditorState {
  const from = text.indexOf('‹');
  const to = text.includes('›') ? text.indexOf('›') - 1 : from;
  const state = EditorState.create({ doc: text.replace(/[‹›]/g, ''), selection: { anchor: from, head: to }, extensions: [markdown({ base: markdownLanguage })] });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return state;
}
function run(text: string, change: Change): string {
  const state = stateOf(text);
  const next = state.update(change(state)).state;
  const { from, to } = next.selection.main;
  const doc = String(next.doc);
  return from === to ? `${doc.slice(0, from)}‹${doc.slice(from)}` : `${doc.slice(0, from)}‹${doc.slice(from, to)}›${doc.slice(to)}`;
}
const insertOf = (id: string): Change => {
  const change = INSERTS.find((insert) => insert.id === id)?.change;
  assert.ok(typeof change === 'function', id);
  return change;
};

describe('formatting', () => {
  it('wraps the selection and takes the mark off again', () => {
    assert.equal(run('가 ‹나› 다', wrap('**')), '가 **‹나›** 다');
    assert.equal(run('가 **‹나›** 다', wrap('**')), '가 ‹나› 다');
    assert.equal(run('가 ‹**나**› 다', wrap('**')), '가 ‹나› 다');
    assert.equal(run('가 ‹', wrap('`')), '가 `‹`');
  });
  it('knows bold from italic', () => {
    assert.equal(run('**‹나›**', wrap('*')), '***‹나›***');
    assert.equal(run('*‹나›*', wrap('*')), '‹나›');
  });
  it('leaves spaces outside of the mark', () => {
    assert.equal(run('가‹ 나 ›다', wrap('**')), '가 **‹나›** 다');
  });
  it('makes links of text and of addresses', () => {
    assert.equal(run('‹글자›', link), '[글자](‹주소›)');
    assert.equal(run('‹https://x.dev›', link), '[‹링크 글자›](https://x.dev)');
    assert.equal(run('a ‹', linkTo('제목 [1]', '/ko/a')), 'a [제목 \\[1\\]](/ko/a)‹');
  });
  it('starts lines with a mark, changes it and takes it off', () => {
    assert.equal(run('제목‹', prefix('## ')), '## 제목‹');
    assert.equal(run('### 제목‹', prefix('## ')), '## 제목‹');
    assert.equal(run('## 제목‹', prefix('## ')), '제목‹');
    assert.equal(run('‹a\nb›', prefix('1. ')).replace(/[‹›]/g, ''), '1. a\n2. b');
    assert.equal(run('- a‹', prefix('- [ ] ')), '- [ ] a‹');
  });
  it('puts blocks on lines of their own', () => {
    assert.equal(run('‹', insertOf('table')), '| ‹항목› | 설명 |\n|---|---|\n|  |  |');
    assert.equal(run('앞\n‹\n뒤', insertOf('code')), '앞\n\n```‹text›\n\n```\n\n뒤');
    assert.equal(run('앞 ‹뒤', block('x')), '앞 \n\nx‹\n\n뒤');
    assert.equal(run('‹가\n나›', insertOf('note')), '> [!NOTE]\n> 가\n> 나‹');
  });
});

describe('the / menu', () => {
  const at = (text: string) => {
    const state = stateOf(text);
    return slashCommand(state, state.selection.main.head);
  };
  it('opens at the start of a line and after a space only', () => {
    assert.deepEqual(at('/‹'), { from: 0, query: '' });
    assert.deepEqual(at('가 /표‹'), { from: 2, query: '표' });
    assert.equal(at('가/‹'), undefined);
    assert.equal(at('https://‹'), undefined);
    assert.equal(at('a /b/‹'), undefined);
    assert.equal(at('/a b‹'), undefined);
  });
  it('stays closed in code', () => {
    assert.equal(at('```\n/‹\n```'), undefined);
    assert.equal(at('`a /‹b`'), undefined);
  });
  it('finds everything in Korean and in English', () => {
    const first = (query: string) => findInserts(query)[0]?.id;
    const expected = {
      제목: 'h2', heading: 'h2', h3: 'h3', 목록: 'list', 번호: 'numbers', 할일: 'task', todo: 'task', 표: 'table', table: 'table', 코드: 'code', code: 'code',
      참고: 'note', note: 'note', 팁: 'tip', 중요: 'important', 주의: 'warning', 위험: 'caution', caution: 'caution', mermaid: 'mermaid', 도표: 'mermaid',
      링크: 'link', '글 링크': 'post-link', 내부: 'post-link', 접기: 'details', toggle: 'details', 이미지: 'image', image: 'image', '링크 목록': 'link-list',
    };
    for (const [query, id] of Object.entries(expected)) assert.equal(first(query), id, query);
    assert.equal(findInserts('알림').filter((insert) => insert.label.startsWith('알림')).length, 5);
  });
});

describe('search while a syllable is open', () => {
  it('matches every step on the way to a word', () => {
    for (const step of ['ㅈ', '제', '젬', '제모', '제목']) assert.equal(findInserts(step)[0]?.id, 'h2', step);
    for (const step of ['ㅇ', '이', '임', '이미', '이밎', '이미지']) assert.ok(findInserts(step).some((insert) => insert.id === 'image'), step);
  });
  it('takes vowels of two parts and composed or decomposed text alike', () => {
    assert.equal(letters('과'), 'ㄱㅗㅏ');
    assert.equal(letters('과'.normalize('NFD')), letters('과'));
    assert.deepEqual(search('고', ['과일', '나무'], (name) => [name]), ['과일']);
  });
  it('puts beginnings first', () => {
    assert.deepEqual(search('kafka', ['about kafka', 'kafka'], (name) => [name]), ['kafka', 'about kafka']);
    assert.deepEqual(search('', ['a', 'b', 'c'], (name) => [name], 2), ['a', 'b']);
  });
});
