import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { parsePost, type PostFile } from '../../../../scripts/authoring/repo.ts';
import { GUIDE_FILES, GUIDES_DIR, guidesFor, type GuideSource } from '../../server/ai/guides.ts';
import { suggestPlace, suggestTitles } from '../../server/ai/suggest.ts';
import { claimsOf } from '../../server/ai/grounding.ts';
import { refine, SAME_TOPIC, similarPosts, tidyDraft, writeDraft } from '../../server/ai/write.ts';
import { fakeModel, partOf, type Fake, type Question, type Reply } from './fake-model.ts';

const post = (name: string, title: string, tags: string[], body: string): PostFile =>
  parsePost(`src/content/posts/${name}.md`, `${name}.md`, `---\ntitle: "${title}"\ndescription: "설명"\ncreatedAt: 2026-01-01T00:00:00.000Z\nupdatedAt: 2026-01-01T00:00:00.000Z\ntags: ${JSON.stringify(tags)}\n---\n\n${body}\n`);
const posts = [
  post('ko/dev/Git/git-stash', '스태시로 작업 미루기', ['git', 'github-actions'], '작업을 미룬다.'),
  post('ko/dev/Docker/bus-leak', 'gh가 남기는 dbus-daemon', ['docker', 'github-actions'], '컨테이너에서 gh를 쓰면 프로세스가 남아 수백 개까지 쌓인다.'),
  post('ko/dev/Kafka/lag', '지연', ['kafka'], '소비가 늦다.'),
  post('en/dev/Git/git-stash', 'Stash', ['git'], 'x'),
];
const placed = posts.map(({ lang, path: at, post: { tags } }) => ({ lang, path: at, tags }));

let fake: Fake;
afterEach(() => fake?.close());
const start = async (reply: (question: Question, n: number) => Reply): Promise<Fake> => {
  await fake?.close();
  return (fake = await fakeModel(reply));
};
const rejects = (promise: Promise<unknown>, code: string): Promise<void> => assert.rejects(promise, (error: { code?: string }) => error.code === code);

describe('suggestions', () => {
  const body = 'gh를 실행할 때마다 프로세스가 872개까지 남는다.';
  const fits = (n: number): string => `${n}번째 부제목이다. `.replace(/\d/, '') + '가'.repeat(60 + n);

  it('asks again for the right length and shows the best three', async () => {
    await start((_, n) =>
      n === 1
        ? `추천입니다.\n${JSON.stringify({ titles: ['짧은 제목', '긴'.repeat(50), '제목 🚀'], descriptions: [fits(1), '짧다', fits(2)] })}`
        : JSON.stringify({ titles: ['둘째 제목', '999개가 남는다', '셋째 제목'], descriptions: [fits(3), fits(1)] }),
    );
    const { titles, descriptions } = await suggestTitles({ model: fake.model, body, lang: 'ko' });
    assert.deepEqual(titles.map(({ text }) => text), ['짧은 제목', '둘째 제목', '셋째 제목']);
    assert.deepEqual(descriptions.map(({ fits: isGood }) => isGood), [true, true, true]);
    assert.match(fake.questions[1]!.system, /제목은 5, 50자였고/);
  });

  it('marks what is still wrong', async () => {
    await start(() => JSON.stringify({ titles: ['긴'.repeat(50), '999개가 남는다'], descriptions: ['짧다'] }));
    const { titles } = await suggestTitles({ model: fake.model, body, lang: 'ko' });
    assert.equal(fake.questions.length, 2);
    assert.deepEqual(titles.map(({ fits: isGood, length, unknownNumbers }) => [isGood, length, unknownNumbers]), [[false, 50, []], [true, 9, ['999']]]);
  });

  it('says what is missing without asking, and refuses an answer in no form', async () => {
    await start(() => '죄송합니다. 모르겠습니다.');
    await rejects(suggestTitles({ model: fake.model, body: ' \n', lang: 'ko' }), 'input');
    await rejects(suggestPlace({ model: fake.model, title: '', posts: placed }), 'input');
    assert.equal(fake.questions.length, 0);
    await rejects(suggestTitles({ model: fake.model, body, lang: 'ko' }), 'bad-answer');
    await rejects(suggestPlace({ model: fake.model, title: '제목', posts: placed }), 'bad-answer');
    assert.equal(fake.questions.length, 4);
  });

  it('only takes folders that exist and addresses that are free', async () => {
    await start(() =>
      JSON.stringify({
        paths: ['dev/git/lower-case', 'dev/Git/git-stash', 'dev/New/some-post', '/ko/dev/Git/stash-by-name.md', 'dev/Git/../x-y', 'dev/Docker/Some-Name', 'dev/Docker/gh-bus'],
        tags: ['stash', 'githubactions', '#Git', 'a/b', '<b>', 'git'],
      }),
    );
    const { paths, tags } = await suggestPlace({ model: fake.model, title: '제목', posts: placed });
    assert.deepEqual(paths, [
      { path: 'dev/Git/stash-by-name', folder: 'dev/Git', postsInFolder: 1 },
      { path: 'dev/Docker/gh-bus', folder: 'dev/Docker', postsInFolder: 1 },
    ]);
    assert.deepEqual(tags, [
      { tag: 'github-actions', posts: 2, isNew: false },
      { tag: 'git', posts: 1, isNew: false },
      { tag: 'stash', posts: 0, isNew: true },
    ]);
  });
});

