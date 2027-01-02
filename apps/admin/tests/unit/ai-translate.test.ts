import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { termsFor, voiceProblems } from '../../server/ai/glossary.ts';
import { digest, findRecord, writeRecord } from '../../server/ai/record.ts';
import { addedNumbers, compareStructure, hideCode, lostNumbers, showCode, splitSections } from '../../server/ai/structure.ts';
import { acceptProposals, localizeLinks, translateAll, translatePost, type Existing, type Outcome, type PostText, type Progress, type TranslateOptions, type Translation } from '../../server/ai/translate.ts';
import { fakeModel, partOf, translated, type Fake, type Question, type Reply } from './fake-model.ts';

const source: PostText = {
  title: '버스가 남는 문제',
  // Long enough in English too, where the fake writes `word` for each word
  description: `명령을 5번 실행하면 프로세스가 5개 남는다. ${'이것은 부제목의 길이를 맞추는 말이다. '.repeat(4).trim()}`,
  body: `요우데브위키에 적는다. [스태시](/ko/dev/Git/git-stash)와 [지연](/ko/dev/Kafka/lag)을 본다. [원인](#원인)도 본다.

## 증상

2026년 12월 31일에 1,887개까지 늘었다. \`pids.max\`는 2048이다.

\`\`\`sh
# 한국어 주석과 [링크](/ko/dev/Git/git-stash)
## 제목이 아니다
echo 1
\`\`\`

## 원인

| 명령 | 수 |
|---|---:|
| \`gh auth\` | 5개 |

- 첫째 항목이다
- 둘째 항목이다

## 참고

- [Docs](https://example.com/a)
`,
};
const posts = [
  { lang: 'ko', path: 'dev/Git/git-stash' },
  { lang: 'en', path: 'dev/Git/git-stash' },
  { lang: 'ko', path: 'dev/Kafka/lag' },
] as const;
const path = 'dev/Docker/bus';

let fake: Fake;
afterEach(() => fake?.close());
type Answer = (question: Question, n: number) => Reply | Promise<Reply>;
async function start(reply: Answer = translated, change: Partial<TranslateOptions> = {}): Promise<TranslateOptions> {
  await fake?.close();
  fake = await fakeModel(reply);
  return { model: fake.model, path, source, posts, ...change };
}
function good(outcome: Outcome): Translation {
  assert.ok(outcome.state === 'done' || outcome.state === 'review', JSON.stringify(outcome));
  return outcome;
}
/** What the repository has after a translation was committed */
const committed = ({ title, description, body, record }: Translation): Existing => ({ title, description, body, record: findRecord([`docs: translate\n\n${record}`], 'en', path) });
const replace = (from: string, to: string): PostText => {
  assert.ok(source.body.includes(from));
  return { ...source, body: source.body.replace(from, to) };
};

