// What the admin keeps in the browser, and what it makes of the answers of the server.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { PullBrief, PullDetail, TranslationJob, TranslationPart } from '../../server/api.ts';
import { frontmatterOf } from '../../../../scripts/authoring/new.ts';
import {
  allWorks, changedLangs, idOf, isNew, isWorth, keepWork, loadWork, mergeInto, moveOldDraft, newWork, openClashes, originalOf, parseWork, rebase, removeWork, textOf, workAt, workOf,
} from '../../src/admin/drafts.ts';
import { describeFinding, whereOf } from '../../src/admin/findings.ts';
import { placeOf } from '../../src/admin/place.ts';
import { corrected, isMoving, keepFixes, keptFixes, lastLangs, markRead, missingOf, nameOf, nextOf, partsOf, publishing, readMarks, rememberLangs, rememberPublished, rememberWanted, wantedOf, whyNot } from '../../src/admin/pull-state.ts';

class Storage {
  [key: string]: unknown;
  getItem(key: string): string | null {
    return (this[key] as string | undefined) ?? null;
  }
  setItem(key: string, value: string): void {
    if (isFull) throw new Error('full');
    this[key] = value;
  }
  removeItem(key: string): void {
    delete this[key];
  }
}
let isFull = false;
beforeEach(() => {
  isFull = false;
  Object.defineProperty(globalThis, 'localStorage', { value: new Storage(), configurable: true });
});

const DAY = new Date('2024-03-01T00:00:00Z');
const file = (title: string, body: string, tags = ['git']): string => `${frontmatterOf({ title, description: '설명이다.', createdAt: DAY, updatedAt: DAY, tags })}\n${body}`;
const PATH = 'dev/Git/stash';
const content = (ko: string, en?: string) => ({ path: PATH, commit: 'c1', sources: { ko, ...(en !== undefined && { en }) } });

describe('drafts', () => {
  it('keeps several, the newest first, and nothing of a post that was only looked at', () => {
    const [a, b] = [newWork('a'), newWork('b')];
    a.texts.ko = { ...textOf(a, 'ko'), title: '첫째' };
    b.texts.ko = { ...textOf(b, 'ko'), body: '둘째' };
    keepWork(a);
    keepWork(b);
    localStorage.setItem('wiki-admin-draft-a', JSON.stringify({ ...a, savedAt: b.savedAt - 1000 }));
    const seen = workOf(content(file('제목', '본문\n')), 'ko');
    keepWork(seen);
    assert.deepEqual(allWorks().map(({ id }) => id), ['b', 'a']);
    assert.equal(isNew(loadWork('a')!), true);
  });
  it('knows the changed languages, and forgets a change that was taken back', () => {
    const work = workOf(content(file('제목', '본문\n'), file('Title', 'Text\n')), 'ko');
    assert.deepEqual(changedLangs(work), []);
    const old = textOf(work, 'ko');
    work.texts.ko = { ...old, body: '본문이다\n' };
    assert.deepEqual(changedLangs(work), ['ko']);
    keepWork(work);
    assert.equal(workAt(PATH)?.id, idOf(PATH));
    work.texts.ko = old;
    assert.equal(isWorth(work), false);
    keepWork(work);
    assert.equal(workAt(PATH), undefined);
  });
  it('says when the storage is full, and survives what it cannot read', () => {
    const work = newWork('a');
    work.texts.ko = { ...textOf(work, 'ko'), body: '글' };
    isFull = true;
    assert.throws(() => keepWork(work));
    isFull = false;
    localStorage.setItem('wiki-admin-draft-x', '{broken');
    localStorage.setItem('wiki-admin-draft-y', '{"id":"y","texts":{"ko":{}},"opened":{}}');
    assert.deepEqual(allWorks(), []);
    assert.equal(parseWork(null), undefined);
  });
  it('moves the one draft of before once, with its time, and leaves it where it was', async () => {
    const old = JSON.stringify({ draft: { lang: 'ko', path: '', title: '예전', description: '', tags: [], source: '', body: '글\n' }, savedAt: 1234 });
    localStorage.setItem('wiki-editor-draft', old);
    isFull = true;
    assert.equal(await moveOldDraft(), false);
    isFull = false;
    assert.equal(await moveOldDraft(), true);
    assert.equal(await moveOldDraft(), false);
    const works = allWorks();
    assert.deepEqual(works.map(({ savedAt, texts }) => [savedAt, texts.ko?.title, texts.ko?.body]), [[1234, '예전', '글\n']]);
    assert.equal(localStorage.getItem('wiki-editor-draft'), old);
    await removeWork(works[0]!.id);
    assert.deepEqual(allWorks(), []);
  });
});

