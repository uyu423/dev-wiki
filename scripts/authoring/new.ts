// Creates a post, or a translation of one, after making sure that its address is free.
import fs from 'node:fs';
import path from 'node:path';
import { TOP_CATEGORIES } from '../../src/data/categories.ts';
import { REDIRECTS } from '../../src/data/redirects.ts';
import { DEFAULT_LANG, type Lang } from '../../src/i18n/langs.ts';
import { typos } from '../../src/lib/search-query.ts';
import { ancestry, folderOf } from '../../src/lib/site-index.ts';
import { postPath } from '../../src/lib/urls.ts';
import { address, loadPosts, postFileName, type PostFile, type Repo } from './repo.ts';
import { similarTag, tagCounts, titleWarnings } from './text-rules.ts';

export interface NewPost {
  path: string;
  lang: Lang;
  title: string;
  description: string;
  tags?: string[] | undefined;
  now?: Date;
}

export interface Created {
  file: string;
  address: string;
  translationOf: string | undefined;
  tags: string[];
  warnings: string[];
}

export function frontmatterOf(post: {
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  tags: string[];
  series?: { id: string; order: number } | undefined;
  draft?: boolean | undefined;
}): string {
  const lines = [
    '---',
    `title: ${JSON.stringify(post.title)}`,
    `description: ${JSON.stringify(post.description)}`,
    `createdAt: ${post.createdAt.toISOString()}`,
    `updatedAt: ${post.updatedAt.toISOString()}`,
    `tags: [${post.tags.map((t) => JSON.stringify(t)).join(', ')}]`,
  ];
  if (post.series) lines.push(`series: { id: ${JSON.stringify(post.series.id)}, order: ${post.series.order} }`);
  if (post.draft) lines.push('draft: true');
  return `${lines.join('\n')}\n---\n`;
}