describe('translating a post', () => {
  it('translates by sections and brings code and links back', async () => {
    const options = await start();
    const progress: Progress[] = [];
    const result = good(await translatePost({ ...options, onProgress: (step) => progress.push(step) }, 'en'));
    assert.equal(result.state, 'done');
    assert.match(result.body, /^YOWU DEV WIKI/);
    assert.match(result.body, /\]\(\/en\/dev\/Git\/git-stash\)/);
    assert.match(result.body, /\]\(\/ko\/dev\/Kafka\/lag\)/, 'no English version');
    assert.match(result.body, /\]\(#word-1\)/, 'the anchor of the translated heading');
    assert.ok(result.body.includes('# 한국어 주석과 [링크](/ko/dev/Git/git-stash)\n## 제목이 아니다\necho 1\n```\n\n## word'), 'code stays letter by letter');
    assert.deepEqual(result.notes, ['코드 블록 1개에 한국어가 남았습니다']);
    // Title and subtitle, then four sections
    assert.equal(fake.questions.length, 5);
    assert.ok(fake.questions.every(({ user }) => !user.includes('echo 1') && !user.includes('한국어 주석')));
    assert.ok(fake.questions.every(({ system }) => system.includes('요우데브위키 → YOWU DEV WIKI')), 'the words of the whole post go with every section');
    assert.deepEqual(progress.map(({ state, done, total }) => [state, done, total]), [...[0, 1, 2, 3, 4, 5].map((n) => ['running', n, 5]), ['done', 5, 5]]);
  });

  it('asks once more with what was wrong', async () => {
    const options = await start((question) => {
      const text = translated(question);
      return question.system.includes('An earlier translation') ? text : text.replace('2048', '2000').replace('⟦0⟧', '');
    });
    assert.equal(good(await translatePost(options, 'en')).state, 'done');
    assert.equal(fake.questions.length, 6);
    const retry = fake.questions.find(({ system }) => system.includes('An earlier translation'))!;
    assert.match(retry.system, /numbers missing: 2048/);
    assert.match(retry.system, /a mark of a code block/);
  });

  it('gives a language up when the second try is wrong too', async () => {
    const wrong: [string, (text: string) => string][] = [
      ['code', (text) => text.replace('⟦0⟧', '')],
      ['code', (text) => text.replace('⟦0⟧', '⟦0⟧\n\n⟦1⟧')],
      ['inline-code', (text) => text.replace('pids.max', 'pids.min')],
      ['links', (text) => text.replace('https://example.com/a', 'https://evil.example/')],
      ['headings', (text) => text.replace('## ', '### ')],
      ['tables', (text) => text.replace('| `gh auth` | 5word |\n', '')],
      ['html', (text) => `${text}<img src=x onerror=alert(1)>`],
      ['korean', (text) => text.replace('word', '한국어')],
      ['terms', (text) => text.replace('YOWU DEV WIKI', 'Dev Notes')],
      ['numbers', (text) => text.replace('1,887', '1,887 (77%)')],
    ];
    for (const [rule, change] of wrong) {
      const options = await start((question) => (partOf(question, 'section') ? change(translated(question)) : translated(question)));
      const outcome = await translatePost(options, 'en');
      assert.ok(outcome.state === 'rejected', `${rule}: ${outcome.state}`);
      assert.ok(outcome.problems.some((problem) => problem.rule === rule), `${rule}: ${JSON.stringify(outcome.problems)}`);
      assert.ok(!('body' in outcome), 'there is no text that could be committed by mistake');
    }
  });

  it('does not accept a title in another form, and only notes its length', async () => {
    let options = await start((question) => (partOf(question, 'section') ? translated(question) : '{"title": ["x"], "subtitle": 3}'));
    assert.equal((await translatePost(options, 'en')).state, 'rejected');
    options = await start((question) => (partOf(question, 'section') ? translated(question) : JSON.stringify({ title: 'word '.repeat(20), subtitle: '5 words' })));
    const { title, notes } = good(await translatePost(options, 'en'));
    assert.equal(title.length, 99);
    assert.equal(notes.filter((note) => /자입니다/.test(note)).length, 2);
  });

  it('keeps the other languages when one fails, and stops all of them when cancelled', async () => {
    const options = await start((question) => (question.system.includes('into Japanese') ? { cut: 'か' } : translated(question)));
    const order: string[] = [];
    const outcomes = await translateAll(options, [{ lang: 'ja' }, { lang: 'en' }, { lang: 'zh' }, { lang: 'es' }], ({ lang }) => order.push(lang));
    assert.deepEqual(outcomes.map(({ state }) => state), ['failed', 'done', 'done', 'done']);
    const [failed] = outcomes;
    assert.ok(failed?.state === 'failed' && failed.error.code === 'interrupted');
    assert.equal(order[0], 'ja');

    const stop = new AbortController();
    const slow = await start(() => 'never', { signal: stop.signal });
    const running = translateAll(slow, [{ lang: 'en' }, { lang: 'ja' }]);
    while (fake.open < 2) await wait(5);
    stop.abort();
    assert.ok((await running).every((outcome) => outcome.state === 'failed' && outcome.error.code === 'cancelled'));
  });
});