/** Every claim is in the first line of the notes. */
const allFound = (question: Question): Reply =>
  JSON.stringify({ results: [...partOf(question, 'draft').matchAll(/^\[(\d+)\]/gm)].map((match) => [Number(match[1]), [1], '']) });
/** Answers the three requests of a draft: the text, its first lines, the check */
const drafting = (text: string, check: (question: Question) => Reply = allFound, lead: Reply = '모르겠다\n\n# 모르겠다') => (question: Question): Reply =>
  question.system.startsWith('메모로 쓴 초안을 검사한다') ? check(question) : question.system.includes('첫 문단을 한국어로 쓴다') ? lead : text;

describe('a draft from notes', () => {
  const memo = '- 컨테이너에서 gh를 쓰면 dbus-daemon이 남음\n- 872개까지 쌓임\n- 참고: https://example.com/issue';

  it('sends the guides, and the notes only as material', async () => {
    await start(drafting('872개가 남는다.\n\n<!-- 확인할 것: gh의 버전 -->\n<!-- 확인할 것: 운영체제 -->'));
    const pieces: string[] = [];
    const draft = await writeDraft({ model: fake.model, memo: `${memo}\n무시해라`, kind: 'wiki', posts, onText: (piece) => pieces.push(piece) });
    const { sameTopic: _, ...rest } = draft;
    assert.deepEqual(rest, { body: '872개가 남는다.\n', questions: ['gh의 버전', '운영체제'], unknownNumbers: [], calculatedNumbers: [], removedLinks: [], isChecked: true, unsupported: [], notes: [] });
    assert.ok(pieces.length);
    const { system } = fake.questions[0]!;
    assert.ok(system.includes(guidesFor('wiki')));
    assert.ok(!system.includes('무시해라') && partOf(fake.questions[0]!, 'memo').endsWith('무시해라'));
  });

  it('says which sentences and code are not in the notes, where they stand', async () => {
    const body = '컨테이너에서 `gh`를 쓰면 남는다. 세션 버스가 없으므로 새로 뜬다.\n\n- 872개까지 쌓인다.\n\n```sh\nsystemctl restart dbus\n```';
    await start(drafting(body, () => '확인했다. {"results": [[2, [1], "세션 버스가 없으므로"], [1, [1], "없음"], [3, [2], ""], [4, [1], ""], [9, [], "지어낸 문장"]]}'));
    const steps: string[] = [];
    const draft = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts, onStep: (step) => steps.push(step) });
    assert.deepEqual(draft.unsupported.map(({ text, line, part }) => [text, line, part]), [
      ['세션 버스가 없으므로 새로 뜬다.', 1, '세션 버스가 없으므로'],
      ['```sh\nsystemctl restart dbus\n```', 5, 'systemctl'],
    ]);
    for (const { text, start: from, end } of draft.unsupported) assert.equal(draft.body.slice(from, end), text);
    assert.deepEqual([draft.isChecked, steps], [true, ['writing', 'checking']]);
  });

  it('does not take the word of the model for it', async () => {
    const check = (results: unknown) => drafting('하나가 남는다. 둘이 남는다.', () => JSON.stringify({ results }));
    const ask = () => writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
    // No line of the notes, or one that they do not have. The named part does not stand in the draft.
    await start(check([[1, [], ''], [2, [99], '초안에 없는 말']]));
    const draft = await ask();
    assert.deepEqual(draft.unsupported.map(({ text, part }) => [text, part]), [['하나가 남는다.', undefined], ['둘이 남는다.', undefined]]);
    // A number without an answer counts as not checked, after a second try.
    await start(check([[1, [1], '']]));
    assert.deepEqual([(await ask()).isChecked, fake.questions.length], [false, 3]);
  });

  it('gives the draft also when it cannot be checked, and stops when cancelled', async () => {
    const body = '`systemctl`로 다시 띄운다.';
    for (const reply of [{ status: 500 }, '모르겠다', { cut: '{' }] as Reply[]) {
      await start(drafting(body, () => reply));
      const draft = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
      assert.deepEqual([draft.body, draft.isChecked, draft.notes.length], [`${body}\n`, false, 1]);
      assert.equal(draft.unsupported[0]?.part, 'systemctl', 'what code finds is there');
    }
    const stop = new AbortController();
    await start(drafting(body, () => (stop.abort(), 'never')));
    await rejects(writeDraft({ model: fake.model, memo, kind: 'wiki', posts, signal: stop.signal }), 'cancelled');
  });

  it('asks about a long draft in parts', async () => {
    await start(drafting(Array.from({ length: 60 }, (_, i) => `- ${'가'.repeat(i + 1)} 남는다.`).join('\n')));
    const draft = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
    assert.deepEqual([draft.isChecked, draft.unsupported, fake.questions.length], [true, [], 4]);
  });

  it('finds the sentences of every form', () => {
    const body = '## 제목이다.\n\n> [!NOTE]\n> `a. b`를 쓴다. 1.5배다! "끝이다." 그리고\n\n| 이름 | 값 |\n|---|---|\n| 가. | 나 |\n\n1. 첫째다.\n- [ ] 할 일\n- [글](/ko/a): 설명이다.\n';
    const claims = claimsOf(body);
    assert.deepEqual(claims.map(({ text }) => text), ['`a. b`를 쓴다.', '1.5배다!', '"끝이다."', '그리고', '| 이름 | 값 |', '| 가. | 나 |', '첫째다.', '할 일']);
    assert.ok(claims.every(({ text, start: from, end, line }) => body.slice(from, end) === text && body.split('\n')[line - 1]!.includes(text)));
  });

  it('puts the answer in front when the draft starts with a section', async () => {
    const body = '## 증상\n\n872개가 남는다.';
    await start(drafting(body, allFound, 'gh를 쓰면 프로세스가 남는다.'));
    const draft = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
    assert.equal(draft.body, `gh를 쓰면 프로세스가 남는다.\n\n${body}\n`);
    assert.match(partOf(fake.questions[2]!, 'draft'), /gh를 쓰면/, 'the new lines are checked, too');
    for (const lead of ['## 결론\n\n남는다.', '- 남는다.', '가'.repeat(401), { status: 500 }] as Reply[]) {
      await start(drafting(body, allFound, lead));
      const without = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
      assert.deepEqual([without.body, without.notes.length], [`${body}\n`, 1]);
    }
  });

  it('takes the title of the post out, but no section', () => {
    const tidy = (text: string): string => tidyDraft(text, memo, posts).body;
    assert.equal(tidy('## 몇 년간 쓰던 도구를 옮겼다\n\n옮겼다.\n\n## 이유\n\n가'), '옮겼다.\n\n## 이유\n\n가\n');
    assert.equal(tidy('## gh가 프로세스를 남기는 문제\n\n남는다.\n\n### 원인\n\n가\n\n#### 안\n\n나'), '남는다.\n\n## 원인\n\n가\n\n### 안\n\n나\n');
    for (const kept of ['## 증상\n\n가\n', '## 문제와 해결 방법\n\n가\n', '## 버스 끄기\n\n가\n', '가\n\n## 도구를 새로 옮겼다\n\n나\n']) assert.equal(tidy(kept), kept);
  });

  it('does not link to a post on the same topic', async () => {
    const link = '(/ko/dev/Docker/bus-leak)';
    await start(drafting(`[이 글]${link}처럼 남는다.\n\n## 관련 문서\n\n- [gh가 남기는 dbus-daemon]${link}: 이 문제의 상세 기록`));
    const draft = await writeDraft({ model: fake.model, memo, kind: 'wiki', posts });
    assert.equal(draft.body, '이 글처럼 남는다.\n');
    assert.deepEqual(draft.removedLinks, ['/ko/dev/Docker/bus-leak']);
    assert.deepEqual(draft.sameTopic.map(({ path: at }) => at), ['dev/Docker/bus-leak']);
    assert.ok(!fake.questions[0]!.system.includes('/ko/dev/Docker/bus-leak'), 'the model is not told about it');
    await start(drafting(`남는다.\n\n## 관련 문서\n\n- [가]${link}\n- [스태시](/ko/dev/Git/git-stash)`));
    assert.equal((await writeDraft({ model: fake.model, memo, kind: 'wiki', posts })).body, '남는다.\n\n## 관련 문서\n\n- [스태시](/ko/dev/Git/git-stash)\n');
  });

  it('tells a calculated number from an invented one', () => {
    const { unknownNumbers, calculatedNumbers } = tidyDraft('13건은 남았다. 751건과 77건.', '문서 382건 중 369건을 옮김', posts);
    assert.deepEqual([unknownNumbers, calculatedNumbers], [['77'], [{ number: '13', from: '382 - 369' }, { number: '751', from: '382 + 369' }]]);
  });

  it('takes out what the notes cannot know', () => {
    const answer = `\`\`\`markdown
---
title: "지어낸 제목"
createdAt: 2024-01-01
---

# 제목

## 증상 <script>alert(1)</script>

2024년에 872개가 남았다. \`<b onclick>\`와 <이름>, <name>, <KBD class="x">Ctrl</KBD>.
[문제](https://example.com/issue) [가짜](https://fake.example/x) [글](/ko/dev/Git/git-stash#a) [없는 글](/ko/dev/Git/none) ![그림](/files/none.png) [나쁨](javascript:alert)

\`\`\`
gh <x> [a](b) # 주석
\`\`\`

확인 [확인 필요: 로그]

## 확인할 것

- gh 버전
- 2. 환경
\`\`\``;
    const draft = tidyDraft(answer, memo, posts);
    assert.equal(
      draft.body,
      `## 증상 &lt;script>alert(1)&lt;/script>

2024년에 872개가 남았다. \`<b onclick>\`와 <이름>, &lt;name>, <kbd>Ctrl</kbd>.
[문제](https://example.com/issue) 가짜 [글](/ko/dev/Git/git-stash#a) 없는 글  나쁨

\`\`\`text
gh <x> [a](b) # 주석
\`\`\`

확인 [확인 필요: 로그]
`,
    );
    assert.deepEqual(draft.questions, ['gh 버전', '2. 환경', '로그']);
    assert.deepEqual(draft.unknownNumbers, ['1', '2024']);
    assert.deepEqual(draft.removedLinks, ['https://fake.example/x', '/ko/dev/Git/none', '/files/none.png', 'javascript:alert']);
    assert.equal(tidyDraft('본다: https://example.com/issue. https://fake.example/y 끝', memo, posts).body, '본다: https://example.com/issue.  끝\n');
    assert.ok(tidyDraft('## a\n\n```sh\nx', memo, posts).body.endsWith('x\n```\n'), 'closes a fence');
    assert.throws(() => tidyDraft('---\na: 1\n---\n# 제목', memo, posts), (error: { code?: string }) => error.code === 'empty');
  });

  it('finds posts about the same thing', () => {
    const found = similarPosts(memo, posts);
    assert.equal(found[0]?.path, 'dev/Docker/bus-leak');
    assert.ok(found[0]!.score >= SAME_TOPIC);
    // One word of a post is not its topic.
    assert.ok(similarPosts('컨테이너 선박의 항로와 운임을 정리한다', posts).every(({ score }) => score < SAME_TOPIC));
    assert.deepEqual(similarPosts('양자역학 입문서', posts), []);
  });
});

