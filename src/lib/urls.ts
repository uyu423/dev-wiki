import { DEFAULT_LANG, type Lang } from '../i18n/langs.ts';

/** All functions here return site paths: root-absolute, percent-encoded, without the base. */
export const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

export const homePath = (lang: Lang, page = 1): string => {
  if (page > 1) return `/${lang}/page/${page}`;
  return lang === DEFAULT_LANG ? '/' : `/${lang}`;
};

const paged = (path: string, page: number): string => (page > 1 ? `${path}/page/${page}` : path);

export const postPath = (lang: Lang, path: string): string => `/${lang}/${encodePath(path)}`;

export const categoryPath = (lang: Lang, folder: string, page = 1): string => paged(postPath(lang, folder), page);

export const feedPath = (lang: Lang): string => (lang === DEFAULT_LANG ? '/rss.xml' : `/${lang}/rss.xml`);

/** `c#` -> `c-sharp`: a file name with `#`, `?` or `%` cannot be served by GitHub Pages reliably. */
export const tagSlug = (tag: string): string => tag.replaceAll('#', '-sharp').replace(/[?%]/g, '-');

export const tagPath = (lang: Lang, tag: string, page = 1): string =>
  paged(`/${lang}/tags/${encodeURIComponent(tagSlug(tag))}`, page);

/** Adds the base to a root-absolute path. External, relative and already prefixed addresses stay. */
export function withBase(path: string, base: string): string {
  if (!path.startsWith('/') || path.startsWith('//') || !base) return path;
  if (path === base || path.startsWith(`${base}/`)) return path;
  return base + path;
}

/** The markdown file of a post in the repository. GitHub shows it rendered, with its history and an edit button. */
export const sourceUrl = (lang: Lang, path: string): string =>
  `https://github.com/uyu423/dev-wiki/blob/main/src/content/posts/${lang}/${encodePath(path)}.md`;

/** The wiki under its final name. Posts link to it in full, also while the site is served from another host. */
const OWN_HOST = 'wiki.yowu.dev';

/** True for a web address on another host than the wiki. Those open in a new window; mail, anchors and paths do not. */
export function isExternal(address: string, origin: string): boolean {
  if (!/^(?:https?:)?\/\//i.test(address)) return false;
  try {
    const { host } = new URL(address, origin);
    return host !== new URL(origin).host && host !== OWN_HOST;
  } catch {
    return false;
  }
}
