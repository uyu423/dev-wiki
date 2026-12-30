// Checks a finished build, so that a change cannot ship a broken sitemap or lose an address.
// Runs after every build in `pnpm verify`, and so in the deploy workflow. Reads SITE_URL and OUT_DIR.
import fs from 'node:fs';
import path from 'node:path';
import { parseSiteUrl, type SiteConfig } from '../site.config.ts';
import { DEFAULT_LANG, isLang, LANGS } from '../src/i18n/langs.ts';
import { resolveFile } from './serve.ts';

interface PageHead {
  /** Address as in the browser, without origin and base */
  path: string;
  lang: string;
  title: string;
  description: string;
  canonical: string[];
  alternates: Map<string, string>;
  robots: string | undefined;
  isRedirect: boolean;
  html: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name: string) =>
    name.startsWith('#')
      ? String.fromCodePoint(Number(name[1] === 'x' ? `0${name.slice(1)}` : name.slice(1)))
      : (ENTITIES[name] ?? all),
  );

/** Attributes of every `<tag …>` */
function tags(html: string, tag: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map(([, attributes = '']) =>
    Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, k = '', v = '']) => [k, decodeEntities(v)])),
  );
}

function readHead(dir: string, file: string): PageHead {
  const html = fs.readFileSync(path.join(dir, file), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const meta = tags(head, 'meta');
  const links = tags(head, 'link');
  const plain = file.replace(/\.html$/, '').replace(/(^|\/)index$/, '');
  return {
    path: `/${plain.split('/').map(encodeURIComponent).join('/')}`,
    lang: /<html[^>]*\slang="([^"]+)"/.exec(html)?.[1] ?? '',
    title: decodeEntities(/<title>([\s\S]*?)<\/title>/.exec(head)?.[1] ?? '').trim(),
    description: meta.find((m) => m.name === 'description')?.content?.trim() ?? '',
    canonical: links.filter((l) => l.rel === 'canonical').map((l) => l.href ?? ''),
    alternates: new Map(links.filter((l) => l.rel === 'alternate' && l.hreflang).map((l) => [l.hreflang!, l.href ?? ''])),
    robots: meta.find((m) => m.name === 'robots')?.content,
    isRedirect: meta.some((m) => m['http-equiv'] === 'refresh'),
    html,
  };
}

/** Width and height from the header of a PNG */
function pngSize(file: string): string {
  const header = fs.readFileSync(file).subarray(0, 24);
  return header.toString('latin1', 1, 4) === 'PNG' ? `${header.readUInt32BE(16)}x${header.readUInt32BE(20)}` : 'not a PNG';
}

