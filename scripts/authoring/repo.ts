// The posts as files, for the authoring commands: reading, path arguments and the history in git.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { DEFAULT_SITE_URL, parseSiteUrl, siteConfig } from '../../site.config.ts';
import { DEFAULT_LANG, isLang, type Lang } from '../../src/i18n/langs.ts';
import { postSchema } from '../../src/lib/post-schema.ts';
import { parseEntryPath, type Post } from '../../src/lib/site-index.ts';
import { postPath, withBase } from '../../src/lib/urls.ts';

export interface Repo {
  root: string;
  postsDir: string;
  publicDir: string;
}

export function openRepo(root = path.resolve(import.meta.dirname, '../..'), postsDir = process.env['POSTS_DIR']): Repo {
  return {
    root,
    postsDir: path.resolve(root, postsDir || 'src/content/posts'),
    publicDir: path.join(root, 'public'),
  };
}

export interface Problem {
  line: number;
  message: string;
}

export interface PostFile {
  lang: Lang;
  path: string;
  /** Relative to the repository, with `/` */
  file: string;
  source: string;
  body: string;
  /** Number of lines above the body */
  offset: number;
  /** As written, also when it does not fit the schema */
  raw: Record<string, unknown>;
  post: Post & { draft?: boolean | undefined };
  problems: Problem[];
}

export interface Frontmatter {
  raw: Record<string, unknown>;
  body: string;
  offset: number;
  error?: Problem;
}

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

export function splitFrontmatter(source: string): Frontmatter {
  const block = FRONTMATTER.exec(source)?.[0];
  if (!block) {
    const error = { line: 1, message: 'no frontmatter. Fix: start the file with a `---` block, as `pnpm post:new` does' };
    return { raw: {}, body: source, offset: 0, error };
  }
  const result = { body: source.slice(block.length), offset: block.split('\n').length - 1 };
  try {
    return { ...result, raw: parseFrontmatter(block).frontmatter };
  } catch (error) {
    // The message of the parser quotes the file, which may hold what must not be printed.
    const { reason, mark } = error as { reason?: string; mark?: { line?: number } };
    return {
      ...result,
      raw: {},
      error: { line: (mark?.line ?? 0) + 1, message: `frontmatter is not valid YAML (${reason ?? 'syntax error'}). Fix: quote the value` },
    };
  }
}

const keyLine = (source: string, key: string): number => {
  const at = source.split('\n').findIndex((line) => line.startsWith(`${key}:`));
  return at < 0 ? 1 : at + 1;
};

const asDate = (value: unknown): Date => {
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
};

export function parsePost(file: string, entry: string, source: string): PostFile {
  const { lang, path: postName } = parseEntryPath(entry);
  const { raw, body, offset, error } = splitFrontmatter(source);
  const problems: Problem[] = error ? [error] : [];
  if (!error) {
    const result = postSchema.safeParse(raw);
    for (const issue of result.error?.issues ?? []) {
      const key = String(issue.path[0] ?? '');
      const where = issue.path.join('.') || 'frontmatter';
      problems.push({
        line: key ? keyLine(source, key) : 1,
        message: `frontmatter ${where}: ${issue.message}. Fix: compare with the frontmatter that \`pnpm post:new\` writes`,
      });
    }
  }
  const series = raw['series'] as Post['series'];
  return {
    lang,
    path: postName,
    file,
    source,
    body,
    offset,
    raw,
    problems,
    // Usable also when the frontmatter is broken, so that search and links do not lose the post.
    post: {
      lang,
      path: postName,
      title: String(raw['title'] ?? ''),
      description: String(raw['description'] ?? ''),
      createdAt: asDate(raw['createdAt']),
      updatedAt: asDate(raw['updatedAt']),
      tags: Array.isArray(raw['tags']) ? raw['tags'].map(String) : [],
      series: typeof series === 'object' && series ? series : undefined,
      draft: raw['draft'] === true,
    },
  };
}

export const toPosix = (file: string): string => file.split(path.sep).join('/');

/** All markdown files of the posts, relative to the posts folder. */
export function postEntries(repo: Repo): string[] {
  if (!fs.existsSync(repo.postsDir)) return [];
  return fs
    .readdirSync(repo.postsDir, { recursive: true, encoding: 'utf8' })
    .map(toPosix)
    .filter((entry) => entry.endsWith('.md') && fs.statSync(path.join(repo.postsDir, entry)).isFile())
    .sort();
}

export const repoPath = (repo: Repo, absolute: string): string => toPosix(path.relative(repo.root, absolute));

export const postFileName = (repo: Repo, lang: Lang, postName: string): string =>
  repoPath(repo, path.join(repo.postsDir, lang, `${postName}.md`));

