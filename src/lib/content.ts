import { getCollection, getEntry, render } from 'astro:content';
import { siteConfig } from '../../site.config.ts';
import type { Lang } from '../i18n/langs.ts';
import type { RenderInfo } from '@dev-wiki/markdown/rehype-wiki';
import { RelatedPosts } from './related.ts';
import { parseEntryPath, SiteIndex, type Post } from './site-index.ts';
import { cutText } from './text.ts';
import { postPath, withBase } from './urls.ts';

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

/** The description of a post, or else the start of its text. */
export async function summaryOf(post: Post): Promise<string> {
  if (post.description) return post.description;
  const entry = await getEntry('posts', `${post.lang}/${post.path}`);
  const info = entry ? ((await render(entry)).remarkPluginFrontmatter.render as RenderInfo) : undefined;
  return cutText(info?.firstText ?? '', 155, post.lang) || post.title;
}

/** Site path of the share picture of a post, or of the site in one language */
export const imagePath = (post: Post | Lang): string =>
  typeof post === 'string' ? `/og/${post}.png` : `/og${postPath(post.lang, post.path)}.png`;
