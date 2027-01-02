// Runs every AI feature on real posts with the real model, and writes the times, the checks and the texts.
//   BASALT_URL=… BASALT_API_KEY=… pnpm ai:eval --out <folder> [--only translate,suggest,draft,refine]
// The checks find what code can find. Whether a text says the same is for a person: read the files in the folder.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadPosts, openRepo, type PostFile } from '../../../scripts/authoring/repo.ts';
import { LANG_NAMES } from '../../../src/i18n/langs.ts';
import { AiError, modelFromEnv, refine, suggestPlace, suggestTitles, translatePost, writeDraft, type Kind, type Model, type Target } from '../server/ai/index.ts';
import { claimsOf } from '../server/ai/grounding.ts';

const TASKS = ['translate', 'suggest', 'draft', 'refine'] as const;
const TRANSLATE = ['dev/Wiki-js/moving-from-wiki-js-to-astro', 'dev/Docker/gh-cli-dbus-daemon-leak'];
const SUGGEST = [...TRANSLATE, 'dev/MongoDB/secondary-read-staleconfig', 'tips/wireless-charging-slow-in-car', 'dev/Git/git-stash'];
const LANGS: Target[] = ['en', 'ja', 'zh', 'es'];
const DRAFTS: { name: string; kind: Kind; memo: string }[] = [
  {
    name: 'wiki',
    kind: 'wiki',
    memo: `- 컨테이너에서 gh 명령을 쓸 때마다 dbus-daemon 프로세스가 하나씩 남음
- 872개까지 쌓여서 Chromium이 스레드를 못 만들고 죽음
- gh가 토큰을 keyring에서 찾으려고 세션 버스를 띄우는 것이 원인
- DBUS_SESSION_BUS_ADDRESS=disabled: 를 주니 더 안 남음
- gh 래퍼 스크립트에 넣어서 해결`,
  },
  {
    name: 'blog',
    kind: 'blog',
    memo: `- 몇 년간 개인 서버에서 쓰던 Wiki.js를 Astro 정적 사이트로 옮김. 호스팅은 GitHub Pages
- 혼자 쓰는 위키라 공동 편집, 여러 사이트 기능은 안 씀
- 글은 대부분 AI로 등록해서 에디터를 쓸 일이 줄었음
- 서버를 외부에 열어 두는 것이 부담이었음
- 문서 382건 중 369건을 옮기고 주소를 유지함. 사흘 걸림`,
  },
  {
    // Short, and the model knows much more about it than the notes say
    name: 'wiki-413',
    kind: 'wiki',
    memo: `- nginx 뒤의 서비스에 파일을 올리면 413 오류가 남
- client_max_body_size를 20m으로 올려서 해결`,
  },
];
const REFINE: { kind: Kind; text: string; wish?: string }[] = [
  {
    kind: 'wiki',
    text: `\`gh\` 명령의 실행이 수행되어질 때마다 \`dbus-daemon\` 프로세스가 1개씩 잔존하게 되는 현상이 발견되었으며, 이를 통해 프로세스 수가 872개까지 증가하게 되었다. 이 문제에 대한 해결을 위해서는 아래와 같은 환경 변수의 설정이 필요하다.

\`\`\`sh
export DBUS_SESSION_BUS_ADDRESS=disabled:
\`\`\`

다만 [키링](https://example.com/keyring)을 사용하지 못하게 되므로 토큰이 저장되지 않을 수도 있다.`,
  },
  {
    kind: 'blog',
    wish: '더 짧게',
    text: '이번 이전 작업은 단순한 도구 교체가 아니라 운영 방식의 혁신적인 변화였다. 문서 382건 중 369건을 성공적으로 이전하였고, 나머지 13건은 아직 옮기지 않았다. 편집기는 추후 별도로 개발을 진행할 예정이다.',
  },
];

const { values } = parseArgs({ options: { out: { type: 'string' }, only: { type: 'string', default: TASKS.join() } } });
const root = path.resolve(import.meta.dirname, '../../..');
const out = path.resolve(process.env['INIT_CWD'] ?? process.cwd(), values.out ?? path.join(root, 'tmp/ai-eval'));
const only = values.only.split(',');
const unknown = only.find((name) => !(TASKS as readonly string[]).includes(name));
if (unknown !== undefined) throw new Error(`--only ${unknown}: choose from ${TASKS.join(', ')}`);
const connected = modelFromEnv();
if (!connected) {
  console.error('Set BASALT_URL and BASALT_API_KEY first.');
  process.exit(2);
}

