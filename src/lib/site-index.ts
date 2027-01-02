// Everything that is derived from the set of posts: categories, translations, series, tags, pages.
// Plain functions without Astro, so that they can be tested on their own.
import { categoryName, TOP_CATEGORIES } from '../data/categories.ts';
import { DEFAULT_LANG, isLang, LANGS, type Lang } from '../i18n/langs.ts';
import { categoryPath, homePath, postPath, tagPath } from './urls.ts';

export const PAGE_SIZE = 30;

export interface Post {
  lang: Lang;
  /** Path below the language folder, exactly as in the file system */
  path: string;
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  tags: string[];
  series?: { id: string; order: number } | undefined;
}

export interface Page<T> {
  items: T[];
  page: number;
  pages: number;
  total: number;
}

/** `ko/dev/MongoDB/x.md` -> `{ lang: 'ko', path: 'dev/MongoDB/x' }`. Case is kept, Korean becomes NFC. */
export function parseEntryPath(entry: string): { lang: Lang; path: string } {
  const clean = entry.normalize('NFC').replace(/\.md$/, '');
  const slash = clean.indexOf('/');
  const lang = clean.slice(0, Math.max(slash, 0));
  if (!isLang(lang) || slash === clean.length - 1) {
    throw new Error(`${entry}: posts live in <lang>/<path>.md, where <lang> is one of ${LANGS.join(', ')}`);
  }
  return { lang, path: clean.slice(slash + 1) };
}

/** The folder of a post, `''` for a post directly below the language. */
export const folderOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf('/'), 0));

/** `dev/Kotlin/Coroutine` -> `['dev', 'dev/Kotlin', 'dev/Kotlin/Coroutine']` */
export const ancestry = (folder: string): string[] =>
  folder ? folder.split('/').map((_, i, all) => all.slice(0, i + 1).join('/')) : [];

/** Folders of one level. The top level has a fixed order, the rest is alphabetical by display name: Latin first, "Other" last. */
export function sortFolders(folders: string[], lang: Lang): string[] {
  const rank = (f: string) => (f.includes('/') ? -1 : (TOP_CATEGORIES.indexOf(f) + 1 || TOP_CATEGORIES.length + 1));
  const isOther = (f: string) => Number(/\/etc$/i.test(f));
  return [...folders].sort(
    (a, b) => rank(a) - rank(b) || isOther(a) - isOther(b) || categoryName(a, lang).localeCompare(categoryName(b, lang), 'en', { sensitivity: 'base' }),
  );
}

const byDate = (a: Post, b: Post): number =>
  b.createdAt.getTime() - a.createdAt.getTime() || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

export function paginate<T>(items: T[], page: number, size = PAGE_SIZE): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  return { items: items.slice((page - 1) * size, page * size), page, pages, total: items.length };
}

/** Page numbers for the navigation; `0` stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages);
  return shown.flatMap((n, i) => {
    const before = shown[i - 1];
    if (before === undefined || n === before + 1) return [n];
    return n === before + 2 ? [n - 1, n] : [0, n];
  });
}

export class SiteIndex {
  readonly #posts = new Map<Lang, Post[]>();
  readonly #byPath = new Map<string, Map<Lang, Post>>();
  readonly #folders = new Map<Lang, Set<string>>();

  constructor(posts: Post[]) {
    for (const lang of LANGS) {
      const mine = posts.filter((p) => p.lang === lang).sort(byDate);
      this.#posts.set(lang, mine);
      this.#folders.set(lang, new Set(mine.flatMap((p) => ancestry(folderOf(p.path)))));
      for (const post of mine) {
        const all = this.#byPath.get(post.path) ?? new Map<Lang, Post>();
        this.#byPath.set(post.path, all.set(lang, post));
      }
    }
    for (const post of posts) this.#rejectReserved(post);
  }

  /** Addresses that the site itself needs cannot be posts. */
  #rejectReserved(post: Post): void {
    const parts = post.path.split('/');
    const isPageNumber = parts.length >= 2 && parts.at(-2) === 'page' && /^\d+$/.test(parts.at(-1) ?? '');
    if (post.path === 'home' || parts[0] === 'tags' || isPageNumber) {
      throw new Error(`${post.lang}/${post.path}.md: this address is reserved for the home, tag and list pages`);
    }
  }

  posts(lang: Lang): Post[] {
    return this.#posts.get(lang) ?? [];
  }

  post(lang: Lang, path: string): Post | undefined {
    return this.#byPath.get(path)?.get(lang);
  }

  /** Languages in which a post exists, in the fixed order of LANGS. */
  translations(path: string): Lang[] {
    const all = this.#byPath.get(path);
    return LANGS.filter((lang) => all?.has(lang));
  }

  /** Korean posts without a translation into `lang`. */
  koreanOnly(lang: Lang): Post[] {
    if (lang === DEFAULT_LANG) return [];
    return this.posts(DEFAULT_LANG).filter((p) => !this.post(lang, p.path));
  }

  folders(lang: Lang): string[] {
    return [...(this.#folders.get(lang) ?? [])];
  }

  hasFolder(lang: Lang, folder: string): boolean {
    return this.#folders.get(lang)?.has(folder) ?? false;
  }

  /** Direct subfolders, in the order in which they are shown */
  subfolders(lang: Lang, folder: string): string[] {
    return sortFolders(this.folders(lang).filter((f) => folderOf(f) === folder), lang);
  }

  /** The nearest address where a category can be shown to readers of `lang`. */
  categoryHref(lang: Lang, folder: string): string {
    return categoryPath(this.hasFolder(lang, folder) ? lang : DEFAULT_LANG, folder);
  }

  series(lang: Lang, id: string): Post[] {
    return this.posts(lang)
      .filter((p) => p.series?.id === id)
      .sort((a, b) => (a.series?.order ?? 0) - (b.series?.order ?? 0) || byDate(b, a));
  }

  tags(lang: Lang): string[] {
    return [...new Set(this.posts(lang).flatMap((p) => p.tags))].sort();
  }

  /** The tags with the most posts. A tag of a single post leads nowhere. */
  commonTags(lang: Lang, max: number): string[] {
    const counts = new Map<string, number>();
    for (const tag of this.posts(lang).flatMap((p) => [...new Set(p.tags)])) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts]
      .filter(([, n]) => n > 1)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, max)
      .map(([tag]) => tag);
  }

  /** Every address of the site, for the 404 page. */
  addresses(): string[] {
    return LANGS.flatMap((lang) => [
      homePath(lang),
      ...this.posts(lang).map((p) => postPath(lang, p.path)),
      ...this.folders(lang)
        .filter((f) => !this.post(lang, f))
        .map((f) => categoryPath(lang, f)),
      ...this.tags(lang).map((t) => tagPath(lang, t)),
    ]);
  }
}

export const inFolder = (posts: Post[], folder: string): Post[] =>
  folder ? posts.filter((p) => p.path.startsWith(`${folder}/`)) : posts;

export const withTag = (posts: Post[], tag: string): Post[] => posts.filter((p) => p.tags.includes(tag));
