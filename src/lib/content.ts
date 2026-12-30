import { getCollection } from 'astro:content';
import { siteConfig } from '../../site.config.ts';
import { RelatedPosts } from './related.ts';
import { parseEntryPath, SiteIndex } from './site-index.ts';
import { withBase } from './urls.ts';

let cached: Promise<SiteIndex> | undefined;
let cachedRelated: Promise<RelatedPosts> | undefined;

const entries = () => getCollection('posts', ({ data }) => !data.draft);

async function load(): Promise<SiteIndex> {
  return new SiteIndex((await entries()).map(({ id, data }) => ({ ...parseEntryPath(id), ...data })));
}

/** All published posts. Kept for the whole build, read again on every request in development. */
export function getIndex(): Promise<SiteIndex> {
  if (import.meta.env.DEV) return load();
  return (cached ??= load());
}

async function loadRelated(): Promise<RelatedPosts> {
  const bodies = new Map((await entries()).map(({ id, body = '' }) => [id, body]));
  return new RelatedPosts(await getIndex(), (post) => bodies.get(`${post.lang}/${post.path}`) ?? '');
}

/** Links between posts, kept like `getIndex()` */
export function getRelated(): Promise<RelatedPosts> {
  if (import.meta.env.DEV) return loadRelated();
  return (cachedRelated ??= loadRelated());
}

/** Site path -> address for a link on a page */
export const href = (path: string): string => withBase(path, siteConfig.base);

/** Site path -> full address, for canonical, hreflang and Open Graph */
export const absolute = (path: string): string => siteConfig.origin + href(path);