/** Requests since the last look. More than needed means that an answer failed its checks. */
let requests = 0;
let slowest = 0;
const model: Model = {
  async ask(ask) {
    requests++;
    const answer = await connected.ask(ask);
    slowest = Math.max(slowest, answer.firstMs);
    return answer;
  },
};

const posts = loadPosts(openRepo(root));
const places = posts.map(({ lang, path: at, post }) => ({ lang, path: at, tags: post.tags }));
const korean = (at: string): PostFile => {
  const post = posts.find((other) => other.lang === 'ko' && other.path === at);
  if (!post) throw new Error(`${at} is not a post any more. Choose another one in scripts/ai-eval.ts`);
  return post;
};
const report: string[] = [];
const say = (line: string): void => {
  console.log(line);
  report.push(line);
};
const table = (title: string, columns: string[]): void => say(`\n## ${title}\n\n| ${columns.join(' | ')} |\n|${'---|'.repeat(columns.length)}`);
const row = (...cells: (string | number)[]): void => say(`| ${cells.map((cell) => String(cell).replace(/\s+/g, ' ').replaceAll('|', '\\|') || '-').join(' | ')} |`);
const save = (name: string, text: string): void => fs.writeFileSync(path.join(out, name), text);
const nameOf = (at: string): string => at.slice(at.lastIndexOf('/') + 1);

let failures = 0;
/** One line of a table. A failure is a line too, and the others go on. */
async function measure<T>(task: () => Promise<T>, line: (result: T, seconds: string) => void, failed: (code: string, seconds: string) => void): Promise<void> {
  requests = 0;
  slowest = 0;
  const started = performance.now();
  const seconds = (): string => ((performance.now() - started) / 1000).toFixed(1);
  try {
    const result = await task();
    line(result, seconds());
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    failures++;
    failed(error.code, seconds());
  }
}

fs.mkdirSync(out, { recursive: true });
say(`# AI 평가 ${new Date().toISOString()}`);

if (only.includes('translate')) {
  table('번역', ['글', '언어', '초', '요청', '첫 글자 최대(초)', '결과', '확인할 것']);
  for (const at of TRANSLATE) {
    const { body, post } = korean(at);
    // One language after the other, so that the times can be compared.
    for (const lang of LANGS) {
      await measure(
        () => translatePost({ model, path: at, source: { title: post.title, description: post.description, body }, posts: places }, lang),
        (outcome, seconds) => {
          if (outcome.state !== 'done') failures++;
          const text = outcome.state === 'rejected' ? outcome.rejected : outcome.state === 'failed' ? undefined : outcome;
          const notes = outcome.state === 'rejected' ? outcome.problems.map(({ at: where, message }) => `${where}: ${message}`) : outcome.state === 'failed' ? [outcome.error.code] : outcome.notes;
          if (text) save(`translate-${nameOf(at)}-${lang}.md`, `# ${text.title}\n\n> ${text.description}\n\n${text.body}`);
          row(nameOf(at), LANG_NAMES[lang], seconds, requests, (slowest / 1000).toFixed(1), outcome.state, notes.join('<br>'));
        },
        (code, seconds) => row(nameOf(at), LANG_NAMES[lang], seconds, requests, '', code, ''),
      );
    }
  }
}