describe('a post that somebody else has changed', () => {
  const opened = (): ReturnType<typeof workOf> => {
    const work = workOf(content(file('제목', '첫째\n\n둘째\n')), 'ko');
    work.texts.ko = { ...textOf(work, 'ko'), title: '내 제목', body: '첫째 나\n\n둘째\n' };
    return work;
  };
  it('comes together when the changes do not touch', () => {
    const work = opened();
    rebase(work, { ...content(file('제목', '첫째\n\n둘째 그\n')), commit: 'c2' });
    assert.deepEqual([textOf(work, 'ko').title, textOf(work, 'ko').body, work.base], ['내 제목', '첫째 나\n\n둘째 그\n', 'c2']);
    assert.deepEqual(openClashes(work), []);
  });
  it('asks about a line and a title that both have changed', () => {
    const work = opened();
    rebase(work, content(file('그 제목', '첫째 그\n\n둘째\n')));
    assert.deepEqual(openClashes(work), ['ko']);
    assert.deepEqual(work.clashes.ko, [{ name: 'title', mine: '내 제목', theirs: '그 제목' }]);
    assert.equal(textOf(work, 'ko').body, '첫째 나\n\n둘째\n');
    work.clashes.ko![0]!.choice = 'mine';
    work.marks.ko![0]!.spot!.choice = 'theirs';
    assert.deepEqual(openClashes(work), []);
  });
  it('leaves the languages alone that were not changed here', () => {
    const work = opened();
    rebase(work, content(file('제목', '첫째\n\n둘째\n'), file('New', 'New\n')));
    assert.deepEqual(changedLangs(work), ['ko']);
    assert.equal(textOf(work, 'en').title, 'New');
  });
  it('compares a post of a pull request with the published one', () => {
    const work = workOf(content(file('제목', '고침\n')), 'ko', 50, { ko: file('제목', '처음\n') });
    assert.equal(originalOf(work, 'ko')?.body.trim(), '처음');
    mergeInto(work, 'ko', undefined, file('제목', '다름\n'));
    assert.equal(work.marks.ko?.length, 1);
  });
});

describe('addresses of the screens', () => {
  it('reads each, and shows the list for anything else', () => {
    assert.deepEqual(placeOf('#pull/50'), { page: 'pull', number: 50, job: undefined });
    assert.deepEqual(placeOf('#translating/ab-1'), { page: 'pull', number: undefined, job: 'ab-1' });
    assert.deepEqual(placeOf('#draft/ab12'), { page: 'edit', target: { kind: 'draft', id: 'ab12' } });
    assert.deepEqual(placeOf('#edit/en/dev%2FGit%2Fstash?line=12'), { page: 'edit', target: { kind: 'post', lang: 'en', path: 'dev/Git/stash', line: 12, merge: false } });
    assert.deepEqual(placeOf('#edit/ko/dev%2Fa?merge'), { page: 'edit', target: { kind: 'post', lang: 'ko', path: 'dev/a', line: undefined, merge: true } });
    for (const other of ['', '#', '#posts', '#pull/x', '#edit/xx/a', '#edit/ko/%E0%A4%A', '#draft/../x']) assert.deepEqual(placeOf(other), { page: 'posts' }, other);
  });
});

const part = (lang: TranslationPart['lang'], state: TranslationPart['state']): TranslationPart => ({ lang, state, done: 0, total: 1, notes: [] });
const job = (state: TranslationJob['state'], ...parts: TranslationPart[]): TranslationJob => ({ id: 'j', kind: 'translation', version: 1, state, seconds: 1, path: PATH, parts, pull: 50 });
const brief = (more: Partial<PullBrief> = {}): PullBrief => ({
  number: 50, title: 't', url: 'https://github.com/', head: 'h2', savedAt: '2026-12-01T00:00:00Z', images: [], foreign: [], checks: { state: 'pass' },
  posts: [{ lang: 'ko', path: PATH, isNew: true }, { lang: 'en', path: PATH, isNew: true }], ...more,
});
const detail = (more: Partial<PullDetail> = {}): PullDetail => ({ ...brief(), state: 'open', merge: 'ready', failures: [], ...more });