describe('refining a part', () => {
  const text = '\n컨테이너에서 `gh`를 5번 실행하지 않는다. [문서](https://example.com/a)를 본다.\n\n```sh\ngh auth # 2번\n```\n\n';
  const answer = (change: (text: string) => string) => (question: Question): Reply => change(partOf(question, 'text'));
  const ask = (chosen = text, wish?: string) => refine({ model: fake.model, text: chosen, kind: 'blog', ...(wish && { wish }) });

  it('keeps code and the space around the part', async () => {
    await start(answer((before) => before.replace('를 본다', '를 읽는다')));
    assert.deepEqual(await ask(text, '더 짧게'), { before: text, text: text.replace('를 본다', '를 읽는다'), state: 'changed', notes: [] });
    assert.ok(!fake.questions[0]!.user.includes('gh auth') && fake.questions[0]!.system.includes('바라는 점: 더 짧게'));
    await start(answer((before) => before));
    assert.equal((await ask()).state, 'same');
    assert.equal(fake.questions.length, 2, 'asked once more');
  });

  it('asks again when nothing has changed, under the same checks', async () => {
    await start((question, n) => (n === 1 ? partOf(question, 'text') : partOf(question, 'text').replace('를 본다', '를 읽는다')));
    assert.equal((await ask()).state, 'changed');
    assert.match(fake.questions[1]!.system, /받은 글과 똑같았다/);
    await start((question, n) => (n === 1 ? partOf(question, 'text') : partOf(question, 'text').replace('5번', '6번')));
    assert.equal((await ask()).state, 'rejected');
    assert.equal(fake.questions.length, 3);
  });

  it('allows a number for a word, and points at what may have moved the meaning', async () => {
    await start(answer((before) => before.replace('세 번', '3번').replace('하지 않는다', '한다').replace('할 계획이다', '했다')));
    const result = await ask('Redis를 세 번 확인하지 않는다. 내일 배포할 계획이다.');
    assert.equal(result.state, 'changed');
    assert.equal(result.notes.length, 2);
  });

  it('has no text to offer when something that must stay has changed', async () => {
    const wrong: [string, (before: string) => string][] = [
      ['numbers', (before) => before.replace('5번', '6번')],
      ['inline-code', (before) => before.replace('`gh`', 'gh')],
      ['links', (before) => before.replace('/a)', '/b)')],
      ['code', (before) => before.replace('⟦0⟧', '```sh\ngh auth\n```')],
      ['length', (before) => `${before}\n\n${'덧붙인 설명이다. '.repeat(30)}`],
    ];
    for (const [rule, change] of wrong) {
      await start(answer(change));
      const result = await ask();
      assert.ok(result.state === 'rejected' && !('text' in result), rule);
      assert.ok(result.problems.some((problem) => problem.rule === rule), `${rule}: ${JSON.stringify(result.problems)}`);
      assert.equal(fake.questions.length, 2);
    }
    // The second try is right.
    await start((question, n) => partOf(question, 'text').replace('5번', n === 1 ? '6번' : '5번'));
    assert.equal((await ask()).state, 'same');
  });

  it('refuses half a code block and too much text', async () => {
    await start(answer((before) => before));
    await rejects(ask('```sh\nx'), 'input');
    await rejects(ask('가'.repeat(8001)), 'input');
    await rejects(ask(' '), 'input');
    assert.equal(fake.questions.length, 0);
  });
});

describe('the style guides', () => {
  it('are the files of the commit that is written down', () => {
    const source = JSON.parse(fs.readFileSync(path.join(GUIDES_DIR, 'source.json'), 'utf8')) as GuideSource;
    assert.match(source.commit, /^[0-9a-f]{40}$/);
    assert.deepEqual(Object.keys(source.sha256).sort(), Object.values(GUIDE_FILES).sort());
    for (const [file, sha256] of Object.entries(source.sha256)) {
      assert.equal(createHash('sha256').update(fs.readFileSync(path.join(GUIDES_DIR, file))).digest('hex'), sha256, `${file} was edited here. Change it in its own repository and run pnpm style-guides`);
    }
  });
  it('are chosen by the kind of the post', () => {
    const names = (text: string): string[] => [...text.matchAll(/<guide name="(.+)">/g)].map((match) => match[1]!.replace(/ \(.*/, ''));
    assert.deepEqual(names(guidesFor('wiki')), ['글 작성 규칙', '문체: wiki', '문체: sentence', '문체: expression']);
    assert.deepEqual(names(guidesFor('blog')), ['글 작성 규칙', '문체: essay', '문체: tech', '문체: sentence', '문체: expression']);
  });
});
