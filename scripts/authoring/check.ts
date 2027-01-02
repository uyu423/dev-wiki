// Checks posts before they are published.
//
// Two kinds of severity. What breaks a page or leaks something is an error wherever it is. A rule of
// style is an error only on lines that the change wrote, and a warning on old lines, so that the
// posts of the old wiki do not block anybody who has not touched them.
import fs from 'node:fs';
import path from 'node:path';
import { lacksName } from '../../src/data/categories.ts';
import { REDIRECTS } from '../../src/data/redirects.ts';
import { DEFAULT_LANG, isLang, LANGS, type Lang } from '../../src/i18n/langs.ts';
import { ancestry, folderOf, SiteIndex } from '../../src/lib/site-index.ts';
import { postPath } from '../../src/lib/urls.ts';
import { analyze, type Link, type Markdown } from './markdown.ts';
import { mermaidError } from './mermaid.ts';
import { changesSince, loadPosts, parsePost, parseRef, postEntries, repoPath, splitFrontmatter, toPosix, type Change, type PostFile, type Repo } from './repo.ts';
import { findLeaks } from './secrets.ts';
import { similarTag, tagCounts, titleWarnings } from './text-rules.ts';

export const MAX_IMAGE_BYTES = 500 * 1024;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|tiff?|heic)$/i;
/** Alt text that says nothing: empty, a word for "picture", or a file name */
const USELESS_ALT = /^(?:(?:image|img|picture|photo|screenshot|screen shot|alt|alt text|figure|diagram|imagen|captura|이미지|사진|스크린샷|그림|캡처|캡쳐|画像|図|图片|截图)[\s_-]*\d*|.*\.(?:png|jpe?g|gif|webp|svg))?$/i;
const LIST_SECTION = /^(?:\d+[.)]?\s*)*(?:관련|related|see also|関連|相关|(?:\S+\s+)?relacionad)/i;
/** Clocks of agents and of the CI are not exactly the same. */
const FUTURE_MARGIN = 10 * 60 * 1000;

export type Severity = 'error' | 'warning';

export interface Finding {
  file: string;
  line: number;
  rule: string;
  severity: Severity;
  message: string;
}

export interface CheckOptions {
  paths?: string[] | undefined;
  all?: boolean | undefined;
  /** What the changes are measured against */
  base?: string | undefined;
  /** Repairs that are no news for a reader: typing errors, dead links. The old updatedAt may stay. */
  minor?: boolean | undefined;
  /** What has changed, by repository path, for a caller without git. Then `base` is not read. */
  changes?: Map<string, Change> | undefined;
  now?: Date | undefined;
}

export interface Report {
  checked: number;
  findings: Finding[];
  /** Set when the rules that need the history of git were left out */
  note?: string;
}

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
const normal = (address: string): string => decode(address).normalize('NFC');

function publicFiles(repo: Repo): string[] {
  if (!fs.existsSync(repo.publicDir)) return [];
  return fs
    .readdirSync(repo.publicDir, { recursive: true, encoding: 'utf8' })
    .map(toPosix)
    .filter((file) => fs.statSync(path.join(repo.publicDir, file)).isFile())
    .map((file) => `/${file}`.normalize('NFC'));
}

/** Every address that the built site answers, decoded */
function siteAddresses(repo: Repo, posts: PostFile[]): Set<string> {
  const published = posts.filter((p) => !p.post.draft).flatMap((p) => {
    try {
      new SiteIndex([p.post]);
      return [p.post];
    } catch {
      return []; // reported as a reserved address
    }
  });
  const index = new SiteIndex(published);
  return new Set(
    [
      '/',
      ...index.addresses(),
      ...Object.keys(REDIRECTS),
      ...published.map((p) => `${postPath(p.lang, p.path)}.md`),
      ...LANGS.flatMap((lang) => ['/rss.xml', '/llms.txt'].map((file) => (lang === DEFAULT_LANG ? file : `/${lang}${file}`))),
      '/sitemap.xml',
      ...publicFiles(repo),
    ].map(normal),
  );
}