/** Every post, drafts too. A file outside a language folder is left to `post:check`. */
export function loadPosts(repo: Repo): PostFile[] {
  return postEntries(repo)
    .filter((entry) => isLang(entry.split('/')[0] ?? '') && entry.includes('/'))
    .map((entry) => {
      const absolute = path.join(repo.postsDir, entry);
      return parsePost(repoPath(repo, absolute), entry, fs.readFileSync(absolute, 'utf8'));
    });
}

export interface PostRef {
  /** Undefined when the argument names no language */
  lang: Lang | undefined;
  path: string;
}

/**
 * Accepts a file (`src/content/posts/ko/dev/x.md`), an address (`/ko/dev/x`, also with the host),
 * or a path with or without a language (`ko/dev/x`, `dev/x`).
 */
export function parseRef(repo: Repo, value: string): PostRef {
  let text = value.trim().normalize('NFC');
  if (/^https?:\/\//.test(text)) {
    text = decodeURIComponent(new URL(text).pathname);
    // The preview address stays in old notes and chats, also after the switch to the real domain
    const base = [siteConfig.base, parseSiteUrl(DEFAULT_SITE_URL).base].find((b) => b && text.startsWith(`${b}/`));
    if (base) text = text.slice(base.length);
  } else {
    const relative = toPosix(path.relative(repo.postsDir, path.resolve(repo.root, text)));
    if (text.endsWith('.md') && !relative.startsWith('..')) text = relative;
  }
  text = text.replace(/^\/+|\/+$/g, '').replace(/\.md$/, '');
  const [first = '', ...rest] = text.split('/');
  return isLang(first) && rest.length ? { lang: first, path: rest.join('/') } : { lang: undefined, path: text };
}

/** The post that an argument means. Korean when it names no language. */
export function findPost(repo: Repo, posts: PostFile[], value: string, lang?: Lang): PostFile {
  const ref = parseRef(repo, value);
  const wanted = ref.lang ?? lang ?? DEFAULT_LANG;
  const all = posts.filter((p) => p.path === ref.path);
  const found = all.find((p) => p.lang === wanted) ?? (ref.lang || lang ? undefined : all[0]);
  if (found) return found;
  const near = posts.filter((p) => p.path.toLowerCase().endsWith(`/${ref.path.split('/').at(-1)?.toLowerCase()}`));
  const hint = all.length
    ? `it exists in: ${all.map((p) => p.lang).join(', ')}`
    : near.length
      ? `did you mean ${[...new Set(near.map((p) => p.path))].slice(0, 3).join(', ')}?`
      : 'search with `pnpm post:find <words>`';
  throw new Error(`${value}: there is no such post; ${hint}`);
}

export const address = (lang: Lang, postName: string): string =>
  siteConfig.origin + withBase(postPath(lang, postName), siteConfig.base);

// ---- git ----

export function git(repo: Repo, ...args: string[]): string {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd: repo.root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export interface Change {
  status: 'added' | 'modified' | 'renamed' | 'deleted';
  /** The name at the base, when it had one */
  before: string | undefined;
  /** Lines of the new file that the change wrote */
  lines: Set<number> | 'all';
  /** The content at the base */
  base: string | undefined;
}

/**
 * What differs from the point where the branch left `ref`, including uncommitted and untracked
 * files, by repository path. Undefined without git or without that ref.
 */
export function changesSince(repo: Repo, ref: string): Map<string, Change> | undefined {
  let from: string;
  try {
    from = git(repo, 'merge-base', ref, 'HEAD').trim();
  } catch {
    return undefined;
  }
  const changes = new Map<string, Change>();
  const fields = git(repo, 'diff', '--name-status', '-z', '-M', from).split('\0');
  for (let i = 0; i + 1 < fields.length; ) {
    const code = fields[i++] ?? '';
    const before = fields[i++] ?? '';
    const name = code.startsWith('R') || code.startsWith('C') ? (fields[i++] ?? '') : before;
    const status = code.startsWith('A') || code.startsWith('C') ? 'added' : code.startsWith('D') ? 'deleted' : code.startsWith('R') ? 'renamed' : 'modified';
    const old = status === 'added' ? undefined : before;
    const isText = name.endsWith('.md');
    const lines = new Set<number>();
    if (isText && status !== 'deleted' && status !== 'added') {
      const diff = git(repo, 'diff', '-U0', '-M', from, '--', before, name);
      for (const [, start, count] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
        for (let n = 0; n < Number(count ?? 1); n++) lines.add(Number(start) + n);
      }
    }
    changes.set(name, {
      status,
      before: old,
      lines: status === 'added' ? 'all' : lines,
      base: isText && old ? git(repo, 'show', `${from}:${old}`) : undefined,
    });
  }
  for (const name of git(repo, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')) {
    if (name) changes.set(name, { status: 'added', before: undefined, lines: 'all', base: undefined });
  }
  return changes;
}