if (only.includes('suggest')) {
  const texts: string[] = [];
  table('추천', ['글', '종류', '초', '요청', '결과']);
  for (const at of SUGGEST) {
    const { body, post } = korean(at);
    texts.push(`\n## ${post.title}\n`);
    await measure(
      () => suggestTitles({ model, body, lang: 'ko' }),
      ({ titles, descriptions }, seconds) => {
        const good = (lines: typeof titles): string => `${lines.filter(({ fits, unknownNumbers }) => fits && !unknownNumbers.length).length}/${lines.length}`;
        row(nameOf(at), '제목, 부제목', seconds, requests, `길이와 숫자가 맞는 제목 ${good(titles)}, 부제목 ${good(descriptions)}`);
        texts.push(...[...titles, ...descriptions].map(({ text, length }) => `- ${length}자: ${text}`));
      },
      (code, seconds) => row(nameOf(at), '제목, 부제목', seconds, requests, code),
    );
    // As if the post was not written yet
    const others = places.filter((other) => other.path !== at);
    await measure(
      () => suggestPlace({ model, title: post.title, description: post.description, posts: others }),
      ({ paths, tags }, seconds) => {
        const folder = at.slice(0, at.lastIndexOf('/'));
        const rank = paths.findIndex((found) => found.folder === folder) + 1;
        row(nameOf(at), '경로, 태그', seconds, requests, `경로 ${paths.length}개, 실제 폴더는 ${rank ? `${rank}번째` : '없음'}, 태그 ${tags.length}개 중 새 태그 ${tags.filter(({ isNew }) => isNew).length}개`);
        texts.push(...paths.map((found) => `- ${found.path}`), `- ${tags.map(({ tag, isNew }) => (isNew ? `${tag}(새 태그)` : tag)).join(', ')}`);
      },
      (code, seconds) => row(nameOf(at), '경로, 태그', seconds, requests, code),
    );
  }
  save('suggest.md', texts.join('\n'));
}

if (only.includes('draft')) {
  table('초안', ['메모', '초', '첫 글자(초)', '근거 확인(초)', '요청', '글자', '문장과 코드', '근거 없음', '확인할 것', '메모에 없는 숫자', '계산한 숫자', '지운 링크', '같은 주제의 글', '알림']);
  for (const { name, kind, memo } of DRAFTS) {
    /** When the text was written and the checks began */
    let written = 0;
    let first = 0;
    await measure(
      () =>
        writeDraft({
          model,
          kind,
          memo,
          posts,
          onStep: (step) => {
            if (step === 'checking') [written, first] = [performance.now(), slowest];
          },
        }),
      (draft, seconds) => {
        const checking = ((performance.now() - written) / 1000).toFixed(1);
        const { body, questions, unsupported } = draft;
        const marked = unsupported.map(({ line, text, part }) => `- ${line}행: ${text.replace(/\s+/g, ' ')}${part ? ` (${part.replace(/\s+/g, ' ')})` : ''}`);
        save(`draft-${name}.md`, `${body}\n---\n\n메모에 근거가 없는 곳${draft.isChecked ? '' : ' (모델이 확인하지 못함)'}:\n${marked.join('\n')}\n\n확인할 것:\n${questions.map((question) => `- ${question}`).join('\n')}\n\n메모:\n${memo}\n`);
        row(
          name, seconds, (first / 1000).toFixed(1), checking, requests, body.length, claimsOf(body).length, `${unsupported.length}개${draft.isChecked ? '' : ' (확인 실패)'}`,
          `${questions.length}개`, draft.unknownNumbers.join(', '), draft.calculatedNumbers.map(({ number, from }) => `${number} = ${from}`).join(', '), draft.removedLinks.length,
          draft.sameTopic.map(({ score, title }) => `${score} ${title}`).join('<br>'), draft.notes.join('<br>'),
        );
        if (!draft.isChecked) failures++;
      },
      (code, seconds) => row(name, seconds, '', '', requests, code, '', '', '', '', '', '', '', ''),
    );
  }
}

if (only.includes('refine')) {
  table('다듬기', ['성격', '초', '요청', '글자', '결과', '확인할 것']);
  for (const [n, request] of REFINE.entries()) {
    await measure(
      () => refine({ model, ...request }),
      (result, seconds) => {
        const isRejected = result.state === 'rejected';
        if (isRejected) failures++;
        save(`refine-${n + 1}-${request.kind}.md`, `${request.text}\n\n---\n\n${isRejected ? '(쓸 수 없는 답)' : result.text}\n`);
        row(request.kind, seconds, requests, `${request.text.length} → ${isRejected ? '-' : result.text.length}`, result.state, (isRejected ? result.problems.map(({ message }) => message) : result.notes).join('<br>'));
      },
      (code, seconds) => row(request.kind, seconds, requests, '', code, ''),
    );
  }
}

save('report.md', `${report.join('\n')}\n`);
console.log(`\n${failures ? `${failures} failed. ` : ''}Texts and report.md are in ${out}`);
process.exitCode = failures ? 1 : 0;
