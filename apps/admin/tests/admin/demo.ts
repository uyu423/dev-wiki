// The admin to click through: `pnpm --filter dev-wiki-admin demo`. The posts are copies of those in this repository.
// Nothing goes to GitHub or to a model, and everything is gone when it ends. Not a part of the image.
import { frontmatterOf } from '../../../../scripts/authoring/new.ts';
import { langOf, taskOf, wellSaid, type Task } from '../server/writer.ts';
import { fileOf, realFiles, stage } from './stage.ts';

const files = realFiles();
const port = Number(process.env['PORT'] ?? 4410);
const { origin, github, say } = await stage({ files, port, hasAccess: false, timeout: 15_000 });
github.now = Date.now;

// ---- As slow as the real ones, or a little faster ----
const pause = (from: number, to: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, from + Math.random() * (to - from)));
/** The first Spanish translation fails, so that this can be seen too. */
let isFailing = true;
const TIMES: Record<Task, [number, number]> = { titles: [1500, 2500], place: [1500, 2500], draft: [3000, 5000], lead: [600, 900], check: [1500, 2500], refine: [1200, 2500], translate: [1500, 4000] };
say(async (question) => {
  await pause(...TIMES[taskOf(question)]);
  if (langOf(question) === 'Spanish' && isFailing) {
    isFailing = false;
    return { status: 400 };
  }
  return wellSaid(question);
});

/** The checks of a pull request take 20 seconds here, the deployment 15. A post with the word `실패` fails. */
const CHECK = 20_000;
const DEPLOY = 15_000;
const begun = new Map<string, number>();
const step = (commit: string, name: string, from: number, to: number): void => {
  const since = Date.now() - begun.get(commit)!;
  if (since < from) return;
  const isDone = since >= to;
  const isBad = isDone && name === 'checks' && [...github.files(commit)].some(([file]) => file.endsWith('.md') && !files[file] && github.text(commit, file)?.includes('검사 실패'));
  github.check(commit, name, isDone ? 'completed' : 'in_progress', isDone ? (isBad ? 'failure' : 'success') : null);
  const run = github.runs.get(commit)!.at(-1) as { started_at: string; completed_at: string | null };
  run.started_at = new Date(begun.get(commit)! + from).toISOString();
  run.completed_at = isDone ? new Date(begun.get(commit)! + to).toISOString() : null;
};
setInterval(() => {
  for (const pull of github.pulls) {
    const commit = pull.merge_commit_sha ?? pull.head.sha;
    if (!begun.has(commit)) begun.set(commit, Date.now());
    if (pull.merge_commit_sha) {
      step(commit, 'scope', 1000, 3000);
      step(commit, 'build', 3000, DEPLOY - 3000);
      step(commit, 'deploy', DEPLOY - 3000, DEPLOY);
    } else if (pull.state === 'open') step(commit, 'checks', 2000, CHECK);
  }
}, 1000).unref();

// ---- Something in hand from the start: a pull request whose checks found a broken link ----
const now = new Date();
const broken = `${frontmatterOf({ title: '예시: 검사에서 걸린 글', description: '검사에서 나온 문제를 고치러 가는 화면을 보려고 넣은 예시 글이다. 본문의 링크 하나가 없는 글로 이어지게 해 두어서 검사에 실패한다.', createdAt: now, updatedAt: now, tags: ['git'] })}
첫 문단이다.

## 없는 글로 가는 링크

[이 링크](/ko/dev/Git/no-such-post)는 없는 글로 간다. 그래서 검사 실패가 나온다.
`;
const head = github.commit([github.refs.get('main')!], { [fileOf('ko', 'dev/Git/example-failed')]: broken }, 'docs(post): add dev/Git/example-failed (ko)');
github.addPull('admin/example-failed', head, { title: 'docs(post): add dev/Git/example-failed (ko)' });
begun.set(head, Date.now() - CHECK);

console.log(`
  위키 어드민 데모: ${origin}

  GitHub, 번역 모델, 검사, 배포를 모두 흉내만 냅니다. 저장소에는 아무것도 올라가지 않습니다.
  로그인 단추를 누르면 바로 들어갑니다. 첫 스페인어 번역은 일부러 한 번 실패합니다.
  다른 컴퓨터에서 보려면 SSH로 포트를 이으세요: ssh -L ${port}:127.0.0.1:${port} <이 서버>
  포트를 바꾸려면 PORT를 정하세요. 끝내려면 Ctrl+C를 누르세요.
`);