describe('a pull request', () => {
  it('can be published only when nothing is open', () => {
    assert.equal(whyNot(detail(), undefined), undefined);
    assert.equal(whyNot(detail(), job('done', part('en', 'done'))), undefined);
    const reasons = [
      whyNot(detail({ state: 'merged' }), undefined),
      whyNot(detail({ foreign: ['package.json'] }), undefined),
      whyNot(detail(), job('run', part('en', 'run'))),
      whyNot(detail(), job('wait', part('en', 'failed'))),
      whyNot(detail(), job('wait', part('en', 'review'))),
      whyNot(detail(), job('wait', part('en', 'done'))),
      whyNot(detail(), undefined, ['ja']),
      whyNot(detail({ merge: 'conflict' }), undefined),
      whyNot(detail({ checks: { state: 'fail' } }), undefined),
      whyNot(detail({ checks: { state: 'run' } }), undefined),
    ];
    assert.ok(reasons.every(Boolean));
    assert.equal(new Set(reasons).size, reasons.length, 'two states have the same words');
  });
  it('is asked often only while something moves', () => {
    assert.equal(isMoving(detail()), false);
    assert.equal(isMoving(detail({ checks: { state: 'run' } })), true);
    assert.equal(isMoving(detail({ merge: 'unknown' })), true);
    assert.equal(isMoving(detail({ state: 'merged' })), true);
    assert.equal(isMoving(detail({ state: 'merged', deployment: { state: 'live' } })), false);
    assert.equal(isMoving(detail({ state: 'closed', checks: { state: 'run' } })), false);
  });
  it('says what comes next', () => {
    assert.deepEqual(nextOf(brief(), undefined, {}, []), { tone: 'good', text: '검사 통과. 읽지 않은 번역 1개', action: '번역 읽기' });
    assert.equal(nextOf(brief(), undefined, { en: 'x' }, []).text, '검사 통과. 게시할 수 있습니다');
    assert.equal(nextOf(brief(), job('run', part('en', 'done'), part('ja', 'run')), {}, []).text, '번역하는 중. 1/2개 끝남');
    assert.equal(nextOf(brief(), job('wait', part('en', 'failed')), {}, []).text, '번역 1개 실패');
    assert.equal(nextOf(brief(), undefined, {}, ['ja']).text, '끝나지 않은 번역 1개');
    assert.equal(nextOf(brief({ checks: { state: 'fail' } }), undefined, {}, []).action, '고치기');
  });
  it('remembers which translations were to come', () => {
    rememberWanted(50, ['en', 'ja'], 'h1');
    assert.deepEqual(missingOf(wantedOf(50), brief()), ['ja']);
    assert.deepEqual(missingOf(wantedOf(50), brief({ head: 'h1' })), ['en', 'ja'], 'an old translation counted as the new one');
    assert.deepEqual(missingOf(undefined, brief()), []);
  });
  it('remembers what was read, as long as the text is the same', () => {
    const text = { title: 'a', description: 'b', body: 'c\n' };
    markRead(50, 'en', nameOf(text));
    assert.equal(readMarks(50).en, nameOf({ ...text, body: 'c' }));
    assert.notEqual(readMarks(50).en, nameOf({ ...text, body: 'd' }));
    markRead(50, 'en', undefined);
    assert.deepEqual(readMarks(50), {});
  });
  it('remembers languages, corrections and what is on its way', () => {
    assert.equal(lastLangs().length, 4);
    rememberLangs(['ja']);
    assert.deepEqual(lastLangs(), ['ja']);
    rememberLangs([]);
    assert.deepEqual(lastLangs(), []);
    keepFixes(50, 'en', { of: 'x', edits: { 2: 'y' } });
    assert.deepEqual(keptFixes(50), { en: { of: 'x', edits: { 2: 'y' } } });
    keepFixes(50, 'en', { of: 'x', edits: {} });
    assert.deepEqual(keptFixes(50), {});
    rememberPublished({ number: 50, title: 't', at: Date.now() });
    rememberPublished({ number: 49, title: 't', at: Date.now() - 25 * 3600_000 });
    assert.deepEqual(publishing().map(({ number }) => number), [50]);
  });
});

describe('a correction of a translation', () => {
  const text = { title: 'Title', description: 'Words', body: 'One.\n\n```sh\na\n\nb\n```\n\nTwo.\n' };
  it('changes its block and no other letter', () => {
    assert.deepEqual(partsOf(text), ['Title', 'Words', 'One.', '```sh\na\n\nb\n```', 'Two.']);
    assert.deepEqual(corrected(text, { 4: 'Second.\n', 2: 'First, and longer.' }), { ...text, body: 'First, and longer.\n\n```sh\na\n\nb\n```\n\nSecond.\n' });
    assert.deepEqual(corrected(text, {}), text);
  });
  it('keeps title and description on one line', () => {
    assert.equal(corrected(text, { 0: ' New\n title ' }).title, 'New title');
  });
});

describe('findings of the checks', () => {
  const finding = (rule: string, message: string) => ({ severity: 'error' as const, rule, message, path: PATH, lang: 'ko' as const, line: 9, bodyLine: 3 });
  it('are said in Korean, without the commands of the command line', () => {
    const text = describeFinding(finding('broken-link', 'link /ko/dev/Git/nothing: no such post.'));
    assert.equal(text, '/ko/dev/Git/nothing 주소에 글이 없습니다.');
    assert.equal(whereOf(finding('h1', '')), '한국어 본문 3행');
  });
  it('fall back to the words of the rule', () => {
    assert.equal(describeFinding(finding('something-new', 'its own words')), 'its own words');
  });
});