export function checkDist(dir: string, site: SiteConfig): string[] {
  const problems: string[] = [];
  const bad = (where: string, what: string) => problems.push(`${where}: ${what}`);
  const root = site.origin + site.base;
  const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' });
  const read = (name: string): string =>
    fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : (bad(name, 'missing'), '');
  /** The file behind a full address of this site, or undefined */
  const fileOf = (url: string): string | undefined =>
    url === `${root}/` || url.startsWith(`${root}/`) ? resolveFile(dir, url.slice(root.length)) : undefined;

  const pages = files.filter((f) => f.endsWith('.html') && f !== '404.html').map((f) => readHead(dir, f));
  const byUrl = new Map(pages.map((p) => [root + p.path, p]));
  const titles = new Map<string, string>();
  const isTag = (p: PageHead) => p.path.split('/')[2] === 'tags';
  const isLaterPage = (p: PageHead) => /\/page\/\d+$/.test(p.path);

  for (const page of pages) {
    const url = root + page.path;
    const [canonical, ...more] = page.canonical;
    if (!canonical || more.length > 0) bad(page.path, `${page.canonical.length} canonical links`);
    else if (page.isRedirect) {
      const target = byUrl.get(canonical);
      if (!target || target.isRedirect) bad(page.path, `leads to ${canonical}, which is not a page`);
    } else if (canonical !== url) bad(page.path, `canonical is ${canonical}`);
    if (!page.title) bad(page.path, 'no title');
    if (page.isRedirect) continue;

    if (!page.description) bad(page.path, 'empty description');
    const key = `${page.lang}\n${page.title}`;
    const same = titles.get(key);
    if (same) bad(page.path, `same title as ${same}: ${page.title}`);
    titles.set(key, page.path);

    const expected = !site.isProduction ? ['noindex'] : isTag(page) ? [undefined, 'noindex, follow'] : [undefined];
    if (!expected.includes(page.robots)) bad(page.path, `robots is ${page.robots ?? 'not set'}`);

    for (const [lang, to] of page.alternates) {
      const other = byUrl.get(to);
      if (!other) bad(page.path, `alternate ${lang} is not a page: ${to}`);
      else if (lang !== 'x-default' && (other.lang !== lang || other.alternates.get(page.lang) !== url)) {
        bad(page.path, `alternate ${lang} does not point back`);
      }
    }
    if (page.alternates.size > 0 && page.alternates.get(page.lang) !== url) bad(page.path, 'alternates without itself');

    const image = tags(page.html, 'meta').find((m) => m.property === 'og:image')?.content ?? '';
    const file = fileOf(image);
    if (!file) bad(page.path, `no share picture: ${image}`);
    else if (pngSize(file) !== '1200x630') bad(page.path, `share picture is ${pngSize(file)}`);

    for (const link of tags(page.html, 'link')) {
      if (link.type !== 'text/markdown' && link.type !== 'application/rss+xml') continue;
      if (!fileOf(new URL(link.href ?? '', url).href)) bad(page.path, `missing: ${link.href}`);
    }
    for (const [, json = ''] of page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try {
        JSON.parse(json);
      } catch {
        bad(page.path, 'broken JSON-LD');
      }
    }
    if (page.html.includes('googletagmanager.com') !== site.isProduction) bad(page.path, 'analytics on the wrong host');
    if (page.html.includes('naver-site-verification') !== site.isProduction) bad(page.path, 'Naver verification');
  }

  // ---- Sitemap ----
  const sitemap = read('sitemap.xml');
  const listed = new Set<string>();
  for (const [, entry = ''] of sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const url = decodeEntities(/<loc>([^<]*)<\/loc>/.exec(entry)?.[1] ?? '');
    const page = byUrl.get(url);
    if (listed.has(url)) bad('sitemap.xml', `twice: ${url}`);
    listed.add(url);
    if (!page) {
      bad('sitemap.xml', `not a page: ${url}`);
      continue;
    }
    if (page.isRedirect || isTag(page) || isLaterPage(page)) bad('sitemap.xml', `does not belong there: ${url}`);
    const alternates = new Map(tags(entry, 'xhtml:link').map((l) => [l.hreflang ?? '', l.href ?? '']));
    const show = (map: Map<string, string>) => [...map].map((pair) => pair.join(' ')).sort().join();
    if (show(alternates) !== show(page.alternates)) bad('sitemap.xml', `alternates differ from the page: ${url}`);
    const lastmod = /<lastmod>([^<]*)<\/lastmod>/.exec(entry)?.[1];
    if (lastmod && Number.isNaN(Date.parse(lastmod))) bad('sitemap.xml', `bad date: ${url}`);
  }
  if (listed.size === 0 || listed.size > 50_000) bad('sitemap.xml', `${listed.size} addresses`);
  for (const [url, page] of byUrl) {
    if (!page.isRedirect && !isTag(page) && !isLaterPage(page) && !listed.has(url)) bad('sitemap.xml', `left out: ${url}`);
  }

  // ---- Other files ----
  const robots = read('robots.txt');
  const line = `Sitemap: ${root}/sitemap.xml`;
  if (site.isProduction ? !robots.includes(line) : robots.includes('Sitemap:')) bad('robots.txt', 'sitemap line');
  for (const lang of LANGS) {
    const folder = lang === DEFAULT_LANG ? '' : `${lang}/`;
    const feed = read(`${folder}rss.xml`);
    for (const [, url = ''] of feed.matchAll(/<link>([^<]*)<\/link>/g)) {
      if (!fileOf(decodeEntities(url))) bad(`${folder}rss.xml`, `not a page: ${url}`);
    }
    const llms = read(`${folder}llms.txt`);
    for (const [, url = ''] of llms.matchAll(/\]\((http[^)\s]+)\)/g)) {
      if (!fileOf(url)) bad(`${folder}llms.txt`, `missing: ${url}`);
    }
  }
  if (!site.base) {
    for (const file of files.filter((f) => /\.(html|xml|txt|css|json)$/.test(f))) {
      // The repository of the wiki is called dev-wiki: only the preview address counts.
      if (/(["'(=]|github\.io)\/dev-wiki\//.test(read(file))) bad(file, 'preview path /dev-wiki left');
    }
  }
  return problems;
}

/** Each old address must answer. A line with `?` in front is not expected yet. */
export function checkOldAddresses(dir: string, list: string): string[] {
  return list
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .flatMap((line) => {
      const pending = line.startsWith('?');
      const address = line.slice(pending ? 1 : 0);
      const first = address.split('/')[1] ?? '';
      const found = isLang(first) && resolveFile(dir, address) !== undefined;
      if (pending) return found ? [`${address}: exists now, remove the "?" in tests/data/old-addresses.txt`] : [];
      return found ? [] : [`${address}: an address of the old wiki is gone`];
    });
}

if (import.meta.main) {
  const dir = path.resolve(process.env.OUT_DIR || 'dist');
  const site = parseSiteUrl(process.env.SITE_URL);
  const problems = [
    ...checkDist(dir, site),
    ...checkOldAddresses(dir, fs.readFileSync('tests/data/old-addresses.txt', 'utf8')),
  ];
  for (const problem of problems.slice(0, 50)) console.error(problem);
  if (problems.length > 0) {
    console.error(`${problems.length} problems in ${dir}`);
    process.exit(1);
  }
  console.log(`${dir}: canonical, alternates, titles, sitemap, feeds, pictures and old addresses are fine`);
}
