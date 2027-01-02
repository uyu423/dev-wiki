import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EditorState } from '@codemirror/state';
import { replaceMark } from '../../src/admin/marks.ts';
import { blocksOf, changesIn, diffWords, digest, merge3, mergeField, mergeTexts } from '../../src/admin/merge.ts';

const BASE = '첫째\n\n둘째\n\n셋째\n';

describe('comparing two texts', () => {
  it('counts the places that differ', () => {
    assert.equal(changesIn(BASE, BASE), 0);
    assert.equal(changesIn(BASE, '첫째!\n\n둘째\n\n셋째!\n'), 2);
    assert.equal(changesIn('', '글'), 1);
  });
  it('shows words, and both texts can be read from it', () => {
    const [a, b] = ['변경을 치워 둔다.', '변경을 잠시 치워 둔다.'];
    const parts = diffWords(a, b);
    assert.equal(parts.filter(({ kind }) => kind !== 'add').map(({ text }) => text).join(''), a);
    assert.equal(parts.filter(({ kind }) => kind !== 'del').map(({ text }) => text).join(''), b);
    assert.deepEqual(parts.filter(({ kind }) => kind !== 'same').map(({ text }) => text.trim()), ['잠시']);
  });
  it('does not stand still over very long texts', () => {
    const lines = (word: string): string => Array.from({ length: 5000 }, (_, i) => `${word} ${i}`).join('\n');
    const from = performance.now();
    assert.equal(changesIn(lines('a'), lines('b')), 1);
    assert.ok(performance.now() - from < 1000);
  });
});

describe('bringing two changes together', () => {
  it('takes over what only one side has changed', () => {
    const { text, spots, mine, theirs } = mergeTexts(BASE, '첫째 나\n\n둘째\n\n셋째\n', '첫째\n\n둘째\n\n셋째 그\n');
    assert.deepEqual([text, spots, mine, theirs], ['첫째 나\n\n둘째\n\n셋째 그\n', [], 1, 1]);
  });
  it('keeps the same change once', () => {
    const both = BASE.replace('둘째', '둘째!');
    assert.deepEqual(mergeTexts(BASE, both, both), { text: both, spots: [], mine: 0, theirs: 0 });
  });
  it('shows where both have changed a line, with the own text in place', () => {
    const { text, spots } = mergeTexts(BASE, BASE.replace('둘째', '둘째 나'), BASE.replace('둘째', '둘째 그'));
    assert.equal(text, BASE.replace('둘째', '둘째 나'));
    assert.equal(spots.length, 1);
    const { from, to, base, mine, theirs } = spots[0]!;
    assert.deepEqual([text.slice(from, to), base, mine, theirs], ['둘째 나', '둘째', '둘째 나', '둘째 그']);
  });
  it('marks a place that one side removed', () => {
    const { text, spots } = mergeTexts('a\nb\nc', 'a\nc', 'a\nB\nc');
    assert.equal(text, 'a\nc');
    assert.deepEqual(spots.map(({ from, to, mine, theirs }) => [from, to, mine, theirs]), [[2, 2, '', 'B']]);
  });
  it('decides nothing by itself when nobody knows what it was before', () => {
    const { text, spots } = mergeTexts(undefined, 'a\nmine\nc', 'a\ntheirs\nc\nd');
    assert.equal(text, 'a\nmine\nc');
    assert.deepEqual(spots.map(({ mine, theirs }) => [mine, theirs]), [['mine', 'theirs'], ['', 'd']]);
  });
  it('loses no line, whatever both sides do', () => {
    // A small generator with a fixed seed, so that a failure comes back
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const change = (lines: string[], who: string): string[] =>
      lines.flatMap((line, i) => (next(5) === 0 ? [] : next(5) === 0 ? [`${who}${i}`] : next(6) === 0 ? [line, `${who}+${i}`] : [line]));
    for (let run = 0; run < 400; run++) {
      const old = Array.from({ length: next(9) }, (_, i) => `l${i}`);
      const [a, b] = [change(old, 'a'), change(old, 'b')];
      const pieces = merge3(old.join('\n'), a.join('\n'), b.join('\n'));
      const all = pieces.flatMap((piece) => (piece.kind === 'both' ? [...piece.mine, ...piece.theirs] : piece.text));
      for (const line of [...a, ...b]) if (/^[ab]/.test(line)) assert.ok(all.includes(line), `${run}: ${line} is gone`);
      // With the own side everywhere nothing of the own text may be missing.
      const merged = mergeTexts(old.join('\n'), a.join('\n'), b.join('\n'));
      for (const { from, to, mine } of merged.spots) assert.equal(merged.text.slice(from, to), mine, String(run));
      assert.equal(mergeTexts(old.join('\n'), a.join('\n'), old.join('\n')).text, a.join('\n'), String(run));
      assert.equal(mergeTexts(old.join('\n'), old.join('\n'), b.join('\n')).text, b.join('\n'), String(run));
    }
  });
  it('does the same for a field', () => {
    assert.equal(mergeField('a', 'a', 'b'), 'b');
    assert.equal(mergeField('a', 'b', 'a'), 'b');
    assert.equal(mergeField('a', 'b', 'c'), undefined);
    assert.equal(mergeField<string>(undefined, 'b', 'c'), undefined);
    assert.deepEqual(mergeField(['a'], ['a'], ['a', 'b']), ['a', 'b']);
  });
  it('puts the chosen side into the text, whole lines with their end', () => {
    const put = (doc: string, from: number, to: number, insert: string): [string, string] => {
      const state = EditorState.create({ doc });
      const { at, ...changes } = replaceMark(state, { id: 'x', from, to }, insert);
      const text = state.update({ changes }).state.doc.toString();
      return [text, text.slice(...at)];
    };
    assert.deepEqual(put('a\nmine\nc', 2, 6, 'theirs'), ['a\ntheirs\nc', 'theirs']);
    assert.deepEqual(put('a\nmine\nc', 2, 6, ''), ['a\nc', '']);
    assert.deepEqual(put('a\nc', 2, 2, 'B'), ['a\nB\nc', 'B']);
    assert.deepEqual(put('a\nb', 3, 3, 'c'), ['a\nb\nc', 'c']);
    assert.deepEqual(put('a\nb', 2, 3, ''), ['a', '']);
  });
});

describe('blocks of a text', () => {
  it('keeps code together, with the empty lines in it', () => {
    const body = '첫 문단\n둘째 줄\n\n```bash\na\n\nb\n```\n\n- 하나\n- 둘\n';
    const blocks = blocksOf(body);
    assert.deepEqual(blocks.map(({ text }) => text), ['첫 문단\n둘째 줄', '```bash\na\n\nb\n```', '- 하나\n- 둘']);
    for (const { text, from, to } of blocks) assert.equal(body.slice(from, to), text);
  });
  it('takes a fence that never ends to the end', () => {
    assert.equal(blocksOf('a\n\n```\nb\n\nc').length, 2);
    assert.deepEqual(blocksOf(''), []);
  });
  it('names a text', () => {
    assert.equal(digest('가나다'), digest('가나다'));
    assert.notEqual(digest('가나다'), digest('가다나'));
  });
});