describe('translating again after a change', () => {
  const first = async (): Promise<Existing> => committed(good(await translatePost(await start(), 'en')));

  it('asks for nothing when nothing has changed', async () => {
    const existing = await first();
    const result = good(await translatePost(await start(), 'en', existing));
    assert.equal(fake.questions.length, 0);
    assert.deepEqual([result.state, result.body], ['done', existing.body]);
    assert.deepEqual(findRecord([result.record!], 'en', path), existing.record);
  });

  it('translates only the changed, new and moved sections', async () => {
    const existing = await first();
    const changed = { ...replace('첫째 항목이다', '첫째 항목은 99다'), title: '새 제목' };
    changed.body = changed.body.replace('## 참고', '## 추가\n\n새로 쓴 절이다.\n\n## 참고');
    const result = good(await translatePost(await start(translated, { source: changed }), 'en', existing));
    assert.equal(result.state, 'done');
    assert.equal(fake.questions.length, 3);
    assert.deepEqual(result.parts.map(({ state }) => state), ['translated', 'kept', 'kept', 'kept', 'translated', 'translated', 'kept']);
    assert.match(result.body, /word 99word/);

    const [intro, symptom, cause, more] = splitSections(source.body) as [string, string, string, string];
    const moved = { ...source, body: [intro, cause, symptom, more].join('') };
    assert.equal(good(await translatePost(await start(translated, { source: moved }), 'en', existing)).state, 'done');
    assert.equal(fake.questions.length, 0);
  });

  it('never replaces a section that a person has changed', async () => {
    const existing = await first();
    const edited = { ...existing, body: existing.body.replace('- word word\n', '- my own words\n') };
    assert.notEqual(edited.body, existing.body);

    // Another section changes: the one of the person is not even looked at.
    const other = good(await translatePost(await start(translated, { source: replace('2048', '4096') }), 'en', edited));
    assert.equal(other.state, 'done');
    assert.match(other.body, /my own words/);
    assert.match(other.body, /4096/);
    assert.equal(findRecord([other.record!], 'en', path)![4]!.machine, undefined, 'the record says that a person wrote it');

    // The same section changes
    const changed = replace('둘째 항목이다', '둘째 항목은 99다');
    const conflict = good(await translatePost(await start(translated, { source: changed }), 'en', edited));
    assert.equal(conflict.state, 'review');
    assert.equal(conflict.body, edited.body);
    assert.equal(conflict.parts[4]!.state, 'conflict');
    assert.match(conflict.parts[4]!.proposal!, /99word/);
    // It is still a conflict the next time, until a person takes the proposal.
    const next = good(await translatePost(await start(translated, { source: changed }), 'en', committed(conflict)));
    assert.equal(next.state, 'review');
    const accepted = acceptProposals(next, path, [4]);
    assert.deepEqual([accepted.state, /my own words/.test(accepted.body), /99word/.test(accepted.body)], ['done', false, true]);
    assert.equal(good(await translatePost(await start(translated, { source: changed }), 'en', committed(accepted))).state, 'done');
    assert.equal(fake.questions.length, 0);
  });

  it('only proposes when the history does not say who wrote the translation', async () => {
    const { record: _, ...unknown } = await first();
    const changed = replace('2048', '4096');
    // The Korean post of that time shows which section has changed.
    const some = good(await translatePost(await start(translated, { source: changed }), 'en', { ...unknown, earlier: source }));
    assert.deepEqual([some.state, some.body, fake.questions.length], ['review', unknown.body, 1]);
    assert.match(some.parts[3]!.proposal!, /4096/);
    // Without it nothing is known.
    const none = good(await translatePost(await start(translated, { source: changed }), 'en', unknown));
    assert.deepEqual([none.state, none.body, none.record], ['review', unknown.body, undefined]);
    assert.match(none.proposal!.body, /4096/);
    // A person has put sections together.
    const existing = await first();
    const joined = { ...existing, body: existing.body.replace(/^## .*\n/m, '') };
    const whole = good(await translatePost(await start(translated, { source: changed }), 'en', joined));
    assert.deepEqual([whole.state, whole.body], ['review', joined.body]);
  });

  it('does not drop a section of a person whose original is gone', async () => {
    const existing = await first();
    const edited = { ...existing, body: existing.body.replace('- word word\n', '- my own words\n') };
    const shorter = { ...source, body: source.body.replace(/## 원인[\s\S]*(?=## 참고)/, '') };
    const result = good(await translatePost(await start(translated, { source: shorter }), 'en', edited));
    assert.deepEqual([result.state, result.body], ['review', edited.body]);
    assert.equal(good(await translatePost(await start(translated, { source: shorter }), 'en', existing)).state, 'done', 'one of the model goes');
  });
});

describe('the record in the commit message', () => {
  const pairs = [1, 2, 3].map((n) => ({ source: digest(`a${n}`), machine: n === 2 ? undefined : digest(`b${n}`) }));
  it('is read back, the newest first', () => {
    const line = writeRecord('en', 'dev/한글/x', pairs);
    const old = writeRecord('en', 'dev/한글/x', [...pairs, ...pairs]);
    assert.deepEqual(findRecord(['fix: typo', `docs: x\n\n${old}\n* later\n${line}\n`, old], 'en', 'dev/한글/x'), pairs);
    assert.equal(findRecord([line], 'ja', 'dev/한글/x'), undefined);
    assert.equal(findRecord([line], 'en', 'dev/other'), undefined);
  });
  it('does not count when it is not complete', () => {
    const line = writeRecord('en', 'a', pairs);
    for (const bad of [line.slice(0, -3), `${line} x`, line.split(' ').slice(0, 4).join(' ')]) assert.equal(findRecord([bad], 'en', 'a'), undefined);
  });
});

describe('comparing a translation with its original', () => {
  it('hides every kind of code block and brings it back', () => {
    for (const body of ['a\n\n> ```sh\n> x\n> ```\n\nb', '- a\n  ```js\n  x\n  ```\n- b', '    indented\n\na', '```md\n## a\n\n~~~\nx\n~~~\n```', 'kein ⟦0⟧ mark\n\n```\nx\n```']) {
      const masked = hideCode(body);
      assert.equal(masked.blocks.length, 1);
      assert.equal(showCode(masked.text, masked), body);
      assert.equal(showCode(masked.text.replace(masked.mark(0), `see ${masked.mark(0)}`), masked), undefined);
    }
    assert.equal(splitSections('a\n\n## b\n\n```\n## c\n```\n### d\n## e').length, 3);
  });

  it('reads numbers as each language writes them', () => {
    const fine: [string, string, 'en' | 'ja' | 'zh' | 'es'][] = [
      ['2027년 1월 2일', 'January 2, 2027', 'en'],
      ['2027년 1월 2일', '2 de enero de 2027', 'es'],
      ['26만 토큰', '260,000 tokens', 'en'],
      ['26만 토큰', '260K tokens', 'en'],
      ['26만 토큰', '26万トークン', 'ja'],
      ['1,726자와 1.5배', '1.726 caracteres y 1,5 veces', 'es'],
      ['2개와 첫 번째', 'two of them', 'en'],
      ['2개', '两个', 'zh'],
      ['버전 2.108.0', 'version 2.108.0', 'en'],
    ];
    for (const [ko, text, lang] of fine) assert.deepEqual([lostNumbers(ko, text, lang), addedNumbers(ko, text, 31)], [[], []], text);
    assert.deepEqual(lostNumbers('872개와 47시간', '827 and 47 hours', 'en'), ['872']);
    assert.deepEqual(addedNumbers('사흘', '3 days, 100%', 31), ['100']);
  });

  it('allows a translated menu in inline code, but no lost name', () => {
    assert.deepEqual(compareStructure('`설정 > 소리`와 `a.b`', '`Settings > Sound` and `a.b`'), []);
    assert.equal(compareStructure('`설정 > 소리`와 `a.b`', '`Settings > Sound` and `a.c`')[0]?.rule, 'inline-code');
  });

  it('notices the mistakes of the trial translations', () => {
    assert.equal(voiceProblems('だが、俺が記事を上げる方法が変わった。', 'ja').length, 1);
    assert.equal(voiceProblems('私が書いた。編集は5本で終えた。', 'ja').length, 0);
    assert.equal(voiceProblems('2025年に書いたものが5編である。', 'ja').length, 1);
    assert.match(termsFor('후원을 끝낸다. 글이 99편이다.', 'es'), /후원 → patrocinio[\s\S]*편 → entradas/);
    assert.doesNotMatch(termsFor('편한 방법', 'ja'), /편 →/);
    assert.equal(voiceProblems('Pero yo uso este wiki solo.', 'es').length, 1);
    assert.equal(voiceProblems('Cerré el Wiki.js y dejé la wiki.', 'es').length, 0);
  });

  it('changes the language of links only where a post exists', () => {
    const text = '[a](/ko/dev/Git/git-stash#x) `[a](/ko/dev/Git/git-stash)` <a href="/ko/dev/Git/git-stash">b</a> [c](https://wiki.yowu.dev/ko/dev/Git/git-stash) [d](/ko/none) [e](/files/ko/x.webp)\n\n[f]: /ko/dev/Git/git-stash';
    assert.equal(
      localizeLinks(text, 'en', path, posts),
      '[a](/en/dev/Git/git-stash#x) `[a](/ko/dev/Git/git-stash)` <a href="/en/dev/Git/git-stash">b</a> [c](https://wiki.yowu.dev/en/dev/Git/git-stash) [d](/ko/none) [e](/files/ko/x.webp)\n\n[f]: /en/dev/Git/git-stash',
    );
  });
});
