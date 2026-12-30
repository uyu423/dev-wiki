// What search engines are told about a page. Pure functions, used by the pages, the sitemap and the feeds.
import { LANGS, type Lang } from '../i18n/langs.ts';
import { withTag, type SiteIndex } from './site-index.ts';
import { categoryPath, homePath, postPath, tagPath } from './urls.ts';

export interface Version {
  lang: Lang;
  path: string;
}

/** A tag page with fewer posts than this is left out of search results. */
export const MIN_TAG_POSTS = 3;

export const isThinTag = (index: SiteIndex, lang: Lang, tag: string): boolean =>
  withTag(index.posts(lang), tag).length < MIN_TAG_POSTS;

/** Search results cut a title at about this width. Korean, Japanese and Chinese characters count twice. */
const TITLE_WIDTH = 60;

const textWidth = (text: string): number =>
  [...text].reduce((sum, c) => sum + (/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/.test(c) ? 2 : 1), 0);

/** The title of the page comes first. The site name follows only when both fit. */
export function pageTitle(title: string, siteName: string): string {
  const full = `${title} | ${siteName}`;
  return textWidth(full) <= TITLE_WIDTH ? full : title;
}

export const postVersions = (index: SiteIndex, path: string): Version[] =>
  index.translations(path).map((lang) => ({ lang, path: postPath(lang, path) }));

/** The same list in other languages. A folder that is also a post is a post page, not a version of a list. */
export function listVersions(index: SiteIndex, lang: Lang, { folder = '', tag }: { folder?: string; tag?: string } = {}): Version[] {
  const exists = (l: Lang): boolean =>
    tag ? index.tags(l).includes(tag) : !folder || (index.hasFolder(l, folder) && (l === lang || !index.post(l, folder)));
  return LANGS.filter(exists).map((l) => ({
    lang: l,
    path: tag ? tagPath(l, tag) : folder ? categoryPath(l, folder) : homePath(l),
  }));
}

/** JSON inside a <script>: a `<` could end the element. */
export const scriptJson = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c');

export const escapeXml = (text: string): string =>
  text
    // Characters that XML 1.0 cannot hold
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