const postAt = (address: string): { lang: Lang; path: string } | undefined => {
  const [, lang = '', rest = ''] = /^\/([a-z]{2})\/(.+)$/.exec(address) ?? [];
  return isLang(lang) ? { lang, path: rest } : undefined;
};

interface Target {
  /** Site address without fragment, decoded; `''` for the page itself */
  address: string;
  fragment: string;
}

/** Where a link leads on this site: undefined for other sites, a string for a wrong form. */
function internal(url: string): Target | string | undefined {
  let rest = url.replace(/^https?:\/\/wiki\.yowu\.dev(?=[/#?]|$)/, '') || '/';
  if (rest === url && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return undefined;
  if (!url) return 'an empty link. Fix: give it an address';
  if (!/^[/#]/.test(rest)) return `relative link "${url}". Fix: write /<lang>/<path> or /files/<name>`;
  const hash = rest.indexOf('#');
  const fragment = hash < 0 ? '' : decode(rest.slice(hash + 1)).normalize('NFC');
  rest = hash < 0 ? rest : rest.slice(0, hash);
  return { address: normal(rest.split('?')[0] ?? ''), fragment };
}

function suggestion(address: string, addresses: Set<string>): string {
  const lower = address.toLowerCase().replace(/\/$/, '');
  const name = lower.slice(lower.lastIndexOf('/'));
  const all = [...addresses];
  const found = all.find((a) => a.toLowerCase() === lower) ?? all.find((a) => a.toLowerCase().endsWith(name) && a.startsWith(address.slice(0, 4)));
  if (found) return `Fix: did you mean ${found}?`;
  return 'Fix: look for the post with `pnpm post:find`, or remove the link';
}

/** Body without what an update of `updatedAt` is not needed for: spaces, targets of links, and repairs of code fences and escapes */
export const essence = (body: string): string =>
  body
    .replace(/\]\((?:\/|#)[^)\s]*\)/g, ']()')
    .replace(/^([ \t>]*)(?:`{3,}|~{3,})[ \t]*[\w#+.-]*/gm, '$1```')
    .replace(/\\$/gm, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

export async function checkPosts(repo: Repo, options: CheckOptions = {}): Promise<Report> {
  const now = options.now ?? new Date();
  const base = options.base ?? 'origin/main';
  const byChange = !options.all && !options.paths?.length;
  const changes = options.changes ?? changesSince(repo, base);
  if (!changes && byChange) {
    throw new Error(`cannot compare with ${base}. Fix: run \`git fetch origin main\`, or name the posts, or use --all`);
  }

  const posts = loadPosts(repo);
  const byFile = new Map(posts.map((p) => [p.file, p]));
  const postsFolder = `${repoPath(repo, repo.postsDir)}/`;
  const publicFolder = `${repoPath(repo, repo.publicDir)}/`;
  const findings: Finding[] = [];

  // ---- What to check ----
  const entries = postEntries(repo);
  let targets: PostFile[];
  if (options.paths?.length) {
    targets = options.paths.flatMap((value) => {
      const absolute = path.resolve(repo.root, value);
      const inside = fs.existsSync(absolute) ? `${repoPath(repo, absolute)}/` : '';
      const ref = parseRef(repo, value);
      const found = posts.filter((p) =>
        inside.startsWith(postsFolder) ? `${p.file}/`.startsWith(inside) : p.path === ref.path && (!ref.lang || p.lang === ref.lang),
      );
      if (!found.length) throw new Error(`${value}: there is no such post. Fix: give a file, a folder of posts or a path like dev/Kafka/x`);
      return found;
    });
  } else {
    targets = posts.filter((p) => options.all || changes?.has(p.file));
  }
  targets = [...new Set(targets)];

  if (!options.paths?.length) {
    for (const entry of entries) {
      const file = `${postsFolder}${entry}`;
      if (!byFile.has(file) && (options.all || changes?.has(file))) {
        findings.push({ file, line: 1, rule: 'place', severity: 'error', message: `not a post. Fix: move it to <lang>/<path>.md, <lang> one of ${LANGS.join(', ')}` });
      }
    }
  }

  // ---- What the site answers, and what this change took away ----
  const addresses = siteAddresses(repo, posts);
  const removed = new Set<string>();
  for (const [name, change] of changes ?? []) {
    const gone = change.status === 'deleted' ? name : change.status === 'renamed' ? change.before : undefined;
    if (!gone) continue;
    if (gone.startsWith(publicFolder)) removed.add(normal(`/${gone.slice(publicFolder.length)}`));
    if (!gone.startsWith(postsFolder) || !gone.endsWith('.md') || change.base === undefined) continue;
    const old = parsePost(gone, gone.slice(postsFolder.length), change.base);
    const address = normal(postPath(old.lang, old.path));
    if (old.post.draft || addresses.has(address)) continue;
    removed.add(address);
    if (byChange) {
      findings.push({
        file: gone,
        line: 1,
        rule: 'removed-address',
        severity: 'warning',
        message: `${address} will answer 404. Fix: add a line to src/data/redirects.ts`,
      });
    }
  }

  const parsed = new Map<PostFile, Markdown>();
  const markdown = (post: PostFile): Markdown => {
    const known = parsed.get(post) ?? analyze(post.body, post.offset);
    parsed.set(post, known);
    return known;
  };
  const byAddress = new Map(posts.map((p) => [`${p.lang}/${p.path}`, p]));
  const counts = tagCounts(posts.map((p) => p.post));
  const sizes = (address: string): number => fs.statSync(path.join(repo.publicDir, address)).size;

  // ---- Links and images of one post ----
  const checkTargets = (post: PostFile, change: Change | undefined, report: (line: number, rule: string, severity: Severity | 'style', message: string) => void) => {
    const md = markdown(post);
    const isImageChanged = (address: string): boolean => {
      const status = changes?.get(`${publicFolder}${address.slice(1)}`)?.status;
      return status !== undefined && status !== 'deleted';
    };
    const check = (link: Link, isImage: boolean): void => {
      const target = internal(link.url);
      if (typeof target === 'string') return report(link.line, isImage ? 'missing-image' : 'broken-link', 'error', target);
      if (!target) return;
      const { address, fragment } = target;
      if (address && !addresses.has(address)) {
        const draft = postAt(address);
        const why =
          draft && byAddress.get(`${draft.lang}/${draft.path}`)?.post.draft
            ? 'leads to a draft. Fix: remove the link until it is published'
            : isImage
              ? 'Fix: put the file into public/files/ and use /files/<name>, with the same spelling'
              : suggestion(address, addresses);
        report(link.line, isImage ? 'missing-image' : 'broken-link', 'error', `${isImage ? 'image' : 'link'} ${address}: nothing at this address. ${why}`);
        return;
      }
      if (fragment) {
        const at = address ? postAt(address) : post;
        const other = at && byAddress.get(`${at.lang}/${at.path}`);
        const anchors = other && markdown(other).anchors;
        if (anchors && !anchors.has(fragment)) {
          const near = [...anchors].find((a) => a.includes(fragment) || fragment.includes(a));
          report(link.line, 'broken-anchor', 'error', `no heading "#${fragment}" in ${other.file}. Fix: ${near ? `use #${near}` : 'take the anchor from a heading there'}`);
        }
      }
      const to = postAt(address);
      if (!isImage && to && to.lang !== post.lang && to.path !== post.path && byAddress.has(`${post.lang}/${to.path}`)) {
        report(link.line, 'link-language', 'warning', `links to ${address} although there is a version in "${post.lang}". Fix: /${post.lang}/${to.path}`);
      }
    };

    for (const link of md.links) check(link, false);
    for (const image of md.images) {
      check(image, true);
      if (USELESS_ALT.test(image.text.trim())) {
        report(image.line, 'image-alt', 'style', 'image without useful alt text. Fix: say in the alt text what the picture shows');
      }
      const target = internal(image.url);
      if (!target || typeof target === 'string' || !addresses.has(target.address) || !IMAGE.test(target.address)) continue;
      const severity = change && isImageChanged(target.address) ? 'error' : 'style';
      if (sizes(target.address) > MAX_IMAGE_BYTES) {
        report(image.line, 'image-size', severity, `${target.address} has ${Math.round(sizes(target.address) / 1024)} KB. Fix: make it smaller than 500 KB (resize, or WebP)`);
      }
      if (/[^\x20-\x7e]/.test(target.address)) {
        report(image.line, 'image-name', severity, `${target.address}: the file name is not ASCII. Fix: rename it`);
      }
    }
  };

  // ---- Each post ----
  for (const post of targets) {
    const change = changes?.get(post.file);
    const md = markdown(post);
    const report = (line: number, rule: string, severity: Severity | 'style', message: string): void => {
      const isNew = change && (change.lines === 'all' || change.lines.has(line));
      findings.push({ file: post.file, line, rule, severity: severity === 'style' ? (isNew ? 'error' : 'warning') : severity, message });
    };
    const lineOf = (key: string): number => Math.max(1, post.source.split('\n').findIndex((l) => l.startsWith(`${key}:`)) + 1);

    for (const problem of post.problems) report(problem.line, 'frontmatter', 'error', problem.message);
    try {
      new SiteIndex([post.post]);
      for (const folder of ancestry(folderOf(post.path))) {
        if (lacksName(folder, post.lang)) {
          report(1, 'category-name', 'style', `category "${folder}" has no display name for "${post.lang}", readers would see a part of the address. Fix: add it to src/data/categories.ts`);
        }
      }
    } catch (error) {
      report(1, 'place', 'error', `${(error as Error).message}. Fix: rename the file`);
    }

    // Dates
    if (!post.problems.length) {
      for (const key of ['createdAt', 'updatedAt'] as const) {
        if (post.post[key].getTime() > now.getTime() + FUTURE_MARGIN) {
          report(lineOf(key), 'date', 'error', `${key} is in the future. Fix: use the time of writing, in UTC`);
        }
      }
      if (change?.base !== undefined) {
        const before = parsePost(post.file, post.file.slice(postsFolder.length), change.base);
        if (!before.problems.length) {
          if (!before.post.draft && before.post.createdAt.getTime() !== post.post.createdAt.getTime()) {
            report(lineOf('createdAt'), 'created-changed', 'error', `createdAt of a published post has changed. Fix: put back createdAt: ${before.post.createdAt.toISOString()}`);
          }
          if (!options.minor && essence(before.body) !== essence(splitFrontmatter(post.source).body) && before.post.updatedAt.getTime() === post.post.updatedAt.getTime()) {
            report(lineOf('updatedAt'), 'updated-missing', 'error', `the body has changed but updatedAt has not. Fix: pnpm post:touch ${post.file}`);
          }
        }
      }
      for (const { key, message } of titleWarnings(post.post.title, post.post.description, post.lang)) {
        report(lineOf(key), 'length', 'warning', message);
      }
      for (const tag of post.post.tags) {
        const own = (counts.get(tag) ?? 1) - 1;
        const other = similarTag(tag, own, counts);
        if (other) report(lineOf('tags'), 'similar-tag', 'warning', `tag "${tag}" is close to "${other}" (${counts.get(other)} posts). Fix: use "${other}" if it means the same`);
      }
    }

    // Body
    for (const heading of md.headings) {
      if (heading.depth === 1) report(heading.line, 'h1', 'style', 'h1 in the body; the title is the h1 of the page. Fix: use ## and below');
    }
    md.textLines.forEach((text, i) => {
      const found = /\{\.[a-zA-Z][\w-]*(?:\s+\.[\w-]+)*\}/.exec(text) ?? /!\[[^\]]*\]\([^)]*\s=\d*x\d*\)/.exec(text);
      if (!found) return;
      // The one mark of Wiki.js that the site knows: right below a list of links
      if (text.trim() === '{.links-list}' && /^\s*[-*+] +\[/.test(md.textLines[i - 1] ?? '')) return;
      const how = found[0].startsWith('{.is-') ? 'a GitHub alert such as `> [!NOTE]`' : found[0].startsWith('{') ? 'a normal list or headings' : '<img> with a width';
      report(i + 1 + post.offset, 'wiki-syntax', 'style', `Wiki.js syntax is shown as text on the site. Fix: use ${how}`);
    });
    for (const code of md.code) {
      if (!code.closed) report(code.line, 'code-fence', 'error', 'code fence is not closed; it takes the rest of the post. Fix: add the closing ```');
      else if (code.fenced && !code.lang) report(code.line, 'code-language', 'style', 'code fence without a language. Fix: ```sh, ```ts, … or ```text');
      if (code.lang === 'mermaid' && code.closed) {
        const error = await mermaidError(code.value);
        if (error) report(code.line + error.line, 'mermaid', 'style', `diagram does not parse: ${error.message}. Fix: correct the Mermaid syntax`);
      }
    }

    checkTargets(post, change, report);

    // A linked title should be a link where it appears first.
    const said = md.prose.filter((p) => !LIST_SECTION.test(p.section));
    const linked = new Set<string>();
    said.forEach((block, i) => {
      for (const link of block.links) {
        const target = internal(link.url);
        if (!target || typeof target === 'string' || !postAt(target.address) || linked.has(target.address)) continue;
        linked.add(target.address);
        const label = link.text.trim().toLowerCase();
        if ([...label].length < 4) continue;
        const earlier = [...said.slice(0, i).map((p) => p), { ...block, text: block.text.slice(0, link.at) }].find(
          (p) => p.text.toLowerCase().includes(label) && !p.links.some((l) => l.text.trim().toLowerCase() === label && p !== block),
        );
        if (earlier) report(earlier.line, 'first-mention', 'warning', `"${link.text.trim()}" is linked on line ${link.line} but appears here first. Fix: move the link here`);
      }
    });

    // Secrets and internal addresses, in the whole file
    for (const leak of findLeaks(post.source)) {
      const rule = leak.rule === 'private-ip' ? 'internal' : leak.rule;
      if (md.allowed.get(rule)?.has(leak.line)) continue;
      report(
        leak.line,
        leak.rule,
        leak.rule === 'private-ip' ? 'warning' : 'error',
        `looks like ${leak.what}; the repository is public. Fix: remove it (and revoke a real one), or if it is an example, put <!-- post-check-allow: ${rule} --> before the block`,
      );
    }
  }

  // ---- Posts that nobody touched, but that lost a target ----
  if (byChange && removed.size) {
    for (const post of posts.filter((p) => !targets.includes(p))) {
      checkTargets(post, undefined, (line, rule, severity, message) => {
        if (severity === 'error' && [...removed].some((address) => message.includes(` ${address}:`))) {
          findings.push({ file: post.file, line, rule, severity, message });
        }
      });
    }
  }

  // ---- New pictures, also those that no post uses ----
  if (!options.paths?.length) {
    for (const [name, change] of changes ?? []) {
      if (change.status === 'deleted' || !name.startsWith(publicFolder) || !IMAGE.test(name)) continue;
      if (findings.some((f) => f.rule.startsWith('image-') && f.message.startsWith(`/${name.slice(publicFolder.length)}`))) continue;
      const size = fs.statSync(path.join(repo.root, name)).size;
      if (size > MAX_IMAGE_BYTES) {
        findings.push({ file: name, line: 1, rule: 'image-size', severity: 'error', message: `${Math.round(size / 1024)} KB. Fix: make it smaller than 500 KB (resize, or WebP)` });
      }
      if (/[^\x20-\x7e]/.test(name)) {
        findings.push({ file: name, line: 1, rule: 'image-name', severity: 'error', message: 'the file name is not ASCII. Fix: rename it' });
      }
    }
  }

  findings.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  return {
    checked: targets.length,
    findings,
    ...(changes ? {} : { note: `no ${base} here: changes of createdAt and updatedAt were not checked` }),
  };
}
