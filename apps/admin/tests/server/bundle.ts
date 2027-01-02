// Runs the built server the way the container does: `pnpm build`, `pnpm build:server`, then `pnpm test:bundle`.
// Only sharp is there as a package, and Node refuses to write anywhere but in the folder for temporary files.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { GUIDE_FILES } from '../../server/ai/guides.ts';
import type { CheckInput, CheckOutput } from '../../server/check-worker.ts';
import type { PostToSave } from '../../server/api.ts';
import { freePort, LONG } from './fake.ts';

const admin = path.resolve(import.meta.dirname, '../..');
const app = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-bundle-'));
const scratch = path.join(app, 'tmp');
fs.mkdirSync(scratch);
for (const name of ['dist', 'dist-server']) fs.cpSync(path.join(admin, name), path.join(app, name), { recursive: true });
fs.mkdirSync(path.join(app, 'node_modules'));
fs.symlinkSync(fs.realpathSync(path.join(admin, 'node_modules/sharp')), path.join(app, 'node_modules/sharp'));

const run = (env: Record<string, string>, folder = 'dist-server'): { child: ChildProcess; output: () => string } => {
  const rights = ['--permission', '--allow-fs-read=*', `--allow-fs-write=${scratch}`, '--allow-addons', '--allow-worker'];
  const child = spawn(process.execPath, [...rights, `${folder}/main.js`], { cwd: app, env: { TMPDIR: scratch, ...env } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += String(part)));
  return { child, output: () => output };
};
const ask = (port: number, address: string, headers: Record<string, string> = {}): Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }> =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: address, headers, agent: false }, (response) => {
        let text = '';
        response.on('data', (part) => (text += String(part)));
        response.on('end', () => resolve({ status: response.statusCode!, text, headers: response.headers }));
      })
      .on('error', reject);
  });

