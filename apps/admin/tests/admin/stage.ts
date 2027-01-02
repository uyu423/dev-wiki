// The whole admin with nothing real behind it: the built screens, the server, and a GitHub, a Cloudflare Access and a
// model that only pretend. For the tests in Chrome and for `pnpm demo`.
import fs from 'node:fs';
import path from 'node:path';
import { App } from '../../server/app.ts';
import type { LogEntry } from '../../server/log.ts';
import { accessToken, AUDIENCE, CLIENT, FakeGitHub, freePort, post, TEAM } from '../server/fake.ts';
import { wellSaid } from '../server/writer.ts';
import { fakeModel, type Fake, type Question, type Reply } from '../unit/fake-model.ts';

export const DIST = path.resolve(import.meta.dirname, '../../dist');
export const fileOf = (lang: string, place: string): string => `src/content/posts/${lang}/${place}.md`;

type Say = (question: Question) => Reply | Promise<Reply>;
export interface StageOptions {
  files?: Record<string, string | Buffer>;
  port?: number;
  /** What a browser has to send like Cloudflare does. False: the server runs without Access. */
  hasAccess?: boolean;
  hasModel?: boolean;
  timeout?: number;
}
export interface Stage {
  origin: string;
  github: FakeGitHub;
  model: Fake;
  logs: LogEntry[];
  /** From now on the model says this. */
  say: (next: Say) => void;
  /** The headers of somebody whom Cloudflare Access lets through */
  headers: () => Record<string, string>;
  /** The server is gone, and comes back with an empty memory. */
  goDown: () => Promise<void>;
  comeBack: () => Promise<void>;
  close: () => Promise<void>;
}

const KAFKA = '컨슈머가 메시지를 어디까지 읽었는지 보는 방법이다.\n\n## 확인하는 명령\n\n그룹 이름을 넣으면 파티션마다 밀린 수가 나온다.\n\n```bash\nkafka-consumer-groups.sh --describe --group orders\n```\n\n## 밀린 수가 늘 때\n\n컨슈머를 늘리거나 한 번에 가져오는 수를 바꾼다.\n';
/** Invented posts, so that no test depends on a real one */
export const POSTS: Record<string, string> = {
  'package.json': '{}',
  [fileOf('ko', 'dev/Git/git-stash')]: post('Git stash 사용법', '첫 문단이다.\n\n## 저장하기\n\n변경을 치워 둔다.\n\n```bash\ngit stash push\n```\n\n## 가져오기\n\n치워 둔 변경을 다시 꺼낸다.\n\n마지막 문단이다.\n'),
  [fileOf('en', 'dev/Git/git-stash')]: post('How to use git stash', 'The first paragraph.\n\n## Saving\n\nPut the change away.\n\n```bash\ngit stash push\n```\n\n## Getting it back\n\nTake the change out again.\n\nThe last paragraph.\n'),
  [fileOf('ko', 'dev/Git/git-rebase')]: post('Git rebase 사용법', '커밋을 옮기는 방법이다.\n\n## 순서\n\n먼저 브랜치를 고른다.\n', ['git', 'branch']),
  [fileOf('ko', 'dev/Kafka/consumer-lag')]: post('Kafka 컨슈머 지연 확인하기', KAFKA, ['kafka']),
  [fileOf('ko', 'cooking/kimchi-stew')]: post('김치찌개 끓이기', '김치를 먼저 볶는다.\n', ['cooking']),
};

/** Copies of the posts and images of this repository, for the demo and for measuring. No test may depend on them. */
export function realFiles(): Record<string, string | Buffer> {
  const root = path.resolve(import.meta.dirname, '../../../..');
  const files: Record<string, string | Buffer> = { 'package.json': '{}' };
  for (const folder of ['src/content/posts', 'public/files']) {
    for (const name of fs.readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' })) {
      const file = path.join(folder, name);
      if (fs.statSync(path.join(root, file)).isFile()) files[file] = fs.readFileSync(path.join(root, file));
    }
  }
  return files;
}

export async function stage({ files = POSTS, port: wanted, hasAccess = true, hasModel = true, timeout = 1500 }: StageOptions = {}): Promise<Stage> {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('Run `pnpm build` first');
  const github = new FakeGitHub();
  await github.start();
  github.refs.set('main', github.commit([], files));
  let say: Say = wellSaid;
  const model = await fakeModel((question) => say(question));
  const port = wanted ?? (await freePort());
  const origin = `http://127.0.0.1:${port}`;
  const logs: LogEntry[] = [];
  const make = async (): Promise<App> => {
    const app = new App({
      config: { host: '127.0.0.1', port, origin, client: CLIENT, access: hasAccess ? { team: TEAM, audience: AUDIENCE } : undefined },
      dist: DIST, timeout, changes: 1000, urls: { web: github.url, api: github.url }, certs: `${github.url}/certs`,
      log: (entry) => void logs.push(entry),
      ...(hasModel && { model: model.model }),
    });
    await app.listen();
    return app;
  };
  let app: App | undefined = await make();
  const goDown = async (): Promise<void> => {
    const old = app;
    app = undefined;
    old?.server.closeAllConnections();
    await old?.close();
    old?.server.closeAllConnections();
  };
  return {
    origin, github, model, logs,
    say: (next) => void (say = next),
    headers: (): Record<string, string> => (hasAccess ? { 'Cf-Access-Jwt-Assertion': accessToken(github.keys[0]!) } : {}),
    goDown,
    async comeBack() {
      app ??= await make();
    },
    async close() {
      await goDown();
      github.stop();
      await model.close();
    },
  };
}
