// Builds the site from the test fixtures, away from the real posts and the real output.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TMP = path.resolve('tmp/ui');
const POSTS = path.join(TMP, 'posts');

/** The fixtures plus enough short posts for three list pages. */
export function preparePosts(): void {
  fs.rmSync(POSTS, { recursive: true, force: true });
  fs.cpSync('tests/fixtures/posts', POSTS, { recursive: true });
  for (let i = 1; i <= 65; i++) {
    const date = new Date(Date.UTC(2018, 0, i)).toISOString();
    const text = `---\ntitle: "채움 글 ${i}"\ndescription: ""\ncreatedAt: ${date}\nupdatedAt: ${date}\ntags: []\n---\n\n본문 ${i}\n`;
    fs.writeFileSync(path.join(POSTS, `ko/notes/filler-${i}.md`), text);
  }
}

export function build(name: string, siteUrl: string): Promise<string> {
  const outDir = path.join(TMP, name);
  const child = spawn('node_modules/.bin/astro', ['build', '--force'], {
    env: { ...process.env, SITE_URL: siteUrl, POSTS_DIR: POSTS, OUT_DIR: outDir, CACHE_DIR: path.join(TMP, `${name}-cache`) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (data) => (log += data));
  child.stderr.on('data', (data) => (log += data));
  return new Promise((resolve, reject) => {
    child.on('close', (code) => (code === 0 ? resolve(outDir) : reject(new Error(`build ${name} failed\n${log.slice(-3000)}`))));
  });
}

export const htmlFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.html'))
    .map((f) => path.join(dir, f));
