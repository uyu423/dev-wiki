import { getCollection, getEntry, render } from 'astro:content';
import { siteConfig } from '../../site.config.ts';
import type { Lang } from '../i18n/langs.ts';
import type { RenderInfo } from '../markdown/rehype-wiki.ts';
import { parseEntryPath, SiteIndex, type Post } from './site-index.ts';
import { cutText } from './text.ts';
import { postPath, withBase } from './urls.ts';

let cached: Promise<SiteIndex> | undefined;

async function load(): Promise<SiteIndex> {
  const entries = await getCollection('posts', ({ data }) => !data.draft);
  return new SiteIndex(entries.map(({ id, data }) => ({ ...parseEntryPath(id), ...data })));
}

/** All published posts. Kept for the whole build, read again on every request in development. */
export function getIndex(): Promise<SiteIndex> {
  if (import.meta.env.DEV) return load();
  return (cached ??= load());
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
