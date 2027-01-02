// What the admin may write: posts and WebP images. Everything that is not named here is refused.
import { isLang, type Lang } from '../../../src/i18n/langs.ts';

export const POSTS = 'src/content/posts/';
export const FILES = 'public/files/';
const MAX_LENGTH = 200;
const MAX_DEPTH = 8;
// Starts with a letter or digit, so there is no `..`, no hidden file and no empty part.
const PART = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}._-]*$/u;
const IMAGE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPostPath(path: string): boolean {
  const parts = path.split('/');
  return (
    path.length <= MAX_LENGTH &&
    // NFKC also refuses letters that look like others, such as full-width ones.
    path === path.normalize('NFKC') &&
    parts.length <= MAX_DEPTH &&
    parts.every((part) => PART.test(part) && !part.endsWith('.') && !part.includes('..')) &&
    !/\.md$/i.test(path)
  );
}

export const isImageName = (name: string): boolean => name.length <= 80 && IMAGE.test(name);

export const postFile = (lang: Lang, path: string): string => `${POSTS}${lang}/${path}.md`;
export const imageFile = (name: string): string => `${FILES}${name}.webp`;

/** The place of a post from its file, or undefined for what the admin may not write */
export function postOf(file: string): { lang: Lang; path: string } | undefined {
  if (!file.startsWith(POSTS) || !file.endsWith('.md')) return undefined;
  const entry = file.slice(POSTS.length, -3);
  const lang = entry.slice(0, Math.max(0, entry.indexOf('/')));
  const path = entry.slice(lang.length + 1);
  return isLang(lang) && isPostPath(path) ? { lang, path } : undefined;
}

export const imageOf = (file: string): string | undefined =>
  file.startsWith(FILES) && file.endsWith('.webp') && isImageName(file.slice(FILES.length, -5)) ? file.slice(FILES.length, -5) : undefined;

export const isWritable = (file: string): boolean => postOf(file) !== undefined || imageOf(file) !== undefined;

/** Equal for names that a reader, or a file system without upper and lower case, takes for the same */
const fold = (file: string): string => file.normalize('NFKC').toLowerCase();

/** An existing file, or a folder of one, that differs from the new file only in case or in the form of its letters */
export function lookalike(file: string, existing: Iterable<string>): string | undefined {
  const ways = (name: string): string[] => name.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'));
  const mine = new Map(ways(file).map((way) => [fold(way), way]));
  for (const other of existing) {
    for (const way of ways(other)) {
      const same = mine.get(fold(way));
      if (same !== undefined && same !== way) return way;
    }
  }
  return undefined;
}