/** `tips/docker`, also from `ko/tips/docker.md`; the language in the argument wins over `--lang`. */
export function newPath(value: string): { lang: Lang | undefined; path: string } {
  let text = value.trim().normalize('NFC').replace(/^.*src\/content\/posts\//, '').replace(/^\/+/, '').replace(/\.md$/, '');
  const lang = /^(ko|en|ja|zh|es)\//.exec(text)?.[1] as Lang | undefined;
  if (lang) text = text.slice(lang.length + 1);
  if (!text || /[\s#?%\\:*"<>|]/.test(text) || text.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.'))) {
    throw new Error(`${value}: not a usable path. Fix: folders and a name joined by "-", like dev/Kafka/consumer-lag`);
  }
  return { lang, path: text };
}

/** Why the address cannot be taken, or undefined */
function collision(posts: PostFile[], lang: Lang, postName: string): string | undefined {
  const parts = postName.split('/');
  if (postName === 'home' || parts[0] === 'tags' || (parts.at(-2) === 'page' && /^\d+$/.test(parts.at(-1) ?? ''))) {
    return `${postName}: this address is reserved for the home, tag and list pages`;
  }
  const existing = posts.find((p) => p.lang === lang && p.path === postName);
  if (existing) return `${existing.file} exists already. Fix: edit it and run \`pnpm post:touch\`, or choose another name`;
  if (postPath(lang, postName) in REDIRECTS) {
    return `${postPath(lang, postName)} is redirected in src/data/redirects.ts. Fix: remove that line, or choose another name`;
  }
  // Every folder, and the post itself, must be spelled as they are anywhere already.
  const spellings = new Map<string, string>();
  for (const post of posts) {
    for (const known of [...ancestry(folderOf(post.path)), post.path]) spellings.set(known.toLowerCase(), known);
  }
  for (const part of [...ancestry(folderOf(postName)), postName]) {
    const known = spellings.get(part.toLowerCase());
    if (known !== undefined && known !== part) {
      return `${part} differs only in case from the existing ${known}. Fix: write it as ${known}`;
    }
  }
  return undefined;
}

function similarFolders(folder: string, folders: string[]): string[] {
  const name = folder.slice(folder.lastIndexOf('/') + 1).toLowerCase().replace(/[-_.]/g, '');
  const parent = folderOf(folder);
  const scored = folders.map((other) => {
    const theirs = other.slice(other.lastIndexOf('/') + 1).toLowerCase().replace(/[-_.]/g, '');
    const close = theirs.includes(name) || name.includes(theirs) ? 0 : typos(name, theirs);
    return { other, rank: close <= 2 ? close : folderOf(other) === parent ? 10 : Infinity };
  });
  return scored
    .filter((s) => s.rank < Infinity)
    .sort((a, b) => a.rank - b.rank || (a.other < b.other ? -1 : 1))
    .slice(0, 8)
    .map((s) => s.other);
}

export function createPost(repo: Repo, wanted: NewPost): Created {
  const parsed = newPath(wanted.path);
  const lang = parsed.lang ?? wanted.lang;
  const postName = parsed.path;
  const posts = loadPosts(repo);
  const taken = collision(posts, lang, postName);
  if (taken) throw new Error(taken);
  const title = wanted.title.trim();
  const description = wanted.description.trim();
  if (!title || !description) throw new Error('--title and --description must not be empty');

  const warnings: string[] = [];
  const original = posts.find((p) => p.path === postName && p.lang === DEFAULT_LANG);
  const translation = lang !== DEFAULT_LANG ? original : undefined;
  const tags = translation ? translation.post.tags : [...new Set(wanted.tags ?? [])];
  if (translation && wanted.tags && wanted.tags.join() !== tags.join()) {
    throw new Error(`a translation has the tags of ${translation.file}: ${tags.join(', ')}. Fix: leave --tags out`);
  }
  const bad = tags.find((t) => t !== t.toLowerCase() || t.includes('/') || !t);
  if (bad !== undefined) throw new Error(`tag "${bad}": tags are lower case and without "/". Fix: ${bad.toLowerCase().replaceAll('/', '-')}`);

  if (lang !== DEFAULT_LANG && !original) warnings.push(`there is no Korean post at ${postName}: this is not a translation`);
  if (!translation) {
    const counts = tagCounts(posts.map((p) => p.post));
    for (const tag of tags) {
      const other = similarTag(tag, counts.get(tag) ?? 0, counts);
      if (other) warnings.push(`tag "${tag}" is close to "${other}" (${counts.get(other)} posts). Fix: use "${other}" if it means the same`);
    }
    const folders = [...new Set(posts.flatMap((p) => ancestry(folderOf(p.path))))];
    const unknown = ancestry(folderOf(postName)).find((f) => !folders.includes(f));
    if (unknown) {
      const similar = similarFolders(unknown, folders);
      warnings.push(`new category "${unknown}". Existing ones that are similar: ${similar.join(', ') || 'none'}`);
      if (!unknown.includes('/') && !TOP_CATEGORIES.includes(unknown)) {
        warnings.push(`a new top category needs a place in src/data/categories.ts and a colour in src/styles/tokens.css`);
      }
    }
    if (!folderOf(postName)) warnings.push('the post is in no category');
  }
  warnings.push(...titleWarnings(title, description, lang).map((w) => w.message));
  const listed = path.join(repo.root, 'tests/data/old-addresses.txt');
  const pending = `?${postPath(lang, postName)}`;
  if (fs.existsSync(listed) && fs.readFileSync(listed, 'utf8').split('\n').includes(pending)) {
    warnings.push(`the old wiki had this address: remove the "?" of ${pending} in tests/data/old-addresses.txt`);
  }

  const now = wanted.now ?? new Date();
  const file = postFileName(repo, lang, postName);
  const absolute = path.join(repo.root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const content = frontmatterOf({
    title,
    description,
    createdAt: now,
    updatedAt: now,
    tags,
    series: translation?.post.series,
    draft: translation?.post.draft,
  });
  fs.writeFileSync(absolute, `${content}\n`, { flag: 'wx' });
  return { file, address: address(lang, postName), translationOf: translation?.file, tags, warnings };
}
