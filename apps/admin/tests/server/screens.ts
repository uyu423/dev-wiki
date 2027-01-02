// The built editor behind the server, in Chrome: `pnpm build`, then `pnpm test:screens` with `CHROME_PATH`.
// Shows what only a browser can: that the cookies arrive, and that the headers leave the editor and its preview alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import type { SaveResult, SessionInfo } from '../../server/api.ts';
import { App } from '../../server/app.ts';
import { previewOf } from '../ui/browser.ts';
import { CLIENT, FakeGitHub, freePort, LONG, post, STASH } from './fake.ts';

const executablePath = process.env['CHROME_PATH'];
if (!executablePath) throw new Error('Set CHROME_PATH to the Chrome executable');
const github = new FakeGitHub();
await github.start();
const dist = path.resolve(import.meta.dirname, '../../dist');
// Two images that the build has, whichever they are
const images = fs.readdirSync(path.join(dist, 'wiki/files')).filter((name) => /\.(?:webp|png)$/.test(name)).slice(0, 2);
const RICH = `첫 문단이다.\n\n${images.map((name) => `![예시 이미지](/files/${name})`).join('\n\n')}\n\n\`\`\`bash\ngit stash push\n\`\`\`\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n`;
github.refs.set('main', github.commit([], { [STASH]: post('Git stash 사용법', RICH) }));
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const app = new App({
  config: { host: '127.0.0.1', port, origin, client: CLIENT, access: undefined },
  dist,
  log: () => undefined,
  urls: { web: github.url, api: github.url },
});
await app.listen();
const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox'] });
let isFine = false;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const problems: string[] = [];
  page.on('pageerror', (error) => void problems.push(String(error)));
  // The screens have no icon yet, and Chrome asks for one by itself.
  const isIcon = (address = ''): boolean => address === `${origin}/favicon.ico`;
  page.on('console', (message) => void (['error', 'warn'].includes(message.type()) && !isIcon(message.location().url) && problems.push(message.text())));
  page.on('response', (response) => void (response.status() >= 400 && !isIcon(response.url()) && problems.push(`${response.status()} ${response.url()}`)));

  await page.goto(origin);
  await Promise.all([page.waitForSelector('.post-row .post-title'), page.click('a[href="/auth/login"]')]);
  assert.equal(page.url(), `${origin}/#posts`);
  const cookies = await browser.cookies();
  assert.deepEqual(cookies.map(({ name, httpOnly, secure, sameSite }) => ({ name, httpOnly, secure, sameSite })), [{ name: '__Host-session', httpOnly: true, secure: true, sameSite: 'Lax' }]);
  console.log('ok   logs in');

  await page.click('.post-row .post-title');
  await page.waitForSelector('.cm-content');
  const frame = await previewOf(page);
  await frame.waitForSelector('.mermaid-fig svg', { timeout: 15_000 });
  // Coloured by Shiki, which needs WebAssembly in the worker
  await frame.waitForSelector('.code .line span');
  // Images wait until they are near. Each is brought there.
  const broken = await frame.evaluate(async () => {
    const images = [...document.querySelectorAll<HTMLImageElement>('#_content img')];
    for (const image of images) image.loading = 'eager';
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
    return { count: images.length, broken: images.filter((image) => !image.naturalWidth).map((image) => image.src) };
  });
  assert.equal(broken.count, 2);
  assert.deepEqual(broken.broken, []);
  console.log('ok   shows the preview with images and diagrams');

  const saved = await page.evaluate(
    async (source) => {
      const session = (await (await fetch('/api/session')).json()) as SessionInfo;
      const { commit } = (await (await fetch('/api/posts')).json()) as { commit: string };
      const request = { base: commit, posts: [{ lang: 'ko', path: 'dev/Git/git-worktree', title: 'git worktree로 브랜치 두 개 열기', description: source, tags: ['git'], body: '본문이다.\n' }], images: [] };
      const reply = await fetch('/api/saves', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(request) });
      return { status: reply.status, result: (await reply.json()) as SaveResult, csrf: session.csrf };
    },
    LONG,
  );
  assert.deepEqual([saved.status, github.pulls.length], [200, 1], JSON.stringify(saved.result));
  assert.deepEqual(problems, []);
  console.log('ok   saves a post');

  await page.evaluate((csrf) => fetch('/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: '{}' }), saved.csrf);
  await page.reload();
  await page.waitForSelector('a[href="/auth/login"]');
  assert.deepEqual(await browser.cookies(), []);
  assert.equal(github.access.size, 0);
  console.log('ok   logs out');
  isFine = true;
} catch (error) {
  console.log('FAIL', error);
} finally {
  await browser.close();
  await app.close();
  app.server.closeAllConnections();
  github.stop();
}
process.exit(isFine ? 0 : 1);