const SECRET = 'not-a-real-secret-0123456789';
const KEY = 'not-a-real-key-0123456789';
const tests: Record<string, () => Promise<void>> = {
  async 'holds one server and no other program'() {
    const code = fs.readFileSync(path.join(app, 'dist-server/main.js'), 'utf8');
    assert.equal(code.match(/createServer\(/g)?.length, 1);
    assert.ok(!code.includes('import.meta.main'));
  },

  async 'does not start without its settings'() {
    const { child, output } = run({ GITHUB_CLIENT_SECRET: SECRET, ACCESS_DISABLED: '1', HOST: '0.0.0.0' });
    const [code] = (await once(child, 'exit')) as [number];
    assert.equal(code, 1);
    for (const name of ['ADMIN_ORIGIN', 'GITHUB_CLIENT_ID', 'ACCESS_DISABLED']) assert.match(output(), new RegExp(name));
    assert.ok(!output().includes(SECRET));
  },

  async 'answers, and stops when it is told to'() {
    const port = await freePort();
    const secret = path.join(app, 'secret');
    fs.writeFileSync(secret, `${SECRET}\n`);
    const env = { HOST: '127.0.0.1', PORT: String(port), ADMIN_ORIGIN: `http://127.0.0.1:${port}`, GITHUB_CLIENT_ID: 'Iv23.testclient', GITHUB_CLIENT_SECRET_FILE: secret, ACCESS_DISABLED: '1' };
    const { child, output } = run(env);
    try {
      for (let tries = 0; !output().includes('"start"'); tries++) {
        assert.ok(tries < 100 && child.exitCode === null, output());
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual(await ask(port, '/healthz').then(({ status, text }) => [status, text]), [200, 'ok']);
      const page = await ask(port, '/');
      assert.match(page.text, /\/auth\/login/);
      assert.ok(!page.text.includes('assets/'));
      assert.equal((await ask(port, '/api/posts')).status, 401);
      assert.equal((await ask(port, '/wiki.json')).status, 401);
      assert.equal((await ask(port, '/preview-frame.js')).status, 200);
      assert.equal((await ask(port, '/', { Host: 'elsewhere.test' })).status, 403);
      const away = await ask(port, '/auth/login');
      assert.match(away.headers.location ?? '', /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
      assert.ok(!output().includes(SECRET));
    } finally {
      child.kill('SIGTERM');
    }
    const [code] = child.exitCode === null ? ((await once(child, 'exit')) as [number]) : [child.exitCode];
    assert.equal(code, 0, output());
  },

  async 'has the guides that the model writes by'() {
    const guides = ['WRITING.md', ...Object.values(GUIDE_FILES).map((name) => `guides/${name}`)];
    for (const [name, from] of [['WRITING.md', path.resolve(admin, '../../docs/WRITING.md')], ...Object.values(GUIDE_FILES).map((one) => [`guides/${one}`, path.join(admin, 'server/ai/guides', one)])]) {
      assert.ok(fs.readFileSync(path.join(app, 'dist-server', name!)).equals(fs.readFileSync(from!)), name);
    }
    // With a model the server reads them before it starts. It asks nobody until somebody asks it.
    const settings = (port: number): Record<string, string> => ({
      HOST: '127.0.0.1', PORT: String(port), ADMIN_ORIGIN: `http://127.0.0.1:${port}`, GITHUB_CLIENT_ID: 'Iv23.testclient', GITHUB_CLIENT_SECRET: SECRET, ACCESS_DISABLED: '1',
      BASALT_URL: 'http://127.0.0.1:9', BASALT_API_KEY: KEY,
    });
    const good = run(settings(await freePort()));
    for (let tries = 0; !good.output().includes('"start"'); tries++) {
      assert.ok(tries < 100 && good.child.exitCode === null, good.output());
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    good.child.kill('SIGTERM');
    if (good.child.exitCode === null) await once(good.child, 'exit');
    assert.ok(!good.output().includes(KEY));
    // Each of them is needed, so none can go missing without a word.
    for (const [i, name] of guides.entries()) {
      const folder = `without-${i}`;
      fs.cpSync(path.join(app, 'dist-server'), path.join(app, folder), { recursive: true });
      fs.rmSync(path.join(app, folder, name));
      const { child, output } = run(settings(await freePort()), folder);
      const [code] = (await once(child, 'exit')) as [number];
      assert.equal(code, 1, name);
      assert.match(output(), /guides/, name);
      assert.ok(!output().includes(KEY));
    }
  },

  async 'checks posts, diagrams among them'() {
    const root = path.join(scratch, 'check');
    fs.mkdirSync(root);
    const diagram = (text: string): string => `\`\`\`mermaid\n${text}\n\`\`\`\n`;
    const save = { lang: 'ko', title: '도표를 넣은 글', description: LONG, tags: ['git'] } satisfies Omit<PostToSave, 'path' | 'body'>;
    const workerData: CheckInput = {
      root, key: 'k', now: Date.now(), posts: [], publicFiles: [], changed: [], newImages: [], accepted: [],
      saves: [{ ...save, path: 'dev/Git/good', body: diagram('graph LR\n  a --> b') }, { ...save, path: 'dev/Git/bad', body: diagram('graph LR\n  a --> --> ((') }],
    };
    fs.mkdirSync(path.join(root, 'src/content/posts/ko/dev/Git'), { recursive: true });
    const worker = new Worker(path.join(app, 'dist-server/check-worker.js'), { workerData, env: {} });
    const [{ saved, findings }] = (await once(worker, 'message')) as [CheckOutput];
    assert.equal(saved.length, 2, JSON.stringify(findings));
    assert.deepEqual(findings.filter(({ rule }) => rule === 'mermaid').map((finding) => finding.path), ['dev/Git/bad']);
  },
};

const results = await Promise.all(
  Object.entries(tests).map(async ([name, test]) => {
    try {
      await test();
      console.log('ok  ', name);
      return true;
    } catch (error) {
      console.log('FAIL', name, '\n', error);
      return false;
    }
  }),
);
fs.rmSync(app, { recursive: true, force: true });
process.exit(results.every(Boolean) ? 0 : 1);
