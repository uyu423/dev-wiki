// Builds the real posts as for wiki.yowu.dev, into its own folder, and checks the result as a whole.
// The deploy workflow builds for whatever SITE_URL says, so this shows problems before the switch.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseSiteUrl } from '../site.config.ts';
import { checkDist, checkOldAddresses } from '../scripts/check-dist.ts';

const SITE_URL = 'https://wiki.yowu.dev';
const dir = path.resolve('tmp/production');

// The deploy workflow runs the unit tests with the same SITE_URL. One that knows only the preview would stop the switch.
const units = spawnSync('pnpm', ['test'], { env: { ...process.env, SITE_URL }, encoding: 'utf8', maxBuffer: 1 << 26 });
if (units.status !== 0) throw new Error(`unit tests failed\n${`${units.stdout}${units.stderr}`.slice(-3000)}`);

const started = performance.now();
const env = { ...process.env, SITE_URL, OUT_DIR: dir };
delete (env as Record<string, string | undefined>).POSTS_DIR;
const build = spawnSync('node_modules/.bin/astro', ['build', '--force'], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
if (build.status !== 0) throw new Error(`build failed\n${`${build.stdout}${build.stderr}`.slice(-3000)}`);
console.log(`built in ${Math.round(performance.now() - started)}ms`);

const problems = [
  ...checkDist(dir, parseSiteUrl(SITE_URL)),
  ...checkOldAddresses(dir, fs.readFileSync('tests/data/old-addresses.txt', 'utf8')),
];

const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' });
const count = (end: string) => files.filter((f) => f.endsWith(end)).length;
const html = files.filter((f) => f.endsWith('.html')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')] as const);
const robots = (value: string) => html.filter(([, text]) => text.includes(`<meta name="robots" content="${value}"`));
// Only 404.html and thin tag pages may be left out of search results.
for (const [file] of robots('noindex')) if (file !== '404.html') problems.push(`${file}: noindex`);
for (const [file] of robots('noindex, follow')) if (!/^\w\w\/tags\//.test(file)) problems.push(`${file}: noindex`);

console.log({
  html: html.length,
  markdown: count('.md'),
  pictures: count('.png') - files.filter((f) => f.startsWith('files/') && f.endsWith('.png')).length,
  sitemap: fs.readFileSync(path.join(dir, 'sitemap.xml'), 'utf8').match(/<loc>/g)?.length,
  sitemapBytes: fs.statSync(path.join(dir, 'sitemap.xml')).size,
  thinTagPages: robots('noindex, follow').length,
  llmsBytes: fs.statSync(path.join(dir, 'llms.txt')).size,
  pictureBytes: files.filter((f) => f.startsWith('og/') && f.endsWith('.png')).reduce((sum, f) => sum + fs.statSync(path.join(dir, f)).size, 0),
});

for (const problem of problems.slice(0, 50)) console.error(problem);
console.log(problems.length ? `${problems.length} problems` : 'production build is fine');
process.exit(problems.length ? 1 : 0);
