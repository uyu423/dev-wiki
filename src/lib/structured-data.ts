// JSON-LD, https://schema.org
import { categoryName } from '../data/categories.ts';
import { PROFILE_URLS } from '../data/profile.ts';
import { LOCALES, type Lang } from '../i18n/langs.ts';
import { SITE_TITLE, UI } from '../i18n/ui.ts';
import { ancestry, type Post, type SiteIndex } from './site-index.ts';
import { homePath, postPath } from './urls.ts';

/** Turns a site path into a full address. */
type Absolute = (path: string) => string;

const context = 'https://schema.org';

export const webSite = (lang: Lang, absolute: Absolute) => ({
  '@context': context,
  '@type': 'WebSite',
  name: SITE_TITLE,
  url: absolute(homePath(lang)),
  inLanguage: LOCALES[lang],
});

/** Home > categories > `title`, which has no link of its own. */
export function breadcrumbs(index: SiteIndex, lang: Lang, folders: string, title: string | undefined, absolute: Absolute) {
  const items = [
    { name: UI[lang].siteName, path: homePath(lang) },
    ...ancestry(folders).map((folder) => ({ name: categoryName(folder, lang), path: index.categoryHref(lang, folder) })),
    ...(title === undefined ? [] : [{ name: title, path: undefined }]),
  ];
  return {
    '@context': context,
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, path }, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      ...(path === undefined ? {} : { item: absolute(path) }),
    })),
  };
}

export function blogPosting(post: Post, description: string, image: string, absolute: Absolute) {
  const url = absolute(postPath(post.lang, post.path));
  return {
    '@context': context,
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.createdAt.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    inLanguage: LOCALES[post.lang],
    author: {
      '@type': 'Person',
      name: UI[post.lang].author,
      url: absolute(homePath(post.lang)),
      sameAs: Object.values(PROFILE_URLS).filter((u) => !u.startsWith('mailto:')),
    },
    image,
    mainEntityOfPage: url,
  };
}
